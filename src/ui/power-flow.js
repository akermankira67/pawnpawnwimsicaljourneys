// Черновик очереди в режиме «С наборами»: что выбрано, что выбрать дальше и что показать. Экрана и сети не знает.
import * as P from '../core/powers.js'
import { fileOf, rankOf, sq, name, parseSq, other } from '../core/chess.js'
import { SETS } from '../core/sets.js'

// Куда игрок нажимает, чтобы сделать ход: проход через ворота показываем по выходу.
export const dest = m => m.exit ?? m.to
const square = s => [s, s + 1, s + 8, s + 9]

// Скрытая мина соперника не должна проступать в предварительном показе за одним экраном.
// Копию запоминаем: движок держит расчёты по самой позиции.
const veiled = new WeakMap()
export function veil(S, me) {
  const box = veiled.get(S) ?? {}
  veiled.set(S, box)
  return box[me] ??= hide(S, me)
}
function hide(S, me) {
  const hides = f => f.kind === 'mine' && f.owner !== me && f.pid
  const clean = pos => (pos.fx.some(hides) ? { ...pos, fx: pos.fx.map(f => (hides(f) ? { ...f, pid: null } : f)) } : pos)
  if (![S.pos, ...S.line.map(x => x.pos)].some(p => p.fx.some(hides))) return S
  return { ...S, pos: clean(S.pos), line: S.line.map(x => ({ ...x, pos: clean(x.pos) })) }
}

// Для сцен за одним экраном: набор соперника скрыт, пока он не применил умение, хотя движок его знает.
export function mask(S, me) {
  const foe = me && other(me)
  return !foe || S.shown[foe] || !S.sets[foe] ? S : { ...S, sets: { ...S.sets, [foe]: null } }
}

// Ход на буквах доски, без правил: для предварительного показа.
export function moveChars(chars, m) {
  const out = [...chars], piece = out[m.from], to = dest(m)
  out[m.from] = null
  if (m.ep) out[sq(fileOf(m.to), rankOf(m.from))] = null
  if (m.castle) {
    const r = rankOf(m.from), short = fileOf(m.to) > fileOf(m.from), corner = sq(short ? 7 : 0, r)
    out[sq(short ? 5 : 3, r)] = out[corner]
    out[corner] = null
  }
  out[to] = m.promo ? (piece === piece.toUpperCase() ? m.promo.toUpperCase() : m.promo) : piece
  return out
}
const parse = str => ({ str, from: parseSq(str.slice(0, 2)), to: parseSq(str.slice(2, 4)) })
const landing = (fx, str) => {
  const to = parseSq(str.slice(2, 4)), g = str.endsWith('@') && fx.find(f => f.kind === 'gates' && (f.a === to || f.b === to))
  return g ? (g.a === to ? g.b : g.a) : to
}
// Соединитель слов не даёт переносить ход посередине.
const human = str => `${str.slice(0, 2)}\u2060–\u2060${str.slice(2, 4)}${str[4] && str[4] !== '@' ? ' ' + str[4] : ''}`

// Запись ходов развилки такая же, как в списке ходов.
const moveText = (S, m) => P.textOf({ ...S, fork: null }, { m }) || human(m)
const replyText = (S, r) => P.textOf({ ...S, fork: { ...S.fork, reply: null } }, { r }).replace(/^Ответ: /, '')
const spelled = new WeakMap()
function spell(S) {
  if (!spelled.has(S.fork)) spelled.set(S.fork, { names: S.fork.moves.map(m => moveText(S, m)), replies: S.fork.replies.map(r => replyText(S, r)), answer: S.fork.reply && replyText(S, S.fork.reply) })
  return spelled.get(S.fork)
}

export class Flow {
  constructor() { this.n = null; this.clear() }
  clear() { this.i = null; this.k = []; this.end = false; this.m = null; this.t = null; this.b = null; this.gift = false }
  // n — номер записи партии: черновик живёт только до следующей записи.
  bind(n) { if (this.n !== n) { this.n = n; this.clear() } }
  get active() { return this.i !== null || this.m !== null || this.gift }
  get steps() { return this.k.length + (this.end ? 1 : 0) + (this.b ? 1 : 0) }
  save() { return this.active ? { n: this.n, i: this.i, k: this.k, end: this.end, m: this.m, t: this.t, b: this.b, gift: this.gift } : null }
  load(d, S) {
    this.clear()
    if (!d || d.n !== this.n || !Array.isArray(d.k)) return
    Object.assign(this, { i: d.i ?? null, k: d.k, end: !!d.end, m: d.m ?? null, t: d.t ?? null, b: d.b ?? null, gift: !!d.gift })
    try { if (this.scene(S, P.toAct(S)).broken) this.clear() } catch { this.clear() }
  }

  start(i) { this.clear(); this.i = i }
  transfer() { this.clear(); this.gift = true }
  back() {
    if (this.b) this.b = null
    else if (this.end) this.end = false
    else if (this.t) this.t = null
    else if (this.k.length) this.k = this.k.slice(0, -1)
    else this.clear()
  }
  // Принимает выбор на экране. Возвращает действие, если оно выполняется сразу, без подтверждения.
  take(v, scene) {
    if (scene.to === 'act') return { [scene.field]: v }
    if (scene.to === 'k') this.k = [...this.k, v]
    else if (scene.to === 't') this.t = scene.gifts.find(g => g.sq === v)?.id ?? null
    else this[scene.to] = v
    return null
  }

  // Действие на основной доске без ответа на второй.
  base() { return this.m ? { m: this.m } : this.t ? { t: this.t } : { p: this.i, k: this.k } }

  // Всё, что нужно экрану: позиции, доступные ходы и клетки, подсказка, готовое действие.
  // me — сторона, которая сейчас распоряжается черновиком, или null, если только смотрим.
  scene(S, me) {
    const out = { A: P.chars(S.pos), B: null, pos: S.pos, led: S.led, on: 'A', to: 'k', field: null, moves: [], squares: null, options: null, chosen: [], say: '', end: false, act: null, last: null, lastB: null, replies: null, mode: 'idle' }
    const my = me !== null && !S.result && P.toAct(S) === me
    if (S.fork) return this.forkScene(S, my, out)
    const second = S.side ?? S.gift
    if (second) out.B = P.chars(second.pos)
    if (!my) return out
    if (!this.active) return { ...out, moves: P.legal(S.pos, me), to: S.side ? 'm' : 'act', field: 'm' }
    out.mode = 'draft'
    if (this.gift) return this.giftScene(S, out)
    if (this.m) {
      const m = P.legal(S.pos, me).find(x => x.str === this.m)
      if (!m) return { ...out, broken: true }
      out.A = moveChars(out.A, m)
      out.pos = { ...S.pos, at: moveChars(S.pos.at, { ...m, promo: null }) }
      out.last = { from: m.from, to: dest(m) }
    } else {
      const node = P.next(S, this.i, this.k)
      if (!node) return { ...out, broken: true }
      out[node.board === 'B' ? 'B' : 'A'] = P.chars(node.pos)
      if (node.board === 'B') out.on = 'B'
      else out.pos = node.pos
      if (node.check) out[node.board === 'B' ? 'checkB' : 'check'] = P.kingSq(node.pos, other(me))
      // Предварительный итог показан уже после очереди, поэтому и сроки считаем от него.
      if ((node.done || node.end) && node.board !== 'B') out.led = { ...S.led, played: { ...S.led.played, [me]: S.led.played[me] + 1 } }
      // Открыть вторую доску с матом или патом можно, но она сразу закроется.
      if (node.board === 'B' && node.done && !P.legal(node.pos, other(me)).length) out.warn = 'Вторая доска сразу закроется: на ней мат или пат. Звезда будет потрачена'
      out.chosen = this.k.filter(Number.isInteger)
      out.say = node.say ?? ''
      out.replies = node.replies?.map(r => replyText({ ...S, fork: { by: me, moves: this.k, replies: node.replies, reply: null } }, r)) ?? null
      const last = this.k.at(-1)
      // Пройденные ворота после хода исчезнут.
      if (String(last).endsWith('@')) out.pos = { ...out.pos, fx: out.pos.fx.filter(f => f.kind !== 'gates' || f.owner !== me) }
      if (typeof last === 'string' && last.length >= 4) out[node.board === 'B' ? 'lastB' : 'last'] = { from: parseSq(last.slice(0, 2)), to: landing([...node.pos.fx, ...S.pos.fx], last) }
      // Развилка: слева первый вариант, справа выбирается второй.
      if (S.sets[me] === 'foresight' && this.i === 2 && this.k.length) {
        const ways = this.k.map(str => P.legal(S.pos, me).find(x => x.str === str)), base = P.chars(S.pos)
        out.A = moveChars(base, ways[0])
        out.B = ways[1] ? moveChars(base, ways[1]) : base
        out.pos = null
        out.on = 'B'
        out.last = { from: ways[0].from, to: ways[0].to }
        out.lastB = ways[1] ? { from: ways[1].from, to: ways[1].to } : null
      }
      if (!node.done && !(node.end && this.end)) {
        out.end = !!node.end
        if (node.sq) out.squares = node.sq
        // Поле тяжести: выбор угла сразу показывает весь квадрат.
        if (S.sets[me] === 'gravity' && this.i === 2 && !this.k.length) out.area = square
        else if (node.mv) out.moves = node.mv
        else if (node.opt) out.options = node.opt
        return out
      }
    }
    const act = this.base()
    if (!S.side || P.apply(S, act)?.S?.result) return { ...out, act, mode: 'review' }
    const replies = P.legal(S.side.pos, me)
    if (!this.b) return { ...out, on: 'B', to: 'b', moves: replies, say: 'Теперь сходите на доске B' }
    const m = replies.find(x => x.str === this.b)
    if (!m) return { ...out, broken: true }
    return { ...out, on: 'B', B: moveChars(out.B, m), lastB: { from: m.from, to: dest(m) }, act: { ...act, b: this.b }, mode: 'review' }
  }

  giftScene(S, out) {
    const list = P.giftOptions(S)
    if (!this.t) return { ...out, on: 'B', to: 't', gifts: list, squares: list.map(x => x.sq), say: 'Выберите на доске B коня или слона для переноса' }
    const g = list.find(x => x.id === this.t)
    if (!g) return { ...out, broken: true }
    out.A = [...out.A]
    out.A[g.sq] = out.B[g.sq]
    return { ...out, last: { from: g.sq, to: g.sq }, act: { t: this.t }, mode: 'review' }
  }

  forkScene(S, my, out) {
    const { moves, replies, reply } = S.fork, text = spell(S)
    const ways = moves.map(str => {
      const a = parse(str), mid = moveChars(out.A, a)
      if (!reply) return { chars: mid, last: a }
      const r = parse(reply)
      return { chars: moveChars(mid, r), last: r }
    })
    return {
      ...out, pos: null, A: ways[0].chars, B: ways[1].chars, last: ways[0].last, lastB: ways[1].last, on: my ? 'AB' : null,
      mode: reply ? 'choose' : 'reply', to: 'act', field: reply ? 'c' : 'r', moves: my && !reply ? replies.map(parse) : [],
      options: my ? (reply ? moves.map((_, c) => ({ v: c, label: `Оставить ${'AB'[c]}: ${text.names[c]}` })) : replies.map((r, i) => ({ v: r, label: text.replies[i] }))) : null,
      names: text.names, answer: text.answer
    }
  }
}

// ---------- эффекты ----------
const EFFECT = {
  mine: 'мина', forecast: 'прогноз', freeze: 'пропуск хода', weight: 'груз', anchor: 'якорь', field: 'поле тяжести', gates: 'ворота', double: 'двойник'
}
const RULE = {
  mine: 'взорвётся при взятии', forecast: 'если сходит, пропустит ход', freeze: 'не ходит', weight: 'не дальше двух клеток', anchor: 'не ходит',
  field: 'отсюда нельзя брать', gates: 'проход между клетками', double: 'ходит иначе'
}
const plural = (n, one, few, many) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? few : many)
export const turns = n => `${n} ${plural(n, 'ход', 'хода', 'ходов')}`

// Что действует на доске глазами игрока me. От чужой мины известен только срок.
export function effectsFor(S, me) {
  if (!S.pos) return { badges: [], zones: [], list: [] }
  const where = new Map(S.pos.at.flatMap((id, s) => (id ? [[id, s]] : [])))
  const badges = [], zones = [], list = []
  for (const f of S.pos.fx) {
    const count = Math.max(0, f.until - S.led.played[f.of])
    if (f.kind === 'mine' && (f.owner !== me || !f.pid)) {
      if (me && f.owner !== me) list.push({ kind: 'mine', title: 'Мина соперника', at: null, count })
      continue
    }
    const tone = f.owner === me ? 'mine' : 'foe'
    const label = `${EFFECT[f.kind]}: ${f.kind === 'double' ? 'ходит как ' + (f.as === 'n' ? 'конь' : 'слон') : RULE[f.kind]}, ещё ${turns(count)}`
    let place
    if (f.kind === 'gates') {
      for (const s of [f.a, f.b]) badges.push({ sq: s, kind: f.kind, label, count, tone })
      place = `${name(f.a)} и ${name(f.b)}`
    } else if (f.kind === 'field') {
      zones.push({ squares: [...square(f.sq)], label, tone })
      place = `${name(f.sq)}–${name(f.sq + 9)}`
    } else {
      const s = where.get(f.pid)
      if (s === undefined) continue
      badges.push({ sq: s, kind: f.kind, label, count, tone })
      place = name(s)
    }
    list.push({ kind: f.kind, text: `${place} · ${label}` })
  }
  return { badges, zones, list }
}

// Умения, которым нужна лента прошлых позиций, и сколько своих записей назад они смотрят.
const PAST = { 'charge:2': 1, 'parallel:0': 2, 'parallel:2': 1 }
export function pastFor(S, me, i, limit = 4) {
  const deep = PAST[S.sets[me] + ':' + i]
  if (!deep) return null
  let own = 0
  return S.line.map((x, j) => ({ x, j })).reverse().map(({ x }) => {
    const mine = x.c === me && ++own
    return {
      chars: P.chars(x.pos), marked: !!mine && own <= deep,
      caption: !mine ? 'ход соперника' : own === 1 ? 'ваш прошлый ход' : own === 2 ? 'ваш ход до него' : 'ваш ход раньше'
    }
  }).slice(0, limit).reverse()
}

export const differ = (a, b) => a.flatMap((p, s) => (p === b[s] ? [] : [s]))
export const powerName = (S, me, i) => SETS[S.sets[me]].powers[i].name

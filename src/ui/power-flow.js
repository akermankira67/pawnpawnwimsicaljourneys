// Черновик очереди в режиме «С умениями»: что выбрано, что выбрать дальше и что показать. Экрана и сети не знает.
import * as P from '../core/powers.js'
import { fileOf, rankOf, sq, name, parseSq, other } from '../core/chess.js'
import { SETS } from '../core/sets.js'

// Куда игрок нажимает, чтобы сделать ход: проход через ворота показываем по выходу.
export const dest = m => m.exit ?? m.to
// Звезда открывается после потери 13 очков материала (в пробной партии без ожидания сразу).
export const starOpen = (S, c) => !!S.unlock || !!S.led.open?.[c]
export const starsOf = S => ({ w: starOpen(S, 'w'), b: starOpen(S, 'b') })

// Тайная цель соперника не должна проступать в предварительном показе за одним экраном.
// Копию запоминаем: движок держит расчёты по самой позиции.
const veiled = new WeakMap()
export function veil(S, me) {
  const box = veiled.get(S) ?? {}
  veiled.set(S, box)
  return box[me] ??= hide(S, me)
}
function hide(S, me) {
  const hides = f => f.owner !== me && ((f.kind === 'mine' && f.pid) || f.concealed)
  const clean = pos => !pos.fx.some(hides) ? pos : { ...pos, fx: pos.fx.map(f => {
    if (!hides(f)) return f
    if (f.kind === 'mine' || f.kind === 'foresight.mark') return { ...f, pid: null, s: undefined }
    return { ...f, cells: [] }
  }) }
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
// Ворота направленные: вход a, выход b.
const landing = (fx, str) => {
  const to = parseSq(str.slice(2, 4)), g = str.endsWith('@') && fx.find(f => f.kind === 'gates' && f.a === to)
  return g ? g.b : to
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
  // t — фигуры, выбранные для переноса с доски B (до двух), done — выбор закончен, дальше обычный ход на A (gm).
  clear() { this.i = null; this.k = []; this.end = false; this.m = null; this.t = []; this.done = false; this.gm = null; this.b = null; this.gift = false }
  // n — номер записи партии: черновик живёт только до следующей записи.
  bind(n) { if (this.n !== n) { this.n = n; this.clear() } }
  get active() { return this.i !== null || this.m !== null || this.gift }
  get steps() { return this.k.length + (this.end ? 1 : 0) + (this.b ? 1 : 0) + this.t.length + (this.done ? 1 : 0) + (this.gm ? 1 : 0) }
  save() { return this.active ? { n: this.n, i: this.i, k: this.k, end: this.end, m: this.m, t: this.t, done: this.done, gm: this.gm, b: this.b, gift: this.gift } : null }
  load(d, S) {
    this.clear()
    if (!d || d.n !== this.n || !Array.isArray(d.k)) return
    Object.assign(this, { i: d.i ?? null, k: d.k, end: !!d.end, m: d.m ?? null, t: Array.isArray(d.t) ? d.t : [], done: !!d.done, gm: d.gm ?? null, b: d.b ?? null, gift: !!d.gift })
    try { if (this.scene(S, P.toAct(S)).broken) this.clear() } catch { this.clear() }
  }

  start(i) { this.clear(); this.i = i }
  transfer() { this.clear(); this.gift = true }
  back() {
    if (this.b) this.b = null
    else if (this.end) this.end = false
    else if (this.gm) this.gm = null
    else if (this.done) this.done = false
    else if (this.t.length) this.t = this.t.slice(0, -1)
    else if (this.k.length) this.k = this.k.slice(0, -1)
    else this.clear()
  }
  // Принимает выбор на экране. Возвращает действие, если оно выполняется сразу, без подтверждения.
  take(v, scene) {
    if (scene.to === 'act') return { [scene.field]: v }
    if (scene.to === 'k') this.k = [...this.k, v]
    else if (scene.to === 't') { const id = scene.gifts.find(g => g.sq === v)?.id; if (id !== undefined) { this.t = [...this.t, id]; if (this.t.length >= 2) this.done = true } }
    else this[scene.to] = v
    return null
  }

  // Действие на основной доске без ответа на второй.
  base() { return this.m ? { m: this.m } : this.gift ? { t: this.t, m: this.gm } : { p: this.i, k: this.k } }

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
      if (typeof last === 'string' && /^[a-h][1-8][a-h][1-8]/.test(last)) out[node.board === 'B' ? 'lastB' : 'last'] = { from: parseSq(last.slice(0, 2)), to: landing([...node.pos.fx, ...S.pos.fx], last) }
      if (!node.done && !(node.end && this.end)) {
        out.end = !!node.end
        if (node.sq) out.squares = node.sq
        if (node.mv) out.moves = node.mv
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

  // Перенос: до двух фигур с доски B (после первой можно закончить выбор), затем обязательный обычный ход на A.
  giftScene(S, out) {
    const list = P.giftOptions(S), me = S.pos.turn
    const picked = this.t.map(id => list.find(x => x.id === id))
    if (picked.some(g => !g)) return { ...out, broken: true }
    out.A = [...out.A]
    for (const g of picked) out.A[g.sq] = out.B[g.sq]
    out.chosen = picked.map(g => g.sq)
    if (!this.done) {
      // Вторая фигура годится, если перенос пары допустим.
      const rest = list.filter(g => !this.t.includes(g.id) && P.giftPos(S, [...this.t, g.id]))
      if (!rest.length && this.t.length) this.done = true
      else return {
        ...out, on: 'B', to: 't', gifts: rest, squares: rest.map(x => x.sq), end: this.t.length > 0 && !!P.giftPos(S, this.t),
        say: this.t.length ? 'Выберите вторую фигуру на доске B или завершите выбор' : 'Выберите на доске B фигуру для переноса (можно две)'
      }
    }
    const pos = P.giftPos(S, this.t)
    if (!pos) return { ...out, broken: true }
    out.pos = pos
    out.A = P.chars(pos)
    const moves = P.legal(pos, me)
    if (!this.gm) return { ...out, to: 'gm', moves, say: 'Теперь сделайте обычный ход на доске A' }
    const m = moves.find(x => x.str === this.gm)
    if (!m) return { ...out, broken: true }
    out.A = moveChars(out.A, m)
    out.pos = { ...pos, at: moveChars(pos.at, { ...m, promo: null }) }
    return { ...out, last: { from: m.from, to: dest(m) }, act: { t: this.t, m: this.gm }, mode: 'review' }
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

// ---------- события хода ----------
// Стоит ли король стороны c на доске B под шахом после хода str.
function checkedAfter(pos, str, c) {
  const m = P.legal(pos, pos.turn).find(x => x.str === str)
  if (!m) return false
  const pc = m.promo ? { ...pos.pc, [m.id]: { ...pos.pc[m.id], t: m.promo } } : pos.pc
  return P.inCheck({ ...pos, pc, at: moveChars(pos.at, { ...m, promo: null }).map(x => x || 0) }, c)
}
// Почему закрылась доска B или что с ней стало после этой записи.
function sideNews(S, after, act) {
  if (!S.side && !S.gift) return act.p === 2 && S.pos.turn && after.sets[S.pos.turn] === 'parallel' && !after.side ? 'Доска B сразу закрыта: на ней мат или пат' : null
  if (after.side) return null
  if (after.result && act.t === undefined) return 'Доска B закрыта: партия окончена'
  if (S.gift) return act.t !== undefined ? ([].concat(act.t).length > 1 ? 'Две фигуры перенесены с доски B' : 'Фигура перенесена с доски B') : P.giftOptions(S).length ? 'Доска B закрыта: перенос не выбран' : 'Доска B закрыта: переносить было некого'
  if (after.gift) return P.giftOptions(after).length ? 'Доска B доиграна: можно перенести фигуры' : 'Доска B доиграна: переносить некого'
  return S.side.left === 1 && checkedAfter(S.side.pos, act.b, S.side.by) ? 'Доска B закрыта: король на B под шахом, переноса нет' : 'Доска B закрыта: ходов на ней больше нет'
}
// Важные события одной записи: [{ c, text }], c — кого касается строка.
export function eventsOf(S, after, rec) {
  const skip = ['Вторая доска закрыта', 'Вторая доска сразу закрыта', 'Соперник выбирает общий ответ']
  const out = (rec.events ?? []).filter(t => !skip.includes(t)).map(text => ({ c: rec.c, text }))
  const side = sideNews(S, after, rec.act)
  if (side) out.push({ c: (S.side ?? S.gift)?.by ?? rec.c, text: side })
  // Звезда открылась: следующий собственный ход стороны — восьмой.
  for (const c of ['w', 'b']) if (starOpen(after, c) && !starOpen(S, c)) out.push({ c, text: 'Звезда открыта' })
  return out
}
// События последней очереди каждой стороны, свежие сверху. get(ply) → события записи.
export function recentEvents(moves, ply, get) {
  const done = {}, out = []
  for (let i = ply; i > 0 && !(done.w && done.b); i--) {
    const { c, act, cells } = moves[i - 1]
    if (done[c]) continue
    out.push(...get(i))
    // Выбор ветки развилки завершает очереди обоих, но сама она началась раньше.
    if (act.c !== undefined) done[other(c)] = true
    else if (cells?.length || act.p !== undefined) done[c] = true
  }
  return out
}

// ---------- эффекты ----------
// Подписи берём из движка (P.LABELS), для встроенных меток добавляем правило.
const RULE = { mine: 'взорвётся при взятии', freeze: 'не ходит', wall: 'закрывает проход и линии', gates: 'проход от входа к выходу' }
const labelOf = kind => P.LABELS[kind] ?? (SETS[String(kind).split('.')[0]] ? `Метка «${SETS[String(kind).split('.')[0]].name}»` : 'Эффект')
const SIDE = { w: 'Белые', b: 'Чёрные' }
const plural = (n, one, few, many) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? few : many)
export const turns = n => `${n} ${plural(n, 'ход', 'хода', 'ходов')}`

// Что действует на доске глазами игрока me. От чужой мины известен только срок.
export function effectsFor(S, me) {
  if (!S.pos) return { badges: [], zones: [], list: [] }
  const where = new Map(S.pos.at.flatMap((id, s) => (id ? [[id, s]] : [])))
  const badges = [], zones = [], list = []
  if (S.pos.ban) list.push({ kind: 'forecast', text: 'Вето · повторите ход иначе, запрещено ' + S.pos.ban })
  for (const f of S.pos.fx) {
    // Бессрочные метки идут без счётчика.
    const left = Math.max(0, f.until - S.led.played[f.of]), count = left > 999 ? null : left
    const time = count === null ? '' : `, ещё ${turns(count)}`
    if (f.kind === 'mine' && (f.owner !== me || !f.pid)) {
      if (me && f.owner !== me) list.push({ kind: 'mine', title: 'Мина соперника', at: null, count })
      continue
    }
    const tone = f.owner === me ? 'mine' : 'foe'
    if (f.kind === 'foresight.mark' && f.owner === me && S.pos.turn === me && left === 1) {
      const hit = S.line.at(-1)?.travel?.includes(f.pid)
      list.push({ kind: f.kind, text: hit ? 'Эпитафия сбылась' : 'Эпитафия не сбылась' })
      continue
    }
    if (f.concealed && f.owner !== me) {
      list.push({ kind: f.kind, text: 'Скрытая метка' + (count === null ? '' : ' · ' + turns(count)) })
      continue
    }
    // Жетоны темпа «Запаса»: счётчик стороны, а не клетка.
    if (f.kind === 'speed.tokens') {
      if (f.owner === me || S.shown?.[f.owner]) list.push({ kind: f.kind, text: `${SIDE[f.owner]} · жетоны темпа: ${f.n ?? 0}/3` })
      continue
    }
    const label = labelOf(f.kind) + (RULE[f.kind] ? ': ' + RULE[f.kind] : '') + time
    let place
    if (f.kind === 'charge.bubble') {
      const arrow = ['↙','↓','↘','←','','→','↖','↑','↗'][(f.dy+1)*3+f.dx+1]
      badges.push({sq:f.sq,kind:f.kind,label:label+' '+arrow,count,tone})
      place = name(f.sq)+' '+arrow
    } else if (f.kind === 'mine') {
      const cell = typeof f.pid === 'string'
      const s = cell ? Number(f.pid.slice(1)) : where.get(f.pid)
      if (s === undefined) continue
      const title = f.dust ? 'Bites the Dust' : cell ? 'Мина на поле' : 'Первая бомба'
      badges.push({sq:s,kind:f.dust?'charge.dust':'mine',label:title,count,tone})
      list.push({kind:f.kind,text:name(s)+' · '+title})
      continue
    } else if (f.kind === 'gates') {
      for (const s of [f.a, f.b]) badges.push({ sq: s, kind: f.kind, label, count, tone })
      place = `${name(f.a)} → ${name(f.b)}`
    } else if (f.cells) {
      if (!f.cells.length) continue
      zones.push({ squares: f.cells, label, tone })
      for (const s of f.cells) badges.push({ sq: s, kind: f.kind, label, count, tone })
      place = f.cells.map(name).join(', ')
    } else if (f.pid) {
      const s = where.get(f.pid)
      if (s === undefined) continue
      badges.push({ sq: s, kind: f.kind, label, count, tone })
      place = name(s)
    } else {
      // Метка без клетки и фигуры: правило на всю сторону.
      list.push({ kind: f.kind, text: `${SIDE[f.owner] ?? ''} · ${label}` })
      continue
    }
    list.push({ kind: f.kind, text: `${place} · ${label}` })
  }
  return { badges, zones, list }
}

// Умения, которым нужна лента прошлых позиций, и сколько своих записей назад они смотрят.
const PAST = { 'parallel:0': 2, 'parallel:2': 1 }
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

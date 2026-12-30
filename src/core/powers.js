// Движок режима «С наборами». Чистые функции: состояние S — обычный JSON и после создания не меняется.
// Каждое умение — список допустимых выборов: по нему работают и подсказки, и проверка действия, и поиск мата.
import { sq, fileOf, rankOf, name, parseSq, other, isAttacked, PIECES, PROMOTIONS, START_FEN, fromFen, insufficientMaterial } from './chess.js'
import { EXTRA } from './extra.js'
import { SETS } from './sets.js'
import { sha256 } from './sha256.js'

export const STAR_LOSS = 13
const FIRST = 4 // первые три своих хода без умений
const PRICE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
const LETTER = { p: '', n: 'К', b: 'С', r: 'Л', q: 'Ф', k: 'Кр' }
const ROOKS = { K: 7, Q: 0, k: 63, q: 56 }
const OPEN = { say: 'Выберите обычный ход' }

const make = (c, t) => (c === 'w' ? t.toUpperCase() : t)
const inside = (f, r) => f >= 0 && f < 8 && r >= 0 && r < 8
const edge = s => s < 8 || s > 55
const shade = s => (fileOf(s) + rankOf(s)) & 1
const gap = (a, b) => Math.max(Math.abs(fileOf(a) - fileOf(b)), Math.abs(rankOf(a) - rankOf(b)))
const dest = m => m.exit ?? m.to
const uniq = list => [...new Set(list)]
const isSet = x => typeof x === 'string' && Object.hasOwn(SETS, x)
// Набор стороны ещё не раскрыт сопернику. Обе программы судят об этом одинаково, даже если одна из них набор знает.
const secret = (S, c) => !S.shown[c] && (!!S.hash[c] || !S.sets[c])
const inField = (f, s) => [f.sq, f.sq + 1, f.sq + 8, f.sq + 9].includes(s)

// ---------- позиция ----------
// Производные данные считаем один раз на позицию.
const LOOK = new WeakMap()
function look(pos) {
  let v = LOOK.get(pos)
  if (v) return v
  const as = new Map(), still = new Set(), heavy = new Set(), fields = []
  for (const f of pos.fx) {
    if (f.kind === 'double') as.set(f.pid, f.as)
    else if (f.kind === 'freeze' || f.kind === 'anchor') still.add(f.pid)
    else if (f.kind === 'weight') heavy.add(f.pid)
    else if (f.kind === 'field') fields.push(f)
  }
  const raw = pos.at.map(id => (id ? make(pos.pc[id].c, pos.pc[id].t) : null))
  const eff = as.size ? pos.at.map((id, s) => (as.has(id) ? make(pos.pc[id].c, as.get(id)) : raw[s])) : raw
  LOOK.set(pos, v = { raw, eff, as, still, heavy, fields, legal: {} })
  return v
}

export const chars = (pos, { effective = false } = {}) => look(pos)[effective ? 'eff' : 'raw'].slice()
export const kingSq = (pos, c) => look(pos).raw.indexOf(make(c, 'k'))
const threatened = (board, c) => {
  const k = board.indexOf(make(c, 'k'))
  return k >= 0 && isAttacked(board, k, other(c))
}
export const inCheck = (pos, c) => threatened(look(pos).eff, c)
export const lossOf = (pos, c) =>
  Object.values(pos.pc).reduce((n, p) => n + (p.c === c && p.fate === 'captured' ? PRICE[p.o] : 0), 0)

// Что будет с королями, если переставить буквы на доске: [[клетка, буква|null], …].
function probe(pos, c, edits) {
  const b = look(pos).eff.slice()
  for (const [s, ch] of edits) b[s] = ch
  return { safe: !threatened(b, c), check: threatened(b, other(c)) }
}

const edit = pos => ({ ...pos, at: pos.at.slice(), pc: { ...pos.pc } })
// Дальше правки только что созданной копии.
function take(q, id, fate = 'captured') {
  q.at[q.at.indexOf(id)] = 0
  q.pc[id] = { ...q.pc[id], fate, last: null }
  // Мина остаётся до срока: её пропажа выдала бы, какая пешка была помечена.
  q.fx = q.fx.filter(f => f.pid !== id || f.kind === 'mine')
  q.half = -1
}
function shiftTo(q, id, to) {
  const from = q.at.indexOf(id)
  if (from >= 0 && q.at[from] === id) q.at[from] = 0
  q.at[to] = id
  q.pc[id] = { ...q.pc[id], fate: null, moved: true, last: null }
  if (q.pc[id].t === 'p') q.half = -1
}
function fixRights(q) {
  q.rights = [...q.rights].filter(x => {
    const king = q.at[x < 'a' ? 4 : 60]
    return q.at[ROOKS[x]] === q.rook[x] && king && q.pc[king].t === 'k' && q.pc[king].c === (x < 'a' ? 'w' : 'b')
  }).join('')
  return q
}
const relocate = (pos, ...pairs) => {
  const q = edit(pos)
  for (const [id] of pairs) if (!q.pc[id].fate) q.at[q.at.indexOf(id)] = 0
  for (const [id, to] of pairs) shiftTo(q, id, to)
  return fixRights(q)
}

// ---------- обычные ходы ----------
function* pseudo(pos, c, from, info) {
  const { at, pc } = pos, id = at[from], p = pc[id], t = info.as.get(id) ?? p.t, def = PIECES[t]
  const f0 = fileOf(from), r0 = rankOf(from), dir = c === 'w' ? 1 : -1
  const bound = t !== 'k' && info.fields.some(f => f.of === c && inField(f, from))
  const reach = info.heavy.has(id) ? 2 : 8
  const fits = to => (!at[to] || (!bound && pc[at[to]].c !== c && pc[at[to]].t !== 'k')) && !(p.t === 'p' && t !== 'p' && edge(to))
  const move = (to, extra) => ({ str: name(from) + name(to) + (extra?.promo ?? ''), id, from, to, cap: at[to], t: p.t, ...extra })

  if (def.pawn) {
    const step = function* (to) {
      if (edge(to)) for (const promo of PROMOTIONS) yield move(to, { promo })
      else yield move(to)
    }
    if (!inside(f0, r0 + dir)) return
    const one = from + 8 * dir
    if (!at[one]) {
      yield* step(one)
      const two = one + 8 * dir
      if (!p.moved && r0 === (c === 'w' ? 1 : 6) && !at[two]) yield move(two, { dbl: true })
    }
    if (bound) return
    for (const df of [-1, 1]) {
      if (!inside(f0 + df, r0 + dir)) continue
      const to = one + df
      if (at[to]) { if (fits(to)) yield* step(to) }
      else if (pos.ep?.sq === to && at[to - 8 * dir] === pos.ep.id && pc[pos.ep.id].c !== c) yield move(to, { ep: true, cap: pos.ep.id })
    }
    return
  }
  const gates = 'nbr'.includes(p.t) ? pos.fx.filter(f => f.kind === 'gates' && f.owner === c) : []
  const out = function* (to) {
    yield move(to)
    if (at[to]) return
    for (const g of gates) {
      const exit = to === g.a ? g.b : to === g.b ? g.a : null
      if (exit !== null && !at[exit]) yield { ...move(to), str: name(from) + name(to) + '@', exit }
    }
  }
  for (const [df, dr] of def.leaps ?? []) if (inside(f0 + df, r0 + dr)) { const to = sq(f0 + df, r0 + dr); if (fits(to)) yield* out(to) }
  for (const [df, dr] of def.slides ?? []) {
    for (let i = 1, f = f0 + df, r = r0 + dr; i <= reach && inside(f, r); i++, f += df, r += dr) {
      const to = sq(f, r)
      if (fits(to)) yield* out(to)
      if (at[to]) break
    }
  }
  const row = c === 'w' ? 0 : 56
  if (t !== 'k' || from !== row + 4) return
  const calm = list => list.every(f => !isAttacked(info.eff, row + f, other(c)))
  for (const [side, empty, safe, to] of [['k', [5, 6], [4, 5, 6], 6], ['q', [1, 2, 3], [4, 3, 2], 2]]) {
    const right = make(c, side), rook = pos.rook[right]
    if (!pos.rights.includes(right) || info.still.has(rook) || (side === 'q' && info.heavy.has(rook))) continue
    if (empty.every(f => !at[row + f]) && calm(safe)) yield move(row + to, { castle: side })
  }
}

// Ходы по одному: проверкам «есть ли хоть один» полный список не нужен.
function* moves(pos, c) {
  const info = look(pos)
  if (info.legal[c]) { yield* info.legal[c]; return }
  const b = info.eff.slice()
  for (let from = 0; from < 64; from++) {
    const id = pos.at[from]
    if (!id || pos.pc[id].c !== c || info.still.has(id)) continue
    for (const m of pseudo(pos, c, from, info)) {
      const to = dest(m), me = b[from], hit = b[to], gone = m.ep ? pos.at.indexOf(m.cap) : -1, pawn = b[gone]
      b[from] = null
      if (gone >= 0) b[gone] = null
      b[to] = me
      const bad = threatened(b, c)
      b[to] = hit
      if (gone >= 0) b[gone] = pawn
      b[from] = me
      if (!bad) yield m
    }
  }
}
export function legal(pos, c) {
  const { legal } = look(pos)
  return legal[c] ??= [...moves(pos, c)]
}
const some = (pos, c, fits = () => true) => { for (const m of moves(pos, c)) if (fits(m)) return true; return false }
const find = (pos, c, str) => legal(pos, c).find(m => m.str === str) ?? null

function doMove(pos, m) {
  const q = edit(pos), p = q.pc[m.id], to = dest(m)
  if (m.cap) take(q, m.cap)
  q.at[m.from] = 0
  q.at[to] = m.id
  const single = p.t === 'p' && !m.cap && !m.promo && Math.abs(to - m.from) === 8
  q.pc[m.id] = { ...p, t: m.promo ?? p.t, moved: true, last: single ? m.from : null }
  if (m.castle) {
    const row = m.from - 4, [a, b] = m.castle === 'k' ? [7, 5] : [0, 3], rook = q.at[row + a]
    q.at[row + a] = 0
    q.at[row + b] = rook
    q.pc[rook] = { ...q.pc[rook], moved: true }
  }
  if (p.t === 'p') q.half = -1
  return fixRights(q)
}

const alive = (fx, led) => fx.filter(f => led.played[f.of] < f.until && !led.burned.includes(f.eid))

// Конец очереди c: сроки, сработавший прогноз, взятие на проходе от последнего шага, смена очереди.
function endTurn(base, pos, c, led, { m = null, cap = null, mid = base } = {}) {
  const fx = alive(pos.fx, led), where = id => [base, mid, pos].map(x => x.at.indexOf(id))
  for (const f of pos.fx) {
    // Ушла и вернулась за одну очередь — тоже сходила.
    if (f.kind !== 'forecast' || f.of !== c || pos.pc[f.pid].fate || uniq(where(f.pid)).length === 1) continue
    fx.push({ eid: `${f.owner}${led.played[f.owner]}freeze`, kind: 'freeze', owner: f.owner, of: c, until: led.played[c] + 1, pid: f.pid })
  }
  return {
    ...pos, turn: other(c), fx, cap, half: pos.half + 1,
    ep: m?.dbl ? { sq: (m.from + m.to) / 2, id: m.id } : null
  }
}
const passed = (led, c) => ({ ...led, played: { ...led.played, [c]: led.played[c] + 1 } })
const closed = (S, base, pos, m, mid) => endTurn(base, pos, base.turn, passed(S.led, base.turn), { m, mid })

// ---------- запись ----------
function san(pos, m) {
  if (m.castle) return m.castle === 'k' ? '0–0' : '0–0–0'
  const goal = name(m.to) + (m.exit === undefined ? '' : '→' + name(m.exit))
  if (m.t === 'p' && !look(pos).as.has(m.id)) return (m.cap ? name(m.from)[0] + '×' : '') + goal + (m.promo ? '=' + LETTER[m.promo] : '')
  const rivals = legal(pos, pos.pc[m.id].c).filter(o => o.to === m.to && o.t === m.t && o.id !== m.id && o.exit === m.exit)
  const n = name(m.from)
  const hint = m.t === 'p' ? n : !rivals.length ? '' : rivals.every(o => fileOf(o.from) !== fileOf(m.from)) ? n[0]
    : rivals.every(o => rankOf(o.from) !== rankOf(m.from)) ? n[1] : n
  return LETTER[m.t] + hint + (m.cap ? '×' : '') + goal
}
const spot = (pos, s) => LETTER[pos.pc[pos.at[s]].t] + name(s)

// ---------- умения ----------
// list(S) → варианты { k: выборы до обычного хода, pos: позиция после них, then: кто может ходить | null, … }.
const foesOf = (pos, c, types) => own(pos, other(c), types)
const own = (pos, c, types) => pos.at.flatMap((id, s) => (id && pos.pc[id].c === c && types.includes(pos.pc[id].t) ? [{ s, id }] : []))
const free = (pos, s) => !pos.at[s]
const stuck = (pos, id) => look(pos).still.has(id)
const letter = (pos, s) => look(pos).eff[s]
const CELLS = Array.from({ length: 64 }, (_, i) => i)

function mark(S, pos, kind, of, len, extra) {
  const c = S.pos.turn, n = S.led.played[c] + 1
  return { ...pos, fx: [...pos.fx, { eid: `${c}${n}${kind}`, kind, owner: c, of, until: (of === c ? n : S.led.played[of]) + len, ...extra }] }
}
// Метки не меняют доску, поэтому обычный ход после них есть ровно тогда, когда он есть сейчас.
const marks = (S, targets, kind, len, extra) =>
  (some(S.pos, S.pos.turn) ? targets.map(({ s, id }) => ({ k: [s], pos: mark(S, S.pos, kind, other(S.pos.turn), len, extra(s, id)), then: () => true, note: name(s) })) : [])

// Спецперемещение своей фигуры; must — что ещё требуется от получившейся позиции.
function slide(S, id, from, to, must = () => true) {
  const { pos } = S, r = probe(pos, pos.turn, [[from, null], [to, letter(pos, from)]])
  return r.safe && must(r) ? { k: [from, to], pos: relocate(pos, [id, to]), span: [from, to], note: `${spot(pos, from)}–${name(to)}` } : null
}
// «До»: сдвиг без шаха, затем обычный ход.
function before(S, id, from, to, fits = () => true) {
  const e = slide(S, id, from, to, r => !r.check)
  return e && some(e.pos, S.pos.turn, fits) ? { ...e, then: fits } : null
}
// Прыжок через одну фигуру: сразу за ней пусто или, при grab, стоит чужая фигура.
function jumps(S, grab) {
  const { pos } = S, c = pos.turn, { fields } = look(pos), out = []
  for (const { s, id } of own(pos, c, 'rbq')) {
    if (stuck(pos, id) || (grab && fields.some(f => f.of === c && inField(f, s)))) continue
    for (const [df, dr] of PIECES[pos.pc[id].t].slides) {
      let f = fileOf(s) + df, r = rankOf(s) + dr
      while (inside(f, r) && free(pos, sq(f, r))) { f += df; r += dr }
      if (!inside(f, r) || !inside(f + df, r + dr) || pos.pc[pos.at[sq(f, r)]].t === 'k') continue
      const to = sq(f + df, r + dr), hit = pos.at[to]
      if (grab ? !hit || pos.pc[hit].c === c || pos.pc[hit].t === 'k' : hit) continue
      if (!probe(pos, c, [[s, null], [to, letter(pos, s)]]).safe) continue
      const q = edit(pos)
      if (hit) take(q, hit)
      shiftTo(q, id, to)
      out.push({ k: [s, to], pos: fixRights(q), cap: hit ? { id, from: s, to, cap: hit } : null, span: [s, to], note: `${spot(pos, s)}${hit ? '×' : '–'}${name(to)}` })
    }
  }
  return out
}

const lost = (pos, c) => Object.entries(pos.pc).filter(([, p]) => p.c === c && p.fate === 'captured').map(([id, p]) => ({ ...p, id: +id }))
const revive = (pos, id, to) => {
  const q = edit(pos)
  q.at[to] = id
  q.pc[id] = { ...q.pc[id], fate: null, last: null }
  q.half = -1
  return q
}
const lastOwn = (S, c) => S.line.findLastIndex(x => x.c === c)
// Прошлая своя запись, к которой ещё можно откатиться.
const rewind = (S, c) => {
  const i = lastOwn(S, c)
  return i >= 0 && !S.line.slice(i).some(x => x.star) ? i : -1
}
// Вторая доска: только расстановка, права и очередь.
const branch = pos => ({ ...pos, fx: [], cap: null })
const mined = pos => pos.fx.some(f => f.kind === 'mine')
// Во время развилки умения отключены, поэтому и проход через ворота не годится.
const forkable = (pos, m) => m.exit === undefined && !m.castle && !m.ep && !m.promo && !(m.cap && pos.pc[m.cap].o === 'p' && mined(pos))

const KINDS = { n: 'Конь', b: 'Слон' }
const POWERS = {
  pause: [
    { say: ['Выберите коня или слона', 'Выберите соседнее поле', 'Сходите другой фигурой'],
      list: S => own(S.pos, S.pos.turn, 'nb').filter(x => !stuck(S.pos, x.id)).flatMap(({ s, id }) =>
        CELLS.filter(to => gap(s, to) === 1 && free(S.pos, to)).flatMap(to => before(S, id, s, to, m => m.id !== id) ?? [])) },
    { say: ['Первый ход: без взятия и шаха', 'Второй ход другой фигурой'], mv: true,
      list: S => legal(S.pos, S.pos.turn).flatMap(m => {
        if (m.t === 'k' || m.cap || m.castle || m.promo) return []
        const pos = doMove(S.pos, m), fits = x => x.id !== m.id && x.t !== 'k' && !x.castle
        return inCheck(pos, other(S.pos.turn)) || !some(pos, S.pos.turn, fits) ? [] : [{ k: [m.str], pos, then: fits, m, note: san(S.pos, m), quiet: true }]
      }) },
    { node: longPause }
  ],
  repair: [
    { say: ['Выберите свою пешку', 'Сходите другой фигурой'],
      list: S => own(S.pos, S.pos.turn, 'p').flatMap(({ s, id }) => {
        const to = S.pos.pc[id].last
        if (to === null || !free(S.pos, to) || stuck(S.pos, id)) return []
        const e = before(S, id, s, to, m => m.id !== id)
        return e ? [{ ...e, k: [s] }] : []
      }) },
    { say: ['Выберите исходную клетку взятой пешки'],
      list: S => lost(S.pos, S.pos.turn).flatMap(p =>
        (p.o === 'p' && p.t === 'p' && free(S.pos, p.home) && probe(S.pos, p.c, [[p.home, make(p.c, 'p')]]).safe
          ? [{ k: [p.home], pos: revive(S.pos, p.id, p.home), span: [p.home, p.home], note: name(p.home) }] : [])) },
    { say: ['Выберите пешку, которую снимете', 'Выберите стартовое поле взятой фигуры'],
      list: S => own(S.pos, S.pos.turn, 'p').flatMap(({ s, id }) => lost(S.pos, S.pos.turn).flatMap(p => {
        if (!'nbr'.includes(p.o) || !free(S.pos, p.home) || !probe(S.pos, p.c, [[s, null], [p.home, make(p.c, p.t)]]).safe) return []
        const q = edit(S.pos)
        take(q, id, 'sacrificed')
        return [{ k: [s, p.home], pos: revive(q, p.id, p.home), span: [s, p.home], note: `${name(s)}, ${LETTER[p.t]}${name(p.home)}` }]
      })) }
  ],
  charge: [
    { say: ['Выберите свою пешку', OPEN.say], calm: true,
      why: S => S.pos.fx.some(f => f.kind === 'mine' && f.owner === S.pos.turn) && 'Мина уже стоит',
      list: S => marks(S, own(S.pos, S.pos.turn, 'p'), 'mine', 3, (s, pid) => ({ pid })).map(e => ({ ...e, note: '' })) },
    { say: ['Выберите свою пешку', 'Выберите соседнюю пешку соперника'],
      list: S => own(S.pos, S.pos.turn, 'p').flatMap(a => foesOf(S.pos, S.pos.turn, 'p').flatMap(b => {
        if (gap(a.s, b.s) !== 1 || !probe(S.pos, S.pos.turn, [[a.s, null], [b.s, null]]).safe) return []
        const q = edit(S.pos)
        take(q, a.id)
        take(q, b.id)
        return [{ k: [a.s, b.s], pos: q, span: [a.s, b.s], note: `${name(a.s)}, ${name(b.s)}` }]
      })) },
    { say: ['Сделайте другой ход из прошлой позиции'], past: true,
      list: S => {
        const c = S.pos.turn, i = rewind(S, c)
        if (i < 0) return []
        // Расходы и погасшие метки не возвращаются, сроки идут по часам настоящего.
        const old = S.line[i], base = { ...old.pos, fx: alive(old.pos.fx, S.led) }, fits = m => m.str !== old.mv
        return !inCheck(base, other(c)) && some(base, c, fits) ? [{ k: [], pos: base, base, line: S.line.slice(0, i), key: old.key, then: fits, note: '' }] : []
      } }
  ],
  shift: [
    { say: ['Выберите ладью, слона или ферзя', 'Выберите поле за препятствием'], list: S => jumps(S, false) },
    { say: ['Выберите свою фигуру', 'Подтяните её на поле', OPEN.say],
      list: S => own(S.pos, S.pos.turn, 'pnbrq').filter(x => !stuck(S.pos, x.id)).flatMap(({ s, id }) =>
        PIECES.r.slides.flatMap(([df, dr]) => {
          const f = fileOf(s), r = rankOf(s)
          if (!inside(f + 2 * df, r + 2 * dr)) return []
          const to = sq(f + df, r + dr), mate = S.pos.pc[S.pos.at[sq(f + 2 * df, r + 2 * dr)]]
          if (!free(S.pos, to) || mate?.c !== S.pos.turn || mate.t === 'k' || (S.pos.pc[id].t === 'p' && edge(to))) return []
          return before(S, id, s, to) ?? []
        })) },
    { say: ['Выберите ладью, слона или ферзя', 'Выберите фигуру за препятствием'], list: S => jumps(S, true) }
  ],
  foresight: [
    { say: ['Отметьте чужую фигуру', OPEN.say], calm: true, list: S => marks(S, foesOf(S.pos, S.pos.turn, 'pnbrq'), 'forecast', 1, (s, pid) => ({ pid })) },
    { say: ['Выберите поле для спасённой фигуры', 'Сходите другой фигурой'], calm: true,
      list: S => {
        const { pos } = S, { cap, turn: c } = pos, p = cap && pos.pc[cap.id]
        if (!p || p.c !== c || !p.fate || !'pnb'.includes(p.t)) return []
        return CELLS.flatMap(to => {
          if (gap(to, cap.sq) !== 1 || !free(pos, to) || (p.t === 'p' && edge(to))) return []
          const q = edit(pos)
          shiftTo(q, cap.id, to)
          q.half = -1
          const e = { k: [to], pos: q, span: [cap.sq, to], note: `${LETTER[p.t]}${name(to)}` }, fits = m => m.id !== cap.id
          if (inCheck(q, other(c))) return [e]
          return some(q, c, fits) ? [{ ...e, then: fits }] : []
        })
      } },
    { node: fork, past: true }
  ],
  gates: [
    { say: ['Выберите коня или слона', 'Выберите поле того же цвета'],
      list: S => own(S.pos, S.pos.turn, 'nb').filter(x => !stuck(S.pos, x.id)).flatMap(({ s, id }) =>
        CELLS.filter(to => gap(s, to) <= 3 && free(S.pos, to) && shade(to) === shade(s)).flatMap(to => slide(S, id, s, to) ?? [])) },
    { say: ['Выберите первую клетку', 'Выберите вторую клетку', OPEN.say], calm: true,
      why: S => S.pos.fx.some(f => f.kind === 'gates' && f.owner === S.pos.turn) && 'Ворота уже открыты',
      list: S => {
        const cells = CELLS.filter(s => !edge(s) && free(S.pos, s)), c = S.pos.turn, easy = some(S.pos, c)
        // Без обычных ходов пара годится, только если сам проход через неё даёт ход.
        return cells.flatMap(a => cells.flatMap(b => {
          if (a === b) return []
          const open = () => mark(S, S.pos, 'gates', c, 1, { a, b })
          return easy || some(open(), c) ? [{ k: [a, b], get pos() { return open() }, then: () => true, note: `${name(a)}, ${name(b)}` }] : []
        }))
      } },
    { say: ['Выберите свою фигуру', 'Выберите вторую фигуру'],
      list: S => {
        const { pos } = S, mine = own(pos, pos.turn, 'nbrq').filter(x => !stuck(pos, x.id))
        return mine.flatMap(a => mine.flatMap(b =>
          // Обмен одинаковых фигур ничего не меняет и был бы пропуском хода.
          (pos.pc[a.id].t === pos.pc[b.id].t || !probe(pos, pos.turn, [[a.s, letter(pos, b.s)], [b.s, letter(pos, a.s)]]).safe ? []
            : [{ k: [a.s, b.s], pos: relocate(pos, [a.id, b.s], [b.id, a.s]), span: [a.s, b.s], note: `${spot(pos, a.s)}, ${spot(pos, b.s)}` }])))
      } }
  ],
  gravity: [
    { say: ['Выберите чужого слона, ладью или ферзя', OPEN.say], calm: true, list: S => marks(S, foesOf(S.pos, S.pos.turn, 'brq'), 'weight', 1, (s, pid) => ({ pid })) },
    { say: ['Выберите чужую пешку, коня или слона', OPEN.say], calm: true, list: S => marks(S, foesOf(S.pos, S.pos.turn, 'pnb'), 'anchor', 1, (s, pid) => ({ pid })) },
    { say: ['Выберите нижний левый угол квадрата', OPEN.say], calm: true,
      list: S => marks(S, CELLS.filter(s => fileOf(s) < 7 && rankOf(s) < 7).map(s => ({ s })), 'field', 2, s => ({ sq: s })) }
  ],
  parallel: [
    { say: ['Выберите коня или слона', 'Выберите прежнее поле'],
      list: S => {
        const { pos } = S, past = S.line.filter(x => x.c === pos.turn).slice(-2)
        return own(pos, pos.turn, 'nb').filter(x => !stuck(pos, x.id)).flatMap(({ s, id }) =>
          uniq(past.map(x => x.pos.at.indexOf(id))).flatMap(to => (to >= 0 && free(pos, to) && slide(S, id, s, to)) || []))
      } },
    { say: ['Выберите свою пешку', 'Как она будет ходить?'],
      list: S => {
        const { pos } = S, c = pos.turn, types = uniq(lost(pos, c).map(p => p.t)).filter(t => 'nb'.includes(t)).sort().reverse()
        return own(pos, c, 'p').filter(x => !look(pos).as.has(x.id)).flatMap(({ s, id }) => types.flatMap(as =>
          (probe(pos, c, [[s, make(c, as)]]).safe ? [{ k: [s, as], pos: mark(S, pos, 'double', c, 2, { pid: id, as }), span: [s, s], note: `${name(s)} как ${as === 'n' ? 'конь' : 'слон'}` }] : [])))
      } },
    { say: ['Сделайте другой ход на доске B'], mv: true, past: true, calm: true, board: 'B',
      list: S => {
        const c = S.pos.turn, old = S.line[lastOwn(S, c)]
        if (!old) return []
        const B = branch(old.pos)
        if (inCheck(B, other(c))) return []
        return legal(B, c).filter(m => m.str !== old.mv).map(m => ({ k: [m.str], pos: S.pos, m, board: B, note: san(B, m), quiet: true }))
      } }
  ]
}

// Дополнительные наборы используют тот же список выборов, что и исходные восемь.
function extraPower(p) {
  if (p.effect) return {
    say: [p.effect === 'field' ? 'Выберите нижний левый угол квадрата' : 'Выберите фигуру соперника', OPEN.say],
    calm: true,
    list(S) {
      if (p.effect === 'field') return marks(S, CELLS.filter(s => fileOf(s)<7 && rankOf(s)<7).map(s=>({s})), 'field', p.len, sq=>({sq}))
      const targets = foesOf(S.pos, S.pos.turn, p.types).filter(({id}) => !S.pos.fx.some(f=>f.pid===id && f.kind===p.effect))
      return marks(S, targets, p.effect, p.len, (s,pid)=>({pid}))
    }
  }
  if (p.as) return {
    say: ['Выберите свою пешку'],
    list({pos, ...rest}) {
      const c = pos.turn
      return own(pos,c,'p').filter(({id})=>!look(pos).as.has(id) && !stuck(pos,id)).map(({s,id})=>({
        k:[s], pos:mark({...rest,pos},pos,'double',c,p.len,{pid:id,as:p.as}), span:[s,s], note:name(s)
      })).filter(e=>!inCheck(e.pos,c))
    }
  }
  const enemy = ['push','pull','enemy'].includes(p.mode)
  return {
    say: [enemy ? 'Выберите фигуру соперника' : 'Выберите свою фигуру', p.partner ? 'Выберите вторую фигуру' : 'Выберите поле назначения', 'Сходите другой фигурой'],
    list(S) {
      const {pos} = S, c = pos.turn, out = []
      for (const {s,id} of own(pos,enemy?other(c):c,p.types)) {
        const a = pos.pc[id]
        if (stuck(pos,id)) continue
        for (const to of CELLS) {
          if (to===s || (a.t==='p' && edge(to))) continue
          const hit = pos.at[to], b = pos.pc[hit]
          if (p.partner) {
            if (!hit || b.c!==c || !p.partner.includes(b.t) || b.t===a.t || gap(s,to)>p.radius ||
              stuck(pos,hit) || (b.t==='p' && edge(s))) continue
            const q = relocate(pos,[id,to],[hit,s])
            if (!inCheck(q,c)) out.push({k:[s,to],pos:q,span:[s,to],note:spot(pos,s)+' ↔ '+spot(pos,to)})
            continue
          }
          const dx=fileOf(to)-fileOf(s), dy=rankOf(to)-rankOf(s)
          if (!p.test(Math.abs(dx), c==='w'?dy:-dy)) continue
          if (hit && (enemy || b.c===c || b.t==='k' || ['quiet','before'].includes(p.mode) ||
            look(pos).fields.some(f=>f.of===c && inField(f,s)))) continue
          if (!hit && p.mode==='hit') continue
          const df=Math.sign(dx), dr=Math.sign(dy), stride=df+8*dr
          if (!p.jump) {
            let blocked=false
            for (let j=1;j<gap(s,to);j++) if (pos.at[s+j*stride]) { blocked=true; break }
            if (blocked) continue
          }
          if (p.mode==='push' || p.mode==='pull') {
            const push=p.mode==='push', start=push?s:to, dir=push?-1:1
            let x=fileOf(start)+df*dir, y=rankOf(start)+dr*dir
            if (p.mode==='pull' && !p.star) {
              while (inside(x,y) && free(pos,sq(x,y))) { x+=df; y+=dr }
            }
            const source=inside(x,y) && pos.pc[pos.at[sq(x,y)]]
            if (!source || source.c!==c || source.t==='k' || (p.types==='p' && source.t!=='r')) continue
          }
          if (p.mode==='before') {
            const e=before(S,id,s,to,m=>m.id!==id)
            if (e) out.push(e)
          } else if (!hit) {
            const e=slide(S,id,s,to)
            if (e) out.push(e)
          } else {
            const q=edit(pos)
            take(q,hit)
            shiftTo(q,id,to)
            if (!inCheck(q,c)) out.push({k:[s,to],pos:fixRights(q),cap:{id,from:s,to,cap:hit},span:[s,to],note:spot(pos,s)+'×'+name(to)})
          }
        }
      }
      return out
    }
  }
}
for (const [key,set] of Object.entries(EXTRA)) POWERS[key]=set.powers.map(extraPower)

// До трёх шагов одной фигурой: дерево неглубокое, поэтому идём по выбранному пути, а не по полному списку.
function longPause(S, k) {
  const c = S.pos.turn, fits = m => 'nbr'.includes(m.t)
  if (!k.length) {
    const sqs = uniq(legal(S.pos, c).filter(fits).map(m => m.from))
    return sqs.length ? { view: { say: 'Выберите ладью, слона или коня', pos: S.pos, sq: sqs } } : null
  }
  let pos = S.pos, m = null
  const id = pos.at[k[0]], text = []
  for (const to of k.slice(1)) {
    m = legal(pos, c).find(x => x.id === id && x.to === to)
    text.push(san(pos, m))
    pos = doMove(pos, m)
  }
  const steps = k.length - 1, stop = steps === 3 || (m && (m.cap || inCheck(pos, other(c))))
  const sqs = stop ? [] : legal(pos, c).filter(x => x.id === id && !k.includes(x.to)).map(x => x.to)
  const view = { say: steps ? 'Ещё шаг или завершите ход' : 'Выберите поле', pos }
  if (steps) Object.assign(view, sqs.length ? { end: true } : { say: 'Проверьте и подтвердите', done: true })
  if (sqs.length) view.sq = sqs
  return { view, raw: steps ? { pos, m, span: [k[0], k.at(-1)], note: text.join(', ') } : null }
}

// Пары ходов, на которые у соперника есть общий ответ.
function fork(S, k) {
  const c = S.pos.turn, foe = other(c)
  const ways = memo(S, 'fork', () => legal(S.pos, c).flatMap(m => {
    if (!forkable(S.pos, m)) return []
    const raw = doMove(S.pos, m)
    if (inCheck(raw, foe)) return []
    const pos = closed(S, S.pos, raw, m)
    return [{ m, pos, replies: new Map(legal(pos, foe).filter(x => forkable(pos, x)).map(x => [x.str, !!x.cap])) }]
  }))
  // Общий ответ — тот же ход того же вида: на обеих досках тихий или на обеих взятие.
  const shared = (a, b) => [...a.replies].filter(([x, cap]) => b.replies.get(x) === cap).map(([x]) => x)
  const common = (a, b) => a !== b && shared(a, b).length > 0
  const way = str => ways.find(w => w.m.str === str)
  if (!k.length) {
    const mv = ways.filter(a => ways.some(b => common(a, b))).map(w => w.m)
    return mv.length ? { view: { say: 'Выберите первый ход', pos: S.pos, mv } } : null
  }
  const a = way(k[0])
  if (k.length === 1) return { view: { say: 'Выберите второй ход', pos: a.pos, mv: ways.filter(b => common(a, b)).map(w => w.m) } }
  const b = way(k[1])
  return { view: { say: 'Проверьте общие ответы соперника', pos: b.pos, done: true, replies: shared(a, b) }, raw: { fork: true } }
}

// ---------- шаги выбора ----------
const MEMO = new WeakMap()
function memo(S, key, make) {
  let box = MEMO.get(S)
  if (!box) MEMO.set(S, box = new Map())
  if (!box.has(key)) box.set(key, make())
  return box.get(key)
}

// Почему умение закрыто, не глядя на цели.
function blocked(S, c, i) {
  const { led } = S, star = i === 2, n = led.played[c] + 1
  const wait = S.unlock ? 0 : Math.max(0, led.ready[c][i] - n, led.lock[c] + 1 - n)
  if (star && led.spent[c]) return { wait: 0, why: 'Уже использовано' }
  if (star && !S.unlock && !led.open[c]) return { wait: 0, why: `Потери ${lossOf(S.pos, c)} из ${STAR_LOSS}` }
  if (S.result) return { wait, why: 'Партия завершена' }
  if (wait) return { wait, why: `Ждать ходов: ${wait}` }
  if (S.fork) return { wait, why: 'Сначала завершите развилку' }
  if (S.pos.turn !== c) return { wait, why: 'Сейчас ход соперника' }
  if (S.needReveal.length) return { wait, why: 'Сначала раскрываются наборы' }
  if (!S.sets[c]) return { wait, why: 'Набор ещё не раскрыт' }
  const P = POWERS[S.sets[c]][i]
  if (P.past && S.side) return { wait, why: 'Недоступно, пока открыта вторая доска' }
  if (P.calm && inCheck(S.pos, c)) return { wait, why: 'Под шахом недоступно' }
  return { wait, why: P.why?.(S) || null }
}

// Узел { view: для показа, raw: для применения }. Выбор верен, если его предлагал предыдущий узел.
function step(S, i, k) {
  return memo(S, i + JSON.stringify(k), () => {
    const c = S.pos.turn
    if (!k.length) { if (blocked(S, c, i).why) return null }
    else {
      const v = step(S, i, k.slice(0, -1))?.view, x = k.at(-1)
      const ok = v && (v.sq?.includes(x) || v.mv?.some(m => m.str === x) || v.opt?.some(o => o.v === x))
      // Скрытая мина соперника: клетку не знаем, но сам ход проверяем.
      const veiled = k.length === 1 && x === null && i === 0 && S.sets[c] === 'charge' && v
      if (!ok && !veiled) return null
    }
    const P = POWERS[S.sets[c]][i]
    const node = P.node ? P.node(S, k) : plain(S, P, i, k)
    if (node?.raw && !node.raw.fork && node.view.pos) {
      node.view.pos = P.board ? node.view.pos : closed(S, node.raw.base ?? S.pos, node.raw.pos, node.raw.m, node.raw.mid)
      if (!P.board && inCheck(node.view.pos, other(c))) node.view.check = true
    }
    return node
  })
}

const DONE = 'Проверьте и подтвердите'
function plain(S, P, i, k) {
  const list = memo(S, 'list' + i, () => P.list(S))
  if (!list.length) return null
  const depth = list[0].k.length
  if (k.length < depth) {
    const rest = list.filter(e => k.every((x, j) => e.k[j] === x)), view = { say: P.say[k.length], pos: rest[0].board ?? S.pos }
    if (P.board) view.board = P.board
    const next = uniq(rest.map(e => e.k[k.length]))
    if (P.mv) view.mv = rest.map(e => e.m)
    else if (typeof next[0] === 'string') view.opt = next.map(v => ({ v, label: KINDS[v] }))
    else view.sq = next
    return { view }
  }
  let e = list.find(e => e.k.every((x, j) => x === k[j]))
  if (!e) e = { ...list[0], pos: { ...list[0].pos, fx: list[0].pos.fx.map((f, j, all) => (j === all.length - 1 ? { ...f, pid: null } : f)) } }
  if (!e.then) {
    if (e.board) {
      const pos = endTurn(e.board, doMove(e.board, e.m), S.pos.turn, S.led, { m: e.m })
      return { view: { say: DONE, pos, board: 'B', done: true, ...(inCheck(pos, pos.turn) && { check: true }) }, raw: { pos: S.pos, side: pos, note: e.note } }
    }
    return { view: { say: DONE, pos: e.pos, done: true }, raw: { pos: e.pos, span: e.span, note: e.note, hit: e.cap, m: null } }
  }
  const box = memo(S, 'mid' + i + JSON.stringify(e.k) + (k[0] === null), () => ({ pos: e.pos }))
  if (k.length === depth) return { view: { say: P.say[depth], pos: box.pos, mv: legal(box.pos, S.pos.turn).filter(e.then) } }
  if (k.length > depth + 1) return null
  const m = find(box.pos, S.pos.turn, k[depth])
  return {
    view: { say: DONE, pos: box.pos, done: true },
    raw: { pos: doMove(box.pos, m), mid: box.pos, m, mv: e.quiet ? null : m.str, base: e.base, line: e.line, key: e.key, note: [e.note, san(box.pos, m)].filter(Boolean).join(', ') }
  }
}

// Кэш шагов живёт по строке выбора, поэтому внутрь пускаем только числа, строки и null, и не больше четырёх.
const sound = (i, k) => (i === 0 || i === 1 || i === 2) && Array.isArray(k) && k.length <= 4 &&
  Array.from(k).every(x => x === null || typeof x === 'string' || Number.isInteger(x))

export function next(S, i, picks = []) {
  if (!sound(i, picks)) return null
  const node = step(S, i, picks)
  return node ? { ...node.view } : null
}

export function status(S, c) {
  if (c !== 'w' && c !== 'b') return []
  return [0, 1, 2].map(i => {
    let { wait, why } = blocked(S, c, i)
    if (!why && !step(S, i, [])) why = i === 2 && POWERS[S.sets[c]][i].past && !S.line.some(x => x.c === c) ? 'Ещё нет прошлого хода' : 'Нет подходящих целей'
    return { ready: !why, wait, spent: i === 2 && S.led.spent[c], why, ...(i === 2 && { loss: lossOf(S.pos, c), need: STAR_LOSS }) }
  })
}

// ---------- конец партии ----------
const hasAct = S => some(S.pos, S.pos.turn) ||
  [0, 1, 2].some(i => SETS[S.sets[S.pos.turn]].powers[i].kind !== 'reply' && step(S, i, []))

export const canRestore = (S, c) => restorable(S, c, false)
// both — считать и чужие фигуры: откат возвращает их тоже, и для ничьей по материалу это важно.
function restorable(S, c, both) {
  if (c !== 'w' && c !== 'b') return false
  if (!S.sets[c]) return null // неизвестно, пока набор не раскрыт
  const { pos, led } = S, gone = lost(pos, c), set = S.sets[c], mine = own(pos, c, 'pnbrq')
  if (S.gift?.by === c && giftable(S).length) return true
  if (S.side?.by === c && gone.some(p => 'nb'.includes(p.t) && S.side.pos.pc[p.id].fate === null && S.side.pos.pc[p.id].t === p.t)) return true
  const loss = lossOf(pos, c), worth = mine.map(x => PRICE[pos.pc[x.id].o])
  const star = more => !led.spent[c] && (S.unlock || led.open[c] || loss + more >= STAR_LOSS)
  if (set === 'repair') {
    if (gone.some(p => p.o === 'p' && p.t === 'p')) return true
    return gone.some(p => 'nbr'.includes(p.o)) && mine.some(x => pos.pc[x.id].t === 'p') && star(worth.reduce((a, b) => a + b, 0))
  }
  if (set === 'foresight') return pos.turn === c && !!step(S, 1, [])
  if (set !== 'charge' && set !== 'parallel') return false
  // Прошлое доступно только на ближайшей своей очереди; до неё соперник успеет взять не больше одной фигуры.
  const n = led.played[c] + 1
  if (S.side || !star(pos.turn === c ? 0 : Math.max(0, ...worth)) || (!S.unlock && (n < led.ready[c][2] || n <= led.lock[c]))) return false
  if (set === 'charge') {
    const i = rewind(S, c)
    return i >= 0 && Object.entries(S.line[i].pos.pc).some(([id, p]) => (both || p.c === c) && !p.fate && pos.pc[id].fate) && (pos.turn !== c || !!step(S, 2, []))
  }
  const old = S.line[lastOwn(S, c)]
  return !!old && gone.some(p => 'nb'.includes(p.t) && old.pos.pc[p.id].fate === null) && (pos.turn !== c || !!step(S, 2, []))
}

const place = pos => look(pos).raw.map(x => x ?? '.').join('')
// Ключ повторений: всё, от чего зависят будущие возможности. Сроки только оставшиеся, клетка мины не раскрывается.
function keyOf(S) {
  const { pos, led } = S, at = id => pos.at.indexOf(id)
  const out = [place(pos), pos.turn, pos.rights, pos.ep && some(pos, pos.turn, m => m.ep) ? name(pos.ep.sq) : '-']
  // Стоящая на старте, но уже ходившая пешка не может шагнуть на две клетки.
  out.push(pos.at.flatMap((id, s) => (id && pos.pc[id].t === 'p' && pos.pc[id].moved && rankOf(s) === (pos.pc[id].c === 'w' ? 1 : 6) ? [s] : [])).join())
  out.push(pos.fx.map(f => [f.kind, f.owner, f.until - led.played[f.of], f.kind === 'gates' ? [f.a, f.b].sort().join() : f.kind === 'mine' ? '' : f.sq ?? at(f.pid), f.as ?? ''].join(':')).sort().join(' '))
  for (const c of ['w', 'b']) {
    // Скрытый набор входит в ключ только после первого умения: иначе у двух программ ключи разошлись бы.
    const n = led.played[c] + 1, set = S.hash[c] && !led.lock[c] ? null : S.sets[c]
    if (!S.unlock) out.push([...led.ready[c].map(x => Math.max(0, x - n)), Math.max(0, led.lock[c] + 1 - n), +led.open[c]].join())
    out.push(+led.spent[c])
    if (set === 'repair') {
      out.push(lost(pos, c).filter(p => p.t === p.o).map(p => p.o + p.home).sort().join())
      out.push(own(pos, c, 'p').filter(x => pos.pc[x.id].last !== null).map(x => x.s + '<' + pos.pc[x.id].last).join())
    }
    if (set === 'foresight' && pos.cap && pos.pc[pos.cap.id].c === c) out.push('cap' + pos.cap.sq)
    const past = !led.spent[c] && (set === 'parallel' || (set === 'charge' && rewind(S, c) >= 0)) ? S.line[lastOwn(S, c)] : null
    if (past) out.push(place(past.pos) + past.mv)
    if (set === 'parallel') {
      const old = S.line.filter(x => x.c === c).slice(-2)
      out.push(own(pos, c, 'nb').map(x => x.s + '<' + old.map(o => o.pos.at.indexOf(x.id)).join('.')).join())
      out.push(uniq(lost(pos, c).map(p => p.t)).filter(t => 'nb'.includes(t)).sort().join(''))
    }
  }
  for (const x of [S.side, S.gift]) if (x) out.push(x.by + (x.left ?? '') + place(x.pos) + x.pos.turn + x.pos.rights + (x.pos.ep?.sq ?? ''))
  return out.join('|')
}

// Без обычных ходов судьбу стороны со скрытым набором решает её программа, до этого ничьих не объявляем.
const unclear = S => secret(S, S.pos.turn) && !some(S.pos, S.pos.turn)
const scarce = S => insufficientMaterial({ board: look(S.pos).raw }) &&
  !['w', 'b'].some(c => !secret(S, c) && restorable(S, c, true))

// Мат, пат и ничьи, видные по самой доске A.
function verdict(S) {
  const c = S.pos.turn, open = some(S.pos, c)
  if (!open && !S.sets[c]) return null
  if (!open && !hasAct(S)) return inCheck(S.pos, c) ? { winner: other(c), kind: 'checkmate' } : { winner: null, kind: 'stalemate' }
  if (unclear(S)) return null
  if (S.pos.half >= 100) return { winner: null, kind: 'fifty' }
  if (scarce(S) && !secret(S, 'w') && !secret(S, 'b')) return { winner: null, kind: 'material' }
  return null
}
function sealed(S) {
  S = { ...S, key: keyOf(S) }
  if (!S.result && !unclear(S) && S.line.filter(x => x.key === S.key).length >= 2) S = { ...S, result: { winner: null, kind: 'repetition' } }
  // Материала мало, но кто-то ещё может уметь возвращать фигуры: просим раскрыть наборы.
  const needReveal = !S.result && !unclear(S) && scarce(S) ? ['w', 'b'].filter(c => secret(S, c)) : []
  return { ...S, needReveal }
}

// ---------- партия ----------
// Набор null неизвестен этой программе. hash: {w,b} — хеши наборов, которые соперник ещё не видел.
export function newGame({ sets, hash = {}, unlock = false, fen = START_FEN, lost: gone = [] }) {
  const s = fromFen(fen), at = Array(64).fill(0), pc = {}
  let id = 0
  s.board.forEach((ch, i) => {
    if (!ch) return
    const c = ch < 'a' ? 'w' : 'b', t = ch.toLowerCase()
    at[i] = ++id
    pc[id] = { c, t, o: t, home: i, moved: t === 'p' && rankOf(i) !== (c === 'w' ? 1 : 6), last: null, fate: null }
  })
  for (const { c, t, home } of gone) pc[++id] = { c, t, o: t, home: typeof home === 'string' ? parseSq(home) : home, moved: true, last: null, fate: 'captured' }
  const rook = Object.fromEntries(Object.entries(ROOKS).map(([x, i]) => [x, s.board[i] === (x < 'a' ? 'R' : 'r') ? at[i] : 0]))
  const pusher = s.ep === null ? 0 : at[s.ep + (s.turn === 'w' ? -8 : 8)]
  const pos = fixRights({
    at, pc, turn: s.turn, rights: [...'KQkq'].filter(x => rook[x] && s.castling.includes(x)).join(''), rook,
    ep: pusher ? { sq: s.ep, id: pusher } : null, half: s.half, fx: [], cap: null
  })
  const S = {
    pos,
    led: opened({ played: { w: 0, b: 0 }, ready: { w: [FIRST, FIRST, FIRST], b: [FIRST, FIRST, FIRST] }, lock: { w: 0, b: 0 }, spent: { w: false, b: false }, open: { w: false, b: false }, burned: [] }, pos),
    line: [], sets: { w: sets.w ?? null, b: sets.b ?? null }, hash: { w: hash?.w ?? null, b: hash?.b ?? null }, shown: { w: false, b: false }, needReveal: [],
    unlock: !!unlock, side: null, gift: null, fork: null, key: '', result: null
  }
  return { ...S, key: keyOf(S) }
}
// Раз открывшись, звезда остаётся открытой: возврат фигур и откат её не закрывают.
const opened = (led, pos) => ({ ...led, open: { w: led.open.w || lossOf(pos, 'w') >= STAR_LOSS, b: led.open.b || lossOf(pos, 'b') >= STAR_LOSS } })

export const toAct = S => (S.fork && !S.fork.reply ? other(S.pos.turn) : S.pos.turn)

function giftable(S) {
  const g = S.gift, c = g?.by
  if (!g || S.pos.turn !== c) return []
  return own(g.pos, c, 'nb').flatMap(({ s, id }) => {
    const p = S.pos.pc[id], t = g.pos.pc[id].t
    if (p.fate !== 'captured' || p.t !== t || !free(S.pos, s)) return []
    const r = probe(S.pos, c, [[s, make(c, t)]])
    return r.safe && !r.check ? [{ id, sq: s }] : []
  })
}
export const giftOptions = S => (S.result || S.fork ? [] : giftable(S))

// Была ли фигура пешкой в начале очереди, когда ставили мину: на готового ферзя её поставить нельзя.
function planted(line, f, id) {
  const later = line.findIndex(x => x.pos.fx.some(g => g.eid === f.eid)), pos = (later < 0 ? line.at(-1) : line[later - 1])?.pos
  return !!pos && pos.pc[id].t === 'p' && !pos.pc[id].fate && pos.pc[id].c === f.owner
}
// Скрытая мина: попадание решает сам движок или, если клетка неизвестна, сообщение владельца.
function mineHit(pos, cap, act, line) {
  const p = pos.pc[cap], f = p?.o === 'p' && pos.fx.find(f => f.kind === 'mine' && f.owner === p.c)
  if (!f) return act.x ? null : {}
  if (f.pid !== null) {
    const x = +(f.pid === cap)
    if (act.x !== undefined && act.x !== x) return null
    return { x, ...(x && f.s && { v: { id: cap, s: f.s } }), f }
  }
  if (act.x === undefined) return { need: true }
  if (act.x === 0) return { x: 0, f }
  const v = act.v
  return act.x === 1 && v && v.id === cap && typeof v.s === 'string' && f.h && planted(line, f, cap) && sha256(v.s + ':' + v.id) === f.h ? { x: 1, v: { id: v.id, s: v.s }, f } : null
}

// Одна очередь без оценки конца партии. raw описывает итог шагов.
function turn(S, raw, act = {}) {
  const c = S.pos.turn, n = S.led.played[c] + 1, base = raw.base ?? S.pos, events = [], hit = raw.m?.cap ? raw.m : raw.hit
  const power = raw.power ?? -1, info = hit ? mineHit(raw.pos, hit.cap, act, raw.line ?? S.line) : act.x ? null : {}
  if (!info || info.need) return info
  let { pos } = raw, burned = S.led.burned, boom = false
  if (raw.m?.exit !== undefined) {
    burned = [...burned, pos.fx.find(f => f.kind === 'gates' && f.owner === c).eid]
    events.push('Пройдены ворота')
  }
  if (info.x) {
    burned = [...burned, info.f.eid]
    if (pos.pc[hit.id].t !== 'k') {
      const q = edit(pos)
      take(q, hit.id)
      // Взрыв раньше превращения, поэтому погибла ещё пешка.
      if (raw.m?.promo) q.pc[hit.id].t = 'p'
      if (!inCheck(q, c)) { pos = fixRights(q); boom = true }
    }
    events.push(boom ? 'Мина взорвалась' : 'Мина погасла')
  }
  let led = { ...passed(S.led, c), burned }
  if (power >= 0) {
    if (!S.shown[c]) events.unshift(unveiled(S.sets[c]))
    const cd = SETS[S.sets[c]].powers[power].cd
    if (cd) led.ready = { ...led.ready, [c]: led.ready[c].map((x, i) => (i === power ? n + cd : x)) }
    else led.spent = { ...led.spent, [c]: true }
    led.lock = { ...led.lock, [c]: n + 1 }
  }
  const { m } = raw
  const plainCap = raw.plain && m.cap && !m.ep && !m.promo && !boom ? { id: m.cap, sq: m.to, by: m.id } : null
  const end = endTurn(base, pos, c, led, { m, cap: plainCap, mid: raw.mid })
  if (end.fx.some(f => f.kind === 'freeze' && f.of === c)) events.push('Прогноз сбылся: фигура пропустит ход')
  led = opened(led, end)
  const line = [...(raw.line ?? S.line), { c, pos: base, star: !!(raw.star || power === 2 || S.side), mv: raw.mv ?? null, key: raw.key ?? S.key }]
  return {
    S: { ...S, pos: end, led, line, gift: null, fork: null, shown: power < 0 ? S.shown : { ...S.shown, [c]: true } },
    info, events, boom, span: raw.span ?? [m?.from ?? null, m ? dest(m) : null],
    captured: Object.entries(end.pc).some(([id, p]) => p.fate === 'captured' && !base.pc[id].fate)
  }
}

// Ход на второй доске и её закрытие. Возвращает null, если хода нет в правилах.
function sideStep(S, str) {
  const { side } = S, c = side.pos.turn, m = find(side.pos, c, str)
  if (!m) return null
  const pos = endTurn(side.pos, doMove(side.pos, m), c, S.led, { m }), left = side.left - 1, text = san(side.pos, m)
  const next = { side: { ...side, pos, left }, gift: null }
  if (!some(pos, other(c))) next.side = null
  else if (!left) { next.side = null; if (!inCheck(pos, side.by)) next.gift = { by: side.by, pos } }
  return { ...next, text }
}

const titleOf = (S, i) => SETS[S.sets[S.pos.turn]].powers[i].name

function rawOf(S, act) {
  if (act.m !== undefined) {
    const m = find(S.pos, S.pos.turn, act.m)
    return m && { act: { m: act.m }, pos: doMove(S.pos, m), m, mv: m.str, plain: true, note: san(S.pos, m) }
  }
  if (act.t !== undefined) {
    const g = giftOptions(S).find(x => x.id === act.t)
    if (!g) return null
    const pos = relocate(S.pos, [g.id, g.sq])
    pos.half = -1
    return { act: { t: act.t }, pos, span: [g.sq, g.sq], star: true, note: `Перенос: ${spot(pos, g.sq)}` }
  }
  if (!sound(act.p, act.k) || !act.k.length || ['h', 's'].some(f => act[f] !== undefined && typeof act[f] !== 'string')) return null
  const raw = step(S, act.p, act.k)?.raw
  if (!raw) return null
  const mine = act.p === 0 && S.sets[S.pos.turn] === 'charge', veiled = act.k[0] === null
  if (veiled && typeof act.h !== 'string') return null
  // После двоеточия стоят цели, поэтому запись мины другая: иначе клетку хода приняли бы за место мины.
  const note = mine ? `Мина поставлена · ${raw.note}` : `${titleOf(S, act.p)}: ${raw.note ?? ''}`
  const out = { ...raw, power: act.p, act: { p: act.p, k: [...act.k] }, note }
  if (mine && act.h) {
    const seal = { h: act.h, ...(!veiled && act.s && { s: act.s }) }
    if (seal.s && sha256(seal.s + ':' + S.pos.at[act.k[0]]) !== seal.h) return null
    const eid = `${S.pos.turn}${S.led.played[S.pos.turn] + 1}mine`
    out.pos = { ...raw.pos, fx: raw.pos.fx.map(f => (f.eid === eid ? { ...f, ...seal } : f)) }
    Object.assign(out.act, seal)
  }
  return out
}

function applyFork(S, act) {
  const c = toAct(S), { fork } = S, rec = { act, c, cells: [], from: null, to: null, captured: false, check: false, events: [] }
  if (!fork.reply) {
    if (!fork.replies.includes(act.r)) return null
    return { S: { ...S, fork: { ...fork, reply: act.r } }, rec: { ...rec, act: { r: act.r } } }
  }
  if (act.c !== 0 && act.c !== 1) return null
  const m = find(S.pos, c, fork.moves[act.c])
  const one = turn(S, { pos: doMove(S.pos, m), m, mv: m.str, power: 2 }), foe = other(c)
  // Ключ промежуточной позиции нужен записи, хотя ничьи по ней не считаем.
  const mid = { ...one.S, key: keyOf(one.S) }, r = find(mid.pos, foe, fork.reply)
  const two = turn(mid, { pos: doMove(mid.pos, r), m: r, mv: r.str, star: true })
  const out = sealed({ ...two.S, result: verdict(two.S) })
  return {
    S: out,
    rec: { ...rec, act: { c: act.c }, from: two.span[0], to: two.span[1], captured: one.captured || two.captured, check: inCheck(out.pos, c), events: [...one.events, ...two.events],
      cells: [{ c, text: `Развилка: ${san(S.pos, m)}` }, { c: foe, text: san(mid.pos, r) + suffix(out) }] }
  }
}
const suffix = S => (!inCheck(S.pos, S.pos.turn) ? '' : S.result?.kind === 'checkmate' ? '#' : '+')

// ---------- раскрытие набора ----------
const unveiled = set => `Раскрыт набор: ${SETS[set].name}`
// S с раскрытым набором стороны c или null, если набор не сходится с хешем или с уже известным.
function unveil(S, c, reveal) {
  if (!reveal || typeof reveal !== 'object' || !isSet(reveal.set)) return null
  const { set, s } = reveal
  if (S.sets[c] ? S.sets[c] !== set : !S.hash[c]) return null
  if (S.hash[c] && (typeof s !== 'string' || sha256(s + ':' + set) !== S.hash[c])) return null
  return { ...S, sets: { ...S.sets, [c]: set }, shown: { ...S.shown, [c]: true } }
}
const proof = ({ set, s }) => ({ set, ...(typeof s === 'string' && { s }) })

// Раскрытие без хода и признание мата. Очередь не тратится, часов и сроков не касается.
function applyReveal(S, act) {
  const { reveal, mated } = act
  if (mated !== undefined && mated !== true) return null
  const turnSide = toAct(S), sides = mated ? [S.pos.turn] : [turnSide, other(turnSide)].filter(c => !S.shown[c])
  const c = sides.find(c => unveil(S, c, reveal))
  if (!c) return null
  const known = unveil(S, c, reveal), act2 = { ...(mated && { mated }), reveal: proof(reveal) }
  const rec = { act: act2, c, cells: [], from: null, to: null, captured: false, check: false, events: S.shown[c] ? [] : [unveiled(reveal.set)] }
  const over = S.result && ['checkmate', 'stalemate'].includes(S.result.kind)
  // Своя программа уже объявила мат сама, ей остаётся только открыть набор.
  if (S.result) return mated && !over ? null : { S: known, rec }
  if (S.fork) return mated ? null : { S: known, rec }
  const result = verdict(known), end = result && ['checkmate', 'stalemate'].includes(result.kind)
  if (mated && !end) return null
  return { S: sealed({ ...known, result, ...(end && { side: null, gift: null }) }), rec: { ...rec, check: !!end && inCheck(S.pos, c) } }
}

const FORMS = ['m', 'p', 't', 'r', 'c', 'mated']
export function apply(S, act) {
  if (!act || typeof act !== 'object') return null
  const forms = FORMS.filter(f => act[f] !== undefined)
  if (forms[0] === 'mated' ? forms.length === 1 : !forms.length && act.reveal !== undefined) return applyReveal(S, act)
  // Пока наборы не раскрыты для ничьей по материалу, ходить нельзя: иначе программы увидели бы разный конец.
  if (forms.length !== 1 || S.result || S.needReveal.length) return null
  const c = S.pos.turn
  let reveal = null
  if (act.p !== undefined) {
    if (act.reveal !== undefined) {
      const known = unveil(S, c, act.reveal)
      if (!known || S.fork) return null
      if (!S.shown[c]) reveal = proof(act.reveal)
      // Без нужды S не подменяем: на нём держится кэш шагов.
      if (!S.sets[c]) S = { ...known, shown: S.shown }
    }
    if (!S.sets[c]) return null
  } else if (act.reveal !== undefined) return null
  if (S.fork) return applyFork(S, act)
  if (act.r !== undefined || act.c !== undefined || (act.x !== undefined && act.x !== 0 && act.x !== 1)) return null
  if (act.b !== undefined && !S.side) return null
  const raw = rawOf(S, act)
  if (!raw) return null
  if (reveal) raw.act.reveal = reveal
  if (raw.fork) {
    const node = step(S, 2, act.k).view
    return {
      S: { ...S, shown: { ...S.shown, [c]: true }, fork: { by: c, moves: [...act.k], replies: node.replies, reply: null } },
      rec: { act: raw.act, c, cells: [], from: null, to: null, captured: false, check: false, events: [...(S.shown[c] ? [] : [unveiled(S.sets[c])]), 'Соперник выбирает общий ответ'] }
    }
  }
  const side = act.b === undefined ? null : sideStep(S, act.b)
  if (act.b !== undefined && !side) return null
  const done = turn(S, raw, act)
  if (!done || done.need) return done && { need: true }
  let out = done.S, text = raw.note
  const { info, events } = done, full = { ...raw.act }
  if (info.x !== undefined) { full.x = info.x; if (info.v) full.v = info.v }
  if (done.boom) text += ' ✸'
  if (raw.side) {
    const open = some(raw.side, other(c))
    out = { ...out, side: open ? { by: c, pos: raw.side, left: 3 } : null }
    events.push(open ? 'Открыта вторая доска' : 'Вторая доска сразу закрыта')
  }
  // Конец партии на A важнее второй доски: ответ на ней тогда уже не нужен.
  const result = verdict(out)
  // Ответ оставляем в записи: программа, не знающая набора соперника, могла ещё не видеть мата.
  if (side) full.b = act.b
  if (result) out = { ...out, side: null, result }
  else if (S.side) {
    if (!side) return null
    out = { ...out, side: side.side, gift: side.gift }
    if (!side.side) {
      events.push('Вторая доска закрыта')
      // Без второй доски надежда вернуть фигуры могла пропасть.
      out = { ...out, result: verdict(out) }
    }
  }
  out = sealed(out)
  const end = suffix(out)
  text += end + (side && !result ? ` · вторая доска: ${side.text}` : '')
  return { S: out, rec: { act: full, c, cells: [{ c, text }], from: done.span[0], to: done.span[1], captured: done.captured, check: !!end, events } }
}

export function textOf(S, act) {
  if (act?.r !== undefined && S.fork) { const m = find(closedFork(S), toAct(S), act.r); return 'Ответ: ' + (m ? san(closedFork(S), m) : act.r) }
  if (act?.reveal && act.p === undefined) return isSet(act.reveal.set) ? unveiled(act.reveal.set) : 'Раскрытие набора'
  const set = S.sets[S.pos.turn] ?? (isSet(act?.reveal?.set) ? act.reveal.set : null)
  if (act?.p === 2 && set === 'foresight' && Array.isArray(act.k)) {
    return 'Развилка: ' + act.k.slice(0, 2).map(str => { const m = find(S.pos, S.pos.turn, str); return m ? san(S.pos, m) : str }).join(' или ')
  }
  const out = apply(S, act)
  if (out?.rec) return out.rec.cells.map(x => x.text).join(' ')
  if (act?.p !== undefined) return set && [0, 1, 2].includes(act.p) ? SETS[set].powers[act.p].name : 'Умение'
  return typeof act?.m === 'string' ? act.m : ''
}
const closedFork = S => { const m = find(S.pos, S.pos.turn, S.fork.moves[0]); return closed(S, S.pos, doMove(S.pos, m), m) }

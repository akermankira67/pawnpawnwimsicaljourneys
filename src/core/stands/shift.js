// Набор shift · The Hand: стирание врагов и пространства (каталог, раздел 4).
import { exposed, edit, qKill, qMove, fixRights, own, source, stuck, wall, isFoe, offset, DIRS, edge, name, spot, other, inCheck, entry, allowedStep, free, DONE } from '../kit.js'

// Первая фигура на луче от s в направлении d: { s, n } | null (край доски или стена раньше фигуры).
const first = (pos, s, [x, y]) => {
  for (let t = offset(s, x, y), n = 1; t >= 0; t = offset(t, x, y), n++) {
    if (wall(pos, t)) return null
    if (pos.at[t]) return { s: t, n }
  }
  return null
}
// Направление от a к соседней клетке b.
const dirOf = (a, b) => DIRS.find(([x, y]) => offset(a, x, y) === b)
// Можно ли сторона c переставить фигуру с from на свободную to: король не перемещается, пешка не встаёт на крайний ряд,
// своя обездвиженная фигура своими умениями не перемещается, свои запреты эффектов действуют.
const movable = (pos, c, from, to) => {
  const id = pos.at[from], p = pos.pc[id]
  if (!free(pos, to) || p.t === 'k' || (p.t === 'p' && edge(to))) return false
  return p.c !== c || (!stuck(pos, id) && allowedStep(pos, c, id, from, to))
}

// «Взмах» фигурой с s по соседнему врагу e: позиция после стирания и возможная стяжка первой фигуры дальше по лучу.
function swipe(pos, c, s, e) {
  const q = edit(pos)
  qKill(q, pos.at[e], 'power', pos.at[s])
  fixRights(q)
  const hit = first(q, e, dirOf(s, e)), pulls = []
  if (hit && movable(q, c, hit.s, e)) {
    const r = edit(q)
    qMove(r, r.at[hit.s], e)
    pulls.push({ s: hit.s, pos: fixRights(r), note: `${spot(q, hit.s)}→${name(e)}` })
  }
  return { pos: q, pulls, note: `${spot(pos, s)}×${spot(pos, e)}` }
}
const adjFoes = (pos, c, s) => DIRS.map(([x, y]) => offset(s, x, y)).filter(e => e >= 0 && isFoe(pos, c, e))
const sources = pos => own(pos, pos.turn).filter(x => source(pos, x.id))

// 1. Взмах: [своя фигура, соседний враг, клетка стягиваемой фигуры?]. Короткий вариант без стяжки — «Завершить».
const sweep = {
  say: ['Выберите свою фигуру', 'Выберите соседнего врага', 'Стяните фигуру с луча или завершите'],
  list: S => {
    const { pos } = S, c = pos.turn
    return sources(pos).flatMap(({ s }) => adjFoes(pos, c, s).flatMap(e => {
      const w = swipe(pos, c, s, e)
      return [entry(S, [s, e], w.pos, { note: w.note }), ...w.pulls.map(p => entry(S, [s, e, p.s], p.pos, { note: `${w.note}, ${p.note}`, span: [s, e] }))]
    }))
  }
}

// 2. Стяжка: [своя фигура, первая фигура на луче за пустым промежутком]. Фигура встаёт вплотную, затем обычный ход.
const draw = {
  say: ['Выберите свою фигуру', 'Выберите фигуру на луче', 'Сделайте обычный ход'],
  list: S => {
    const { pos } = S, c = pos.turn
    return sources(pos).flatMap(({ s }) => DIRS.flatMap(d => {
      const hit = first(pos, s, d), to = offset(s, ...d)
      if (!hit || hit.n < 2 || !movable(pos, c, hit.s, to)) return []
      const q = edit(pos)
      qMove(q, q.at[hit.s], to)
      return [entry(S, [s, hit.s], fixRights(q), { then: true, note: `${spot(pos, s)}: ${spot(pos, hit.s)}→${name(to)}`, span: [hit.s, to] })]
    }))
  }
}

// 3. Двойное стирание: до двух «Взмахов» одной фигурой. Взмах (стирание + стяжка) — один шаг: после него свой король
// цел, а шах сопернику обрывает серию. Выборы: [фигура, враг, стяжка?, враг?, стяжка?].
// Состояние: { pos, s, n — сделано стираний, phase: 'start' | 'erased' (можно стянуть) | 'pulled', pulls, note }.
function kids(st, c) {
  const out = [], { pos, s, n, phase } = st
  if (phase === 'erased') for (const p of st.pulls) out.push({ x: p.s, st: { pos: p.pos, s, n, phase: 'pulled', pulls: [], note: `${st.note}, ${p.note}`, last: p.s } })
  const calm = phase === 'start' || (!inCheck(pos, c) && !inCheck(pos, other(c)))
  if (n < 2 && calm) {
    for (const e of adjFoes(pos, c, s)) {
      const w = swipe(pos, c, s, e)
      out.push({ x: e, st: { pos: w.pos, s, n: n + 1, phase: 'erased', pulls: w.pulls, note: st.note ? `${st.note}; ${w.note}` : w.note, last: e } })
    }
  }
  return out
}
const canEnd = (st, c) => st.phase !== 'start' && !exposed(st.pos, c)
const ok = (st, c) => canEnd(st, c) || kids(st, c).some(k => ok(k.st, c))
const double = {
  node(S, k) {
    const { pos } = S, c = pos.turn
    if (!k.length) {
      const sq = sources(pos).filter(({ s }) => ok({ pos, s, n: 0, phase: 'start' }, c)).map(x => x.s)
      return sq.length ? { view: { say: 'Выберите свою фигуру', pos, sq } } : null
    }
    let st = { pos, s: k[0], n: 0, phase: 'start', note: '' }
    for (const x of k.slice(1)) {
      st = kids(st, c).find(o => o.x === x)?.st
      if (!st) return null
    }
    const sq = kids(st, c).filter(o => ok(o.st, c)).map(o => o.x)
    const say = st.phase === 'start' ? 'Выберите соседнего врага' : st.phase === 'erased' ? 'Стяните фигуру, сотрите ещё врага или завершите' : 'Сотрите ещё врага или завершите'
    if (!canEnd(st, c)) return sq.length ? { view: { say, pos: st.pos, sq } } : null
    const raw = { pos: st.pos, m: null, span: [k[0], st.last], note: st.note }
    return sq.length ? { view: { say, pos: st.pos, sq, end: true }, raw } : { view: { say: DONE, pos: st.pos, done: true }, raw }
  }
}

export default { powers: [sweep, draw, double] }

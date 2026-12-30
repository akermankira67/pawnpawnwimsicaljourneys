// Набор magnet · I Am a Rock: притяжение врагов (каталог, раздел 27).
import { exposed, edit, qKill, qMove, fixRights, own, source, wall, isFoe, offset, DIRS, edge, name, spot, inCheck, entry, free, DONE } from '../kit.js'

// Первая фигура на луче от s в направлении d: { s, n, d } | null (край доски или стена раньше фигуры).
const first = (pos, s, d) => {
  for (let t = offset(s, ...d), n = 1; t >= 0; t = offset(t, ...d), n++) {
    if (wall(pos, t)) return null
    if (pos.at[t]) return { s: t, n, d }
  }
  return null
}
// Видимые враги вокруг s: первые фигуры на каждом из восьми лучей, если это враги (король и союзник закрывают луч).
const seen = (pos, c, s) => DIRS.map(d => first(pos, s, d)).filter(h => h && isFoe(pos, c, h.s))
// Куда встанет притянутый враг: вплотную к s по своему лучу. Пешка на крайний ряд не встаёт — остаётся (null).
const goal = (pos, s, h) => {
  const to = offset(s, ...h.d)
  return h.n === 1 ? h.s : pos.pc[pos.at[h.s]].t === 'p' && edge(to) ? null : free(pos, to) ? to : null
}

// 1. Магнит: [своя фигура, первый враг на свободном луче]. Вплотную стоящий враг раздавлен, иначе подтянут. Затем обычный ход.
const pull = {
  say: ['Выберите свою фигуру', 'Выберите врага на луче', 'Сделайте обычный ход'],
  list: S => {
    const { pos } = S, c = pos.turn
    return own(pos, c).filter(x => source(pos, x.id)).flatMap(({ s, id }) => seen(pos, c, s).flatMap(h => {
      const q = edit(pos)
      if (h.n === 1) qKill(q, q.at[h.s], 'power', id)
      else {
        const to = goal(pos, s, h)
        // Добровольно ставить пешку на крайний ряд нельзя: такой выбор не предлагается.
        if (to === null) return []
        qMove(q, q.at[h.s], to)
      }
      const note = h.n === 1 ? `${spot(pos, s)}: ${spot(pos, h.s)} раздавлен` : `${spot(pos, s)}: ${spot(pos, h.s)}→${name(offset(s, ...h.d))}`
      return [entry(S, [s, h.s], fixRights(q), { then: true, note })]
    }))
  }
}

// 2. Орбита: [враг-центр, видимый враг, видимый враг на другом луче]. Хотя бы один дальше соседней клетки.
// Оба подтягиваются вплотную к центру (соседний остаётся). «Столкновение уничтожает центральную фигуру» толкуем так:
// подтянутые враги сталкиваются с центром, и центр после притяжения уничтожается (раздавлен способностью).
const orbit = {
  say: ['Выберите врага центром', 'Выберите первого видимого врага', 'Выберите второго видимого врага'],
  list: S => {
    const { pos } = S, c = pos.turn
    return own(pos, c === 'w' ? 'b' : 'w').flatMap(({ s: z, id: zid }) => {
      // Пешку, которая встала бы на крайний ряд, выбирать нельзя (добровольный перенос).
      const near = seen(pos, c, z).map(h => ({ ...h, to: goal(pos, z, h) })).filter(h => h.to !== null)
      return near.flatMap(a => near.flatMap(b => {
        if (a === b || (a.n === 1 && b.n === 1)) return []
        const q = edit(pos)
        for (const h of [a, b]) if (h.n > 1) qMove(q, q.at[h.s], h.to)
        qKill(q, zid, 'power', null)
        return [entry(S, [z, a.s, b.s], fixRights(q), { note: `${spot(pos, z)} раздавлен; ${[a, b].map(h => `${spot(pos, h.s)}→${name(h.to)}`).join(', ')}`, span: [a.s, z] })]
      }))
    })
  }
}

// 3. Коллапс: [враг-центр, до трёх притянутых врагов на уничтожение]. Первые видимые враги всех восьми лучей
// (соседние тоже) встают вплотную к центру, центр и выбранные уничтожаются. Пешка, которая попала бы на крайний ряд,
// остаётся на месте и тоже считается притянутой.
function gather(pos, c, z) {
  const q = edit(pos), hits = seen(pos, c, z), cells = []
  for (const h of hits) {
    const to = goal(pos, z, h)
    if (to !== null && to !== h.s) qMove(q, q.at[h.s], to)
    cells.push(to ?? h.s)
  }
  return { q: fixRights(q), cells }
}
const subsets = (list, n) => n === 0 || !list.length ? [[]] : [...subsets(list.slice(1), n), ...subsets(list.slice(1), n - 1).map(x => [list[0], ...x])]
function collapse(S, z) {
  const { pos } = S, c = pos.turn, { q, cells } = gather(pos, c, z)
  const finish = pick => {
    const r = edit(q)
    qKill(r, r.at[z], 'power', null)
    for (const s of pick) qKill(r, r.at[s], 'power', null)
    return fixRights(r)
  }
  const ok = subsets(cells, 3).filter(pick => !exposed(finish(pick), c))
  return { q, cells, ok, finish }
}
const crush = {
  node(S, k, X) {
    const { pos } = S, c = pos.turn
    const at = z => X.memo(S, 'magnet.collapse' + z, () => collapse(S, z))
    const centers = own(pos, c === 'w' ? 'b' : 'w').map(x => x.s)
    if (!k.length) {
      const sq = centers.filter(z => at(z).ok.length)
      return sq.length ? { view: { say: 'Выберите врага центром', pos, sq } } : null
    }
    const [z, ...pick] = k
    if (!centers.includes(z)) return null
    const C = at(z)
    if (new Set(pick).size !== pick.length || pick.some(s => !C.cells.includes(s))) return null
    const sq = pick.length >= 3 ? [] : C.cells.filter(s => !pick.includes(s) && C.ok.some(o => o.includes(s) && pick.every(x => o.includes(x))))
    const done = C.ok.some(o => o.length === pick.length && pick.every(x => o.includes(x)))
    const say = 'Выберите притянутого врага на уничтожение или завершите'
    if (!done) return sq.length ? { view: { say, pos: C.q, sq } } : null
    const fin = C.finish(pick)
    const raw = { pos: fin, m: null, span: [z, pick.at(-1) ?? z], note: [spot(pos, z), ...pick.map(s => spot(C.q, s))].join(', ') + ' уничтожены' }
    return sq.length ? { view: { say, pos: C.q, sq, end: true }, raw } : { view: { say: DONE, pos: fin, done: true }, raw }
  }
}

export default { powers: [pull, orbit, crush] }

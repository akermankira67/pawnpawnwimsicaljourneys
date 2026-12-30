// Набор gravity · Echoes ACT 3: придавливание и раздавливание (каталог, раздел 7).
import { exposed, edit, qKill, fixRights, own, foes, source, isFoe, isOwn, adjacent, box, fileOf, rankOf, CELLS, name, spot, other, inCheck, entry, addFx, DONE } from '../kit.js'

// Обездвижить врагов ids на len ходов соперника (метка freeze на ID — следует за фигурой).
const hold = (S, pos, ids, len) => ids.reduce((q, pid) => addFx(S, q, 'freeze', other(S.pos.turn), len, { pid }), pos)
const kill = (pos, cells) => {
  const q = edit(pos)
  for (const s of cells) qKill(q, q.at[s], 'power', null)
  return fixRights(q)
}

// 1. Груз: [враг] — придавить на один ход соперника; если рядом с ним хотя бы две свои фигуры, выбор
// [враг, 'h'] — придавить или [враг, 'x'] — раздавить. Затем обычный ход. Под шахом недоступно.
const weight = {
  say: ['Выберите врага', 'Придавить или раздавить?', 'Сделайте обычный ход'],
  calm: true,
  labels: { h: 'Придавить', x: 'Раздавить' },
  list: S => {
    const { pos } = S, c = pos.turn
    return foes(pos, c).flatMap(({ s, id }) => {
      const pressed = hold(S, pos, [id], 1), note = `${spot(pos, s)} придавлен`
      if (adjacent(s).filter(t => isOwn(pos, c, t)).length < 2) return [entry(S, [s], pressed, { then: true, note })]
      return [entry(S, [s, 'h'], pressed, { then: true, note }), entry(S, [s, 'x'], kill(pos, [s]), { then: true, note: `${spot(pos, s)} раздавлен` })]
    })
  }
}

// 2. Якорь: [враг рядом со своей фигурой-источником]. Раздавить его и обездвижить соседних с ним врагов на один ход соперника.
const anchor = {
  say: ['Выберите врага рядом со своей фигурой'],
  list: S => {
    const { pos } = S, c = pos.turn
    return foes(pos, c).flatMap(({ s }) => {
      if (!adjacent(s).some(t => isOwn(pos, c, t) && source(pos, pos.at[t]))) return []
      const around = adjacent(s).filter(t => isFoe(pos, c, t))
      const q = hold(S, kill(pos, [s]), around.map(t => pos.at[t]), 1)
      return [entry(S, [s], q, { note: `${spot(pos, s)} раздавлен` + (around.length ? `; обездвижены ${around.map(t => spot(pos, t)).join(', ')}` : '') })]
    })
  }
}

// 3. Поле тяжести: [нижний левый угол квадрата 3×3, до двух врагов в нём]. В квадрате есть своя фигура и хотя бы один враг.
// Выбранные раздавлены, остальные враги квадрата обездвижены на два хода соперника (метка по ID: даже вне квадрата).
const subsets = (list, n) => n === 0 || !list.length ? [[]] : [...subsets(list.slice(1), n), ...subsets(list.slice(1), n - 1).map(x => [list[0], ...x])]
function field(S, z) {
  const { pos } = S, c = pos.turn, cells = box(z, 3), inner = cells.filter(t => isFoe(pos, c, t))
  if (!inner.length || !cells.some(t => isOwn(pos, c, t))) return null
  const finish = pick => hold(S, kill(pos, pick), inner.filter(t => !pick.includes(t)).map(t => pos.at[t]), 2)
  const ok = subsets(inner, 2).filter(pick => !exposed(finish(pick), c))
  return ok.length ? { inner, ok, finish } : null
}
const grave = {
  node(S, k, X) {
    const { pos } = S, at = z => X.memo(S, 'gravity.field' + z, () => field(S, z))
    const corners = CELLS.filter(z => fileOf(z) < 6 && rankOf(z) < 6)
    if (!k.length) {
      const sq = corners.filter(z => at(z))
      return sq.length ? { view: { say: 'Выберите нижний левый угол квадрата 3×3', pos, sq } } : null
    }
    const [z, ...pick] = k, F = corners.includes(z) && at(z)
    if (!F || pick.length > 2 || new Set(pick).size !== pick.length || pick.some(s => !F.inner.includes(s))) return null
    const sq = pick.length >= 2 ? [] : F.inner.filter(s => !pick.includes(s) && F.ok.some(o => o.includes(s) && pick.every(x => o.includes(x))))
    const done = F.ok.some(o => o.length === pick.length && pick.every(x => o.includes(x)))
    const say = 'Выберите врага, чтобы раздавить, или завершите'
    if (!done) return sq.length ? { view: { say, pos, sq } } : null
    const fin = F.finish(pick), rest = F.inner.filter(s => !pick.includes(s))
    const note = [`поле ${name(z)}`, ...pick.map(s => `${spot(pos, s)} раздавлен`), ...(rest.length ? [`обездвижены ${rest.map(s => spot(pos, s)).join(', ')}`] : [])].join('; ')
    const raw = { pos: fin, m: null, span: [z, pick.at(-1) ?? z], note }
    return sq.length ? { view: { say, pos, sq, end: true }, raw } : { view: { say: DONE, pos: fin, done: true }, raw }
  }
}

export default { powers: [weight, anchor, grave] }

// Набор flame · Magician’s Red: Искра, Огненный крест, Огненная линия.
import { CELLS, OPEN, edit, entry, qKill, fixRights, addFx, own, free, wall, isFoe, pieceAt, offset, source, other, name, spot, uniq } from '../kit.js'

const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]]
const ROOK = [[1, 0], [-1, 0], [0, 1], [0, -1]]
// Клетки луча от s до первой фигуры или стены включительно (стена в список не входит), не дальше n.
function reach(pos, s, [x, y], n) {
  const out = []
  for (let t = offset(s, x, y), d = 1; t >= 0 && d <= n && !wall(pos, t); t = offset(t, x, y), d++) {
    out.push(t)
    if (pos.at[t]) break
  }
  return out
}

// Искра: первая вражеская фигура на свободной диагонали от своего слона или ферзя, до трёх клеток. Затем обычный ход.
const spark = {
  say: ['Выберите врага', OPEN],
  list(S) {
    const { pos } = S, c = pos.turn
    const targets = uniq(own(pos, c, 'bq').filter(x => source(pos, x.id)).flatMap(({ s }) =>
      DIAG.map(d => reach(pos, s, d, 3).at(-1)).filter(t => t !== undefined && isFoe(pos, c, t))))
    return targets.map(t => {
      const q = edit(pos)
      qKill(q, pos.at[t], 'power', null)
      return entry(S, [t], fixRights(q), { then: true, note: `${spot(pos, t)} сгорает` })
    })
  }
}

// Огненный крест: пустой центр, огонь по четырём линиям ладьи до двух клеток. Пустой залп (никто не сгорел) не предлагаем:
// это был бы пропуск хода.
const cross = {
  say: ['Выберите пустой центр'],
  list(S) {
    const { pos } = S, c = pos.turn
    return CELLS.filter(s => free(pos, s)).flatMap(s => {
      const hit = ROOK.map(d => reach(pos, s, d, 2).at(-1)).filter(t => t !== undefined && isFoe(pos, c, t))
      if (!hit.length) return []
      const q = edit(pos)
      for (const t of hit) qKill(q, pos.at[t], 'power', null)
      return [entry(S, [s], fixRights(q), { span: [s, s], note: `${name(s)}: ${hit.map(t => spot(pos, t)).join(', ')} сгорают` })]
    })
  }
}

// Огненная линия: полоса из четырёх клеток без своих фигур и королей; враги на ней сгорают, на два хода соперника — стена.
// Выбор — два конца полосы в любом порядке.
const blaze = {
  say: ['Выберите первый конец полосы', 'Выберите второй конец полосы'],
  list(S) {
    const { pos } = S, c = pos.turn, out = []
    for (const s of CELLS) for (const [x, y] of [[1, 0], [0, 1]]) {
      const cells = [s]
      while (cells.length < 4) { const t = offset(cells.at(-1), x, y); if (t < 0) break; cells.push(t) }
      if (cells.length < 4 || cells.some(t => { const p = pieceAt(pos, t); return p && (p.c === c || p.t === 'k') })) continue
      const q = edit(pos), hit = cells.filter(t => pos.at[t])
      for (const t of hit) qKill(q, pos.at[t], 'power', null)
      const done = addFx(S, fixRights(q), 'wall', other(c), 2, { cells })
      const note = `${name(cells[0])}–${name(cells[3])}${hit.length ? ': ' + hit.map(t => spot(pos, t)).join(', ') + ' сгорают' : ''}`
      out.push(entry(S, [cells[0], cells[3]], done, { note }), entry(S, [cells[3], cells[0]], done, { note }))
    }
    return out
  }
}

export default { powers: [spark, cross, blaze] }

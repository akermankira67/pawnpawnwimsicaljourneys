// Набор bloom · Gold Experience: росток, прививка, цветение.
import { edit, qKill, qRevive, qCreate, fixRights, entry, own, lost, free, canStandType, adjacent, half, edge, spot, name, CELLS } from '../kit.js'
import { series, byType, tag, KIND } from './repair.js'

// 1. Росток: пешка на свободной клетке своей половины (не на крайней горизонтали). Если есть потерянная пешка —
// опция: вернуть её ('v') или создать новую ('c'). Затем обычный ход.
const sprout = {
  say: ['Выберите клетку на своей половине', 'Вернуть потерянную пешку или вырастить новую'],
  labels: { v: 'Вернуть потерянную', c: 'Новая пешка' },
  list(S) {
    const pos = S.pos, c = pos.turn, out = []
    const old = lost(pos, c).find(p => p.t === 'p')
    for (const s of CELLS) {
      if (!half(c, s) || edge(s) || !free(pos, s)) continue
      const q = edit(pos)
      qCreate(q, c, s)
      out.push(entry(S, old ? [s, 'c'] : [s], q, { then: true, span: [s, s], note: `новая пешка ${name(s)}` }))
      if (!old) continue
      const r = edit(pos)
      qRevive(r, old.id, s)
      out.push(entry(S, [s, 'v'], r, { then: true, span: [s, s], note: `пешка вернулась на ${name(s)}` }))
    }
    return out
  }
}

// 2. Прививка: своя пешка уходит в потери (жертва), на её клетке встаёт выбранная потеря — не пешка. Затем обычный ход.
const graft = {
  say: ['Выберите пешку', 'Выберите фигуру'],
  list(S) {
    const pos = S.pos, c = pos.turn, out = []
    const types = Object.entries(byType(pos, c, p => p.t !== 'p'))
    if (!types.length) return out
    for (const { s, id } of own(pos, c, 'p')) {
      for (const [t, lid] of types) {
        const q = edit(pos)
        qKill(q, id, 'sacrifice', null)
        qRevive(q, lid, s)
        out.push(entry(S, types.length > 1 ? [s, t] : [s], fixRights(q), { then: true, span: [s, s], note: `${spot(pos, s)}→${tag(t, s)}` }))
      }
    }
    return out
  }
}

// 3. Цветение: своя пешка; на свободных соседних полях до трёх своих потерь; вместо каждой недостающей потери — новая пешка.
// Выборы: пешка, затем по клетке и (если вариантов больше одного) что вырастить; «Завершить» после первой и второй.
const bloom = series({
  key: 'bloom.bloom',
  root: S => ({ q: S.pos, pawn: null, used: [], cells: [], made: 0, pend: null, notes: [], cap: Math.max(0, 3 - lost(S.pos, S.pos.turn).length) }),
  say: (S, st) => (st.pawn === null ? 'Выберите пешку' : st.pend !== null ? 'Что вырастить' : st.cells.length ? 'Следующая клетка или «Завершить»' : 'Выберите соседнее поле'),
  kids(S, st) {
    const pos = S.pos, c = pos.turn
    if (st.pawn === null) return own(pos, c, 'p').map(({ s }) => ({ x: s, st: { ...st, pawn: s } }))
    // Что можно вырастить на клетке s: потери по типам и новая пешка ('c').
    const opts = s => {
      const out = Object.entries(byType(pos, c, p => !st.used.includes(p.id) && canStandType(st.q, p.t, s))).map(([t, id]) => {
        const q = edit(st.q)
        qRevive(q, id, s)
        return { x: t, label: KIND[t], st: { ...st, q: fixRights(q), used: [...st.used, id], cells: [...st.cells, s], pend: null, notes: [...st.notes, tag(t, s)] } }
      })
      if (st.made < st.cap && !edge(s)) {
        const q = edit(st.q)
        qCreate(q, c, s)
        out.push({ x: 'c', label: 'Новая пешка', st: { ...st, q, made: st.made + 1, cells: [...st.cells, s], pend: null, notes: [...st.notes, 'новая ' + name(s)] } })
      }
      return out
    }
    if (st.pend !== null) return opts(st.pend)
    if (st.cells.length >= 3) return []
    return adjacent(st.pawn).filter(s => free(st.q, s)).flatMap(s => {
      const list = opts(s)
      return list.length === 1 ? [{ x: s, st: list[0].st }] : list.length ? [{ x: s, st: { ...st, pend: s } }] : []
    })
  },
  fin: (S, st) => (st.pend === null && st.cells.length ? { q: st.q, note: `${spot(S.pos, st.pawn)}: ${st.notes.join(', ')}`, span: [st.pawn, st.cells.at(-1)] } : null)
})

export default {
  powers: [sprout, graft, bloom],
  key: (S, c) => lost(S.pos, c).map(p => p.t).sort().join(''),
  // Росток растит пешки в любой момент партии.
  restore: () => true
}

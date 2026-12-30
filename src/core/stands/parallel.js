// Набор parallel · D4C: отголосок прошлых ходов, двойник из соседнего мира, боковая линия.
import { edit, qMove, qKill, qRevive, fixRights, entry, own, foes, lost, canStand, free, stuck, allowedStep, adjacent, spot, name, uniq, edge } from '../kit.js'
import { tag } from './repair.js'

// Начала двух предыдущих собственных ходов текущей линии.
const past = (S, c) => S.line.filter(e => e.c === c).slice(-2)
const seen = (S, c, id) => uniq(past(S, c).map(e => e.pos.at.indexOf(id)).filter(s => s >= 0))

// 1. Отголосок: живая или потерянная фигура на свободную клетку, где она стояла в начале одного из двух прошлых своих ходов.
// Выборы: живая — [её клетка, цель]; потерянная — [цель] (и тип, если на клетку годятся разные потери). Затем обычный ход.
const echo = {
  say: ['Выберите фигуру или клетку для потерянной', 'Выберите клетку'],
  list(S) {
    const pos = S.pos, c = pos.turn, out = []
    if (!past(S, c).length) return out
    for (const { s, id } of own(pos, c)) {
      if (stuck(pos, id)) continue
      for (const t of seen(S, c, id)) {
        if (t === s || !canStand(pos, id, t) || !allowedStep(pos, c, id, s, t, 0)) continue
        const q = edit(pos)
        qMove(q, id, t)
        out.push(entry(S, [s, t], fixRights(q), { then: true, note: `${spot(pos, s)}→${name(t)}` }))
      }
    }
    const cells = new Map()
    for (const p of lost(pos, c)) {
      for (const t of seen(S, c, p.id)) {
        if (!canStand(pos, p.id, t)) continue
        if (!cells.has(t)) cells.set(t, {})
        cells.get(t)[p.t] ??= p.id
      }
    }
    for (const [t, types] of cells) {
      const list = Object.entries(types)
      for (const [type, id] of list) {
        const q = edit(pos)
        qRevive(q, id, t)
        out.push(entry(S, list.length > 1 ? [t, type] : [t], fixRights(q), { then: true, span: [t, t], note: tag(type, t) + ' из прошлого' }))
      }
    }
    return out
  }
}

// 2. Двойник: на пустое поле рядом с врагом; при контакте оба исчезают (враг — в потери, двойник — никуда).
// На клетке двойника можно оставить свою потерянную фигуру того же типа: опция 'y'.
const double = {
  say: ['Выберите врага', 'Выберите пустое поле рядом с ним', 'Оставить свою фигуру или «Завершить»'],
  labels: { y: 'Оставить свою фигуру' },
  list(S) {
    const pos = S.pos, c = pos.turn, out = []
    for (const { s, id } of foes(pos, c)) {
      const t = pos.pc[id].t, mine = lost(pos, c).find(p => p.t === t)
      for (const d of adjacent(s)) {
        if (!free(pos, d)) continue
        const q = edit(pos)
        qKill(q, id, 'power', null)
        out.push(entry(S, [s, d], fixRights(q), { span: [d, s], note: `двойник ${name(d)}, ${spot(pos, s)} исчезает` }))
        if (!mine || (t === 'p' && edge(d))) continue
        const r = edit(q)
        qRevive(r, mine.id, d)
        out.push(entry(S, [s, d, 'y'], fixRights(r), { span: [d, s], note: `двойник ${name(d)}, ${spot(pos, s)} исчезает, ${tag(t, d)}` }))
      }
    }
    return out
  }
}

export default {
  powers: [echo, double, { core: 'side' }],
  // Отголосок и боковая линия зависят от прошлых позиций: их нет на доске.
  key: (S, c) => past(S, c).map(e => e.pos.at.join('.') + (e.mv ?? '')).join('/'),
  // Вернуть можно потерю, жившую в начале одного из двух прошлых ходов, или фигуру того же типа, что у врага.
  restore: (S, c) => {
    const pos = S.pos, gone = lost(pos, c)
    return gone.some(p => seen(S, c, p.id).length) || gone.some(p => foes(pos, c).some(f => pos.pc[f.id].t === p.t))
  }
}

// Набор repel · C-Moon: отталкивание врагов (каталог, раздел 20).
import { edit, qKill, qMove, fixRights, own, source, wall, isFoe, isKing, offset, DIRS, CELLS, edge, name, spot, entry, look } from '../kit.js'

// Полёт фигуры с s на n клеток по направлению d. Препятствия — по исходной позиции pos: край доски, стена или любая
// фигура (включая короля) на пути или на месте приземления — фигура погибает, препятствие остаётся.
// Пешка, которая чисто приземлилась бы на крайний ряд, остаётся на месте (принуждение не ставит её туда).
// Клетка-резерв (закрыта только для приземления) тоже оставляет фигуру на месте: занятую цель пропускаем.
function fly(pos, s, d, n) {
  let t = s
  for (let i = 0; i < n; i++) {
    t = offset(t, ...d)
    if (t < 0 || wall(pos, t) || pos.at[t]) return { s, die: true }
  }
  if ((pos.pc[pos.at[s]].t === 'p' && edge(t)) || look(pos).reserved.has(t)) return { s, stay: true }
  return { s, to: t }
}
// Одновременное применение полётов (цели различны и свободны в исходной позиции): сначала гибель, затем перестановки.
function land(pos, flights, by = null) {
  const q = edit(pos), ids = flights.map(f => pos.at[f.s])
  flights.forEach((f, i) => { if (f.die) qKill(q, ids[i], 'power', by) })
  flights.forEach((f, i) => { if (f.to !== undefined) qMove(q, ids[i], f.to) })
  return fixRights(q)
}
const told = (pos, flights) => flights.map(f => `${spot(pos, f.s)}${f.die ? ' погиб' : f.stay ? ' на месте' : '→' + name(f.to)}`).join(', ')
const useful = flights => flights.some(f => !f.stay)
const near = (pos, c, s) => DIRS.flatMap(d => { const e = offset(s, ...d); return e >= 0 && isFoe(pos, c, e) ? [{ e, d }] : [] })

// 1. Толчок: [своя фигура, соседний враг]. Враг отлетает на две клетки по лучу от своей фигуры. Затем обычный ход.
// Толчок, который ничего не меняет (пешка у крайнего ряда), не предлагается.
const push = {
  say: ['Выберите свою фигуру', 'Выберите соседнего врага', 'Сделайте обычный ход'],
  list: S => {
    const { pos } = S, c = pos.turn
    return own(pos, c).filter(x => source(pos, x.id)).flatMap(({ s, id }) => near(pos, c, s).flatMap(({ e, d }) => {
      const f = fly(pos, e, d, 2)
      return f.stay ? [] : [entry(S, [s, e], land(pos, [f], id), { then: true, note: `${spot(pos, s)}: ${told(pos, [f])}`, span: [e, f.to ?? e] })]
    }))
  }
}

// 2. Волна: [своя фигура-центр]. Все соседние враги одновременно отлетают на две клетки по правилам «Толчка».
// Лучи от центра не пересекаются, поэтому столкновения считаются по исходной позиции.
const wave = {
  say: ['Выберите свою фигуру центром'],
  list: S => {
    const { pos } = S, c = pos.turn
    return own(pos, c).filter(x => source(pos, x.id)).flatMap(({ s, id }) => {
      const flights = near(pos, c, s).map(({ e, d }) => fly(pos, e, d, 2))
      return useful(flights) ? [entry(S, [s], land(pos, flights, id), { note: `${spot(pos, s)}: ${told(pos, flights)}` })] : []
    })
  }
}

// 3. Инверсия: [любое поле-центр]. На каждом луче все враги в пределах трёх клеток, даже за другими фигурами;
// стена или король прерывает луч. Все выбранные одновременно отлетают на три клетки от центра.
// Столкновения — по исходной расстановке: другой выбранный враг на пути тоже препятствие.
const invert = {
  say: ['Выберите поле центром'],
  list: S => {
    const { pos } = S, c = pos.turn
    return CELLS.flatMap(z => {
      const flights = DIRS.flatMap(d => {
        const out = []
        for (let i = 1, t = offset(z, ...d); i <= 3 && t >= 0; i++, t = offset(t, ...d)) {
          if (wall(pos, t) || isKing(pos, t)) break
          if (isFoe(pos, c, t)) out.push(fly(pos, t, d, 3))
        }
        return out
      })
      return useful(flights) ? [entry(S, [z], land(pos, flights), { note: `${name(z)}: ${told(pos, flights)}` })] : []
    })
  }
}

export default { powers: [push, wave, invert] }

// Набор pause · The World: подготовка, двойной темп, длинная пауза.
import { own, adjacent, free, isFoe, edge, edit, qMove, qCapture, fixRights, entry, allowedStep, source, legal, some, doMove, inCheck, other, san, spot, name, dest, OPEN, DONE } from '../kit.js'

// Подготовка: своя фигура на соседнее поле или взятие врага там, затем обычный ход любой фигурой.
const prepare = {
  say: ['Выберите свою фигуру', 'Выберите соседнее поле', OPEN],
  list: S => {
    const pos = S.pos, c = pos.turn, out = []
    for (const { s, id } of own(pos, c)) {
      if (!source(pos, id)) continue
      for (const t of adjacent(s)) {
        const hit = isFoe(pos, c, t) ? pos.at[t] : 0
        if ((!hit && !free(pos, t)) || (pos.pc[id].t === 'p' && edge(t))) continue
        if (!allowedStep(pos, c, id, s, t, hit)) continue
        const q = edit(pos)
        if (hit) qCapture(q, id, hit)
        qMove(q, id, t)
        out.push(entry(S, [s, t], fixRights(q), { then: true, note: spot(pos, s) + (hit ? '×' : '–') + name(t) }))
      }
    }
    return out
  }
}

// Шаг серии — обычный ход. Право взятия на проходе, полученное от соперника, живёт до конца всей очереди.
export function advance(pos, m) {
  const q = doMove(pos, m), e = pos.ep
  return e && pos.pc[e.id].c !== pos.turn && !q.pc[e.id].fate && !q.at[e.sq] ? { ...q, ep: e } : q
}

// Серия обычных ходов: от min до max шагов, без короля и рокировки. Шах сопернику завершает серию.
export function series(S, k, min, max) {
  const c = S.pos.turn, foe = other(c), fits = m => m.t !== 'k' && !m.castle
  let pos = S.pos, m = null, first = null
  const text = []
  for (const str of k) {
    m = legal(pos, c).find(x => x.str === str && fits(x))
    if (!m) return null
    first ??= m
    text.push(san(pos, m))
    pos = advance(pos, m)
  }
  const n = k.length, check = n > 0 && inCheck(pos, foe)
  let mv = n >= max || check ? [] : legal(pos, c).filter(fits)
  // Недостающий шаг обязан существовать (или серию закончит шах).
  if (n + 1 < min) mv = mv.filter(x => { const p = advance(pos, x); return inCheck(p, foe) || some(p, c, fits) })
  const ok = n >= min || check
  if (!ok && !mv.length) return null
  const view = { say: ok ? (mv.length ? 'Ещё ход или завершите' : DONE) : n ? 'Сделайте следующий ход' : OPEN, pos }
  if (mv.length) view.mv = mv
  if (ok) view[mv.length ? 'end' : 'done'] = true
  return ok ? { view, raw: { pos, m, span: [first.from, dest(m)], note: text.join(', ') } } : { view }
}

export default {
  powers: [
    prepare,
    { node: (S, k) => series(S, k, 2, 2) },
    { node: (S, k) => series(S, k, 1, 3) }
  ]
}

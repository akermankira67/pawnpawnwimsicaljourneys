// Набор precision · Star Platinum: поправка, звёздный палец, серия.
import { exposed, own, adjacent, free, isFoe, isKing, edge, edit, qMove, qCapture, qKill, fixRights, entry, allowedStep, source, inCheck, other, spot, name, offset, wall, DIRS, OPEN, DONE } from '../kit.js'

// Поправка: своя фигура на соседнее поле со взятием или без. После взятия выбор: вернуться ('y') или остаться ('n').
// Затем обычный ход той же или другой фигурой.
const nudge = {
  say: ['Выберите свою фигуру', 'Выберите соседнее поле', 'Вернуть бойца на исходную клетку?', OPEN],
  labels: { y: 'Вернуться', n: 'Остаться' },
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
        const note = spot(pos, s) + (hit ? '×' : '–') + name(t)
        if (!hit) { out.push(entry(S, [s, t], fixRights(q), { then: true, note })); continue }
        out.push(entry(S, [s, t, 'n'], fixRights(q), { then: true, note }))
        const back = edit(q)
        qMove(back, id, s)
        out.push(entry(S, [s, t, 'y'], fixRights(back), { then: true, note: note + '–' + name(s), span: [s, t] }))
      }
    }
    return out
  }
}

// Звёздный палец: уничтожь врага ровно в двух клетках по прямой или диагонали, сквозь фигуру (не короля и не стену).
const finger = {
  say: ['Выберите бойца', 'Выберите врага в двух клетках'],
  list: S => {
    const pos = S.pos, c = pos.turn, out = []
    for (const { s, id } of own(pos, c)) {
      if (!source(pos, id)) continue
      for (const [x, y] of DIRS) {
        const mid = offset(s, x, y), t = mid < 0 ? -1 : offset(mid, x, y)
        if (t < 0 || isKing(pos, mid) || wall(pos, mid) || !isFoe(pos, c, t)) continue
        const q = edit(pos)
        qKill(q, pos.at[t], 'power', id)
        out.push(entry(S, [s, t], fixRights(q), { note: spot(pos, s) + ' ✕ ' + spot(pos, t) }))
      }
    }
    return out
  }
}

// Серия: до трёх взятий соседних врагов одним бойцом, каждый раз занимая поле; после последнего — отступ на соседнюю клетку.
// Выборы: [боец, цель1, …, (отступ)]. Взятие — клетка врага, отступ — свободная клетка.
function flurry(S, k) {
  const c = S.pos.turn, foe = other(c)
  const safe = q => !exposed(q, c)
  // Возможные шаги с клетки s: [{ t, pos, cap }].
  const steps = (pos, id, s, caps, retreat) => adjacent(s).flatMap(t => {
    const hit = isFoe(pos, c, t) ? pos.at[t] : 0
    if (hit ? caps >= 3 : !retreat || !free(pos, t)) return []
    if (pos.pc[id].t === 'p' && edge(t)) return []
    if (!allowedStep(pos, c, id, s, t, hit)) return []
    const q = edit(pos)
    if (hit) qCapture(q, id, hit)
    qMove(q, id, t)
    return safe(fixRights(q)) ? [{ t, pos: q, cap: !!hit }] : []
  })
  if (!k.length) {
    const sq = own(S.pos, c).filter(({ s, id }) => source(S.pos, id) && steps(S.pos, id, s, 0, false).length).map(x => x.s)
    return sq.length ? { view: { say: 'Выберите бойца', pos: S.pos, sq } } : null
  }
  const id = S.pos.at[k[0]]
  let pos = S.pos, s = k[0], caps = 0, back = false
  const text = [spot(S.pos, s)]
  for (const t of k.slice(1)) {
    const st = steps(pos, id, s, caps, caps > 0).find(x => x.t === t)
    if (!st) return null
    text.push((st.cap ? '×' : '–') + name(t))
    pos = st.pos; s = t
    if (st.cap) caps++
    else back = true
  }
  const stop = back || (caps > 0 && inCheck(pos, foe))
  const sq = stop ? [] : steps(pos, id, s, caps, caps > 0).map(x => x.t)
  const ok = caps > 0
  const view = { say: ok ? (sq.length ? 'Ещё удар, отступ или завершите' : DONE) : 'Выберите соседнего врага', pos }
  if (sq.length) view.sq = sq
  if (!ok) return sq.length ? { view } : null
  view[sq.length ? 'end' : 'done'] = true
  return { view, raw: { pos, m: null, span: [k[0], s], note: text.join('') } }
}

export default { powers: [nudge, finger, { node: flurry }] }

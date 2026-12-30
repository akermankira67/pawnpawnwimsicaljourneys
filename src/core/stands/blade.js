// Набор blade · Silver Chariot: выпад, парирование, без доспехов.
import { exposed, own, adjacent, free, isFoe, edit, qMove, qCapture, qKill, qRevive, fixRights, entry, allowedStep, source, inCheck, other, spot, name, offset, wall, diedLastTurn, edge, addFx, geometry, sq, fileOf, rankOf, inside, uniq, DIRS, OPEN, DONE } from '../kit.js'

const light = (pos, c) => own(pos, c, 'nb').filter(({ id }) => source(pos, id))

// Выпад: слон или конь берёт первого врага до трёх клеток по лучу (путь до него свободен) и может отскочить назад ('y').
const lunge = {
  say: ['Выберите слона или коня', 'Выберите врага на луче', 'Отскочить на исходное поле или завершите'],
  labels: { y: 'Отскочить назад' },
  list: S => {
    const pos = S.pos, c = pos.turn, out = []
    for (const { s, id } of light(pos, c)) {
      for (const [x, y] of DIRS) {
        let t = s
        for (let d = 1; d <= 3; d++) {
          t = offset(t, x, y)
          if (t < 0 || wall(pos, t)) break
          if (!pos.at[t]) continue
          if (isFoe(pos, c, t) && allowedStep(pos, c, id, s, t, pos.at[t])) {
            const q = edit(pos), note = spot(pos, s) + '×' + name(t)
            qCapture(q, id, pos.at[t])
            qMove(q, id, t)
            out.push(entry(S, [s, t], fixRights(q), { note }))
            const back = edit(q)
            qMove(back, id, s)
            out.push(entry(S, [s, t, 'y'], fixRights(back), { note: note + '–' + name(s), span: [s, t] }))
          }
          break
        }
      }
    }
    return out
  }
}

// Парирование: враг, взявший в прошлую очередь мою фигуру и стоящий рядом с моим слоном или конём, уничтожается;
// на его поле возвращается одна из взятых им тогда фигур (выбор по типу). Затем обычный ход.
const parry = {
  say: ['Выберите врага рядом со слоном или конём', 'Какую фигуру вернуть', OPEN],
  list: S => {
    const pos = S.pos, c = pos.turn, out = []
    const fallen = diedLastTurn(pos, c).filter(p => p.lost.cause === 'capture' && p.lost.by)
    for (const by of uniq(fallen.map(p => p.lost.by))) {
      const e = pos.at.indexOf(by)
      if (e < 0 || !isFoe(pos, c, e)) continue
      const guard = light(pos, c).find(({ s }) => adjacent(s).includes(e))
      if (!guard) continue
      const seen = new Set()
      for (const p of fallen.filter(p => p.lost.by === by)) {
        if (seen.has(p.t) || (p.t === 'p' && edge(e))) continue
        seen.add(p.t)
        const q = edit(pos)
        qKill(q, by, 'power', guard.id)
        qRevive(q, p.id, e)
        out.push(entry(S, [e, p.t], fixRights(q), { then: true, note: `✕ ${spot(pos, e)}, возвращена ${spot(q, e)}` }))
      }
    }
    return out
  }
}

// Шаги слоном или конём с клетки s: свободное поле или враг (если взятия ещё остались).
function reach(pos, c, s, caps) {
  const out = []
  const land = t => (free(pos, t) || (caps < 3 && isFoe(pos, c, t))) && out.push(t)
  for (const [x, y] of geometry.n.leaps) if (inside(fileOf(s) + x, rankOf(s) + y)) land(sq(fileOf(s) + x, rankOf(s) + y))
  for (const [x, y] of geometry.b.slides) {
    for (let t = offset(s, x, y); t >= 0; t = offset(t, x, y)) {
      if (wall(pos, t)) break
      land(t)
      if (pos.at[t]) break
    }
  }
  return uniq(out)
}

// Без доспехов: до четырёх шагов слоном или конём, до трёх взятий. Выживший боец пропускает следующий свой ход.
function unarmored(S, k) {
  const c = S.pos.turn, foe = other(c)
  const steps = (pos, id, s, caps) => reach(pos, c, s, caps).flatMap(t => {
    const hit = isFoe(pos, c, t) ? pos.at[t] : 0
    if (!allowedStep(pos, c, id, s, t, hit)) return []
    const q = edit(pos)
    if (hit) qCapture(q, id, hit)
    qMove(q, id, t)
    return exposed(fixRights(q), c) ? [] : [{ t, pos: q, cap: !!hit }]
  })
  if (!k.length) {
    const cells = light(S.pos, c).filter(({ s, id }) => steps(S.pos, id, s, 0).length).map(x => x.s)
    return cells.length ? { view: { say: 'Выберите слона или коня', pos: S.pos, sq: cells } } : null
  }
  const id = S.pos.at[k[0]]
  let pos = S.pos, s = k[0], caps = 0
  const text = [spot(S.pos, s)]
  for (const t of k.slice(1)) {
    const st = steps(pos, id, s, caps).find(x => x.t === t)
    if (!st) return null
    text.push((st.cap ? '×' : '–') + name(t))
    pos = st.pos; s = t
    if (st.cap) caps++
  }
  const n = k.length - 1, stop = n >= 4 || (n > 0 && inCheck(pos, foe))
  const cells = stop ? [] : steps(pos, id, s, caps).map(x => x.t)
  const view = { say: n ? (cells.length ? 'Ещё шаг или завершите' : DONE) : 'Выберите поле', pos }
  if (cells.length) view.sq = cells
  if (!n) return cells.length ? { view } : null
  view[cells.length ? 'end' : 'done'] = true
  // Боец пропускает следующий собственный ход.
  return { view, raw: { pos: addFx(S, pos, 'freeze', c, 1, { pid: id }), m: null, span: [k[0], s], note: text.join('') } }
}

export default { powers: [lunge, parry, { node: unarmored }] }

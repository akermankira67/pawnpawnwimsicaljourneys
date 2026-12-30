// Набор script · Heaven’s Door: Молчание, Вычеркнуть, Приказ.
import {
  CELLS, OPEN, edit, entry, qKill, qMove, qCapture, qRevive, fixRights, addFx, own, foes, lost, adjacent, isFoe, isKing,
  canStandType, attacks, allowedStep, stuck, source, inCheck, edge, other, name, spot
} from '../kit.js'

const effects = {
  // Первые два хода соперника фигура не ходит, не берёт и не служит источником умения.
  'script.silence': { still: true, mute: true, penalty: true },
  // Запись с именем фигуры: три хода соперника; даёт «Вычеркнуть» на любом расстоянии.
  'script.record': { penalty: true }
}
const recorded = (pos, c, id) => pos.fx.some(f => f.kind === 'script.record' && f.owner === c && f.pid === id)

// Молчание: два эффекта — молчание на два хода соперника и запись на три. Затем обычный ход.
const silence = {
  say: ['Выберите чужую фигуру', OPEN],
  calm: true,
  list(S) {
    const { pos } = S, c = pos.turn, foe = other(c)
    return foes(pos, c).map(({ s, id }) => {
      const q = addFx(S, addFx(S, pos, 'script.silence', foe, 2, { pid: id }), 'script.record', foe, 3, { pid: id })
      return entry(S, [s], q, { then: true, span: [s, s], note: `${spot(pos, s)} молчит` })
    })
  }
}

// Вычеркнуть: враг рядом со своей фигурой или с записью «Молчания» где угодно. По выбору — своя потерянная пешка на его поле.
const erase = {
  say: ['Выберите врага', 'Вернуть пешку?'],
  labels: { p: 'Вернуть пешку' },
  list(S) {
    const { pos } = S, c = pos.turn, pawn = lost(pos, c).find(p => p.t === 'p')
    const near = new Set(own(pos, c).filter(x => source(pos, x.id)).flatMap(x => adjacent(x.s)))
    return foes(pos, c).filter(({ s, id }) => near.has(s) || recorded(pos, c, id)).flatMap(({ s, id }) => {
      const q = edit(pos)
      qKill(q, id, 'power', null)
      const out = [entry(S, [s], fixRights(q), { span: [s, s], note: `${spot(pos, s)} вычеркнут` })]
      if (pawn && canStandType(q, 'p', s)) {
        const r = edit(q)
        qRevive(r, pawn.id, s)
        out.push(entry(S, [s, 'p'], fixRights(r), { span: [s, s], note: `${spot(pos, s)} вычеркнут, пешка ${name(s)} из потерь` }))
      }
      return out
    })
  }
}

// Приказ: враг берёт фигуру своего цвета обычным ходом; по выбору — затем вычеркнуть исполнителя. Шах — после каждого шага.
const order = {
  say: ['Выберите исполнителя', 'Выберите его жертву', 'Вычеркнуть исполнителя?'],
  labels: { x: 'Вычеркнуть исполнителя' },
  list(S) {
    const { pos } = S, c = pos.turn, foe = other(c), out = []
    for (const { s, id } of foes(pos, c)) {
      if (stuck(pos, id)) continue
      const pawn = pos.pc[id].t === 'p'
      for (const t of CELLS) {
        const v = pos.at[t]
        if (!v || pos.pc[v].c !== foe || isKing(pos, t) || !isFoe(pos, c, t) || !attacks(pos, s, t)) continue
        // Пешка не попадает на крайний ряд: превращения по приказу нет.
        if ((pawn && edge(t)) || !allowedStep(pos, foe, id, s, t, v)) continue
        const q = edit(pos)
        qCapture(q, id, v)
        qMove(q, id, t)
        fixRights(q)
        // Свой король не под ударом, королю исполнителя шах не открыт.
        if (inCheck(q, c) || inCheck(q, foe)) continue
        const note = `${spot(pos, s)}×${spot(pos, t)}`
        out.push(entry(S, [s, t], q, { note }))
        const r = edit(q)
        qKill(r, id, 'power', null)
        out.push(entry(S, [s, t, 'x'], fixRights(r), { note: `${note}, исполнитель вычеркнут` }))
      }
    }
    return out
  }
}

export default {
  powers: [silence, erase, order],
  effects,
  labels: { 'script.silence': 'Молчание', 'script.record': 'Запись' }
}

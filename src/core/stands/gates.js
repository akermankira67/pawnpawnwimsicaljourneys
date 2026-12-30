// Набор gates · Sticky Fingers: Туннель, Ворота, Обмен.
import {
  CELLS, OPEN, edit, entry, qMove, qKill, qCapture, qRevive, fixRights, addFx, own, foes, lost, free, isFoe,
  canStand, canStandType, gap, edge, stuck, source, wall, allowedStep, inCheck, some, name, spot, LETTER
} from '../kit.js'

// Туннель: своя фигура переносится на расстояние до трёх клеток сквозь препятствия; враг на выходе взят.
const tunnel = {
  say: ['Выберите свою фигуру', 'Выберите поле выхода'],
  list(S) {
    const { pos } = S, c = pos.turn
    return own(pos, c).filter(x => source(pos, x.id)).flatMap(({ s, id }) => CELLS.flatMap(to => {
      if (to === s || gap(s, to) > 3) return []
      const foe = isFoe(pos, c, to)
      if (!(foe ? !(pos.pc[id].t === 'p' && edge(to)) && !wall(pos, to) : canStand(pos, id, to))) return []
      if (!allowedStep(pos, c, id, s, to, foe ? pos.at[to] : 0)) return []
      const q = edit(pos)
      if (foe) qCapture(q, id, pos.at[to])
      qMove(q, id, to)
      return [entry(S, [s, to], fixRights(q), { note: `${spot(pos, s)}${foe ? '×' : '→'}${name(to)}` })]
    }))
  }
}

// Ворота: вход на пустом поле, выход на любом другом. Проход делает обычный ход ядра (строка с «@»), сгорание — ядро.
const gate = {
  say: ['Выберите поле входа', 'Выберите поле выхода', OPEN],
  list(S) {
    const { pos } = S, c = pos.turn
    // Сама установка доску не меняет: шах своему королю она не снимет, а сопернику не даст.
    if (inCheck(pos, c)) return []
    const easy = some(pos, c)
    const open = (a, b) => addFx(S, { ...pos, fx: pos.fx.filter(f => !(f.kind === 'gates' && f.owner === c)) }, 'gates', c, 1, { a, b })
    return CELLS.filter(a => free(pos, a)).flatMap(a => CELLS.flatMap(b => {
      if (a === b) return []
      const k = [a, b], note = `вход ${name(a)}, выход ${name(b)}`
      // Без обычных ходов пара годится, только если сам проход через неё даёт ход.
      if (!easy) return [entry(S, k, open(a, b), { then: true, note })]
      let q = null
      return [{ k, get pos() { return q ??= open(a, b) }, then: () => true, span: [a, b], note }]
    }))
  }
}

// Обмен: враг в потери; на его поле — своя потеря или живая союзная фигура.
const swap = {
  say: ['Выберите врага', 'Потеря или союзник', 'Выберите фигуру'],
  labels: { l: 'Вывести потерю', m: 'Перенести союзника' },
  list(S) {
    const { pos } = S, c = pos.turn, gone = lost(pos, c)
    return foes(pos, c).flatMap(({ s, id }) => {
      const out = []
      const base = edit(pos)
      qKill(base, id, 'power', null)
      // Потери: по типу на момент гибели, первая по порядку ID.
      for (const t of 'qrbnp') {
        const p = gone.find(x => x.t === t)
        if (!p || !canStandType(base, t, s)) continue
        const q = edit(base)
        qRevive(q, p.id, s)
        out.push(entry(S, [s, 'l', t], fixRights(q), { span: [s, s], note: `${spot(pos, s)} в потери, ${LETTER[t]}${name(s)} из потерь` }))
      }
      for (const a of own(pos, c)) {
        if (stuck(pos, a.id) || !canStand(base, a.id, s) || !allowedStep(pos, c, a.id, a.s, s, 0)) continue
        const q = edit(base)
        qMove(q, a.id, s)
        out.push(entry(S, [s, 'm', a.s], fixRights(q), { span: [a.s, s], note: `${spot(pos, s)} в потери, ${spot(pos, a.s)}→${name(s)}` }))
      }
      return out
    })
  }
}

export default { powers: [tunnel, gate, swap] }

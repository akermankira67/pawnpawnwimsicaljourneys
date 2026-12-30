// Набор bubble (Soft & Wet): Скольжение, Похищение, Сквозной удар.
import { edit, qKill, qCapture, qMove, fixRights, entry, own, foes, line, look, isFoe, isKing, wall, edge, source,
  allowedStep, addFx, other, name, spot, DIRS } from '../kit.js'

// ---------- Скольжение ----------
// Своя фигура скользит по свободному лучу до четырёх клеток; может взять первого врага на пути. Вся очередь.
const slide = {
  say: ['Выберите свою фигуру', 'Выберите конечное поле'],
  list(S) {
    const pos = S.pos, c = pos.turn, out = []
    for (const { s, id } of own(pos, c)) {
      if (!source(pos, id)) continue
      const pawn = pos.pc[id].t === 'p'
      for (const [x, y] of DIRS) {
        for (const to of line(s, x, y).slice(0, 4)) {
          // Стена закрывает путь; резерв пропускает, но на нём не встать; первая фигура тоже закрывает, врага можно взять.
          if (wall(pos, to)) break
          if (look(pos).reserved.has(to)) continue
          const cap = isFoe(pos, c, to) ? pos.at[to] : 0
          if (pos.at[to] && !cap) break
          if (!(pawn && edge(to)) && allowedStep(pos, c, id, s, to, cap)) {
            const q = edit(pos)
            if (cap) qCapture(q, id, cap)
            qMove(q, id, to)
            out.push(entry(S, [s, to], fixRights(q), { note: spot(pos, s) + (cap ? '×' : '–') + name(to) }))
          }
          if (cap) break
        }
      }
    }
    return out
  }
}

// ---------- Похищение ----------
// Враг обездвижен на два хода соперника; в эту очередь обычные ходы своих фигур проходят сквозь него. Затем обычный ход.
const steal = {
  say: ['Выберите врага', 'Сделайте обычный ход: можно пройти сквозь пузырь'],
  list(S) {
    const pos = S.pos, c = pos.turn
    return foes(pos, c).map(({ s, id }) => {
      let q = addFx(S, pos, 'bubble.steal', other(c), 2, { pid: id })
      q = addFx(S, q, 'bubble.ghost', c, 0, { pid: id })
      return entry(S, [s], q, { then: true, note: 'похищение ' + spot(pos, s) })
    })
  }
}

// ---------- Сквозной удар ----------
// Пузырь по лучу сквозь фигуры, стены и ограничения стрелка (стрелок может быть обездвижен); стереть до двух врагов.
// Король останавливает любой луч. Стёртые — в обычные потери. Стрелок на месте.
const pierce = {
  say: ['Выберите стрелка', 'Выберите врага на луче', 'Можно стереть второго врага дальше на луче'],
  list(S) {
    const pos = S.pos, c = pos.turn, out = []
    for (const { s, id } of own(pos, c)) {
      for (const [x, y] of DIRS) {
        const ray = line(s, x, y), stop = ray.findIndex(t => isKing(pos, t))
        const hits = (stop < 0 ? ray : ray.slice(0, stop)).filter(t => isFoe(pos, c, t))
        hits.forEach((a, i) => {
          for (const more of [[], ...hits.slice(i + 1).map(b => [b])]) {
            const cells = [a, ...more], q = edit(pos)
            for (const t of cells) qKill(q, pos.at[t], 'power', id)
            out.push(entry(S, [s, ...cells], fixRights(q), { note: spot(pos, s) + ': ' + cells.map(t => spot(pos, t)).join(', ') }))
          }
        })
      }
    }
    return out
  }
}

export default {
  powers: [slide, steal, pierce],
  effects: {
    'bubble.steal': { still: true, penalty: true },
    'bubble.ghost': { ghost: true }
  },
  labels: { 'bubble.steal': 'Похищено движение', 'bubble.ghost': 'Пузырь: проход насквозь' }
}

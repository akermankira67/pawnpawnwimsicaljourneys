// Набор spin (Tusk): Боковой ход, Бурение, Бесконечное вращение.
import { edit, qKill, qCapture, qMove, fixRights, entry, own, offset, line, isFoe, isKing, free, wall, source, allowedStep,
  name, spot, rankOf, DIRS, PROMOTIONS } from '../kit.js'

const LAST = { w: 7, b: 0 }

// ---------- Боковой ход ----------
// Пешка на 1–2 клетки вбок, перепрыгивая препятствия; враг на конечном поле взят. Вся очередь.
const side = {
  say: ['Выберите пешку', 'Выберите поле сбоку'],
  list(S) {
    const pos = S.pos, c = pos.turn, out = []
    for (const { s, id } of own(pos, c, 'p')) {
      if (!source(pos, id)) continue
      for (const x of [-2, -1, 1, 2]) {
        const to = offset(s, x, 0)
        if (to < 0) continue
        const cap = isFoe(pos, c, to) ? pos.at[to] : 0
        if (!cap && !free(pos, to)) continue
        if (cap && wall(pos, to)) continue
        if (!allowedStep(pos, c, id, s, to, cap)) continue
        const q = edit(pos)
        if (cap) qCapture(q, id, cap)
        qMove(q, id, to)
        out.push(entry(S, [s, to], fixRights(q), { note: name(s) + (cap ? '×' : '–') + name(to) }))
      }
    }
    return out
  }
}

// ---------- Бурение ----------
// Пешка на 2–3 клетки по диагонали вперёд. Враги на промежуточных полях уничтожены эффектом, союзники перепрыгнуты,
// враг на конечном поле взят пешкой. На последней горизонтали — превращение (выбор фигуры). Король, стена или
// резерв на пути закрывают бурение: король останавливает любой луч.
// Превращение записывается в m.promo: если взятие попало на мину, ядро взорвёт ещё пешку (см. turn в powers.js).
const drill = {
  say: ['Выберите пешку', 'Выберите конечное поле', 'Выберите фигуру превращения'],
  labels: { q: 'Ферзь', r: 'Ладья', b: 'Слон', n: 'Конь' },
  list(S) {
    const pos = S.pos, c = pos.turn, dy = c === 'w' ? 1 : -1, out = []
    for (const { s, id } of own(pos, c, 'p')) {
      if (!source(pos, id)) continue
      for (const dx of [-1, 1]) {
        const path = line(s, dx, dy)
        for (const len of [2, 3]) {
          if (path.length < len) continue
          const mid = path.slice(0, len - 1), to = path[len - 1]
          if (mid.some(t => isKing(pos, t) || wall(pos, t))) continue
          const cap = isFoe(pos, c, to) ? pos.at[to] : 0
          if (!cap && !free(pos, to)) continue
          if (cap && wall(pos, to)) continue
          if (!allowedStep(pos, c, id, s, to, cap)) continue
          const q = edit(pos)
          const killed = mid.filter(t => isFoe(pos, c, t))
          for (const t of killed) qKill(q, pos.at[t], 'power', id)
          if (cap) qCapture(q, id, cap)
          qMove(q, id, to)
          const note = name(s) + (cap ? '×' : '–') + name(to) + (killed.length ? ' (уничтожены: ' + killed.map(t => spot(pos, t)).join(', ') + ')' : '')
          const m = { str: name(s) + name(to), id, from: s, to, cap, t: 'p' }
          if (rankOf(to) !== LAST[c]) { out.push(entry(S, [s, to], fixRights(q), { note, m })); continue }
          for (const promo of PROMOTIONS) {
            const r = edit(q)
            r.pc[id] = { ...r.pc[id], t: promo }
            out.push(entry(S, [s, to, promo], fixRights(r), { note: note + '=' + promo.toUpperCase(), m: { ...m, str: m.str + promo, promo } }))
          }
        }
      }
    }
    return out
  }
}

// ---------- Бесконечное вращение ----------
// Враг на луче от своей фигуры сквозь любые преграды и стены, плюс до двух врагов дальше на том же луче.
// Король (любой) останавливает луч. Погибшие стёрты навсегда (fate 'erased').
const spiral = {
  say: ['Выберите свою фигуру', 'Выберите врага на луче', 'Ещё враг дальше на луче', 'Ещё враг дальше на луче'],
  list(S) {
    const pos = S.pos, c = pos.turn, out = []
    for (const { s, id } of own(pos, c)) {
      if (!source(pos, id)) continue
      for (const [x, y] of DIRS) {
        const ray = line(s, x, y)
        const stop = ray.findIndex(t => isKing(pos, t))
        const reach = stop < 0 ? ray : ray.slice(0, stop)
        const foes = reach.filter(t => isFoe(pos, c, t))
        foes.forEach((t, i) => {
          const rest = foes.slice(i + 1), picks = [[]]
          rest.forEach((a, j) => { picks.push([a]); rest.slice(j + 1).forEach(b => picks.push([a, b])) })
          for (const more of picks) {
            const hit = [t, ...more], q = edit(pos)
            for (const h of hit) qKill(q, pos.at[h], 'power', id, 'erased')
            out.push(entry(S, [s, ...hit], fixRights(q), { note: spot(pos, s) + ': ' + hit.map(h => spot(pos, h)).join(', ') }))
          }
        })
      }
    }
    return out
  }
}

export default { powers: [side, drill, spiral] }

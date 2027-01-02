// Видимые остановки внутри одной очереди. Начало и конец уже есть в истории партии.
import * as P from '../core/powers.js'
import { parseSq } from '../core/chess.js'

const same = (a, b) => a.at.every((id, s) => id === b.at[s] && (!id || a.pc[id].t === b.pc[id].t))

export function stopsBetween(m, from, to) {
  if (Math.abs(to - from) !== 1) return []
  const i = Math.min(from, to), before = m.states[i], after = m.states[i + 1]
  if (!before?.pos || !after?.pos || before.fork || after.fork) return []
  const { act, c } = m.moves[i], stops = []
  const add = pos => {
    if (pos && !same(stops.at(-1) ?? before.pos, pos)) stops.push(pos)
  }
  // Проход через ворота: сначала фигура доходит до входа.
  function gate(str) {
    if (typeof str !== 'string' || !str.endsWith('@')) return
    const pos = stops.at(-1) ?? before.pos, at = [...pos.at]
    const start = parseSq(str.slice(0, 2)), entry = parseSq(str.slice(2, 4))
    if (!at[start] || at[entry]) return
    at[entry] = at[start]
    at[start] = 0
    add({ ...pos, at })
  }

  if (m.moves[i].bombs?.rewind) {
    for (let j = before.line.length - 1; j >= after.line.length; j--) add(before.line[j].pos)
    if (stops.length && same(stops.at(-1), after.pos)) stops.pop()
    return from < to ? stops : stops.reverse()
  }
  if (act.t) add(P.giftPos(before, act.t))
  if (act.p !== undefined) {
    // При первом применении в сети набор известен только после хода.
    const set = after.sets[c]
    const S = before.sets[c] ? before : { ...before, sets: { ...before.sets, [c]: set } }
    if (set === 'charge' && act.p === 2 && act.k.length === 1) {
      for (let j = S.line.length - 1; j >= after.line.length - 1 && j >= 0; j--) add(S.line[j].pos)
    } else {
      // Те же позиции, что при выборе шагов. Выбор цели без движения кадр не добавляет.
      for (let j = 1; j < act.k.length; j++) {
        const node = P.next(S, act.p, act.k.slice(0, j))
        if (!node || node.board === 'B') return []
        gate(act.k[j - 1])
        add(node.pos)
      }
    }
    gate(act.k.at(-1))
  } else gate(act.m)
  if (stops.length && same(stops.at(-1), after.pos)) stops.pop()
  return from < to ? stops : stops.reverse()
}

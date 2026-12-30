// Набор thread · Stone Free: буксир, катушка, сшивание.
import { edit, qMove, qKill, qRevive, fixRights, entry, own, lost, canStand, canStandType, source, stuck, allowedStep, wall, line, ray, gap, spot, name, DIRS } from '../kit.js'
import { series, byType, tag, KIND } from './repair.js'

// 1. Буксир: нить от своей фигуры к первой фигуре на луче (не король, стена обрывает нить). Дальнюю подтянуть вплотную;
// соседнего врага можно вместо этого задушить. Выборы: [своя фигура, цель]. Затем обычный ход.
const tow = {
  say: ['Выберите свою фигуру', 'Выберите фигуру на луче'],
  list(S) {
    const pos = S.pos, c = pos.turn, out = []
    for (const { s: a, id } of own(pos, c)) {
      if (!source(pos, id)) continue
      for (const [x, y] of DIRS) {
        const cells = line(a, x, y)
        const b = cells.find(t => pos.at[t] || wall(pos, t))
        if (b === undefined || wall(pos, b)) continue
        const bid = pos.at[b], p = pos.pc[bid]
        if (p.t === 'k') continue
        const q = edit(pos)
        if (gap(a, b) === 1) {
          if (p.c === c) continue
          qKill(q, bid, 'power', id)
          out.push(entry(S, [a, b], fixRights(q), { then: true, note: `${spot(pos, a)} душит ${spot(pos, b)}` }))
          continue
        }
        const to = cells[0]
        if (!canStand(pos, bid, to)) continue
        if (p.c === c && (stuck(pos, bid) || !allowedStep(pos, c, bid, b, to, 0))) continue
        qMove(q, bid, to)
        out.push(entry(S, [a, b], fixRights(q), { then: true, span: [b, to], note: `${spot(pos, b)}→${name(to)}` }))
      }
    }
    return out
  }
}

// 2. Катушка: две свои фигуры на одном луче; снять до двух врагов между ними. Союзник, король или стена между ними рвут нить.
// Выборы: [опора, опора, враг, враг?]; после первого врага можно «Завершить».
const reel = {
  say: ['Выберите первую опору', 'Выберите вторую опору', 'Выберите врага', 'Второй враг или «Завершить»'],
  list(S) {
    const pos = S.pos, c = pos.turn, out = []
    for (const { s: a, id } of own(pos, c)) {
      if (!source(pos, id)) continue
      for (const [x, y] of DIRS) {
        const hit = []
        for (const t of line(a, x, y)) {
          if (wall(pos, t)) break
          const tid = pos.at[t]
          if (!tid) continue
          const p = pos.pc[tid]
          if (p.c !== c && p.t !== 'k') { hit.push(t); continue }
          if (p.c === c && p.t !== 'k' && source(pos, tid) && hit.length) {
            for (const e of hit) {
              const q = edit(pos)
              qKill(q, pos.at[e], 'power', id)
              out.push(entry(S, [a, t, e], fixRights(q), { span: [a, t], note: `${name(a)}–${name(t)}: ${spot(pos, e)}` }))
              for (const f of hit) {
                if (f === e) continue
                const r = edit(q)
                qKill(r, pos.at[f], 'power', id)
                out.push(entry(S, [a, t, e, f], fixRights(r), { span: [a, t], note: `${name(a)}–${name(t)}: ${spot(pos, e)}, ${spot(pos, f)}` }))
              }
            }
          }
          break
        }
      }
    }
    return out
  }
}

// 3. Сшивание: две свои фигуры на одной линии (фигуры между ними не мешают, король и стена — мешают); на свободных полях
// между опорами до двух своих потерь. Выборы: опора, опора, клетка, тип (если их несколько), затем 's' — сшить ещё
// или 'm' — к обычному ходу (если ещё есть что сшить), и обычный ход любой фигурой.
const between = (pos, a, b) => {
  const r = ray(a, b)
  return r && r.length && r.every(t => !wall(pos, t) && pos.pc[pos.at[t]]?.t !== 'k') ? r : null
}
const stitch = series({
  key: 'thread.stitch',
  root: S => (lost(S.pos, S.pos.turn).length ? { q: S.pos, a: null, b: null, used: [], cells: [], pend: null, ask: false, go: false, notes: [] } : null),
  say: (S, st) => (st.a === null ? 'Выберите первую опору' : st.b === null ? 'Выберите вторую опору' : st.pend !== null ? 'Выберите фигуру'
    : st.ask ? 'Сшить ещё одну или перейти к ходу' : 'Выберите поле между опорами'),
  kids(S, st) {
    const pos = S.pos, c = pos.turn
    if (st.go) return []
    if (st.a === null) return own(pos, c).filter(x => source(pos, x.id)).map(({ s }) => ({ x: s, st: { ...st, a: s } }))
    if (st.b === null) return own(pos, c).filter(x => source(pos, x.id) && between(pos, st.a, x.s)).map(({ s }) => ({ x: s, st: { ...st, b: s } }))
    const opts = s => Object.entries(byType(pos, c, p => !st.used.includes(p.id) && canStandType(st.q, p.t, s))).map(([t, id]) => {
      const q = edit(st.q)
      qRevive(q, id, s)
      return { x: t, label: KIND[t], st: { ...st, q: fixRights(q), used: [...st.used, id], cells: [...st.cells, s], pend: null, notes: [...st.notes, tag(t, s)] } }
    })
    if (st.pend !== null) return opts(st.pend).map(ch => ({ ...ch, st: settle(pos, c, ch.st) }))
    if (st.ask) return [{ x: 's', label: 'Сшить ещё', st: { ...st, ask: false } }, { x: 'm', label: 'К обычному ходу', st: { ...st, ask: false, go: true } }]
    return cellsOf(pos, c, st).flatMap(s => {
      const list = opts(s)
      return list.length === 1 ? [{ x: s, st: settle(pos, c, list[0].st) }] : list.length ? [{ x: s, st: { ...st, pend: s } }] : []
    })
  },
  fin: (S, st) => (st.go ? { q: st.q, then: true, span: [st.a, st.b], note: `${name(st.a)}–${name(st.b)}: ${st.notes.join(', ')}` } : null)
})
// Свободные поля между опорами, куда встаёт хоть одна оставшаяся потеря.
const cellsOf = (pos, c, st) => between(pos, st.a, st.b).filter(s => !st.q.at[s] && lost(st.q, c).some(p => canStandType(st.q, p.t, s)))
// После сшивания: вторая — сразу к ходу; первая — спросить, если есть что ещё сшить.
const settle = (pos, c, st) => (st.cells.length >= 2 || !cellsOf(pos, c, st).length ? { ...st, go: true } : { ...st, ask: true })

export default {
  powers: [tow, reel, stitch],
  key: (S, c) => (S.led.spent[c] ? '' : lost(S.pos, c).map(p => p.t).sort().join('')),
  // Сшивание возвращает потери, пока звезда не потрачена и есть две опоры.
  restore: (S, c) => !S.led.spent[c] && lost(S.pos, c).length > 0 && own(S.pos, c).length >= 2
}

// Набор void · Cream: укрытие, нырок, поглощение.
// Укрытие: фигура уходит в пустоту (fate 'hidden'), её поле зарезервировано эффектом void.hide (лучи проходят, приземляться
// нельзя). В конце очереди соперника фигура возвращается, и до конца своей очереди висит метка void.return: «Укрытие»
// становится бесплатным поглощением соседнего врага с последующим обычным ходом.
import { exposed, own, adjacent, free, isFoe, isKing, edge, edit, qMove, qCapture, qKill, qRevive, fixRights, entry, allowedStep, source, inCheck, other, spot, name, offset, wall, chars, make, probe, addFx, fileOf, DIRS, OPEN, DONE } from '../kit.js'

const homeOf = (pos, c) => pos.fx.find(f => f.kind === 'void.return' && f.owner === c && pos.at[f.cells[0]] === f.pid)

// Поглощение при возвращении: соседний враг, затем обычный ход. Бесплатное действие.
const absorbs = S => {
  const pos = S.pos, c = pos.turn, f = homeOf(pos, c)
  if (!f) return []
  const s = f.cells[0]
  return adjacent(s).filter(t => isFoe(pos, c, t)).map(t => {
    const q = edit(pos)
    qKill(q, pos.at[t], 'power', f.pid)
    return entry(S, [t], fixRights(q), { then: true, free: true, note: `${spot(pos, s)} поглощает ${spot(pos, t)}` })
  }).filter(Boolean)
}

// Укрытие доступно по своему таймеру; при бесплатном поглощении ядро таймер не проверяет, поэтому проверяем сами.
const ready = S => {
  const c = S.pos.turn, n = S.led.played[c] + 1
  return S.unlock || (S.led.ready[c][0] <= n && S.led.lock[c] + 1 <= n)
}

const hide = {
  say: ['Выберите фигуру для укрытия (или врага для поглощения)', OPEN],
  freeNow: (S, X) => X.memo(S, 'void.absorb', () => absorbs(S)).length > 0,
  list: (S, X) => {
    const pos = S.pos, c = pos.turn, out = X.memo(S, 'void.absorb', () => absorbs(S))
    if (!ready(S)) return out
    for (const { s, id } of own(pos, c)) {
      if (!source(pos, id)) continue
      const q = edit(pos)
      q.at[s] = 0
      q.pc[id] = { ...q.pc[id], fate: 'hidden' }
      // До конца следующей очереди соперника: возврат делает хук end.
      out.push(entry(S, [s], addFx(S, fixRights(q), 'void.hide', c, 1, { pid: id, cells: [s] }), { then: true, note: `${spot(pos, s)} в пустоте` }))
    }
    return out
  }
}

// Нырок: по лучу до четырёх клеток сквозь фигуры (король и стена останавливают). Конечное поле — свободное или враг (взятие).
// Выборы: [фигура, конечное поле, (враг на пути для поглощения)].
const dive = {
  say: ['Выберите фигуру', 'Выберите конечное поле', 'Поглотите врага на пути или завершите'],
  list: S => {
    const pos = S.pos, c = pos.turn, out = []
    for (const { s, id } of own(pos, c)) {
      if (!source(pos, id)) continue
      for (const [x, y] of DIRS) {
        const mids = []
        let t = s
        for (let d = 1; d <= 4; d++) {
          t = offset(t, x, y)
          if (t < 0 || wall(pos, t) || isKing(pos, t)) break
          const hit = isFoe(pos, c, t) ? pos.at[t] : 0
          if ((hit || free(pos, t)) && !(pos.pc[id].t === 'p' && edge(t)) && allowedStep(pos, c, id, s, t, hit)) {
            for (const mid of [null, ...mids]) {
              const q = edit(pos)
              if (mid !== null) qKill(q, pos.at[mid], 'power', id)
              if (hit) qCapture(q, id, hit)
              qMove(q, id, t)
              const note = spot(pos, s) + (hit ? '×' : '–') + name(t) + (mid === null ? '' : `, поглощён ${spot(pos, mid)}`)
              out.push(entry(S, mid === null ? [s, t] : [s, t, mid], fixRights(q), { note, span: [s, t] }))
            }
          }
          if (hit) mids.push(t)
        }
      }
    }
    return out
  }
}

// Поглощение: до пяти шагов на соседние поля по лучу, одна смена направления, без своих фигур и повторных полей.
// Встреченные враги стираются. Свой король безопасен после каждого шага, шах сопернику завершает серию.
function devour(S, k) {
  const c = S.pos.turn, foe = other(c)
  const steps = (pos, id, s, dir, turns, seen) => DIRS.flatMap(([x, y]) => {
    if (dir && (dir[0] !== x || dir[1] !== y) && turns >= 1) return []
    const t = offset(s, x, y)
    if (t < 0 || seen.includes(t) || wall(pos, t)) return []
    const hit = isFoe(pos, c, t) ? pos.at[t] : 0
    if (!hit && !free(pos, t)) return []
    if (pos.pc[id].t === 'p' && edge(t)) return []
    if (!allowedStep(pos, c, id, s, t, hit)) return []
    const q = edit(pos)
    if (hit) qKill(q, hit, 'power', id)
    qMove(q, id, t)
    return exposed(fixRights(q), c) ? [] : [{ t, pos: q, cap: !!hit, dir: [x, y], turn: !!dir && (dir[0] !== x || dir[1] !== y) }]
  })
  if (!k.length) {
    const cells = own(S.pos, c).filter(({ s, id }) => source(S.pos, id) && steps(S.pos, id, s, null, 0, [s]).length).map(x => x.s)
    return cells.length ? { view: { say: 'Выберите фигуру', pos: S.pos, sq: cells } } : null
  }
  const id = S.pos.at[k[0]]
  let pos = S.pos, s = k[0], dir = null, turns = 0
  const seen = [s], text = [spot(S.pos, s)]
  for (const t of k.slice(1)) {
    const st = steps(pos, id, s, dir, turns, seen).find(x => x.t === t)
    if (!st) return null
    text.push((st.cap ? '✕' : '–') + name(t))
    if (st.turn) turns++
    pos = st.pos; s = t; dir = st.dir
    seen.push(t)
  }
  const n = k.length - 1, stop = n >= 5 || (n > 0 && inCheck(pos, foe))
  const cells = stop ? [] : steps(pos, id, s, dir, turns, seen).map(x => x.t)
  const view = { say: n ? (cells.length ? 'Ещё шаг или завершите' : DONE) : 'Выберите соседнее поле', pos }
  if (cells.length) view.sq = cells
  if (!n) return cells.length ? { view } : null
  view[cells.length ? 'end' : 'done'] = true
  return { view, raw: { pos, m: null, span: [k[0], s], note: text.join('') } }
}

// Доска после шага соперника, если бы укрытая фигура уже вернулась: король ходившей стороны не должен быть под шахом.
function exposes(pos, f, { c, id, from, to }) {
  if (c === f.owner || pos.pc[f.pid]?.fate !== 'hidden' || !pos.pc[id]) return false
  const raw = chars(pos), p = pos.pc[id], piece = make(p.c, p.t)
  const edits = [[to, piece], [f.cells[0], make(f.owner, pos.pc[f.pid].t)]]
  if (from >= 0 && pos.at[from] === id) edits.unshift([from, null])
  if (p.t === 'k' && from >= 0 && Math.abs(to - from) === 2) {
    const [a, b] = to > from ? [from + 3, from + 1] : [from - 4, from - 1]
    edits.push([a, null], [b, raw[a]])
  }
  if (p.t === 'p' && from >= 0 && fileOf(to) !== fileOf(from) && !pos.at[to]) edits.push([to + (p.c === 'w' ? -8 : 8), null])
  return !probe(pos, c, edits).safe
}

export default {
  powers: [hide, dive, { node: devour }],
  effects: {
    'void.hide': {
      reserve: true,
      blocks: exposes,
      // В начале своей очереди (в конце очереди соперника) фигура возвращается на своё поле.
      end(ctx, f) {
        if (ctx.next !== f.owner) return
        const q = ctx.q, s = f.cells[0]
        ctx.drop(f)
        if (q.pc[f.pid]?.fate !== 'hidden') return
        if (q.at[s]) {
          // Поле заняли вопреки резерву: вернуться некуда, фигура теряется.
          qKill(q, f.pid, 'power')
          q.pc[f.pid] = { ...q.pc[f.pid], lost: { ...q.pc[f.pid].lost, sq: s } }
          ctx.events.push('Укрытая фигура не смогла вернуться')
          return
        }
        qRevive(q, f.pid, s)
        ctx.add('void.return', f.owner, 1, { owner: f.owner, pid: f.pid, cells: [s] })
        ctx.events.push('Фигура вернулась из пустоты')
      }
    },
    'void.return': {}
  },
  labels: { 'void.hide': 'Укрыта в пустоте', 'void.return': 'Вернулась из пустоты' }
}

// King Crimson. Подготовка меняет только свои фигуры, затем обязателен обычный ход.
import { edit, qMove, qRevive, own, foes, canStand, diedLastTurn, entry, addFx, fixRights,
  name, LETTER, CELLS, gap, source, allowedStep, other, inCheck, exposed, OPEN } from '../kit.js'
import { series, KIND } from './repair.js'

const markOf = S => S.pos.fx.find(f => f.kind === 'foresight.mark' && f.owner === S.pos.turn)
const losses = S => diedLastTurn(S.pos, S.pos.turn)
const movers = S => S.line.at(-1)?.travel ?? []
const predicted = S => movers(S).includes(markOf(S)?.pid)
const label = p => KIND[p.t] + ' · ' + name(p.lost.sq)
const save = (q, id, t) => { const a = edit(q); qRevive(a, id, t); return fixRights(a) }
const relocate = (q, id, t) => { const a = edit(q); qMove(a, id, t); return fixRights(a) }
const rescueCells = (q, p, radius) => CELLS.filter(t => gap(p.lost.sq, t) <= radius && canStand(q, p.id, t))

// Первый выбор ответа содержит номер предсказанной фигуры для проверки сетевой печати.
const forecast = {
  prompt(S, k) {
    if (!predicted(S)) return k.length ? OPEN : 'Тайно отметьте врага'
    if (!k.length) return 'Эпитафия сбылась! Выберите бесплатный ответ'
    if (k[0].startsWith('m') && k.length === 1) return 'Выберите свою фигуру'
    return k.length === (k[0].startsWith('m') ? 3 : 2) ? OPEN : 'Пустое поле в пределах двух клеток'
  },
  freeNow: predicted,
  labels: (S, v) => v.startsWith('m') ? 'Переместить свою фигуру' : 'Спасти: ' + label(S.pos.pc[+v.split('x')[1]]),
  list(S) {
    const { pos } = S, c = pos.turn, f = markOf(S)
    if (!predicted(S)) {
      if (inCheck(pos, c)) return []
      const base = { ...pos, fx: pos.fx.filter(x => x !== f) }
      return foes(pos, c).map(({ s, id }) => entry(S, [s],
        addFx(S, base, 'foresight.mark', c, 1, { pid: id, concealed: true }), { then: true, note: '' }))
    }
    const out = [], opt = { then: true, free: true }
    for (const { id, s } of own(pos, c)) {
      if (!source(pos, id)) continue
      for (const t of CELLS) if (gap(s, t) <= 2 && canStand(pos, id, t) && allowedStep(pos, c, id, s, t))
        out.push(entry(S, ['m' + f.pid, s, t], relocate(pos, id, t), opt))
    }
    for (const p of losses(S)) if (p.lost.cause === 'capture' && p.lost.by === f.pid) {
      for (const t of rescueCells(pos, p, 2)) out.push(entry(S, ['r' + f.pid + 'x' + p.id, t], save(pos, p.id, t), opt))
    }
    return out
  }
}

// После каждого спасения или переноса возможен обычный ход. Не строим декартово
// произведение всех перестановок: series разворачивает только выбранную ветвь.
const valid = q => !exposed(q, q.turn) && !inCheck(q, other(q.turn))
const choices = (st, phase, data = {}) => ({ ...st, ...data, phase })
const finish = st => ({ x: 'go', label: 'Перейти к обычному ходу', st: choices(st, 'done') })
const captions = {
  enemy: 'Выберите врага, который двигался в прошлую очередь',
  victim: 'Кого спасти в пределах трёх клеток?',
  action: 'Переместить фигуру или перейти к обычному ходу?',
  from: 'Выберите свою фигуру, кроме короля',
  to: 'Выберите пустое поле'
}
function erase(star) {
  const capacity = star ? 2 : 1
  function landings(st, id, from) {
    const { q, enemy } = st
    return CELLS.flatMap(t => {
      if (!canStand(q, id, t) || (!star && (gap(t, enemy) !== 1 || !allowedStep(q, q.turn, id, from, t)))) return []
      const pos = relocate(q, id, t)
      if (!valid(pos)) return []
      const used = [...st.used, id]
      return [{ x: t, st: choices(st, used.length === capacity ? 'done' : 'action', {
        q: pos, used, notes: [...st.notes, name(from) + '→' + name(t)]
      }) }]
    })
  }
  function rescue(st, p) {
    return rescueCells(st.q, p, 3).flatMap(t => {
      const q = save(st.q, p.id, t)
      if (!valid(q)) return []
      const next = choices(st, 'action', { q, notes: [...st.notes, LETTER[p.t] + name(p.lost.sq) + '→' + name(t)] })
      return [{ x: t, st: star ? advance(next, st.pending.slice(1)) : next }]
    })
  }
  // Нельзя оставить игрока без продолжения, если вокруг места гибели нет допустимых клеток.
  function advance(st, pending) {
    const i = pending.findIndex(p => rescueCells(st.q, p, 3).some(t => valid(save(st.q, p.id, t))))
    return i < 0 ? choices(st, st.notes.length ? 'action' : 'from')
      : choices(st, 'save', { victim: pending[i], pending: [pending[i], ...pending.filter(p => p !== pending[i])] })
  }
  return series({
    key: star ? 'erased' : 'erase',
    root(S) {
      const st = { q: S.pos, used: [], notes: [] }
      return star ? advance(st, losses(S)) : choices(st, 'enemy')
    },
    say: (_, st) => st.phase === 'save' ? 'Спасите фигуру в пределах трёх клеток: ' + label(st.victim)
      : st.phase === 'to' && !star ? 'Пустое поле рядом с ' + name(st.enemy) : captions[st.phase],
    fin: (_, st) => st.phase === 'done' ? { q: st.q, then: true, note: st.notes.join(', ') } : null,
    kids(S, st) {
      const { phase, q } = st, c = q.turn
      switch (phase) {
        case 'enemy': return foes(q, c, 'pnbrqk').filter(x => movers(S).includes(x.id))
          .map(({ s }) => ({ x: s, st: choices(st, losses(S).length ? 'victim' : 'from', { enemy: s }) }))
        case 'victim': return [...losses(S).map(p => ({ x: 'v' + p.id, label: label(p), st: choices(st, 'save', { victim: p }) })),
          { x: 'skip', label: 'Только переместить фигуру', st: choices(st, 'from') }]
        case 'save': return rescue(st, st.victim)
        case 'action': return [finish(st), { x: 'move', label: 'Переместить фигуру', st: choices(st, 'from') }]
        case 'from': return own(q, c).filter(({ id }) => !st.used.includes(id) && (star ? !S.pos.pc[id].fate : source(q, id)))
          .map(({ s, id }) => ({ x: s, st: choices(st, 'to', { from: s, id }) }))
        case 'to': return landings(st, st.id, st.from)
        default: return []
      }
    }
  })
}
const cut = erase(false), star = erase(true)
const ready = (S, c, i) => S.unlock || (S.led.ready[c][i] <= S.led.played[c] + 1 && S.led.lock[c] <= S.led.played[c])
export default {
  powers: [forecast, cut, star],
  effects: { 'foresight.mark': { sticky: true } },
  labels: { 'foresight.mark': 'Эпитафия' },
  key: (S, c) => S.pos.turn === c ? JSON.stringify([movers(S), losses(S).map(p => [p.id, p.lost.sq, p.lost.by])]) : '',
  restore(S, c, both, X) {
    if (S.pos.turn !== c || !losses(S).length) return false
    // Обе программы судят о возможном спасении по открытым данным.
    return !!((markOf(S) && losses(S).some(p => p.lost.cause === 'capture' && movers(S).includes(p.lost.by))) ||
      (ready(S, c, 1) && cut.node(S, [], X)?.view.sq.some(s => cut.node(S, [s], X)?.view.opt?.some(o => o.v !== 'skip'))) ||
      (ready(S, c, 2) && (S.unlock || S.led.open[c]) && losses(S).some(p => rescueCells(S.pos, p, 3).some(t => valid(save(S.pos, p.id, t))))))
  }
}

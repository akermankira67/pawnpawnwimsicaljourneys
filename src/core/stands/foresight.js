// Набор foresight · King Crimson: прогноз (с бесплатным стиранием), вырезанный миг, развилка.
import { edit, qKill, qRevive, foes, adjacent, canStand, diedLastTurn, entry, addFx, inCheck, fixRights, name, LETTER, OPEN } from '../kit.js'

const other = c => (c === 'w' ? 'b' : 'w')
// Право стереть отмеченного врага в эту очередь: [{ f, s }].
const rights = S => {
  const c = S.pos.turn
  return S.pos.fx.flatMap(f => {
    if (f.kind !== 'foresight.erase' || f.owner !== c) return []
    const s = S.pos.at.indexOf(f.pid), p = S.pos.pc[f.pid]
    return s >= 0 && p && !p.fate && p.c !== c && p.t !== 'k' ? [{ f, s }] : []
  })
}

// Варианты стирания по праву «Прогноза».
const wipes = S => rights(S).map(({ s, f }) => {
  const q = edit(S.pos)
  qKill(q, f.pid, 'power', null)
  q.fx = q.fx.filter(x => x.eid !== f.eid)
  return entry(S, [s], fixRights(q), { then: true, free: true, note: 'стёрт ' + LETTER[S.pos.pc[f.pid].t] + name(s) })
}).filter(Boolean)
// Прогноз: открыто отметь врага на следующий ход соперника, затем обычный ход.
// Если он сдвинется и выживет, в начале своей следующей очереди его можно стереть до обычного хода (бесплатно).
// Стирание может снять начальный шах, но не дать шах; сама метка под шахом не ставится.
const forecast = {
  say: ['Отметьте врага', OPEN],
  freeNow: S => wipes(S).length > 0,
  list: S => {
    const c = S.pos.turn, erase = wipes(S)
    // Пока стирание возможно, кнопка умения бесплатна и предлагает только его.
    if (erase.length) return erase
    if (inCheck(S.pos, c)) return []
    return foes(S.pos, c).map(({ s, id }) => entry(S, [s], addFx(S, S.pos, 'foresight.mark', other(c), 1, { pid: id }), { then: true }))
  }
}

// Вырезанный миг: верни свою фигуру, погибшую в прошлую очередь соперника, на свободное поле рядом с местом гибели.
// Возврат — подготовка перед обычным ходом, поэтому шах он дать не может.
const cut = {
  say: ['Выберите поле для спасённой фигуры', OPEN],
  list: S => {
    const c = S.pos.turn
    return diedLastTurn(S.pos, c).flatMap(p => adjacent(p.lost.sq).filter(t => canStand(S.pos, p.id, t)).map(t => {
      const q = edit(S.pos)
      qRevive(q, p.id, t)
      return entry(S, [t], fixRights(q), { then: true, span: [p.lost.sq, t], note: LETTER[p.t] + name(t) })
    }))
  }
}

// Развилка — готовое умение ядра.
const fork = { core: 'fork' }

// Метка прогноза: в конце очереди соперника проверяем, сдвинулся ли враг и выжил ли он.
const mark = {
  penalty: true,
  end: (ctx, f) => {
    if (ctx.c !== f.of) return
    const p = ctx.q.pc[f.pid], was = ctx.base.pc[f.pid]
    if (!p || p.fate || !was) return
    const moved = ctx.base.at.indexOf(f.pid) !== ctx.q.at.indexOf(f.pid) || was.prev !== p.prev
    // Право живёт до конца следующей своей очереди владельца метки.
    if (moved) ctx.add('foresight.erase', f.owner, 1, { owner: f.owner, pid: f.pid })
  }
}

const timer = (S, c, i) => S.unlock || (S.led.ready[c][i] <= S.led.played[c] + 1 && S.led.lock[c] < S.led.played[c] + 1)

export default {
  powers: [forecast, cut, fork],
  effects: { 'foresight.mark': mark, 'foresight.erase': {} },
  labels: { 'foresight.mark': 'Прогноз', 'foresight.erase': 'Можно стереть' },
  // Вырезанный миг зависит от того, кто погиб в прошлую очередь соперника: этого не видно в позиции.
  key: (S, c) => (S.pos.turn === c ? diedLastTurn(S.pos, c).map(p => p.id + '@' + p.lost.sq).join() : ''),
  restore: (S, c) => S.pos.turn === c && timer(S, c, 1) && !!cut.list(S).some(Boolean)
}

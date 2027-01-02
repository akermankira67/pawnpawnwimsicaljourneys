import test from 'node:test'
import assert from 'node:assert/strict'
import * as M from '../src/core/match.js'
import * as P from '../src/core/powers.js'
import { sha256 } from '../src/core/sha256.js'
import { SET_KEYS, SETS } from '../src/core/sets.js'
import { Session, randomSet } from '../src/net/session.js'
import { sceneTime as vfxSceneTime } from '../src/ui/vfx-plan.js'

const copy = x => JSON.parse(JSON.stringify(x))

// Стол из двух сессий. log хранит всё, что ушло в канал: { from, m }.
function table({ tc = null, hostColor = 'w', sets = null, mode = 'power', picks, scenes, sceneTime } = {}) {
  const w = { t: 0, log: [] }
  let queue = []
  const mk = i => ({ send: m => { m = copy(m); w.log.push({ from: i, m }); queue.push([1 - i, m]) } })
  const T = [mk(0), mk(1)]
  const now = () => w.t
  w.step = () => { const [to, m] = queue.shift(); T[to].onMessage(m) }
  w.flush = () => { while (queue.length) w.step() }
  w.queue = () => queue
  w.drop = () => { queue = [] }
  w.link = up => { if (!up) queue = []; T[0].onStatus(up); T[1].onStatus(up); if (up) w.flush() }
  w.inject = (to, m) => { T[to].onMessage(m); w.flush() }
  w.host = new Session({ role: 'host', transport: T[0], name: 'Аня', mode, picks, scenes, sceneTime, tc, hostColor, now })
  w.guest = new Session({ role: 'guest', transport: T[1], name: 'Боря', sceneTime, now })
  w.revive = (side, saved) => { w[side] = new Session({ role: side, transport: T[side === 'host' ? 0 : 1], name: 'Снова', sceneTime, now, saved: copy(saved) }) }
  w.side = c => (w.host.color === c ? w.host : w.guest)
  w.move = act => {
    w.t += 1000
    const s = w.host.myTurn ? w.host : w.guest
    w.t += s.sceneLeft
    assert.ok(s.move(act), JSON.stringify(act))
    return s
  }
  w.play = (...acts) => acts.forEach(a => { w.move(a); w.flush(); w.same() })
  w.pick = (white, black) => { w.side('w').pick(white); w.side('b').pick(black); w.flush() }
  w.same = () => {
    const [a, b] = [w.host, w.guest]
    assert.equal(a.waiting, false); assert.equal(b.waiting, false)
    assert.deepEqual(a.match.moves.map(M.actKey), b.match.moves.map(M.actKey))
    assert.deepEqual(M.view(a.match).board, M.view(b.match).board)
    assert.equal(M.turnOf(a.match), M.turnOf(b.match))
    assert.deepEqual(a.match.result, b.match.result)
    assert.deepEqual(a.score, b.score)
    assert.deepEqual(a.match.moves.map(m => m.grace), b.match.moves.map(m => m.grace))
  }
  if (sets) { w.link(true); w.pick(...sets) }
  return w
}
const at = (s, name) => M.view(s.match).board['abcdefgh'.indexOf(name[0]) + (name[1] - 1) * 8]

// Белые минируют e4, чёрные минируют d5: перед взятием всё готово.
const WHITE_MINE = ['e2e4', 'd7d5', 'a2a3', 'a7a6', 'h2h3', 'h7h6', { p: 0, k: [28, 'b1c3'] }]
const BLACK_MINE = ['e2e4', 'd7d5', 'a2a3', 'a7a6', 'h2h3', 'h7h6', 'a3a4', { p: 0, k: [35, 'b8c6'] }]

// В сообщениях владельца мины нет ни клетки, ни соли.
function sealed(w, owner, upTo = w.log.length) {
  const salts = Object.values(owner.secrets).map(x => x.s), from = owner.role === 'host' ? 0 : 1
  assert.ok(salts.length)
  for (const { m } of w.log.slice(0, upTo).filter(x => x.from === from)) {
    const text = JSON.stringify(m)
    for (const s of salts) assert.ok(!text.includes(s), 'соль утекла: ' + m.t)
    const acts = [m.act, ...(m.state?.snap?.moves ?? [])].filter(a => a?.h)
    for (const a of acts) { assert.equal(a.k[0], null); assert.equal(a.s, undefined) }
    assert.ok(!/"secrets"|"sq"/.test(text))
  }
}

// Что соперник стороны s узнал из канала: набор и его соль не должны встретиться ни разу.
function hidden(w, s) {
  const text = JSON.stringify(w.log.filter(x => x.from === (s.role === 'host' ? 0 : 1)).map(x => x.m)), { set, s: salt } = s.draft.mine
  assert.ok(!text.includes(set) && !text.includes(salt), 'набор утёк: ' + set)
  const foe = s === w.host ? w.guest : w.host
  if (foe.match) assert.equal(foe.match.power.sets[s.color], null)
  assert.ok(!JSON.stringify(foe.save()).includes(salt))
}

test('выбор наборов: партия начинается по хешам, наборы остаются скрытыми', () => {
  for (const first of ['host', 'guest']) {
    const w = table(); w.link(true)
    assert.equal(w.host.phase, 'draft'); assert.equal(w.guest.phase, 'draft'); assert.equal(w.guest.mode, 'power')
    assert.equal(w.host.match, null); assert.equal(w.guest.move('e2e4'), false)
    const a = w[first], b = w[first === 'host' ? 'guest' : 'host']
    assert.equal(a.pick('нет такого'), false); assert.equal(a.pick('__proto__'), false)
    assert.ok(a.pick('charge')); assert.equal(a.pick('gates'), false, 'передумать нельзя'); w.flush()
    w.link(false); w.link(true)
    assert.equal(b.draft.theirs.h, a.draft.mine.h); hidden(w, a)
    assert.ok(b.pick('gravity')); w.flush()
    assert.equal(w.host.phase, 'play'); assert.equal(w.guest.phase, 'play')
    assert.equal(a.match.power.sets[a.color], 'charge'); assert.equal(b.match.power.sets[b.color], 'gravity')
    w.play('e2e4', 'e7e5', 'a2a3', 'a7a6'); w.link(false); w.link(true); w.same()
    w.host.status(false); w.host.status(true); w.flush(); w.same()
    hidden(w, a); hidden(w, b)
  }
})
test('чужой хеш, копия нашего и снимок с раскрытым без доказательства набором отвергаются', () => {
  const c = table(); c.link(true); c.host.pick('charge'); c.drop()
  c.inject(0, { t: 'pick', no: 1, n: 0, h: c.host.draft.mine.h })
  assert.equal(c.host.error, 'state'); assert.equal(c.host.draft.theirs, null)

  const s = 'ab'.repeat(16), g = table(); g.link(true); g.guest.pick('repair'); g.flush()
  const own = g.guest.draft.mine, h = { gates: sha256(s + ':gates'), shift: sha256(s + ':shift') }
  g.inject(1, { t: 'pick', no: 1, n: 0, h: h.shift })
  const state = { snap: { tc: null, moves: [], moveClocks: [], clocks: null, result: null, power: { hash: { w: h.shift, b: own.h }, open: { w: null, b: null } } }, mode: 'power', picks: 'choose', phase: 'play', matchNo: 1, hostColor: 'w', score: { host: 0, guest: 0 } }
  for (const power of [{ sets: { w: 'shift', b: 'repair' } }, { hash: { w: h.gates, b: own.h }, open: { w: null, b: null } }, { hash: { w: h.shift, b: h.gates }, open: { w: null, b: null } }, { hash: { w: h.shift, b: own.h } },
    { hash: { w: h.shift, b: own.h }, open: { w: { set: 'shift', at: 0 }, b: null } }, { hash: { w: h.shift, b: own.h }, open: { w: { set: 'gates', s, at: 0 }, b: null } }, { hash: { w: h.shift, b: own.h }, open: { w: { set: 'shift', s, at: 3 }, b: null } }, { hash: { w: h.shift, b: own.h }, open: { w: null, b: null }, sets: { w: 'shift', b: null } }]) {
    g.guest.error = null
    g.inject(1, { t: 'sync', state: { ...state, snap: { ...state.snap, power } } })
    assert.equal(g.guest.phase, 'draft', JSON.stringify(power)); assert.equal(g.guest.error, 'state')
  }
  g.inject(1, { t: 'sync', state }); assert.equal(g.guest.phase, 'play'); assert.equal(g.guest.match.power.sets.w, null)
})
test('первое умение раскрывает набор, чужое раскрытие сверяется с хешем', () => {
  for (const hostColor of ['w', 'b']) {
    const w = table({ hostColor, sets: ['gates', 'gravity'] }), a = w.side('w'), b = w.side('b'), got = []
    b.on((type, x) => type === 'reveal' && got.push(x)); a.on((type, x) => type === 'reveal' && got.push(x))
    w.play('e2e4', 'e7e5', 'a2a3', 'a7a6', 'h2h3', 'h7h6'); hidden(w, a); hidden(w, b); assert.equal(got.length, 0)
    const act = { p: 0, k: [1, 19] }, salt = a.draft.mine.s, to = b.role === 'host' ? 0 : 1
    for (const reveal of [undefined, { set: 'gates' }, { set: 'gates', s: 'ab'.repeat(16) }, { set: 'shift', s: salt }, { set: '__proto__', s: salt }, { set: 'gates', s: {} }, 5]) {
      w.inject(to, { t: 'move', no: 1, n: 6, act: { ...act, reveal } })
      assert.equal(b.match.moves.length, 6); assert.equal(b.match.power.sets.w, null)
    }
    w.inject(to, { t: 'move', no: 1, n: 6, act: { m: 'b1c3', reveal: { set: 'gates', s: salt } } }); assert.equal(b.match.moves.length, 6)
    w.play(act)
    assert.deepEqual(got.map(x => [x.color, x.set]), [['w', 'gates'], ['w', 'gates']]); assert.equal(b.match.power.sets.w, 'gates')
    hidden(w, b); w.link(false); w.link(true); w.same(); assert.equal(b.match.power.sets.w, 'gates'); hidden(w, b)
    w.play('d7d6'); assert.equal(got.length, 2)
  }
})
test('раскрытие без повода с неверной солью отвергается, верное принимается', () => {
  const w = table({ sets: ['gates', 'gravity'] }); w.play('e2e4')
  const { set, s } = w.host.draft.mine
  for (const m of [{ set, s: 'ab'.repeat(16) }, { set: 'shift', s }, { set }, { set: {}, s: [] }, { set, s, mated: true }]) {
    w.guest.error = null; w.inject(1, { t: 'reveal', no: 1, n: 1, ...m })
    assert.equal(w.guest.error, 'state', JSON.stringify(m)); assert.equal(w.guest.match.power.sets.w, null); assert.equal(w.guest.match.result, null)
  }
  w.inject(1, { t: 'reveal', no: 1, n: 1, set, s }); assert.equal(w.guest.match.power.sets.w, 'gates'); w.same()
})
test('мат и пат стороне со скрытым набором доходят до обоих одинаково', () => {
  const mate = ['f2f3', 'e7e5', 'g2g4', 'd8h4']
  for (const hostColor of ['w', 'b']) for (const lost of ['', 'ход', 'ответ', 'проигравший', 'победитель']) {
    const w = table({ hostColor, sets: ['shift', 'gravity'], tc: { base: 60, inc: 0 } }), a = w.side('w'), b = w.side('b')
    w.play(...mate.slice(0, 3)); w.move(mate[3])
    assert.equal(b.match.result, null, 'мат решает программа проигравшего')
    if (lost === 'ответ') w.step()
    if (lost === 'проигравший' || lost === 'победитель') { const s = lost === 'победитель' ? b : a; w.step(); w.drop(); s.status(false); s.status(true) } else if (lost) { w.drop(); w.link(false); w.link(true) }
    w.flush(); w.same()
    assert.deepEqual(a.match.result, { winner: 'b', kind: 'checkmate' }, lost)
    for (const s of [a, b]) assert.deepEqual(s.match.power.sets, { w: 'shift', b: 'gravity' })
    assert.equal(a.score[b.role], 1)
    w.link(false); w.link(true); w.same()
  }
})
test('ложное признание мата отвергается', () => {
  const w = table({ sets: ['shift', 'gravity'] }); w.play('e2e4', 'e7e5')
  const { set, s } = w.host.draft.mine
  w.inject(1, { t: 'reveal', no: 1, n: 2, set, s, mated: true })
  assert.equal(w.guest.match.result, null); assert.equal(w.guest.error, 'state'); assert.equal(w.guest.score.guest, 0)
  w.play('g1f3')
})
test('в конце партии раскрываются оба набора: сдача, ничья, время, уход', () => {
  const ends = {
    resign: w => { w.guest.resign(); w.flush() },
    agreement: w => { w.guest.offer('draw'); w.flush(); w.host.accept(); w.flush() },
    time: w => { w.t += 70000; w.side('w').tick(); w.flush() },
    abandon: w => { w.link(false); w.t += 60000; w.guest.claim(); w.link(true) }
  }
  for (const hostColor of ['w', 'b']) for (const [kind, end] of Object.entries(ends)) {
    const w = table({ hostColor, sets: ['shift', 'gravity'], tc: { base: 60, inc: 0 } }); w.play('e2e4', 'e7e5')
    hidden(w, w.host); hidden(w, w.guest)
    end(w); w.same(); assert.equal(w.host.match.result.kind, kind)
    for (const s of [w.host, w.guest]) { assert.deepEqual(s.match.power.sets, { w: 'shift', b: 'gravity' }); assert.ok(M.toPgn(s.match).includes(`Наборы: ${SETS.shift.name} и ${SETS.gravity.name}`)) }
    const saved = copy(w.host.save()); w.link(false); w.revive('host', saved); w.link(true); w.same(); assert.equal(w.host.match.power.sets.b, 'gravity')
  }
})
test('мало материала: наборы раскрываются сами, исход и счёт одинаковы', () => {
  // Позиция подставлена напрямую: король против короля с пешкой, которую сейчас возьмут.
  for (const [white, kind] of [['shift', 'material'], ['repair', null]]) for (const hostColor of ['w', 'b']) {
    const w = table({ hostColor, sets: [white, 'gravity'], tc: { base: 60, inc: 0 } })
    for (const s of [w.host, w.guest]) {
      const S = s.match.states[0]
      s.match.states[0] = P.newGame({ sets: S.sets, hash: S.hash, fen: '4k3/8/8/8/8/8/3pK3/8 w - - 0 1', lost: [{ c: 'w', t: 'p', home: 'a2' }] })
    }
    w.move('e2d2'); w.flush(); w.same()
    for (const s of [w.host, w.guest]) assert.deepEqual(s.match.power.sets, { w: white, b: 'gravity' })
    assert.equal(w.host.match.result?.kind ?? null, kind)
    if (!kind) w.play('e8e7')
  }
})
test('соперник не раскрывает набор: часы стоят, через минуту можно закончить', () => {
  const w = table({ sets: ['shift', 'gravity'], tc: { base: 60, inc: 0 } })
  for (const s of [w.host, w.guest]) { const S = s.match.states[0]; s.match.states[0] = P.newGame({ sets: S.sets, hash: S.hash, fen: '4k3/8/8/8/8/8/3pK3/8 w - - 0 1' }) }
  w.move('e2d2'); w.drop()
  assert.equal(w.host.match.result, null); assert.equal(w.host.canClaim, false)
  w.t += 60000; assert.equal(w.host.canClaim, true); assert.equal(M.remaining(w.host.match, 'b', w.t), 60000)
})
test('исход по времени уточняется, когда раскрыт набор победителя', () => {
  const w = table({ sets: ['repair', 'gravity'], tc: { base: 60, inc: 0 } })
  for (const s of [w.host, w.guest]) { const S = s.match.states[0]; s.match.states[0] = P.newGame({ sets: S.sets, hash: S.hash, fen: '4k3/r7/8/8/8/8/3K4/8 w - - 0 1', lost: [{ c: 'w', t: 'p', home: 'a2' }] }) }
  w.play('d2d3', 'e8e7', 'd3d2'); w.t += 60000
  w.guest.tick(); w.flush(); w.same()
  assert.deepEqual(w.guest.match.result, { winner: 'w', kind: 'time' }, 'белые ещё могли вернуть пешку')
  assert.deepEqual(w.guest.score, { host: 1, guest: 0 })
})
test('ходы и умения доходят до соперника', () => {
  const w = table({ sets: ['gates', 'gravity'] })
  w.play('e2e4', 'e7e5', 'a2a3', 'a7a6', 'h2h3', 'h7h6', { p: 0, k: [1, 19] }, 'd7d6')
  assert.equal(at(w.guest, 'd3'), 'N'); assert.equal(at(w.guest, 'b1'), null)
  assert.equal(w.guest.match.moves[6].san, w.host.match.moves[6].san)
  assert.equal(M.rows(w.guest.match).length, 4)
})
test('мина срабатывает у обоих одинаково, секрет не уходит до взрыва', () => {
  for (const hostColor of ['w', 'b']) for (const black of [false, true]) {
    const w = table({ hostColor, sets: black ? ['shift', 'charge'] : ['charge', 'shift'], tc: { base: 60, inc: 1 } })
    w.play(...(black ? BLACK_MINE : WHITE_MINE))
    const owner = w.side(black ? 'b' : 'w'), foe = w.side(black ? 'w' : 'b'), hit = black ? 'e4d5' : 'd5e4'
    assert.equal(Object.keys(owner.secrets).length, 1); assert.deepEqual(foe.secrets, {})
    w.link(false); w.link(true); w.same(); sealed(w, owner)
    const n = owner.match.moves.length, before = w.log.length
    w.move(hit)
    assert.equal(foe.waiting, true); assert.equal(foe.move('a1a2'), false); assert.equal(foe.match.moves.length, n)
    const clock = foe.match.clocks[foe.color]
    w.t += 7000
    assert.equal(M.remaining(foe.match, foe.color, w.t), clock, 'ожидание не тратит время')
    w.flush(); w.same(); sealed(w, owner, before + 1)
    for (const s of [w.host, w.guest]) { assert.equal(at(s, hit.slice(2)), null); assert.equal(at(s, hit.slice(0, 2)), null); assert.equal(s.match.moves.at(-1).act.x, 1) }
    assert.equal(foe.match.clocks[foe.color], owner.match.clocks[foe.color])
    w.link(false); w.link(true); w.same()
  }
})
test('взятие другой пешки: ответ «мины нет», партия идёт дальше', () => {
  const w = table({ sets: ['charge', 'shift'] })
  w.play(...WHITE_MINE.slice(0, 6), { p: 0, k: [15 - 6, 'b1c3'] }, 'd5e4')
  assert.equal(at(w.guest, 'e4'), 'p'); assert.equal(w.guest.match.moves.at(-1).act.x, 0)
  sealed(w, w.host)
  w.play('c3e4', 'g8f6'); w.link(false); w.link(true); w.same()
})
test('неверный ответ про мину не портит партию', () => {
  for (const bad of [{ x: 1, v: { id: 1, s: 'ab' } }, { x: 1 }, { x: 5 }, { x: 1, v: { __proto__: null, id: [], s: {} } }, {}]) {
    const w = table({ sets: ['charge', 'shift'] }); w.play(...WHITE_MINE)
    w.move('d5e4'); w.drop()
    w.inject(1, { t: 'mine', no: 1, n: 7, ...bad })
    assert.equal(w.guest.waiting, false); w.same()
    if (w.guest.myTurn) w.play('d5e4')
    assert.equal(at(w.guest, 'e4'), null)
  }
})
test('обрыв во время ожидания: ход либо у обоих, либо ни у кого', () => {
  for (const hostColor of ['w', 'b']) for (const black of [false, true]) for (const lost of ['ход', 'ответ', 'ответ и следующий ход', 'только нападавший', 'только владелец']) {
    const w = table({ hostColor, sets: black ? ['shift', 'charge'] : ['charge', 'shift'], tc: { base: 60, inc: 0 } })
    w.play(...(black ? BLACK_MINE : WHITE_MINE))
    const owner = w.side(black ? 'b' : 'w'), foe = w.side(black ? 'w' : 'b'), hit = black ? 'e4d5' : 'd5e4', n = owner.match.moves.length
    w.move(hit)
    if (lost !== 'ход') w.step()
    if (lost === 'ответ и следующий ход') { w.t += 1000; assert.ok(owner.move(black ? 'g8f6' : 'g1f3')) }
    if (lost.startsWith('только')) {
      const s = lost === 'только владелец' ? owner : foe
      w.drop(); s.status(false); w.t += 9000; s.status(true); w.flush()
    } else { w.drop(); w.link(false); w.t += 5000; w.link(true) }
    w.same()
    const label = [hostColor, black, lost].join(' ')
    if (owner.match.moves.length === n) w.play(hit)
    assert.equal(at(foe, hit.slice(2)), null, label); assert.equal(at(owner, hit.slice(2)), null, label)
    if (owner.myTurn) w.play(black ? 'g8f6' : 'g1f3')
    else w.play(black ? 'g1f3' : 'g8f6')
  }
})
test('сдача и предложения во время ожидания', () => {
  const w = table({ sets: ['charge', 'shift'] }); w.play(...WHITE_MINE)
  w.move('d5e4'); assert.equal(w.guest.offer('draw'), false)
  w.guest.resign(); w.flush(); w.same()
  assert.deepEqual(w.host.match.result, { winner: 'w', kind: 'resign' }); assert.deepEqual(w.host.score, { host: 1, guest: 0 })
})
test('владелец молчит про мину: через минуту можно закончить партию', () => {
  const w = table({ sets: ['charge', 'shift'] }); w.play(...WHITE_MINE)
  w.move('d5e4'); w.drop(); assert.equal(w.guest.canClaim, false)
  w.t += 60000; assert.equal(w.guest.canClaim, true); w.guest.claim()
  assert.deepEqual(w.guest.match.result, { winner: 'b', kind: 'abandon' }); assert.equal(w.guest.waiting, false)
})

test('случайные наборы: выпадают сами, партия начинается без выбора, реванш раздаёт заново', () => {
  for (const hostColor of ['w', 'b']) {
    const w = table({ hostColor, picks: 'random', tc: { base: 60, inc: 0 } }), got = { host: [], guest: [] }, params = []
    for (const side of ['host', 'guest']) w[side].on((type, x) => type === 'draft' && x?.dealt && got[side].push(x.dealt))
    w.guest.on(type => type === 'peer' && params.push([w.guest.picks, w.guest.mode, w.guest.phase]))
    w.link(true); w.same()
    assert.deepEqual(params, [['random', 'power', null]], 'гость видит условия до начала')
    for (const side of ['host', 'guest']) {
      const s = w[side]
      assert.equal(s.phase, 'play'); assert.equal(s.picks, 'random'); assert.deepEqual(got[side], [s.draft.mine.set])
      assert.equal(s.match.power.sets[s.color], s.draft.mine.set); assert.equal(s.match.power.sets[s === w.host ? w.guest.color : w.host.color], null)
    }
    if (w.host.draft.mine.set !== w.guest.draft.mine.set) { hidden(w, w.host); hidden(w, w.guest) }
    w.play('e2e4', 'e7e5')
    const salts = [w.host.draft.mine.s, w.guest.draft.mine.s]
    for (const side of ['host', 'guest']) { const saved = w[side].save(); assert.equal(saved.picks, 'random'); w.link(false); w.revive(side, saved); w.link(true); w.same() }
    w.host.resign(); w.flush(); w.guest.offer('rematch'); w.flush(); w.host.accept(); w.flush(); w.same()
    for (const s of [w.host, w.guest]) { assert.equal(s.matchNo, 2); assert.equal(s.phase, 'play'); assert.equal(s.picks, 'random'); assert.ok(!salts.includes(s.draft.mine.s)); assert.equal(s.match.moves.length, 0) }
  }
})
test('случайные наборы: выбрать вручную или подменить настройку нельзя, обрыв не раздаёт заново', () => {
  const w = table({ picks: 'random' }); w.host.status(true); w.guest.status(true)
  while (w.host.phase !== 'draft') w.step()
  assert.equal(w.host.pick('gates'), false)
  const { mine } = w.host.draft, saved = w.host.save(); w.link(false); w.revive('host', saved); w.link(true); w.same()
  assert.deepEqual(w.host.draft.mine, mine)
  const state = copy(w.host.pack())
  for (const picks of ['choose', undefined, 'all']) { w.guest.error = null; w.inject(1, { t: 'sync', state: { ...state, picks } }); assert.equal(w.guest.error, 'state') }
  const c = table({ picks: 'что-то' }); c.link(true)
  for (const s of [c.host, c.guest]) { assert.equal(s.picks, 'choose'); assert.equal(s.phase, 'draft'); assert.equal(s.draft.mine, null) }
  c.pick('gates', 'shift'); c.same()
})
test('случайный набор выпадает равновероятно', () => {
  const seen = Object.fromEntries(SET_KEYS.map(k => [k, 0]))
  const total = 1000 * SET_KEYS.length // по 1000 на набор при любом их числе
  for (let i = 0; i < total; i++) seen[randomSet()]++
  for (const [k, n] of Object.entries(seen)) assert.ok(Math.abs(n - 1000) <= 120, k + ' ' + n)
  assert.equal(Object.values(seen).reduce((a, b) => a + b), total)
})

// Самая придирчивая длительность: зависит от всего, что передано. Любое различие сторон станет расхождением.
const sorted = x => (Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, sorted(x[k])])) : x)
const strict = x => parseInt(sha256(JSON.stringify(sorted(copy(x)))).slice(0, 6), 16) % 8001
const PAUSE = { scenes: 'pause', sceneTime: strict, tc: { base: 600, inc: 1 } }

test('пауза на сцену: часы стоят ровно grace у обеих сторон, ходить рано нельзя', () => {
  for (const mode of ['classic', 'power']) {
    const w = table({ mode, scenes: 'pause', sceneTime: ({ rec }) => (rec.captured ? 2400 : 0), tc: { base: 60, inc: 0 } }), seen = []
    w.guest.on(type => type === 'peer' && seen.push(w.guest.scenes))
    w.link(true); assert.deepEqual(seen, ['pause'])
    if (mode === 'power') w.pick('shift', 'gates')
    w.play('e2e4', 'd7d5'); w.move('e4d5'); w.flush()
    const t = w.t
    for (const s of [w.host, w.guest]) {
      const left = at => M.remaining(s.match, 'b', t + at)
      assert.equal(s.match.moves.at(-1).grace, 2400); assert.equal(s.sceneLeft, 2400)
      assert.equal(left(2400), 60000); assert.equal(left(2401), 59999); assert.equal(left(3400), 59000)
      assert.equal(M.remaining(s.match, 'w', t + 9000), s.match.clocks.w)
    }
    w.t += 2399; assert.equal(w.guest.move('d8d5'), false)
    w.t += 1; assert.equal(w.guest.move('d8d5'), true); w.flush(); w.same(); assert.equal(w.host.match.clocks.b, 60000)
    w.t += 2400 + 60000; w.host.tick(); w.flush(); w.same(); assert.equal(w.host.match.result.kind, 'time')
  }
})
test('пауза на сцену: обрыв, перезапуск и возврат хода', () => {
  const w = table({ sets: ['shift', 'gates'], scenes: 'pause', sceneTime: () => 3000, tc: { base: 60, inc: 0 } })
  w.play('e2e4', 'e7e5', 'g1f3'); w.t += 1000
  w.link(false); w.t += 20000; assert.equal(w.guest.sceneLeft, 2000, 'сцена ждёт связи'); w.link(true); w.same()
  assert.equal(w.guest.sceneLeft, 2000); assert.equal(M.remaining(w.host.match, 'b', w.t + 2500), 59500)
  for (const side of ['host', 'guest']) { const saved = w[side].save(); w.link(false); w.t += 5000; w.revive(side, saved); assert.equal(w[side].scenes, 'pause'); w.link(true); w.same(); assert.equal(w[side].sceneLeft, 2000) }
  w.play('b8c6'); undo(w, w.guest)
  assert.equal(w.guest.sceneLeft, 0); assert.equal(w.host.sceneLeft, 0); assert.equal(w.host.match.moves.length, 3)
  w.play('g8f6'); w.host.resign(); w.flush(); w.guest.offer('rematch'); w.flush(); w.host.accept(); w.flush()
  w.pick('gates', 'shift'); w.same()
  for (const s of [w.host, w.guest]) { assert.equal(s.scenes, 'pause'); assert.equal(s.match.scenes, 'pause'); assert.equal(s.sceneLeft, 0) }
  w.play('e2e4'); assert.equal(w.guest.sceneLeft, 3000)
})
test('пауза на сцену: длительность одинакова, несмотря на тайные наборы, мины и мат', () => {
  for (const hostColor of ['w', 'b']) {
    const m = table({ ...PAUSE, hostColor, sets: ['charge', 'shift'] }); m.play(...WHITE_MINE, 'd5e4', 'g1f3'); m.link(false); m.link(true); m.same()
    const b = table({ ...PAUSE, hostColor, sets: ['shift', 'charge'] }); b.play(...BLACK_MINE); b.move('e4d5'); b.step(); b.drop(); b.link(false); b.link(true); b.same()
    const f = table({ ...PAUSE, hostColor, sets: ['foresight', 'shift'] }); f.play(...LOSSES, { p: 2, k: [20, 'go', 'b1c3'] }, 'g8f6')
    const x = table({ ...PAUSE, hostColor, sets: ['shift', 'gravity'] }); x.play('f2f3', 'e7e5', 'g2g4', 'd8h4'); x.link(false); x.link(true); x.same()
    assert.equal(x.host.match.result.kind, 'checkmate')
    for (const w of [m, b, f, x]) for (const s of [w.host, w.guest]) assert.equal(s.error, null)
  }
})
test('чужой grace сверяется: подмена в ходе, ответе о мине и снимке отвергается', () => {
  const w = table({ sets: ['charge', 'shift'], scenes: 'pause', sceneTime: () => 500 }); w.play('e2e4')
  for (const grace of [0, 499, 8000, -1, '500', null, undefined, {}]) {
    w.host.error = null; w.inject(0, { t: 'move', no: 1, n: 1, act: { m: 'e7e5' }, grace })
    assert.equal(w.host.error, 'state'); assert.equal(w.host.match.moves.length, 1)
  }
  w.play('e7e5')
  const state = copy(w.host.pack()), before = w.guest.match
  for (const spoil of [s => { s.graces[0] = 501 }, s => { s.graces.pop() }, s => { delete s.graces }, s => { s.graces = '55' }, s => { s.held = 501 }, s => { s.held = -1 }, s => { s.scenes = 'skip' }, s => { delete s.scenes; delete s.graces; delete s.held }]) {
    const bad = copy(state); spoil(bad.snap); w.guest.error = null
    w.inject(1, { t: 'sync', state: bad }); assert.equal(w.guest.error, 'state', String(spoil)); assert.equal(w.guest.match, before)
  }
  w.guest.error = null; w.inject(1, { t: 'sync', state: { ...state, scenes: 'skip' } }); assert.equal(w.guest.error, 'state')

  const mine = table({ sets: ['charge', 'shift'], scenes: 'pause', sceneTime: () => 500 }); mine.play(...WHITE_MINE)
  mine.move('d5e4'); mine.step(); const reply = mine.queue()[0][1]; mine.drop()
  mine.inject(1, { ...reply, grace: 501 }); assert.equal(mine.guest.error, 'state'); assert.equal(mine.guest.match.moves.length, 7)

  const old = table({ scenes: 'pause' }); old.host.status(true); old.inject(0, { t: 'hello', v: 3, role: 'guest', name: 'x', state: null }); assert.equal(old.host.error, 'version')
})

// Белые теряют ферзя, коня и пешку за семь своих ходов: звезда открыта с восьмого.
const LOSSES = ['h2h3', 'h7h6', 'g2g3', 'g7g6', 'b2b3', 'b7b6', 'e2e4', 'd7d5', 'd1g4', 'c8g4', 'g1f3', 'g4f3', 'a2a3', 'f3e4']
test('Эпитафия: тайна до ответа, проверка после переподключения', () => {
  for (const hostColor of ['w', 'b']) {
    const w = table({ ...PAUSE, hostColor, sets: ['foresight', 'shift'] })
    const a = w.side('w'), b = w.side('b')
    w.play(...WHITE_MINE.slice(0, 6), { p: 0, k: [35, 'b1c3'] })
    const mark = s => M.current(s.match).pos.fx.find(f => f.kind === 'foresight.mark')
    assert.ok(mark(a).pid)
    assert.equal(mark(b).pid, null)
    w.play('d5e4')
    w.link(false); w.link(true); w.same()
    sealed(w, a)
    const S = M.current(a.match), other = M.current(b.match)
    const rescue = P.next(S, 0).opt.find(o => o.v.startsWith('r')).v
    const act = { p: 0, k: [rescue, 20, 'g1f3'] }
    assert.equal(P.apply(other, { ...act, s: 'wrong' }), null)
    w.play(act)
    assert.equal(at(b, 'e3'), 'P')
    assert.equal(at(b, 'e4'), 'p')
    w.link(false); w.link(true); w.same()
  }
})
test('сохранение во время выбора наборов', () => {
  for (const side of ['host', 'guest']) {
    const w = table(); w.link(true)
    w[side].pick('charge'); w.flush()
    const saved = copy(w[side].save()); assert.equal(saved.phase, 'draft'); assert.equal(saved.mode, 'power')
    const other = side === 'host' ? 'guest' : 'host'
    w.link(false); w.revive(side, saved)
    assert.equal(w[side].phase, 'draft'); assert.equal(w[side].draft.mine.set, 'charge')
    assert.equal(w[other].pick('shift'), true, 'выбирать можно и без связи')
    w.link(true)
    assert.equal(w[side].phase, 'play'); assert.equal(w[other].phase, 'play'); w.same()
    assert.equal(w[side].match.power.sets[w[side].color], 'charge'); hidden(w, w[side]); hidden(w, w[other])
  }
})
test('сохранение в игре: своя мина не теряется', () => {
  for (const hostColor of ['w', 'b']) {
    const w = table({ hostColor, sets: ['charge', 'shift'] }); w.play(...WHITE_MINE)
    const owner = w.side('w'), side = owner.role, saved = copy(owner.save()), salt = Object.values(owner.secrets)[0].s
    assert.ok(!JSON.stringify(saved.snap).includes(salt), 'снимок отдельно от секретов')
    w.link(false); w.revive(side, saved); w.link(true); w.same()
    assert.equal(w[side].match.moves[6].act.k[0], 28)
    sealed(w, w[side])
    w.play('d5e4'); assert.equal(at(w.host, 'e4'), null); assert.equal(at(w.guest, 'e4'), null)
  }
})
test('перезапуск до и после раскрытия: свой набор помним, чужой не выдаём', () => {
  for (const side of ['host', 'guest']) for (const n of [6, 7]) {
    const w = table({ hostColor: side === 'host' ? 'w' : 'b', sets: ['gates', 'gravity'] })
    w.play(...['e2e4', 'e7e5', 'a2a3', 'a7a6', 'h2h3', 'h7h6', { p: 0, k: [1, 19] }].slice(0, n))
    for (const s of [side, side === 'host' ? 'guest' : 'host']) { const saved = w[s].save(); w.link(false); w.revive(s, saved); w.link(true); w.same() }
    const a = w[side], b = side === 'host' ? w.guest : w.host
    assert.equal(a.match.power.sets.w, 'gates'); assert.equal(b.match.power.sets.w, n === 7 ? 'gates' : null); assert.equal(a.match.power.sets.b, null)
    if (n === 6) { hidden(w, a); w.play({ p: 0, k: [1, 19] }) }
    hidden(w, b); w.play({ p: 0, k: [19, 'd7d6'] }); assert.equal(a.match.power.sets.b, 'gravity')
  }
})
test('мина на коне: клетка скрыта, взявшая пешка гибнет у обоих', () => {
  for (const hostColor of ['w', 'b']) {
    const w = table({ hostColor, sets: ['charge', 'shift'] })
    w.play('e2e4', 'd7d5', 'a2a3', 'a7a6', 'h2h3', 'h7h6', { p: 0, k: [1, 'b1c3'] }, 'd5d4', 'a3a4')
    const owner = w.side('w'), foe = w.side('b')
    assert.equal(M.current(foe.match).pos.fx.find(f => f.kind === 'mine').pid, null)
    sealed(w, owner)
    w.play('d4c3')
    for (const s of [owner, foe]) { assert.equal(at(s, 'c3'), null); assert.equal(at(s, 'd4'), null) }
    assert.equal(w.host.match.moves.at(-1).act.x, 1)
  }
})
test('секрет мины потерян: взрыва нет, партия продолжается', () => {
  const w = table({ sets: ['charge', 'shift'] }); w.play(...WHITE_MINE)
  const saved = { ...copy(w.host.save()), secrets: {} }
  w.link(false); w.revive('host', saved); w.link(true); w.same()
  w.play('d5e4', 'c3e4', 'g8f6'); assert.equal(w.guest.match.moves[7].act.x, 0)
  w.link(false); w.link(true); w.same()
})
test('реванш снова начинается с выбора', () => {
  const w = table({ sets: ['charge', 'shift'] }); w.play(...WHITE_MINE)
  w.host.resign(); w.flush(); w.same()
  w.guest.offer('rematch'); w.flush(); w.host.accept(); w.flush()
  for (const s of [w.host, w.guest]) { assert.equal(s.phase, 'draft'); assert.equal(s.match, null); assert.equal(s.matchNo, 2); assert.deepEqual(s.draft, { mine: null, theirs: null }); assert.deepEqual(s.secrets, {}) }
  assert.equal(w.host.color, 'b'); assert.deepEqual(w.guest.score, { host: 0, guest: 1 })
  w.link(false); w.link(true)
  w.pick('repair', 'pause'); w.same()
  assert.deepEqual(w.guest.match.power.sets, { w: 'repair', b: null }); assert.deepEqual(w.host.match.power.sets, { w: null, b: 'pause' }); w.play('e2e4')
  w.log.splice(0, w.log.findIndex(x => x.m.t === 'pick' && x.m.no === 2)); hidden(w, w.host); hidden(w, w.guest)
})
// Просит вернуть ход сторона s, вторая соглашается.
function undo(w, s) {
  const n = s.match.moves.length
  assert.ok(s.offer('takeback')); w.flush()
  assert.ok((s === w.host ? w.guest : w.host).accept()); w.flush(); w.same()
  assert.ok(s.match.moves.length < n); assert.equal(s.myTurn, true)
}
// Отказ у обеих сторон: и просьба не уходит, и подделанная не принимается.
function noUndo(w, s) {
  const foe = s === w.host ? w.guest : w.host, n = foe.match.moves.length
  assert.equal(s.canTakeback(), null); assert.equal(s.offer('takeback'), false)
  for (const to of [n - 1, n - 2, null, undefined]) w.inject(foe === w.host ? 0 : 1, { t: 'offer', no: foe.matchNo, n, kind: 'takeback', to })
  assert.equal(foe.offers.theirs, null)
}
// Состояния движка без секрета мины, который знает только владелец.
const bare = s => s.match.states.map(S => ({ ...copy(S), line: S.line.length, sets: 0, pos: { ...copy(S.pos), fx: S.pos.fx.map(({ pid, s, ...f }) => f) } }))

test('возврат обычных ходов: позиция и журнал совпадают у обоих', () => {
  for (const hostColor of ['w', 'b']) {
    const w = table({ hostColor, sets: ['pause', 'shift'], tc: { base: 60, inc: 1 } }); w.play('e2e4')
    undo(w, w.side('w')); assert.equal(w.host.match.moves.length, 0)
    w.play('e2e4', 'e7e5', 'g1f3', 'b8c6'); const before = bare(w.host)
    w.play('f1c4', 'g8f6'); undo(w, w.side('w'))
    assert.deepEqual(bare(w.host), before); assert.deepEqual(bare(w.guest), before)
    assert.equal(M.current(w.host.match).led.played.w, 2)
    w.link(false); w.link(true); w.same(); w.play('f1b5')
    undo(w, w.side('w')); w.play('d2d4', 'e5d4'); undo(w, w.side('b')); w.play('d7d6')
  }
})
test('возврат недоступен после умения, ворот, взрыва и гашения мины', () => {
  const p = table({ sets: ['gates', 'shift'] })
  p.play('e2e4', 'e7e5', 'a2a3', 'a7a6', 'h2h3', 'h7h6', { p: 1, k: [18, 42, 'a3a4'] }); noUndo(p, p.host)
  p.play('a6a5'); noUndo(p, p.host); assert.equal(p.guest.canTakeback(), 7, 'свой обычный ход вернуть можно')
  p.play('b1c3@', 'h6h5'); noUndo(p, p.host)
  p.play('g1f3', 'g8f6'); undo(p, p.host)

  for (const black of [false, true]) {
    const m = table({ sets: black ? ['shift', 'charge'] : ['charge', 'shift'] }), hit = black ? 'e4d5' : 'd5e4'
    m.play(...(black ? BLACK_MINE : WHITE_MINE))
    const foe = m.side(black ? 'w' : 'b')
    m.move(hit); assert.equal(foe.waiting, true); assert.equal(foe.canTakeback(), null); assert.equal(foe.offer('takeback'), false)
    m.flush(); m.same(); noUndo(m, foe)
  }
  // Король берёт заминированную пешку: мина гаснет, обе стороны об этом знают.
  const k = table({ sets: ['charge', 'shift'] })
  k.play('e2e4', 'd7d5', 'e4d5', 'e7e6', 'd5e6', 'a7a6', { p: 0, k: [44, 'a2a3'] }, 'a6a5', 'e6f7', 'e8f7')
  assert.equal(at(k.host, 'f7'), 'k'); assert.equal(k.host.match.moves.at(-1).act.x, 1); noUndo(k, k.guest)
})
test('возврат недоступен при второй доске и переносе', () => {
  const { s } = sideGame()
  // Сама доска B: на ней возврат недоступен, пока её не закроет перенос или отказ.
  noUndo(s, s.host); noUndo(s, s.guest)
})
// Вторая доска: конь, взятый на c3, жив в прошлом и возвращается переносом. Возвращает стол перед переносом.
function sideGame() {
  const s = table({ sets: ['parallel', 'shift'] })
  // Звезда — с восьмого своего хода: сначала семь ходов белых, последний из них f1e2 перед взятием коня.
  s.play('b2b3', 'b7b6', ...LOSSES.slice(6, 13), 'f3h5', 'b1c3', 'd5d4', 'f1e2', 'd4c3')
  const open = P.next(M.current(s.host.match), 2, []).mv.map(m => m.str)
  s.play({ p: 2, k: [open.includes('c3b5') ? 'c3b5' : open[0]] })
  for (let i = 0; i < 3; i++) {
    noUndo(s, s.host); noUndo(s, s.guest)
    const S = M.current(s.host.match), c = P.toAct(S), b = P.legal(S.side.pos, c).filter(m => !m.cap)[0].str
    s.play({ m: ['h7h6', 'h2h3', 'g7g6'][i], b })
  }
  const S = M.current(s.host.match)
  assert.equal(S.side, null); assert.ok(S.gift)
  const [g] = P.giftOptions(S)
  assert.ok(g, 'коня можно перенести')
  // Перенос идёт вместе с обычным ходом: { t: [id], m }.
  const m = P.legal(P.giftPos(S, [g.id]), 'w').find(x => !x.cap).str
  return { s, g, m }
}
test('перенос с доски B: { t: [id], m }, старая форма отвергается', () => {
  const { s, g, m } = sideGame()
  assert.equal(s.host.move({ t: g.id }), false, 'перенос без хода не принимается')
  assert.equal(s.host.move({ t: g.id, m }), false, 'ID без списка не принимается')
  s.play({ t: [g.id], m })
  assert.equal(at(s.host, 'abcdefgh'[g.sq % 8] + (1 + (g.sq >> 3))), 'N')
  assert.equal(M.current(s.guest.match).pos.at[g.sq], g.id)
  s.play('a7a6')
})
test('возврат недоступен после переноса с доски B', () => {
  const { s, g, m } = sideGame()
  s.play({ t: [g.id], m }); noUndo(s, s.host); s.play('a7a6'); noUndo(s, s.host)
})
test('просьбе с чужим числом ходов не верим, согласие проверяется заново', () => {
  const w = table({ sets: ['pause', 'shift'] }); w.play('e2e4', 'e7e5', 'g1f3', 'b8c6')
  for (const to of [0, 1, 3, 4, -1, 2.5, '2', null, {}, NaN]) { w.inject(1, { t: 'offer', no: 1, n: 4, kind: 'takeback', to }); assert.equal(w.guest.offers.theirs, null) }
  w.inject(1, { t: 'offer', no: 1, n: 4, kind: 'takeback', to: 2 }); assert.equal(w.guest.offers.theirs.to, 2)
  w.guest.offers.theirs.to = 0; assert.equal(w.guest.accept(), false); w.same(); assert.equal(w.guest.match.moves.length, 4)
  w.inject(1, { t: 'accept', no: 1, n: 4, kind: 'takeback' }); w.same(); assert.equal(w.guest.match.moves.length, 4)
})
test('после возврата мина остаётся известной владельцу и скрытой для соперника', () => {
  for (const hostColor of ['w', 'b']) {
    const w = table({ hostColor, sets: ['charge', 'shift'] }); w.play(...WHITE_MINE)
    const owner = w.side('w'), foe = w.side('b')
    w.play('a6a5'); assert.equal(owner.canTakeback(), null)
    undo(w, foe); w.play('a6a5', 'g1f3', 'b7b6'); undo(w, owner)
    w.link(false); w.link(true); w.same()
    const mine = s => M.current(s.match).pos.fx.find(f => f.kind === 'mine')
    assert.ok(mine(owner).pid); assert.equal(mine(foe).pid, null); assert.equal(mine(foe).s, undefined)
    sealed(w, owner)
    w.play('g1f3', 'd5e4'); assert.equal(at(foe, 'e4'), null); assert.equal(at(owner, 'e4'), null)
  }
})
test('часы, ничья и сдача', () => {
  const w = table({ sets: ['pause', 'shift'], tc: { base: 60, inc: 0 } })
  w.play('e2e4', 'e7e5'); w.t += 60000; w.host.tick(); w.flush(); w.same()
  assert.deepEqual(w.guest.match.result, { winner: 'b', kind: 'time' })
  const d = table({ sets: ['pause', 'shift'] }); d.play('e2e4')
  d.guest.offer('draw'); d.flush(); d.host.accept(); d.flush(); d.same(); assert.equal(d.host.match.result.kind, 'agreement')
  const r = table({ sets: ['pause', 'shift'] }); r.guest.resign(); r.flush(); r.same(); assert.equal(r.host.match.result.winner, 'w')
})
test('снимок с unlock, открытой миной или чужими наборами отвергается', () => {
  const w = table({ sets: ['charge', 'shift'] }); w.play(...WHITE_MINE)
  const good = copy(w.host.pack()), before = w.guest.match
  const tries = [
    s => { s.snap.power.unlock = true }, s => { s.snap.power.unlock = 1 }, s => { s.snap.power.hash.b = 'a'.repeat(64) }, s => { s.snap.power.sets = { w: 'charge', b: 'shift' } },
    s => { delete s.snap.moves[6].reveal }, s => { s.snap.moves[6].reveal.set = 'gates' }, s => { s.snap.moves[6].reveal.set = 'constructor' }, s => { s.snap.power.open.b = { set: 'shift', at: 7 } }, s => { delete s.snap.power }, s => { s.mode = 'classic' },
    s => { s.snap.moves[6].k[0] = 28 }, s => { s.snap.moves[6].s = 'ab' }, s => { delete s.snap.moves[6].h }, s => { s.snap.moves[2] = { m: 'a2a5' } },
    s => { s.snap.moves = Array(1e5).fill('e2e4') }, s => { s.matchNo = 2 }, s => { s.phase = 'draft' }, s => { s.hostColor = 'b' }
  ]
  for (const spoil of tries) {
    const state = copy(good); spoil(state); w.guest.error = null
    w.inject(1, { t: 'sync', state }); assert.equal(w.guest.error, 'state', String(spoil)); assert.equal(w.guest.match, before, String(spoil))
  }
  w.inject(1, { t: 'sync', state: good }); w.same()
})
test('мусор вместо действий не роняет программу и не меняет партию', () => {
  const w = table({ sets: ['charge', 'shift'] }); w.play(...WHITE_MINE)
  const h = 'a'.repeat(64)
  const acts = [null, 1, '', 'e2e4e2e4', [], {}, JSON.parse('{"__proto__":{"m":"a7a5"}}'), JSON.parse('{"m":"d5e4","__proto__":{"x":1}}'), { m: ['d5e4'] }, { m: 'd5e4', x: 1 }, { m: 'd5e4', x: 1, v: { id: 1, s: 'a' } },
    { p: 0 }, { p: '0', k: [1] }, { p: 0, k: Array(1e5).fill(1) }, { p: 1, k: [1.5, 2] }, { p: 1, k: [-1, 64] }, { p: 0, k: [NaN] }, { p: 0, k: { length: 1, 0: 1 } }, { p: 0, k: ['__proto__', 'constructor'] },
    { p: 0, k: [null, 'a7a5'], h }, { p: 7, k: [1] }, { t: '__proto__' }, { t: 1 }, { r: 'g8f6' }, { c: 0 }, { m: 'a7a5', b: 'a7a5' }, { m: 'a7a5', p: 0, k: [1] }, { m: 'a7a5', z: 1 }]
  for (const act of acts) {
    w.inject(0, { t: 'move', no: 1, n: 7, act }); assert.equal(w.host.match.moves.length, 7, JSON.stringify(act)?.slice(0, 80)); w.same()
  }
  for (const m of [{ t: 'pick' }, { t: 'reveal', no: 1 }, { t: 'mine', no: 1, n: 7, x: 1 }, { t: 'hello', v: 2, role: 'guest', state: { snap: 5 } }, { t: 'hello', v: 2, role: 'guest', state: 'x' }]) w.inject(0, m)
  w.same()
  const d = table(); d.link(true)
  for (const m of [{ t: 'pick', no: 1, h: 5 }, { t: 'pick', no: 1, h: null }, { t: 'reveal', no: 1, set: '__proto__', s: {} }, { t: 'move', no: 1, n: 0, act: { m: 'e2e4' } }, { t: 'hello', v: 2, role: 'guest', state: { phase: 'draft' } }]) d.inject(0, m)
  d.pick('pause', 'repair'); d.same(); d.play('e2e4')
})
test('случайные партии по сети с обрывами всегда сходятся', () => {
  let seed = 7
  const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  const sets = ['pause', 'repair', 'charge', 'shift', 'foresight', 'gates', 'gravity', 'parallel']
  for (let g = 0; g < 16; g++) {
    const w = table({ hostColor: g % 2 ? 'w' : 'b', sets: [sets[g % 8], g % 3 ? 'charge' : sets[rnd(8)]] })
    for (let i = 0; i < 40 && !w.host.match.result; i++) {
      const s = w.host.myTurn ? w.host : w.guest, act = randomAct(M.current(s.match), rnd)
      if (!act) break
      assert.ok(s.move(act), JSON.stringify(act))
      if (rnd(8) === 0) {
        w.flush()
        const s = rnd(2) ? w.host : w.guest, foe = s === w.host ? w.guest : w.host
        assert.equal(s.canTakeback(), M.undoTo(foe.match, s.color))
        if (s.offer('takeback')) { w.flush(); assert.ok(foe.accept()); w.flush() }
      } else if (rnd(6) === 0) { if (rnd(2)) w.step(); w.link(false); w.link(true) } else w.flush()
      w.same()
    }
  }
})

// Случайное действие: умение, если оно готово, иначе обычный ход, предпочтительно взятие.
function randomAct(S, rnd) {
  const c = P.toAct(S)
  if (S.fork) return S.fork.reply ? { c: rnd(2) } : { r: S.fork.replies[rnd(S.fork.replies.length)] }
  const side = act => {
    if (!S.side) return act
    const list = P.legal(S.side.pos, c)
    return list.length ? { ...act, b: list[rnd(list.length)].str } : act
  }
  const st = P.status(S, c)
  for (const i of [0, 1, 2]) {
    if (!st[i].ready || rnd(3) === 0) continue
    const k = []
    for (let n = 0; n < 6; n++) {
      const node = P.next(S, i, k)
      if (!node || node.done || (node.end && rnd(2))) { if (node) return side({ p: i, k }); break }
      const all = [...(node.sq ?? []), ...(node.mv ?? []).map(m => m.str), ...(node.opt ?? []).map(o => o.v)]
      if (!all.length) break
      k.push(all[rnd(all.length)])
    }
  }
  const list = P.legal(S.pos, c), hits = list.filter(m => m.cap)
  if (!list.length) return null
  return side({ m: (hits.length && rnd(2) ? hits[rnd(hits.length)] : list[rnd(list.length)]).str })
}


test('Made in Heaven: получение жетонов с немедленным шагом проходит по сети', () => {
  const w = table({ sets: ['speed', 'gravity'], scenes: 'pause', sceneTime: vfxSceneTime })
  w.play('e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', { p: 1, k: ['gain+', 'd2d3', 'b1c3'] })
  assert.equal(at(w.host, 'c3'), 'N')
  assert.equal(at(w.guest, 'f3'), 'N')
  assert.equal(w.host.match.moves.at(-1).act.k[0], 'gain+')
})

test('Тайная клетка: вход соперника и вход владельца, обе программы и повторное подключение',()=>{
  for (const own of [false,true]) {
    const w=table({sets:['charge','shift'],scenes:'pause',sceneTime:vfxSceneTime})
    w.play(...WHITE_MINE.slice(0,6),{p:0,k:[own?21:27,'b1c3']})
    const foe=w.side('b')
    assert.equal(M.current(foe.match).pos.fx[0].pid,null)
    w.link(false); w.link(true); w.same()
    w.play('d5d4')
    if (own) w.play('g1f3')
    else assert.equal(at(foe,'d4'),null)
    if(own) {
      assert.equal(at(foe,'f3'),null)
      assert.ok(foe.match.moves.at(-1).act.y)
    }
    w.link(false);w.link(true);w.same()
  }
})

test('Замена скрытой бомбы пузырём после переподключения: старый носитель больше не взрывается', () => {
  const w = table({ sets: ['charge','shift'], scenes:'pause', sceneTime:vfxSceneTime })
  w.play(...WHITE_MINE, 'g8f6', 'g1f3', 'b8c6')
  const foe = w.side('b')
  assert.equal(M.current(foe.match).pos.fx[0].pid, null)
  w.link(false); w.link(true); w.same()
  w.play({ p:1, k:[9,17] }, 'd5e4')
  w.link(false); w.link(true); w.same()
  for (const side of [w.host,w.guest]) {
    assert.equal(at(side,'e4'), 'p')
    assert.deepEqual(M.current(side.match).pos.fx.map(f => f.kind), ['charge.bubble'])
  }
})

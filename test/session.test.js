import test from 'node:test'
import assert from 'node:assert/strict'
import { Session } from '../src/net/session.js'

function table({ tc = { base: 60, inc: 0 }, hostColor = 'w' } = {}) {
  const w = { t: 0, up: false }, ends = []
  let queue = []
  const mk = i => ({ send: m => queue.push([1 - i, JSON.parse(JSON.stringify(m))]) })
  const T = [mk(0), mk(1)]
  const now = () => w.t
  w.flush = () => { while (queue.length) { const [to, m] = queue.shift(); T[to].onMessage(m) } }
  w.link = up => { w.up = up; if (!up) queue = []; T[0].onStatus(up); T[1].onStatus(up); if (up) w.flush() }
  w.drop = () => { queue = [] }
  w.inject = (to, m) => { T[to].onMessage(m); w.flush() }
  w.host = new Session({ role: 'host', transport: T[0], name: 'Аня', tc, hostColor, now })
  w.guest = new Session({ role: 'guest', transport: T[1], name: 'Боря', now })
  w.revive = saved => { w.host = new Session({ role: 'host', transport: T[0], name: 'Аня', now, saved }) }
  w.play = (...us) => us.forEach(u => { w.t += 1000; assert.ok((w.host.myTurn ? w.host : w.guest).move(u), u); w.flush() })
  w.same = () => { assert.deepEqual(w.host.match.moves.map(m => m.uci), w.guest.match.moves.map(m => m.uci)); assert.deepEqual(w.host.match.result, w.guest.match.result); assert.deepEqual(w.host.score, w.guest.score) }
  return w
}

test('партия начинается, ходы доходят, мат засчитан обоим', () => {
  const w = table(); w.link(true)
  assert.equal(w.host.color, 'w'); assert.equal(w.guest.color, 'b'); assert.equal(w.guest.peer.name, 'Аня')
  w.play('f2f3', 'e7e5', 'g2g4', 'd8h4'); w.same()
  assert.deepEqual(w.host.score, { host: 0, guest: 1 })
  w.host.offer('rematch'); w.flush(); w.guest.accept(); w.flush()
  assert.equal(w.host.color, 'b'); assert.equal(w.guest.color, 'w'); assert.equal(w.guest.match.moves.length, 0); w.same()
})
test('реванш предлагает создатель или гость, одновременно тоже можно', () => {
  const w = table(); w.link(true); w.host.resign(); w.flush(); w.same()
  w.host.offer('rematch'); w.guest.offer('rematch'); w.flush(); w.same()
  assert.equal(w.host.matchNo, 2); assert.equal(w.guest.matchNo, 2)
})
test('ничья: отказ и согласие', () => {
  const w = table(); w.link(true); w.play('e2e4')
  w.guest.offer('draw'); w.flush(); w.host.decline(); w.flush()
  assert.equal(w.guest.offers.mine, null)
  w.host.offer('draw'); w.flush(); w.guest.accept(); w.flush(); w.same()
  assert.equal(w.host.match.result.kind, 'agreement'); assert.deepEqual(w.host.score, { host: 0.5, guest: 0.5 })
})
test('возврат хода: один или два полухода', () => {
  const w = table(); w.link(true); w.play('e2e4')
  w.host.offer('takeback'); w.flush(); w.guest.accept(); w.flush(); w.same(); assert.equal(w.host.match.moves.length, 0)
  w.play('d2d4', 'd7d5')
  w.host.offer('takeback'); w.flush(); w.guest.accept(); w.flush(); w.same(); assert.equal(w.host.match.moves.length, 0)
  assert.equal(w.guest.offer('takeback'), false)
})
test('согласие на возврат разминулось с ходом: стороны сходятся', () => {
  const w = table(); w.link(true); w.play('e2e4', 'e7e5')
  w.guest.offer('takeback'); w.flush()
  w.host.move('g1f3'); w.host.offers.theirs = null; w.flush(); w.same()
  w.guest.offer('takeback'); w.flush(); w.host.accept(); w.guest.move('b8c6'); w.flush(); w.same()
})
test('обрыв: пауза часов и ход, потерянный в момент обрыва', () => {
  const w = table(); w.link(true); w.play('e2e4', 'e7e5', 'g1f3')
  w.t += 5000; w.guest.move('b8c6'); w.drop(); w.link(false)
  assert.equal(w.host.move('a2a3'), false)
  w.t += 30000; w.link(true); w.same()
  assert.equal(w.host.match.moves.length, 4)
  assert.equal(w.host.match.clocks.b, 55000)
  w.play('f1b5'); w.same()
})
test('обрыв: ход создателя тоже не теряется', () => {
  const w = table(); w.link(true); w.play('e2e4', 'e7e5')
  w.host.move('g1f3'); w.drop(); w.link(false); w.link(true); w.same(); assert.equal(w.guest.match.moves.length, 3)
})
test('обрыв: потерянный матующий ход гостя засчитан обоим', () => {
  const w = table(); w.link(true); w.play('f2f3', 'e7e5', 'g2g4')
  w.guest.move('d8h4'); w.drop(); w.link(false); w.link(true); w.same()
  assert.deepEqual(w.guest.score, { host: 0, guest: 1 })
})
test('создатель перезапустил программу и вернулся', () => {
  const w = table(); w.link(true); w.play('e2e4', 'e7e5')
  const saved = JSON.parse(JSON.stringify(w.host.save())); w.link(false)
  w.revive(saved); w.link(true); w.same(); w.play('g1f3', 'b8c6'); w.same()
})
test('обрыв заметила только одна сторона', () => {
  for (const side of ['host', 'guest']) {
    const w = table(); w.link(true); w.play('e2e4', 'e7e5', 'g1f3')
    w[side].status(false); w.t += 9000; w[side].status(true); w.flush(); w.same()
    w.play('b8c6', 'f1b5'); w.same()
  }
})
test('обрыв заметил гость, потом только создатель: ход не расходится', () => {
  const w = table(); w.link(true); w.play('e2e4', 'e7e5')
  w.guest.status(false); w.guest.status(true); w.flush()
  w.host.move('g1f3'); w.drop(); w.host.status(false); w.host.status(true); w.flush(); w.same()
  w.play('b8c6')
})
test('победа за уход только через минуту; взаимная отменяется', () => {
  const w = table(); w.link(true); w.play('e2e4'); w.link(false)
  w.guest.claim(); assert.equal(w.guest.match.result, null)
  w.t += 60000; w.guest.claim(); w.link(true); w.same(); assert.deepEqual(w.host.match.result, { winner: 'b', kind: 'abandon' })
  const v = table(); v.link(true); v.link(false); v.t += 60000; v.guest.claim(); v.host.claim(); v.link(true); v.same()
  assert.equal(v.host.match.result.kind, 'aborted'); assert.deepEqual(v.host.score, { host: 0, guest: 0 })
})
test('время вышло', () => {
  const w = table(); w.link(true); w.play('e2e4', 'e7e5'); w.t += 60000
  w.guest.tick(); assert.equal(w.guest.match.result, null, 'сопернику даётся запас на задержку')
  w.host.tick(); w.flush(); w.same(); assert.deepEqual(w.guest.match.result, { winner: 'b', kind: 'time' })
})
test('нечестный соперник не может сходить против правил, за нас или присвоить победу', () => {
  const w = table(); w.link(true)
  const send = m => w.inject(0, { n: w.host.match.moves.length, no: w.host.matchNo, ...m })
  send({ t: 'move', uci: 'e2e4' }); assert.equal(w.host.match.moves.length, 0)
  w.play('e2e4')
  send({ t: 'move', uci: 'e7e4' }); assert.equal(w.host.match.moves.length, 1)
  send({ t: 'accept', kind: 'draw' }); send({ t: 'flag', color: 'w' })
  send({ t: 'offer', kind: 'takeback', to: 0 }); assert.equal(w.host.offers.theirs, null)
  for (const m of [null, 1, 'x', {}, { t: 'sync', state: {} }, { t: 'hello', v: 9 }]) w.inject(0, m)
  assert.equal(w.host.match.result, null); w.same()
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, status, chars, inCheck } from '../../src/core/powers.js'
import { parseSq as s } from '../../src/core/chess.js'

const game = (fen, more = {}) => newGame({ sets: { w: 'speed', b: 'speed' }, unlock: true, ...(fen && { fen }), ...more })
// Действие принято и воспроизводится из исходного состояния по записи.
const act = (S, a) => {
  const out = apply(S, typeof a === 'string' ? { m: a } : a)
  assert.ok(out?.S, 'не принято: ' + JSON.stringify(a))
  const again = apply(S, out.rec.act)
  assert.equal(again?.S.key, out.S.key, 'запись не воспроизводится')
  return out.S
}
const no = (S, a) => assert.equal(apply(S, a), null, JSON.stringify(a))
const tokens = (S, c) => S.pos.fx.find(f => f.kind === 'speed.tokens' && f.owner === c)?.n ?? 0
const at = (S, n) => chars(S.pos)[s(n)]

test('Разгон: дополнительный ход без взятия, не королём и без шаха, затем обычный ход со взятием', () => {
  const S = game('4k3/8/8/3p4/4P3/8/8/4K1NR w K - 0 1')
  const mv = next(S, 0, []).mv.map(m => m.str)
  assert.ok(!mv.includes('e4d5'), 'взятие в дополнительном ходу')
  assert.ok(!mv.some(m => m.startsWith('e1')), 'король в дополнительном ходу')
  assert.ok(!mv.includes('h1h8'), 'подготовка не даёт шаха')
  assert.ok(mv.includes('g1f3'))
  const T = act(S, { p: 0, k: ['g1f3', 'e4d5'] })
  assert.equal(at(T, 'f3'), 'N')
  assert.equal(at(T, 'd5'), 'P')
  // Обычный ход после подготовки может быть ходом короля.
  assert.ok(next(S, 0, ['g1f3']).mv.some(m => m.str === 'e1e2'))
  no(S, { p: 0, k: ['e4d5', 'g1f3'] })
})

test('Запас: два жетона, +1 в начале своей очереди, максимум три; бесплатная трата без активации', () => {
  let S = game()
  S = act(S, { p: 1, k: ['gain', 'e2e4'] })
  assert.equal(tokens(S, 'w'), 2)
  S = act(S, 'e7e5')
  assert.equal(tokens(S, 'w'), 3)
  const led = S.led
  S = act(S, { p: 1, k: ['spend', 'g1f3', 'b1c3'] })
  assert.equal(tokens(S, 'w'), 2)
  assert.deepEqual(S.led.ready.w, led.ready.w, 'таймер не тратится')
  assert.equal(S.led.lock.w, led.lock.w, 'набор не закрыт')
  assert.equal(S.line.at(-1).power, null)
  S = act(S, 'a7a6')
  assert.equal(tokens(S, 'w'), 3)
  S = act(S, 'd2d3')
  S = act(S, 'a6a5')
  assert.equal(tokens(S, 'w'), 3, 'не больше трёх')
})

test('Запас: трата жетона доступна, пока набор закрыт и умение на перезарядке', () => {
  let S = newGame({ sets: { w: 'speed', b: 'speed' } })
  for (const m of ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6']) S = act(S, m)
  // Жетоны можно тратить уже в очередь получения.
  S = act(S, { p: 1, k: ['gain+', 'd2d3', 'b1c3'] })
  assert.equal(tokens(S, 'w'), 1)
  S = act(S, 'd7d6')
  assert.equal(tokens(S, 'w'), 2)
  assert.equal(status(S, 'w')[0].ready, false, 'набор закрыт после активации')
  assert.equal(status(S, 'w')[1].ready, true, 'трата жетона без ожидания')
  assert.deepEqual(next(S, 1, []).opt.map(o => o.v), ['spend'], 'повторный Запас ещё на перезарядке')
  const led = S.led
  S = act(S, { p: 1, k: ['spend', 'h2h3', 'e1g1'] })
  assert.equal(tokens(S, 'w'), 1)
  assert.deepEqual(S.led.ready, led.ready)
  assert.deepEqual(S.led.lock, led.lock)
})

test('Запас: жетон не приходит в начале очереди под шахом; повторный Запас пополняет до трёх', () => {
  let S = game('r3k3/8/8/8/8/8/7P/4K2R w K - 0 1')
  S = act(S, { p: 1, k: ['gain', 'h2h3'] })
  S = act(S, 'a8a1')
  assert.ok(inCheck(S.pos, 'w'))
  assert.equal(tokens(S, 'w'), 2)
  S = act(S, 'e1e2')
  S = act(S, 'a1a2')
  assert.ok(inCheck(S.pos, 'w'))
  assert.equal(tokens(S, 'w'), 2)
  S = act(S, 'e2f3')
  S = act(S, 'a2a8')
  assert.equal(tokens(S, 'w'), 3)
  S = act(S, { p: 1, k: ['spend', 'h3h4', 'h1h2'] })
  assert.equal(tokens(S, 'w'), 2)
  S = act(S, 'a8a7')
  assert.equal(tokens(S, 'w'), 3)
  S = act(S, { p: 1, k: ['spend', 'h4h5', 'h2h3'] })
  S = act(S, 'a7a8')
  S = act(S, { p: 0, k: ['x2', 'h5h6', 'h3h4', 'f3e4'] })
  assert.equal(tokens(S, 'w'), 2)
  S = act(S, 'a8a7')
  assert.equal(tokens(S, 'w'), 3)
  // Рывок на все три жетона, затем повторный Запас пополняет запас до трёх.
  S = act(S, { p: 2, k: ['h4h5', 'h5g5', 'g5g4', 'g4g3', 'g3g2'] })
  assert.equal(tokens(S, 'w'), 0)
  S = act(S, 'a7a8')
  assert.equal(tokens(S, 'w'), 1)
  const opt = next(S, 1, []).opt.map(o => o.v)
  assert.ok(opt.includes('refill') && opt.includes('refill+') && opt.includes('spend'))
  S = act(S, { p: 1, k: ['refill', 'g2g3'] })
  assert.equal(tokens(S, 'w'), 3)
  S = act(S, 'a8a7')
  assert.equal(tokens(S, 'w'), 3, 'накопление не ускоряется и не превышает три')
})

test('Разгон с жетоном: два шага без взятия, затем обычный ход', () => {
  let S = game()
  S = act(S, { p: 1, k: ['gain', 'e2e4'] })
  S = act(S, 'e7e5')
  assert.deepEqual(next(S, 0, []).opt.map(o => o.v), ['x1', 'x2'])
  S = act(S, { p: 0, k: ['x2', 'g1f3', 'b1c3', 'f3e5'] })
  assert.equal(tokens(S, 'w'), 2)
  assert.equal(at(S, 'e5'), 'N')
  assert.equal(at(S, 'c3'), 'N')
})

test('Рывок: два хода без взятий, ещё по одному за жетон, шах завершает серию', () => {
  let S = game()
  const T = act(S, { p: 2, k: ['e2e4', 'd2d4'] })
  assert.equal(T.pos.turn, 'b')
  assert.equal(T.pos.ep?.sq, s('d3'), 'двойной шаг последнего хода даёт взятие на проходе')
  assert.equal(next(S, 2, ['e2e4', 'd2d4']).done, true)
  S = act(S, { p: 1, k: ['gain', 'e2e4'] })
  S = act(S, 'e7e5')
  assert.equal(next(S, 2, ['g1f3', 'b1c3']).end, true)
  assert.ok(!next(S, 2, ['g1f3', 'b1c3']).mv.some(m => m.str === 'f3e5'), 'без взятий')
  const U = act(S, { p: 2, k: ['g1f3', 'b1c3', 'd2d3', 'f1e2'] })
  assert.equal(tokens(U, 'w'), 1, 'потрачено два из трёх')
  const V = act(S, { p: 2, k: ['g1f3', 'b1c3'] })
  assert.equal(tokens(V, 'w'), 3)
  no(S, { p: 2, k: ['g1f3', 'b1c3', 'f3e5'] })
  const C = game('4k3/8/8/8/8/8/8/R3K3 w - - 0 1')
  assert.equal(next(C, 2, ['a1a8']).done, true)
  const D = act(C, { p: 2, k: ['a1a8'] })
  assert.ok(inCheck(D.pos, 'b'))
  no(C, { p: 2, k: ['a1a8', 'a8a7'] })
})

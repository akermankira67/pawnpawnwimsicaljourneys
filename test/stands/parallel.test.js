import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, status, chars } from '../../src/core/powers.js'
import { parseSq as s, name } from '../../src/core/chess.js'

const game = (fen, more = {}) => newGame({ sets: { w: 'parallel', b: 'parallel' }, unlock: true, ...(fen && { fen }), ...more })
const run = (S, act) => {
  const out = apply(S, act)
  assert.ok(out?.S, 'не принято: ' + JSON.stringify(act))
  assert.deepEqual(apply(S, out.rec.act).S, out.S)
  return out.S
}
const go = (S, ...ms) => ms.reduce((S, m) => run(S, { m }), S)
const at = (S, n) => chars(S.pos)[s(n)]
const sq = (S, i, k = []) => (next(S, i, k)?.sq ?? []).map(name).sort()

test('Отголосок: живая фигура на клетку из начала одного из двух прошлых ходов', () => {
  let S = go(game(), 'g1f3', 'e7e6', 'f3g5', 'd7d6', 'g5e4', 'a7a6')
  // Прошлые два хода начинались с коня на f3 и на g5, g1 уже слишком давно.
  assert.deepEqual(sq(S, 0, [s('e4')]), ['f3', 'g5'])
  S = run(S, { p: 0, k: [s('e4'), s('g5'), 'g5f7'] })
  assert.equal(at(S, 'f7'), 'N')
  assert.equal(at(S, 'e4'), null)
})

test('Отголосок возвращает потерянную фигуру', () => {
  let S = go(game(), 'b1c3', 'd7d5', 'c3d5', 'd8d5')
  assert.ok(sq(S, 0).includes('b1') && sq(S, 0).includes('c3'))
  S = run(S, { p: 0, k: [s('c3'), 'c3d5'] })
  assert.equal(at(S, 'd5'), 'N')
  assert.equal(Object.values(S.pos.pc).find(p => p.c === 'b' && p.t === 'q').fate, 'captured')
})

test('Двойник: враг исчезает, можно оставить свою потерю того же типа', () => {
  const S0 = game('4k3/8/8/3q4/8/8/8/4K3 w - - 0 1', { lost: [{ c: 'w', t: 'q', home: 'd1' }] })
  assert.deepEqual(sq(S0, 1), ['d5'])
  assert.equal(sq(S0, 1, [s('d5')]).length, 8)
  const v = next(S0, 1, [s('d5'), s('c4')])
  assert.ok(v.end)
  assert.deepEqual(v.opt.map(o => o.v), ['y'])
  const A = run(S0, { p: 1, k: [s('d5'), s('c4')] })
  assert.equal(at(A, 'd5'), null)
  assert.equal(at(A, 'c4'), null)
  const B = run(S0, { p: 1, k: [s('d5'), s('c4'), 'y'] })
  assert.equal(at(B, 'c4'), 'Q')
  assert.equal(Object.values(B.pos.pc).filter(p => p.fate === 'captured').length, 1)
  // Короля двойник не трогает.
  const K = game('4k3/8/8/8/8/8/8/4K3 w - - 0 1')
  assert.equal(next(K, 1, []), null)
})

test('Боковая линия: открывает доску B из начала прошлого хода', () => {
  let S = go(game(), 'e2e4', 'e7e5')
  assert.equal(status(S, 'w')[2].ready, true)
  const v = next(S, 2, [])
  assert.equal(v.board, 'B')
  assert.ok(!v.mv.some(m => m.str === 'e2e4'))
  S = run(S, { p: 2, k: ['d2d4'] })
  assert.equal(S.side.by, 'w')
  assert.equal(chars(S.side.pos)[s('d4')], 'P')
  assert.equal(chars(S.side.pos)[s('e4')], null)
  assert.equal(at(S, 'e4'), 'P')
  assert.equal(S.pos.turn, 'b')
})

test('Боковая линия: перенос спасённой фигуры с доски B (пример каталога)', () => {
  let S = go(game(), 'b1c3', 'e7e6', 'c3d5', 'e6d5')
  const id = S.line.at(-2).pos.at[s('c3')]
  assert.equal(S.pos.pc[id].fate, 'captured')
  S = run(S, { p: 2, k: ['c3b5'] })
  S = run(S, { m: 'g8f6', b: 'h7h6' })
  S = run(S, { m: 'g1f3', b: 'h2h3' })
  S = run(S, { m: 'f8e7', b: 'h6h5' })
  assert.equal(S.side, null)
  assert.equal(S.gift.by, 'w')
  S = run(S, { t: [id], m: 'a2a3' })
  assert.equal(at(S, 'b5'), 'N')
  assert.equal(S.pos.pc[id].fate, null)
})

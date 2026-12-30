import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, chars, inCheck } from '../../src/core/powers.js'
import { parseSq as s } from '../../src/core/chess.js'

const game = fen => newGame({ sets: { w: 'spin', b: 'spin' }, unlock: true, fen })
const act = (S, a) => {
  const out = apply(S, a)
  assert.ok(out?.S, 'не принято: ' + JSON.stringify(a))
  assert.equal(apply(S, out.rec.act)?.S.key, out.S.key, 'запись не воспроизводится')
  return out.S
}
const no = (S, a) => assert.equal(apply(S, a), null, JSON.stringify(a))
const at = (S, n) => chars(S.pos)[s(n)]
const fate = (S, n, T = S) => T.pos.pc[S.pos.at[s(n)]]

test('Боковой ход: на 1–2 клетки вбок с прыжком и взятием на конечном поле', () => {
  const S = game('4k3/8/8/2pPn3/8/8/8/4K3 w - - 0 1')
  assert.deepEqual(next(S, 0, [s('d5')]).sq.sort((a, b) => a - b), [s('b5'), s('c5'), s('e5'), s('f5')])
  const A = act(S, { p: 0, k: [s('d5'), s('f5')] })
  assert.equal(at(A, 'f5'), 'P')
  assert.equal(at(A, 'e5'), 'n', 'перепрыгнул')
  assert.equal(A.pos.turn, 'b', 'вся очередь')
  const B = act(S, { p: 0, k: [s('d5'), s('e5')] })
  assert.equal(at(B, 'e5'), 'P')
  assert.equal(fate(S, 'e5', B).fate, 'captured')
  assert.equal(fate(S, 'e5', B).lost.cause, 'capture')
})

test('Бурение: враги на пути уничтожены, союзники перепрыгнуты, враг на конечном поле взят', () => {
  const S = game('4k3/8/8/4r3/3b4/2N5/1P6/7K w - - 0 1')
  const T = act(S, { p: 1, k: [s('b2'), s('e5')] })
  assert.equal(at(T, 'e5'), 'P')
  assert.equal(at(T, 'c3'), 'N')
  assert.equal(at(T, 'd4'), null)
  assert.equal(fate(S, 'd4', T).lost.cause, 'power')
  assert.equal(fate(S, 'e5', T).lost.cause, 'capture')
  assert.deepEqual(next(S, 1, [s('b2')]).sq.sort((a, b) => a - b), [s('d4'), s('e5')])
  // Король на пути останавливает бурение.
  const K = game('8/8/8/4r3/3k4/8/1P6/7K w - - 0 1')
  no(K, { p: 1, k: [s('b2'), s('e5')] })
})

test('Бурение: выжившая пешка на последней горизонтали превращается по выбору', () => {
  const S = game('k7/8/5P2/8/8/8/8/4K3 w - - 0 1')
  assert.deepEqual(next(S, 1, [s('f6'), s('h8')]).opt.map(o => o.v).sort(), ['b', 'n', 'q', 'r'])
  no(S, { p: 1, k: [s('f6'), s('h8')] })
  const T = act(S, { p: 1, k: [s('f6'), s('h8'), 'n'] })
  assert.equal(at(T, 'h8'), 'N')
  const Q = act(S, { p: 1, k: [s('f6'), s('h8'), 'q'] })
  assert.ok(inCheck(Q.pos, 'b'))
})

test('Бесконечное вращение: сквозь фигуры, цель и до двух врагов дальше, стёрты навсегда, король останавливает луч', () => {
  const S = game('q7/k7/r7/n7/n7/p7/P7/R3K3 w - - 0 1')
  const targets = next(S, 2, [s('a1')]).sq
  assert.ok(targets.includes(s('a3')) && targets.includes(s('a6')))
  assert.ok(!targets.includes(s('a8')), 'за королём нельзя')
  const T = act(S, { p: 2, k: [s('a1'), s('a4'), s('a5'), s('a6')] })
  for (const n of ['a4', 'a5', 'a6']) {
    assert.equal(at(T, n), null)
    assert.equal(fate(S, n, T).fate, 'erased')
  }
  assert.equal(at(T, 'a3'), 'p')
  assert.equal(at(T, 'a1'), 'R', 'фигура на месте')
  const U = act(S, { p: 2, k: [s('a1'), s('a3')] })
  assert.equal(fate(S, 'a3', U).fate, 'erased')
  no(S, { p: 2, k: [s('a1'), s('a6'), s('a5')] })
})

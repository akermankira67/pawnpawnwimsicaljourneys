import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, chars, legal, status } from '../../src/core/powers.js'
import { parseSq as s, name } from '../../src/core/chess.js'

const game = fen => newGame({ sets: { w: 'gravity', b: 'gravity' }, unlock: true, fen })
const at = (S, n) => chars(S.pos)[s(n)] ?? null
// Действие принято, и запись rec.act из исходного состояния даёт ту же позицию.
const run = (S, act) => {
  const out = apply(S, act)
  assert.ok(out?.S, `не принято: ${JSON.stringify(act)}`)
  assert.deepEqual(apply(S, out.rec.act).S.pos, out.S.pos)
  return out.S
}
const sqs = (S, i, k = []) => (next(S, i, k.map(s))?.sq ?? []).map(name).sort()
const lostAt = (S, n) => Object.values(S.pos.pc).find(p => p.fate && p.lost.sq === s(n))
const go = (S, ...ms) => ms.reduce((S, m) => run(S, { m }), S)
const moves = (S, from) => legal(S.pos, S.pos.turn).filter(m => m.from === s(from)).length

test('Груз: враг придавлен на один ход соперника', () => {
  const S = game('7k/8/8/3n4/8/8/8/K5R1 w - - 0 1')
  assert.deepEqual(next(S, 0, [s('d5')]).mv.length > 0, true)
  const out = run(S, { p: 0, k: [s('d5'), 'g1f1'] })
  assert.equal(moves(out, 'd5'), 0)
  const later = go(out, 'h8h7', 'f1g1')
  assert.ok(moves(later, 'd5') > 0)
})

test('Груз: при двух своих фигурах рядом можно раздавить; под шахом недоступно', () => {
  const S = game('7k/8/8/3n4/2P1P3/8/8/K7 w - - 0 1')
  assert.deepEqual(next(S, 0, [s('d5')]).opt.map(o => o.v), ['h', 'x'])
  const out = run(S, { p: 0, k: [s('d5'), 'x', 'a1b1'] })
  assert.equal(at(out, 'd5'), null)
  assert.equal(lostAt(out, 'd5').lost.cause, 'power')
  const held = run(S, { p: 0, k: [s('d5'), 'h', 'a1b1'] })
  assert.equal(moves(held, 'd5'), 0)
  const C = game('3r3k/8/8/8/8/8/8/3K4 w - - 0 1')
  assert.equal(status(C, 'w')[0].why, 'Под шахом недоступно')
})

test('Якорь: враг раздавлен, соседние с ним враги обездвижены', () => {
  const S = game('7k/8/2p1p3/3n4/3R4/8/8/K7 w - - 0 1')
  const out = run(S, { p: 1, k: [s('d5')] })
  assert.equal(at(out, 'd5'), null)
  assert.equal(moves(out, 'c6') + moves(out, 'e6'), 0)
  assert.ok(moves(out, 'h8') > 0)
  // Без своей фигуры рядом якорь не ставится.
  assert.deepEqual(sqs(S, 1).filter(n => n !== 'd5'), [])
})

test('Поле тяжести: до двух раздавлены, остальные обездвижены на два хода соперника', () => {
  const S = game('7k/8/8/2n1n3/3p4/3R4/8/K7 w - - 0 1')
  assert.ok(sqs(S, 2).includes('c3'))
  const v = next(S, 2, [s('c3')])
  assert.ok(v.end)
  assert.deepEqual(v.sq.map(name).sort(), ['c5', 'd4', 'e5'])
  const out = run(S, { p: 2, k: [s('c3'), s('c5')] })
  assert.equal(at(out, 'c5'), null)
  assert.equal(moves(out, 'e5') + moves(out, 'd4'), 0)
  const two = go(out, 'h8g8', 'a1b1')
  assert.equal(moves(two, 'e5'), 0)
  const three = go(two, 'g8h8', 'b1a1')
  assert.ok(moves(three, 'e5') > 0)
  assert.equal(apply(S, { p: 2, k: [s('c3'), s('c5'), s('e5'), s('d4')] }), null)
})

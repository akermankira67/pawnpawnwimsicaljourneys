import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, chars } from '../../src/core/powers.js'
import { parseSq as s, name } from '../../src/core/chess.js'

const game = fen => newGame({ sets: { w: 'magnet', b: 'magnet' }, unlock: true, fen })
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

test('Магнит: враг с луча подтягивается вплотную, затем обычный ход', () => {
  const S = game('7k/8/8/6n1/8/8/8/2B4K w - - 0 1')
  assert.deepEqual(sqs(S, 0, ['c1']), ['g5'])
  const out = run(S, { p: 0, k: [s('c1'), s('g5'), 'c1d2'] })
  assert.equal(at(out, 'd2'), 'B')
  assert.equal(at(out, 'g5'), null)
  assert.equal(Object.values(out.pos.pc).find(p => p.t === 'n').lost.cause, 'capture')
})

test('Магнит: вплотную стоящий враг раздавлен; союзник закрывает луч', () => {
  const S = game('7k/8/8/8/8/8/3n4/2B4K w - - 0 1')
  const out = run(S, { p: 0, k: [s('c1'), s('d2'), 'h1g1'] })
  assert.equal(at(out, 'd2'), null)
  assert.equal(lostAt(out, 'd2').lost.cause, 'power')
  // Свой или король первым на луче закрывают его.
  const P = game('7k/8/4p3/8/4N3/8/8/K3R3 w - - 0 1')
  assert.deepEqual(sqs(P, 0, ['e1']), [])
})

test('Орбита: два видимых врага подтягиваются, центр уничтожается', () => {
  const S = game('4n2k/8/8/1b2r3/8/8/8/K7 w - - 0 1')
  assert.deepEqual(sqs(S, 1, ['e5']), ['b5', 'e8'])
  const out = run(S, { p: 1, k: [s('e5'), s('e8'), s('b5')] })
  assert.equal(at(out, 'e6'), 'n')
  assert.equal(at(out, 'd5'), 'b')
  assert.equal(at(out, 'e5'), null)
  assert.equal(lostAt(out, 'e5').t, 'r')
  // Оба соседних — не годится: хотя бы один должен быть дальше.
  const N = game('7k/8/4n3/3br3/8/8/8/K7 w - - 0 1')
  assert.equal(apply(N, { p: 1, k: [s('e5'), s('e6'), s('d5')] }), null)
})

test('Коллапс: притянуть всех видимых, уничтожить центр и выбранных', () => {
  const S = game('K6k/3r4/8/4p3/n2q4/8/8/6b1 w - - 0 1')
  const v = next(S, 2, [s('d4')])
  assert.ok(v.end)
  assert.deepEqual(v.sq.map(name).sort(), ['c4', 'd5', 'e3', 'e5'])
  assert.equal(chars(v.pos)[s('d4')], null)
  const out = run(S, { p: 2, k: [s('d4'), s('d5'), s('c4')] })
  assert.equal(at(out, 'e5'), 'p')
  assert.equal(at(out, 'e3'), 'b')
  for (const n of ['d4', 'd5', 'c4', 'd7', 'a4', 'g1']) assert.equal(at(out, n), null)
  assert.ok(next(S, 2, [s('d4'), s('d5'), s('c4'), s('e3')]).done)
  assert.equal(apply(S, { p: 2, k: [s('d4'), s('d5'), s('c4'), s('e3'), s('e5')] }), null)
})

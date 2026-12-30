import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, chars } from '../../src/core/powers.js'
import { parseSq as s, name } from '../../src/core/chess.js'

const game = fen => newGame({ sets: { w: 'haze', b: 'haze' }, unlock: true, fen })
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
const clouds = S => S.pos.fx.filter(f => f.kind === 'haze.cloud').length

test('Спора: враг на той же клетке к концу очереди соперника погибает', () => {
  const S = game('7k/7p/8/3n4/8/8/P7/K7 w - - 0 1')
  const out = run(S, { p: 0, k: [s('d5'), 'a1b1'] })
  assert.equal(out.pos.fx.filter(f => f.kind === 'haze.spore').length, 1)
  const stay = go(out, 'h8g8')
  assert.equal(at(stay, 'd5'), null)
  assert.equal(lostAt(stay, 'd5').lost.cause, 'power')
  const fled = go(out, 'd5f4')
  assert.equal(at(fled, 'f4'), 'n')
  assert.equal(fled.pos.fx.length, 0)
})

test('Облако: сразу одна жертва, затем три удара и облако исчезает', () => {
  const S = game('7k/5n1p/8/3nn3/4P3/8/P7/K2R4 w - - 0 1')
  assert.deepEqual(sqs(S, 1, ['d4']), ['d5', 'e4', 'e5'])
  let T = run(S, { p: 1, k: [s('d4'), s('e5')] })
  assert.equal(at(T, 'e5'), null)
  assert.equal(at(T, 'd5'), 'n')
  assert.equal(clouds(T), 1)
  T = go(T, 'h8g8') // удар 1: конец следующей очереди соперника
  assert.equal(at(T, 'd5'), null)
  assert.equal(at(T, 'e4'), null)
  T = go(T, 'd1d4') // удар 2: конец своей очереди
  assert.equal(at(T, 'd4'), null)
  T = go(T, 'f7e5') // удар 3: конец второй очереди соперника
  assert.equal(at(T, 'e5'), null)
  assert.equal(clouds(T), 0)
  T = go(T, 'a1b1', 'g8h8')
  assert.equal(at(T, 'h8'), 'k')
})

test('Облако: удар, открывший бы шах только что сходившей стороне, отменяется', () => {
  const S = game('3k4/p7/8/3n4/4p3/8/8/K2R4 w - - 0 1')
  const T = go(run(S, { p: 1, k: [s('d4'), s('e4')] }), 'a7a6')
  assert.equal(at(T, 'd5'), 'n')
  assert.equal(clouds(T), 1)
})

test('Разбитая капсула: носитель и соседи гибнут, затем по одной цели рядом с каждым погибшим врагом', () => {
  const S = game('7k/8/1n1p1r2/2p1p3/3N4/3P4/8/K7 w - - 0 1')
  const v = next(S, 2, [s('d4')])
  assert.deepEqual(v.sq.map(name).sort(), ['b6', 'd6', 'f6'])
  assert.ok(!v.end && !v.done)
  assert.deepEqual(next(S, 2, [s('d4'), s('b6')]).sq.map(name).sort(), ['d6', 'f6'])
  assert.deepEqual(next(S, 2, [s('d4'), s('b6'), s('f6')]).sq ?? [], [])
  assert.ok(next(S, 2, [s('d4'), s('b6'), s('f6')]).done)
  const out = run(S, { p: 2, k: [s('d4'), s('d6'), s('f6')] })
  for (const n of ['d4', 'c5', 'e5', 'd3', 'd6', 'f6']) assert.equal(at(out, n), null)
  assert.equal(at(out, 'b6'), 'n')
  assert.equal(at(out, 'a1'), 'K')
})

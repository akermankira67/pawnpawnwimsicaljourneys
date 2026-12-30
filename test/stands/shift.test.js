import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, chars } from '../../src/core/powers.js'
import { parseSq as s, name } from '../../src/core/chess.js'

const game = fen => newGame({ sets: { w: 'shift', b: 'shift' }, unlock: true, fen })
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

test('Взмах: стирание соседнего врага и стяжка первой фигуры с луча', () => {
  const S = game('3b3k/8/8/3n4/3R4/8/8/K7 w - - 0 1')
  assert.deepEqual(sqs(S, 0, ['d4']), ['d5'])
  const v = next(S, 0, [s('d4'), s('d5')])
  assert.ok(v.end)
  assert.deepEqual(v.sq.map(name), ['d8'])
  const short = run(S, { p: 0, k: [s('d4'), s('d5')] })
  assert.equal(at(short, 'd5'), null)
  assert.equal(at(short, 'd8'), 'b')
  assert.equal(lostAt(short, 'd5').lost.cause, 'power')
  const full = run(S, { p: 0, k: [s('d4'), s('d5'), s('d8')] })
  assert.equal(at(full, 'd5'), 'b')
  assert.equal(at(full, 'd8'), null)
  assert.equal(at(full, 'd4'), 'R')
  assert.equal(full.pos.turn, 'b')
})

test('Взмах: король не стягивается и останавливает луч', () => {
  const S = game('3k4/8/8/3n4/3R4/8/8/K7 w - - 0 1')
  const v = next(S, 0, [s('d4'), s('d5')])
  assert.ok(v.done)
  assert.equal(apply(S, { p: 0, k: [s('d4'), s('d5'), s('d8')] }), null)
})

test('Стяжка: фигура с луча встаёт вплотную, затем обычный ход со взятием', () => {
  const S = game('7k/8/3q4/8/8/8/3n4/3R3K w - - 0 1')
  // Вплотную стоящая фигура не годится: нужен хотя бы один пустой промежуток.
  assert.ok(!sqs(S, 1, ['d1']).includes('d2'))
  const S2 = game('7k/8/3q4/8/8/8/8/3R3K w - - 0 1')
  assert.deepEqual(sqs(S2, 1, ['d1']), ['d6'])
  const mid = next(S2, 1, [s('d1'), s('d6')])
  assert.ok(mid.mv.some(m => m.str === 'd1d2'))
  const out = run(S2, { p: 1, k: [s('d1'), s('d6'), 'd1d2'] })
  assert.equal(at(out, 'd2'), 'R')
  assert.equal(at(out, 'd6'), null)
  assert.equal(Object.values(out.pos.pc).find(p => p.t === 'q').fate, 'captured')
})

test('Двойное стирание: два взмаха с двумя стяжками', () => {
  const S = game('3r3k/8/3b4/3n4/3R4/8/8/K7 w - - 0 1')
  const k = ['d4', 'd5', 'd6', 'd5', 'd8'].map(s)
  const v = next(S, 2, k.slice(0, 2))
  assert.ok(v.end)
  assert.deepEqual(v.sq.map(name), ['d6'])
  assert.deepEqual(next(S, 2, k.slice(0, 3)).sq.map(name), ['d5'])
  assert.ok(next(S, 2, k).done)
  const out = run(S, { p: 2, k })
  assert.equal(at(out, 'd5'), 'r')
  for (const n of ['d6', 'd8']) assert.equal(at(out, n), null)
  assert.equal(Object.values(out.pos.pc).filter(p => p.fate).length, 2)
})

test('Двойное стирание: шах после первого взмаха обрывает серию', () => {
  const S = game('8/3k4/8/3np3/3R4/8/8/K7 w - - 0 1')
  assert.deepEqual(sqs(S, 2, ['d4']), ['d5', 'e5'])
  const v = next(S, 2, [s('d4'), s('d5')])
  assert.ok(v.done && v.check)
  assert.equal(apply(S, { p: 2, k: [s('d4'), s('d5'), s('e5')] }), null)
  const out = run(S, { p: 2, k: [s('d4'), s('d5')] })
  assert.equal(at(out, 'e5'), 'p')
})

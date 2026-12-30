import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, chars } from '../../src/core/powers.js'
import { parseSq as s, name } from '../../src/core/chess.js'

const game = fen => newGame({ sets: { w: 'repel', b: 'repel' }, unlock: true, fen })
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

test('Толчок: враг отлетает на две клетки, затем обычный ход', () => {
  const S = game('7k/8/8/3n4/3R4/8/8/K7 w - - 0 1')
  const out = run(S, { p: 0, k: [s('d4'), s('d5'), 'a1b1'] })
  assert.equal(at(out, 'd7'), 'n')
  assert.equal(at(out, 'd5'), null)
  assert.equal(at(out, 'b1'), 'K')
})

test('Толчок: столкновение с фигурой или краем убивает отбрасываемого врага', () => {
  const S = game('7k/3p4/8/3n4/3R4/8/8/K7 w - - 0 1')
  const out = run(S, { p: 0, k: [s('d4'), s('d5'), 'a1b1'] })
  assert.equal(at(out, 'd5'), null)
  assert.equal(at(out, 'd7'), 'p')
  assert.equal(lostAt(out, 'd5').lost.cause, 'power')
  const E = game('7k/3n4/3R4/8/8/8/8/K7 w - - 0 1')
  const edge = run(E, { p: 0, k: [s('d6'), s('d7'), 'a1b1'] })
  assert.equal(Object.values(edge.pos.pc).find(p => p.t === 'n').fate, 'captured')
  // Пешка, которая чисто встала бы на крайний ряд, осталась бы на месте: такой толчок не предлагается.
  const P = game('7k/8/8/8/3R4/3p4/8/K7 w - - 0 1')
  assert.ok(!sqs(P, 0, ['d4']).includes('d3'))
})

test('Волна: все соседние враги отлетают одновременно', () => {
  const S = game('7k/8/8/3n4/4Nr2/4b3/8/K7 w - - 0 1')
  const out = run(S, { p: 1, k: [s('e4')] })
  assert.equal(at(out, 'b7'), 'n')
  assert.equal(at(out, 'h4'), 'r')
  assert.equal(at(out, 'e1'), 'b')
  for (const n of ['d5', 'f4', 'e3']) assert.equal(at(out, n), null)
  assert.equal(out.pos.turn, 'b')
})

test('Инверсия: враги в пределах трёх клеток отлетают на три, король прерывает луч', () => {
  const S = game('7k/8/3P4/3n4/1nK1b3/8/8/8 w - - 0 1')
  const out = run(S, { p: 2, k: [s('d4')] })
  assert.equal(at(out, 'h4'), 'b')
  assert.equal(at(out, 'd5'), null)
  assert.equal(lostAt(out, 'd5').t, 'n')
  assert.equal(at(out, 'd6'), 'P')
  assert.equal(at(out, 'b4'), 'n')
})

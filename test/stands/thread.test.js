import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, chars } from '../../src/core/powers.js'
import { parseSq as s, name } from '../../src/core/chess.js'

const game = (fen, more = {}) => newGame({ sets: { w: 'thread', b: 'thread' }, unlock: true, ...(fen && { fen }), ...more })
const run = (S, act) => {
  const out = apply(S, act)
  assert.ok(out?.S, 'не принято: ' + JSON.stringify(act))
  assert.deepEqual(apply(S, out.rec.act).S, out.S)
  return out.S
}
const at = (S, n) => chars(S.pos)[s(n)]
const sq = (S, i, k = []) => (next(S, i, k)?.sq ?? []).map(name).sort()
const fate = (S, c, t) => Object.values(S.pos.pc).find(p => p.c === c && p.t === t).fate

test('Буксир: подтянуть первую фигуру на луче вплотную', () => {
  const S0 = game('4k3/8/8/1r6/8/8/1R6/4K3 w - - 0 1')
  assert.ok(sq(S0, 0, [s('b2')]).includes('b5'))
  const S = run(S0, { p: 0, k: [s('b2'), s('b5'), 'b2b3'] })
  assert.equal(at(S, 'b3'), 'R')
  assert.equal(at(S, 'b4'), null)
  assert.equal(fate(S, 'b', 'r'), 'captured')
})

test('Буксир: соседнего врага можно задушить, короля — нельзя', () => {
  // Конь d3 шахует; король e3 рядом с ладьёй по диагонали — не цель.
  const S0 = game('8/8/8/8/8/3nk3/3R4/4K3 w - - 0 1')
  assert.deepEqual(sq(S0, 0), ['d2'])
  assert.deepEqual(sq(S0, 0, [s('d2')]), ['d3'])
  const S = run(S0, { p: 0, k: [s('d2'), s('d3'), 'e1d1'] })
  assert.equal(at(S, 'd3'), null)
  assert.equal(fate(S, 'b', 'n'), 'captured')
})

test('Катушка: снять до двух врагов между своими фигурами; союзник рвёт нить', () => {
  const S0 = game('4k3/8/8/8/R1npb2R/8/8/4K3 w - - 0 1')
  assert.ok(sq(S0, 1).includes('a4'))
  assert.deepEqual(sq(S0, 1, [s('a4')]), ['h4'])
  const v = next(S0, 1, [s('a4'), s('h4'), s('c4')])
  assert.ok(v.end)
  const S = run(S0, { p: 1, k: [s('a4'), s('h4'), s('c4'), s('e4')] })
  assert.equal(at(S, 'c4'), null)
  assert.equal(at(S, 'e4'), null)
  assert.equal(at(S, 'd4'), 'p')
  assert.equal(S.pos.turn, 'b')
  const T = game('4k3/8/8/8/R1nNb2R/8/8/4K3 w - - 0 1')
  assert.equal(next(T, 1, [s('a4')])?.sq?.includes(s('h4')) ?? false, false)
})

test('Сшивание: две потери между опорами сквозь фигуры, затем ход', () => {
  const S0 = game('4k3/8/8/8/8/8/8/R1b1K2R w - - 0 1', { lost: [{ c: 'w', t: 'n', home: 'b1' }, { c: 'w', t: 'b', home: 'c1' }] })
  // Король e1 между a1 и h1 рвёт нить; пары a1–h1 нет.
  assert.deepEqual(sq(S0, 2), [])
  const S2 = game('4k3/8/8/8/8/8/K7/R1b4R w - - 0 1', { lost: [{ c: 'w', t: 'n', home: 'b1' }, { c: 'w', t: 'b', home: 'c1' }] })
  assert.deepEqual(sq(S2, 2), ['a1', 'h1'])
  assert.deepEqual(sq(S2, 2, [s('a1'), s('h1')]), ['b1', 'd1', 'e1', 'f1', 'g1'])
  assert.deepEqual(next(S2, 2, [s('a1'), s('h1'), s('d1')]).opt.map(o => o.v).sort(), ['b', 'n'])
  const v = next(S2, 2, [s('a1'), s('h1'), s('d1'), 'n'])
  assert.deepEqual(v.opt.map(o => o.v), ['s', 'm'])
  const S = run(S2, { p: 2, k: [s('a1'), s('h1'), s('d1'), 'n', 's', s('f1'), 'a2b3'] })
  assert.equal(at(S, 'd1'), 'N')
  assert.equal(at(S, 'f1'), 'B')
  assert.equal(at(S, 'b3'), 'K')
  // Одна потеря — после неё сразу ход.
  const one = run(S2, { p: 2, k: [s('a1'), s('h1'), s('d1'), 'n', 'm', 'd1c3'] })
  assert.equal(at(one, 'c3'), 'N')
})

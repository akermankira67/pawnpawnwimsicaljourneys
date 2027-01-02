import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, chars } from '../../src/core/powers.js'
import { parseSq as s, name } from '../../src/core/chess.js'

const game = (fen, more = {}) => newGame({ sets: { w: 'bloom', b: 'bloom' }, unlock: true, ...(fen && { fen }), ...more })
const run = (S, act) => {
  const out = apply(S, act)
  assert.ok(out?.S, 'не принято: ' + JSON.stringify(act))
  assert.deepEqual(apply(S, out.rec.act).S, out.S)
  return out.S
}
const at = (S, n) => chars(S.pos)[s(n)]
const sq = (S, i, k = []) => (next(S, i, k)?.sq ?? []).map(name).sort()
const pcOf = (S, n) => S.pos.pc[S.pos.at[s(n)]]

test('Росток: новая пешка на своей половине, не на крайней горизонтали', () => {
  const S0 = game('4k3/8/8/8/8/8/8/4K3 w - - 0 1')
  const cells = sq(S0, 0)
  assert.ok(cells.every(c => c[1] >= '2' && c[1] <= '4'))
  // Горизонтали 2–4 целиком свободны.
  assert.equal(cells.length, 24)
  const S = run(S0, { p: 0, k: [s('c3'), 'c3c4'] })
  assert.equal(at(S, 'c4'), 'P')
  assert.ok(pcOf(S, 'c4').created)
  assert.equal(pcOf(S, 'c4').home, s('c3'))
})

test('Росток: сразу переходит к ходу и сохраняет потерянную пешку', () => {
  const S0 = game('4k3/8/8/8/8/8/8/4K3 w - - 0 1', { lost: [{ c: 'w', t: 'p', home: 'a2' }] })
  const pick = next(S0, 0, [s('b3')])
  assert.ok(!pick.opt?.length)
  assert.ok(pick.mv.some(m => m.str === 'b3b4'))
  const S = run(S0, { p: 0, k: [s('b3'), 'b3b4'] })
  assert.equal(at(S, 'b4'), 'P')
  assert.ok(pcOf(S, 'b4').created)
  assert.equal(pcOf(S, 'b4').home, s('b3'))
  assert.ok(Object.values(S.pos.pc).some(p => p.home === s('a2') && p.fate === 'captured'))
  assert.equal(apply(S0, {p:0, k:[s('b3'), 'v', 'e1d1']}), null)
})

test('Прививка: пешка становится потерянной фигурой', () => {
  const S0 = game('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', { lost: [{ c: 'w', t: 'n', home: 'b1' }, { c: 'w', t: 'r', home: 'a1' }] })
  assert.deepEqual(sq(S0, 1), ['e2'])
  const S = run(S0, { p: 1, k: [s('e2'), 'n', 'e2f4'] })
  assert.equal(at(S, 'f4'), 'N')
  assert.equal(at(S, 'e2'), null)
  const pawn = Object.values(S.pos.pc).find(p => p.t === 'p')
  assert.equal(pawn.fate, 'captured')
  assert.equal(pawn.lost.cause, 'sacrifice')
  // Без потерь, кроме пешек, прививки нет.
  assert.equal(next(game('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', { lost: [{ c: 'w', t: 'p', home: 'a2' }] }), 1, []), null)
})

test('Цветение: до трёх потерь рядом с пешкой, недостающие — новые пешки', () => {
  const S0 = game('4k3/8/8/8/8/4P3/8/4K3 w - - 0 1', { lost: [{ c: 'w', t: 'q', home: 'd1' }] })
  assert.deepEqual(sq(S0, 2), ['e3'])
  assert.equal(sq(S0, 2, [s('e3')]).length, 8)
  const opts = next(S0, 2, [s('e3'), s('d4')]).opt.map(o => o.v).sort()
  assert.deepEqual(opts, ['c', 'q'])
  const S = run(S0, { p: 2, k: [s('e3'), s('d4'), 'q', s('f4'), s('e4')] })
  assert.equal(at(S, 'd4'), 'Q')
  assert.equal(at(S, 'f4'), 'P')
  assert.equal(at(S, 'e4'), 'P')
  assert.equal(S.pos.turn, 'b')
  // Потерь нет — до трёх новых пешек; при пяти потерях пешки не создаются.
  const N = game('4k3/8/8/8/8/4P3/8/4K3 w - - 0 1')
  assert.ok(next(N, 2, [s('e3'), s('d4')]).end)
  const five = 'nbrqp'.split('').map((t, i) => ({ c: 'w', t, home: i + 8 }))
  const F = game('4k3/8/8/8/8/4P3/8/4K3 w - - 0 1', { lost: five })
  assert.ok(!next(F, 2, [s('e3'), s('d4')]).opt.some(o => o.v === 'c'))
})

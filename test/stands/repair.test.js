import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, status, chars } from '../../src/core/powers.js'
import { parseSq as s, name } from '../../src/core/chess.js'

const game = (fen, more = {}) => newGame({ sets: { w: 'repair', b: 'repair' }, unlock: true, ...(fen && { fen }), ...more })
// Действие принято, и запись воспроизводит то же состояние.
const run = (S, act) => {
  const out = apply(S, act)
  assert.ok(out?.S, 'не принято: ' + JSON.stringify(act))
  assert.deepEqual(apply(S, out.rec.act).S, out.S)
  return out.S
}
const go = (S, ...ms) => ms.reduce((S, m) => run(S, { m }), S)
const at = (S, n) => chars(S.pos)[s(n)]
const sq = (S, i, k = []) => (next(S, i, k)?.sq ?? []).map(name).sort()

test('Возврат: фигура на поле ухода, затем обычный ход', () => {
  let S = go(game(), 'g1f3', 'e7e5', 'f3g5', 'b8c6')
  assert.deepEqual(sq(S, 0), ['g5'])
  S = run(S, { p: 0, k: [s('g5'), 'f3e5'] })
  assert.equal(at(S, 'e5'), 'N')
  assert.equal(at(S, 'f3'), null)
  assert.equal(at(S, 'g5'), null)
})

test('Возврат вытесняет врага в потери', () => {
  let S = go(game(), 'g1f3', 'e7e5', 'f3g5', 'd8f6', 'e2e3', 'f6f3')
  S = run(S, { p: 0, k: [s('g5'), 'e3e4'] })
  assert.equal(at(S, 'f3'), 'N')
  const q = Object.values(S.pos.pc).find(p => p.c === 'b' && p.t === 'q')
  assert.equal(q.fate, 'captured')
  assert.equal(q.lost.cause, 'power')
})

test('Возврат не вытесняет союзника', () => {
  const S = go(game(), 'e2e4', 'e7e5', 'd1e2', 'b8c6')
  // Пешка e4 ушла с e2, где теперь ферзь; ферзь ушёл с d1 — туда можно.
  assert.deepEqual(sq(S, 0), ['e2'])
})

test('Восстановление: на стартовое поле или рядом с местом гибели', () => {
  const S0 = game('4k3/8/8/8/8/8/8/4K3 w - - 0 1', { lost: [{ c: 'w', t: 'n', home: 'b1', sq: 'e5' }] })
  const cells = sq(S0, 1)
  // d6 и f6 дали бы шах: подготовка шаха не даёт.
  assert.deepEqual(cells, ['b1', 'd4', 'd5', 'e4', 'e6', 'f4', 'f5'])
  const S = run(S0, { p: 1, k: [s('d5'), 'd5c7'] })
  assert.equal(at(S, 'c7'), 'N')
})

test('Восстановление: выбор типа, если на клетку годятся разные потери', () => {
  const S0 = game('4k3/8/8/8/8/8/8/4K3 w - - 0 1', { lost: [{ c: 'w', t: 'n', home: 'b1', sq: 'c3' }, { c: 'w', t: 'b', home: 'c1', sq: 'c3' }] })
  const v = next(S0, 1, [s('c2')])
  assert.deepEqual(v.opt.map(o => o.v).sort(), ['b', 'n'])
  const S = run(S0, { p: 1, k: [s('c2'), 'b', 'e1d1'] })
  assert.equal(at(S, 'c2'), 'B')
})

test('Сборка: до трёх потерь, враги на клетках гибнут, союзника не вытеснить', () => {
  const S0 = game('4k3/8/8/8/8/8/1p6/R3K3 w - - 0 1', {
    lost: [{ c: 'w', t: 'n', home: 'b1', sq: 'f5' }, { c: 'w', t: 'r', home: 'h1', sq: 'h1' }, { c: 'w', t: 'q', home: 'd1', sq: 'a1' }]
  })
  assert.deepEqual(status(S0, 'w').map(x => x.ready), [false, true, true])
  const cells = sq(S0, 2)
  assert.ok(!cells.includes('a1'), 'союзник на a1')
  assert.deepEqual(cells, ['b1', 'd1', 'f5', 'h1'])
  assert.ok(next(S0, 2, [s('b1')]).end)
  const S = run(S0, { p: 2, k: [s('b1'), s('h1'), s('d1')] })
  assert.equal(at(S, 'b1'), 'N')
  assert.equal(at(S, 'h1'), 'R')
  assert.equal(at(S, 'd1'), 'Q')
  assert.equal(S.pos.turn, 'b')
  // Враг на месте гибели погибает.
  const T0 = game('4k3/8/8/5p2/8/8/8/4K3 w - - 0 1', { lost: [{ c: 'w', t: 'n', home: 'b1', sq: 'f5' }] })
  const T = run(T0, { p: 2, k: [s('f5')] })
  assert.equal(at(T, 'f5'), 'N')
  assert.equal(Object.values(T.pos.pc).find(p => p.c === 'b' && p.t === 'p').fate, 'captured')
})

test('Сборка под шахом обязана его снять', () => {
  const S0 = game('4k3/8/8/8/8/8/8/r3K3 w - - 0 1', { lost: [{ c: 'w', t: 'n', home: 'b1', sq: 'g4' }, { c: 'w', t: 'q', home: 'd1', sq: 'd1' }] })
  // Слева ладья: b1 и d1 перекрывают, g4 годится только с добавкой, поэтому без «Завершить».
  assert.deepEqual(sq(S0, 2), ['b1', 'd1', 'g4'])
  assert.ok(!next(S0, 2, [s('g4')]).end)
  assert.deepEqual(sq(S0, 2, [s('g4')]), ['d1'])
  assert.ok(next(S0, 2, [s('b1')]).end)
  const S = run(S0, { p: 2, k: [s('d1')] })
  assert.equal(at(S, 'd1'), 'Q')
})

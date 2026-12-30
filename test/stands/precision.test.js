import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, status, legal, chars, inCheck } from '../../src/core/powers.js'
import { parseSq } from '../../src/core/chess.js'

const sq = parseSq
const cell = x => (typeof x === 'string' && /^[a-h][1-8]$/.test(x) ? sq(x) : x)
const game = (fen, w = SET, b = SET, more = {}) => newGame({ sets: { w, b }, unlock: true, fen, ...more })
// Применяет умение и проверяет, что запись действия воспроизводит тот же итог.
function act(S, p, ...k) {
  const a = { p, k: k.map(cell) }, r = apply(S, a)
  assert.ok(r, 'действие должно пройти: ' + JSON.stringify(a))
  assert.deepEqual(apply(S, r.rec.act).S, r.S, 'повтор записи')
  return r.S
}
const no = (S, p, ...k) => assert.equal(apply(S, { p, k: k.map(cell) }), null, 'должно быть запрещено: ' + k)
const move = (S, m) => { const r = apply(S, { m }); assert.ok(r, 'ход ' + m); return r.S }
const at = (S, s) => chars(S.pos)[sq(s)] ?? '.'
// Каждый предложенный выбор ведёт к допустимому завершению.
function walk(S, p, k = [], budget = { n: 1500 }) {
  const v = next(S, p, k)
  assert.ok(v, 'узел должен существовать: ' + JSON.stringify(k))
  if (--budget.n < 0) return
  const picks = v.sq ?? v.mv?.map(m => m.str) ?? v.opt?.map(o => o.v) ?? []
  if (v.end || v.done) assert.ok(apply(S, { p, k }), 'завершение ' + JSON.stringify(k))
  else assert.ok(picks.length, 'тупик ' + JSON.stringify(k))
  if (v.done) assert.equal(picks.length, 0)
  for (const x of picks) walk(S, p, [...k, x], budget)
}
const SET = 'precision'

test('Поправка: взятие с возвратом на исходную клетку, затем ход', () => {
  const S = game('7k/8/8/8/3p4/4N3/8/4K3 w - - 0 1')
  const T = act(S, 0, 'e3', 'd4', 'y', 'e1d1')
  assert.equal(at(T, 'e3'), 'N')
  assert.equal(at(T, 'd4'), '.')
  assert.equal(at(T, 'd1'), 'K')
  const U = act(S, 0, 'e3', 'd4', 'n', 'd4f5')
  assert.equal(at(U, 'f5'), 'N')
  assert.equal(at(U, 'e3'), '.')
  // Без взятия выбора возврата нет.
  const V = act(S, 0, 'e3', 'e4', 'e4c5')
  assert.equal(at(V, 'c5'), 'N')
  walk(S, 0)
})

test('Звёздный палец: враг в двух клетках сквозь фигуру', () => {
  const S = game('7k/8/8/8/8/p7/P7/R3K3 w - - 0 1')
  const T = act(S, 1, 'a1', 'a3')
  assert.equal(at(T, 'a3'), '.')
  assert.equal(at(T, 'a1'), 'R')
  assert.equal(T.pos.pc[S.pos.at[sq('a3')]].lost.cause, 'power')
  walk(S, 1)
})

test('Звёздный палец: король останавливает луч', () => {
  const S = game('8/8/8/8/2p5/2k5/2N5/4K3 w - - 0 1')
  no(S, 1, 'c2', 'c4')
  const R = game('8/8/8/8/2p5/2P5/2N5/k3K3 w - - 0 1')
  assert.equal(at(act(R, 1, 'c2', 'c4'), 'c4'), '.')
})

test('Серия: два взятия и отступ', () => {
  const S = game('7k/8/3p4/2p5/3Q4/8/8/4K3 w - - 0 1')
  const T = act(S, 2, 'd4', 'c5', 'd6', 'e7')
  assert.equal(at(T, 'e7'), 'Q')
  assert.equal(at(T, 'c5') + at(T, 'd6') + at(T, 'd4'), '...')
  assert.ok(next(S, 2, [sq('d4'), sq('c5'), sq('d6'), sq('e7')]).done)
  const U = act(S, 2, 'd4', 'c5')
  assert.equal(at(U, 'c5'), 'Q')
  walk(S, 2)
})

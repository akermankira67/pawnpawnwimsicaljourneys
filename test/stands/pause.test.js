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
const SET = 'pause'

test('Подготовка: взятие соседнего врага, затем обычный ход', () => {
  const S = game('7k/8/8/4p3/3N4/8/8/4K3 w - - 0 1')
  const T = act(S, 0, 'd4', 'e5', 'e5f7')
  assert.equal(at(T, 'e5'), '.')
  assert.equal(at(T, 'f7'), 'N')
  assert.equal(Object.values(T.pos.pc).filter(p => p.c === 'b' && p.fate).length, 1)
  walk(S, 0)
})

test('Подготовка не даёт шах и не трогает короля', () => {
  // Ладья на g7 открыла бы шах с соседнего поля g8 — такой подготовки нет.
  const S = game('7k/8/8/8/8/8/6R1/4K3 w - - 0 1')
  assert.ok(!next(S, 0, [sq('g2')]).sq.includes(sq('h2')))
  assert.ok(!next(S, 0, []).sq.includes(sq('e1')))
})

test('Двойной темп: ровно два хода, без короля и рокировки', () => {
  const S = game('7k/8/8/8/8/8/P7/R3K3 w Q - 0 1')
  const v = next(S, 1, [])
  assert.ok(v.mv.every(m => m.t !== 'k'))
  assert.ok(!next(S, 1, ['a2a4']).end)
  no(S, 1, 'a2a4')
  const T = act(S, 1, 'a2a4', 'a1a3')
  assert.equal(at(T, 'a4'), 'P')
  assert.equal(at(T, 'a3'), 'R')
  walk(S, 1)
})

test('Двойной темп: шах завершает серию', () => {
  const S = game('7k/8/8/8/8/8/P7/R3K3 w - - 0 1')
  const T = act(S, 1, 'a1b1', 'b1b8')
  assert.ok(inCheck(T.pos, 'b'))
})

test('Длинная пауза: до трёх ходов, шах завершает', () => {
  const S = game('7k/8/8/8/8/8/8/R3K3 w - - 0 1')
  const v = next(S, 2, ['a1a8'])
  assert.ok(v.done && !v.mv)
  const T = act(S, 2, 'a1a2', 'a2b2', 'b2b3')
  assert.equal(at(T, 'b3'), 'R')
  assert.ok(next(S, 2, ['a1a2', 'a2b2', 'b2b3']).done)
  const U = act(S, 2, 'a1a2')
  assert.equal(at(U, 'a2'), 'R')
  walk(S, 2, [], { n: 800 })
})

test('Длинная пауза: взятие на проходе живёт всю серию', () => {
  let S = game('7k/1p6/8/P7/8/8/8/4K1R1 b - - 0 1')
  S = move(S, 'b7b5')
  const T = act(S, 2, 'g1g2', 'a5b6')
  assert.equal(at(T, 'b6'), 'P')
  assert.equal(at(T, 'b5'), '.')
})

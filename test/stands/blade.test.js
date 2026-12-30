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
const SET = 'blade'

test('Выпад: слон берёт врага в трёх клетках и может отскочить', () => {
  const S = game('7k/8/8/8/5p2/8/8/2B1K3 w - - 0 1')
  const T = act(S, 0, 'c1', 'f4', 'y')
  assert.equal(at(T, 'c1'), 'B')
  assert.equal(at(T, 'f4'), '.')
  const U = act(S, 0, 'c1', 'f4')
  assert.equal(at(U, 'f4'), 'B')
  walk(S, 0)
})

test('Выпад: дальше трёх клеток и за фигурой нельзя; конь бьёт по лучу', () => {
  const S = game('7k/8/8/6p1/8/8/8/2B1K3 w - - 0 1')
  assert.equal(next(S, 0, []), null)
  const R = game('7k/8/8/8/1p6/8/1P6/1N2K3 w - - 0 1')
  assert.equal(next(R, 0, []), null)
  const N = game('7k/8/8/8/1p6/8/8/1N2K3 w - - 0 1')
  assert.equal(at(act(N, 0, 'b1', 'b4'), 'b4'), 'N')
})

test('Парирование: уничтожить взявшего и вернуть взятую фигуру', () => {
  let S = game('1r5k/8/8/8/1P6/2N5/8/4K3 b - - 0 1')
  S = move(S, 'b8b4')
  const T = act(S, 1, 'b4', 'p', 'e1d1')
  assert.equal(at(T, 'b4'), 'P')
  assert.equal(Object.values(T.pos.pc).filter(p => p.c === 'b' && p.t === 'r')[0].fate, 'captured')
  walk(S, 1)
  // Через очередь условие пропадает.
  const later = move(move(S, 'e1d1'), 'h8g8')
  assert.equal(next(later, 1, []), null)
})

test('Без доспехов: шаги слоном и конём, затем боец пропускает свой ход', () => {
  const S = game('7k/p7/5p2/8/8/8/8/1N2K3 w - - 0 1')
  let T = act(S, 2, 'b1', 'c3', 'f6')
  assert.equal(at(T, 'f6'), 'N')
  assert.equal(at(T, 'c3'), '.')
  T = move(T, 'a7a6')
  assert.ok(legal(T.pos, 'w').every(m => m.from !== sq('f6')))
  T = move(move(T, 'e1d1'), 'a6a5')
  assert.ok(legal(T.pos, 'w').some(m => m.from === sq('f6')))
  walk(S, 2, [], { n: 600 })
})

test('Без доспехов: не больше трёх взятий и четырёх шагов', () => {
  const S = game('7k/8/2p5/1p6/p7/2p5/8/1N2K3 w - - 0 1')
  // Кb1×c3 (конь), ×a4 (конь), ×b5 (слон) — три взятия; четвёртое ×c6 запрещено.
  const k = ['b1', 'c3', 'a4', 'b5'].map(cell)
  const v = next(S, 2, k)
  assert.ok(v.end && !v.sq.includes(sq('c6')))
  no(S, 2, ...k, sq('c6'))
  const T = act(S, 2, ...k, sq('a6'))
  assert.equal(at(T, 'a6'), 'N')
  assert.ok(next(S, 2, [...k, sq('a6')]).done)
})

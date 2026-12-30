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
const SET = 'void'

test('Укрытие: фигура уходит, поле зарезервировано, возврат в начале своей очереди', () => {
  const S = game('4k3/8/8/8/8/8/2b5/3RK3 w - - 0 1')
  // Нельзя приземлиться на зарезервированное поле.
  assert.ok(!next(S, 0, [sq('d1')]).mv.some(m => m.to === sq('d1')))
  walk(S, 0)
  let T = act(S, 0, 'd1', 'e1e2')
  assert.equal(at(T, 'd1'), '.')
  assert.equal(T.pos.pc[S.pos.at[sq('d1')]].fate, 'hidden')
  // Ходы, после которых возврат ладьи дал бы шах ходившему королю, запрещены.
  const bl = legal(T.pos, 'b').map(m => m.str)
  assert.ok(!bl.includes('e8d8') && !bl.includes('e8d7'))
  assert.ok(bl.includes('e8f8'))
  assert.equal(apply(T, { m: 'e8d8' }), null)
  T = move(T, 'e8f8')
  assert.equal(at(T, 'd1'), 'R')
  assert.ok(T.pos.fx.some(f => f.kind === 'void.return'))
  // Поглощение соседнего врага — бесплатно, затем обычный ход.
  assert.ok(status(T, 'w')[0].ready)
  walk(T, 0, [], { n: 400 })
  const U = act(T, 0, 'c2', 'e2e3')
  assert.equal(at(U, 'c2'), '.')
  assert.deepEqual(U.led.ready.w, T.led.ready.w)
  assert.equal(U.led.lock.w, T.led.lock.w)
})

test('Укрытие: бесплатное поглощение без готового таймера', () => {
  // Без unlock: доводим до четвёртого хода, прячем, затем поглощение на пятом (набор закрыт).
  let S = newGame({ sets: { w: 'void', b: 'void' }, fen: '4k3/p7/8/8/8/8/2b5/3RK2R w - - 0 1' })
  for (const [w, b] of [['h1h2', 'a7a6'], ['h2h1', 'a6a5'], ['h1h2', 'a5a4']]) S = move(move(S, w), b)
  S = act(S, 0, 'd1', 'h2h3')
  S = move(S, 'e8f8')
  const st = status(S, 'w')
  assert.ok(st[0].ready && !st[1].ready)
  const U = act(S, 0, 'c2', 'h3h4')
  assert.equal(at(U, 'c2'), '.')
})

test('Нырок: сквозь фигуры, поглощение на пути и взятие на конце', () => {
  const S = game('4k3/8/8/n7/8/p7/P7/R3K3 w - - 0 1')
  const T = act(S, 1, 'a1', 'a5', 'a3')
  assert.equal(at(T, 'a5'), 'R')
  assert.equal(at(T, 'a3') + at(T, 'a1'), '..')
  assert.equal(at(T, 'a2'), 'P')
  const U = act(S, 1, 'a1', 'a4')
  assert.equal(at(U, 'a3'), 'p')
  walk(S, 1)
})

test('Нырок: король останавливает луч', () => {
  const S = game('8/8/8/8/8/k7/8/R3K3 w - - 0 1')
  assert.ok(!next(S, 1, [sq('a1')]).sq.includes(sq('a4')))
})

test('Поглощение: пять шагов, одна смена направления, враги стёрты', () => {
  const S = game('k7/8/5p2/8/8/3p4/8/3Q3K w - - 0 1')
  const k = ['d1', 'd2', 'd3', 'd4', 'e5', 'f6'].map(cell)
  assert.deepEqual(next(S, 2, k.slice(0, 5)).sq, [sq('f6')])
  const T = act(S, 2, ...k)
  assert.equal(at(T, 'f6'), 'Q')
  assert.equal(at(T, 'd3') + at(T, 'd1'), '..')
  assert.ok(next(S, 2, k).done)
  walk(S, 2, [], { n: 800 })
})

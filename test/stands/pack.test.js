import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, chars, legal } from '../../src/core/powers.js'
import { parseSq as s } from '../../src/core/chess.js'

const game = (fen, more = {}) => newGame({ sets: { w: 'pack', b: 'pack' }, unlock: true, fen, ...more })
const act = (S, a) => {
  const out = apply(S, typeof a === 'string' ? { m: a } : a)
  assert.ok(out?.S, 'не принято: ' + JSON.stringify(a))
  assert.equal(apply(S, out.rec.act)?.S.key, out.S.key, 'запись не воспроизводится')
  return out.S
}
const no = (S, a) => assert.equal(apply(S, a), null, JSON.stringify(a))
const at = (S, n) => chars(S.pos)[s(n)]

test('Коготь: пешка берёт соседнего врага; с напарником рядом с жертвой — второе взятие', () => {
  const S = game('7k/8/8/8/3P4/2Pn4/4b3/K7 w - - 0 1')
  const T = act(S, { p: 0, k: [s('d4'), s('d3'), s('e2')] })
  assert.equal(at(T, 'e2'), 'P')
  assert.equal(at(T, 'd3'), null)
  const one = next(S, 0, [s('d4'), s('d3')])
  assert.equal(one.end, true)
  assert.ok(one.sq.includes(s('e2')))
  const U = act(S, { p: 0, k: [s('d4'), s('d3')] })
  assert.equal(at(U, 'd3'), 'P')
  assert.equal(at(U, 'e2'), 'b')
  // Без второй пешки рядом с жертвой второго взятия нет.
  const L = game('7k/8/8/8/3P4/3n4/4b3/K7 w - - 0 1')
  no(L, { p: 0, k: [s('d4'), s('d3'), s('e2')] })
  act(L, { p: 0, k: [s('d4'), s('d3')] })
})

test('Коготь: пешка не попадает на крайнюю горизонталь', () => {
  const S = game('3nk3/4P3/8/8/8/8/8/K7 w - - 0 1')
  no(S, { p: 0, k: [s('e7'), s('d8')] })
})

test('Охота: пешки ходят и берут как король до конца следующей своей очереди, после взятия возвращается пешка', () => {
  const S = game('7k/8/8/8/4Pn2/8/8/K7 w - - 0 1', { lost: [{ c: 'w', t: 'p', home: 'b2' }] })
  const v = next(S, 1, [s('e4')])
  assert.ok(v.sq === undefined || !v.sq.includes(s('e4')))
  assert.deepEqual(v.opt.map(o => o.v), ['go'])
  assert.ok(next(S, 1, [s('e4'), 'go']).mv.some(m => m.str === 'e4f4'))
  const T = act(S, { p: 1, k: [s('e4'), 'go', 'e4f4'] })
  assert.equal(at(T, 'f4'), 'P')
  assert.equal(at(T, 'e4'), 'P', 'потерянная пешка вернулась на поле охотника')
  let U = act(T, 'h8g8')
  assert.ok(legal(U.pos, 'w').some(m => m.str === 'f4g3'), 'охота длится до конца следующей своей очереди')
  U = act(U, 'a1b1')
  U = act(U, 'g8h8')
  assert.ok(!legal(U.pos, 'w').some(m => m.str === 'f4g3'), 'охота кончилась')
})

test('Охота: до трёх пешек, король-геометрия без выхода на крайние горизонтали', () => {
  const S = game('7k/4P3/8/8/8/8/1P1P4/K7 w - - 0 1')
  const T = next(S, 1, [s('b2'), s('d2'), s('e7')])
  assert.ok(T.mv, 'после трёх пешек сразу обычный ход')
  assert.ok(!T.mv.some(m => m.str === 'e7d8' || m.str === 'e7f8'), 'не на крайний ряд чужой геометрией')
  assert.ok(T.mv.some(m => m.str === 'b2a3') && T.mv.some(m => m.str === 'e7e6'))
  act(S, { p: 1, k: [s('b2'), s('d2'), s('e7'), 'e7e8q'] })
})

test('Стая: до четырёх разных пешек по шагу, новая пешка после взятия, новорождённые не участвуют', () => {
  const S = game('7k/8/8/3n4/2PPPP2/8/8/K7 w - - 0 1')
  const a = next(S, 2, [s('d4'), s('d5')])
  assert.deepEqual(a.opt.map(o => o.v), ['y', 'n'])
  const b = next(S, 2, [s('d4'), s('d5'), 'y'])
  assert.equal(b.end, true)
  assert.ok(!b.sq.includes(s('d4')), 'новорождённая не участвует')
  assert.ok(!b.sq.includes(s('d5')), 'та же пешка второй раз не ходит')
  const T = act(S, { p: 2, k: [s('d4'), s('d5'), 'y', s('c4'), s('b5'), s('e4'), s('e5'), s('f4'), s('g3')] })
  assert.equal(at(T, 'd4'), 'P')
  assert.equal(at(T, 'd5'), 'P')
  assert.equal(at(T, 'g3'), 'P')
  assert.equal(T.pos.turn, 'b')
  assert.equal(next(S, 2, [s('d4'), s('d5'), 'y', s('c4'), s('b5'), s('e4'), s('e5'), s('f4'), s('g3')]).done, true)
  const U = act(S, { p: 2, k: [s('d4'), s('d5'), 'n'] })
  assert.equal(at(U, 'd4'), null)
})

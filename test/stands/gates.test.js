import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, chars } from '../../src/core/powers.js'
import { parseSq } from '../../src/core/chess.js'

const s = parseSq
const game = (fen, more) => newGame({ sets: { w: 'gates', b: 'gates' }, unlock: true, fen, ...more })
// Применяет действие и проверяет, что запись воспроизводится из того же исходного состояния.
const play = (S, act) => {
  const out = apply(S, typeof act === 'string' ? { m: act } : act)
  assert.ok(out?.S, `не принято: ${JSON.stringify(act)}`)
  assert.deepEqual(apply(S, out.rec.act).S.pos, out.S.pos)
  return out.S
}
const at = (S, n) => chars(S.pos)[s(n)]
const sq = (S, i, k) => (next(S, i, k.map(x => (typeof x === 'string' && /^[a-h][1-8]$/.test(x) ? s(x) : x)))?.sq ?? []).map(x => 'abcdefgh'[x & 7] + ((x >> 3) + 1))

test('Туннель: перенос до трёх клеток сквозь фигуры со взятием на выходе', () => {
  const S = game('7k/8/5r2/8/3PP3/2N5/8/K7 w - - 0 1')
  const out = sq(S, 0, ['c3'])
  assert.ok(out.includes('f6') && out.includes('c6') && !out.includes('g7') && !out.includes('d4'))
  const T = play(S, { p: 0, k: [s('c3'), s('f6')] })
  assert.equal(at(T, 'f6'), 'N')
  assert.equal(at(T, 'c3'), null)
  assert.ok(Object.values(T.pos.pc).some(p => p.t === 'r' && p.fate === 'captured' && p.lost.cause === 'capture'))
  assert.equal(T.pos.turn, 'b')
})

test('Туннель: пешка не попадает на крайние горизонтали', () => {
  const S = game('7k/8/4P3/8/8/8/8/K7 w - - 0 1')
  const out = sq(S, 0, ['e6'])
  assert.ok(out.includes('d7') && out.includes('e5') && !out.includes('e8') && !out.includes('d8'))
})

test('Ворота: проход тихим ходом, выход со взятием, сгорание после прохода', () => {
  const S = game('7k/8/8/7n/8/8/8/R3K3 w - - 0 1')
  const view = next(S, 1, [s('a4'), s('h5')])
  assert.ok(view.mv.some(m => m.str === 'a1a4@' && m.exit === s('h5')))
  const T = play(S, { p: 1, k: [s('a4'), s('h5'), 'a1a4@'] })
  assert.equal(at(T, 'h5'), 'R')
  assert.equal(at(T, 'a4'), null)
  assert.equal(at(T, 'a1'), null)
  assert.ok(!T.pos.fx.some(f => f.kind === 'gates'))
})

test('Ворота: живут до конца следующего своего хода, новая пара заменяет старую', () => {
  let S = game('7k/8/8/8/8/8/8/R3K3 w - - 0 1')
  S = play(S, { p: 1, k: [s('a3'), s('f5'), 'e1d1'] })
  S = play(S, 'h8g8')
  // На следующем своём ходу проход ещё открыт.
  const T = play(S, 'a1a3@')
  assert.equal(at(T, 'f5'), 'R')
  // Новая пара заменяет старую.
  let U = play(S, { p: 1, k: [s('b3'), s('g6'), 'd1e1'] })
  const g = U.pos.fx.filter(f => f.kind === 'gates')
  assert.equal(g.length, 1)
  assert.deepEqual([g[0].a, g[0].b], [s('b3'), s('g6')])
  // Без прохода ворота гаснут после следующего своего хода.
  U = play(play(U, 'g8h8'), 'e1d1')
  assert.ok(!U.pos.fx.some(f => f.kind === 'gates'))
})

test('Ворота: если выход занят своим, прохода нет, ход на вход обычный', () => {
  const S = game('7k/8/8/7N/8/8/8/R3K3 w - - 0 1')
  const view = next(S, 1, [s('a4'), s('h5')])
  assert.ok(!view.mv.some(m => m.str === 'a1a4@'))
  assert.ok(view.mv.some(m => m.str === 'a1a4'))
})

test('Обмен: враг в потери, на его поле — своя потеря или живая союзная фигура', () => {
  const S = game('3rk3/8/8/3n4/8/8/8/R3K3 w - - 0 1', { lost: [{ c: 'w', t: 'q', home: 'd1' }, { c: 'w', t: 'p', home: 'a2' }] })
  const T = play(S, { p: 2, k: [s('d5'), 'l', 'q'] })
  assert.equal(at(T, 'd5'), 'Q')
  assert.ok(Object.values(T.pos.pc).some(p => p.t === 'n' && p.fate === 'captured' && p.lost.cause === 'power'))
  const U = play(S, { p: 2, k: [s('d5'), 'm', s('a1')] })
  assert.equal(at(U, 'd5'), 'R')
  assert.equal(at(U, 'a1'), null)
  // Пешку на восьмую горизонталь вывести нельзя.
  assert.deepEqual(next(S, 2, [s('d8'), 'l']).opt.map(o => o.v), ['q'])
})

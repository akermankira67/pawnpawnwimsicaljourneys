import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, chars, legal, status } from '../../src/core/powers.js'
import { parseSq, name } from '../../src/core/chess.js'

const s = parseSq
const game = (fen, more) => newGame({ sets: { w: 'script', b: 'script' }, unlock: true, fen, ...more })
const play = (S, act) => {
  const out = apply(S, typeof act === 'string' ? { m: act } : act)
  assert.ok(out?.S, `не принято: ${JSON.stringify(act)}`)
  assert.deepEqual(apply(S, out.rec.act).S.pos, out.S.pos)
  return out.S
}
const at = (S, n) => chars(S.pos)[s(n)]
const sq = (S, i, k = []) => (next(S, i, k)?.sq ?? []).map(name).sort()
const moves = (S, from) => legal(S.pos, S.pos.turn).filter(m => m.from === s(from)).map(m => m.str)

test('Молчание: два хода соперника фигура стоит и молчит, третий — только запись', () => {
  let S = game('4k3/p7/8/3n4/8/8/7P/K7 w - - 0 1')
  S = play(S, { p: 0, k: [s('d5'), 'a1b1'] })
  assert.deepEqual(moves(S, 'd5'), [])
  S = play(play(S, 'e8d8'), 'b1a1')
  assert.deepEqual(moves(S, 'd5'), [])
  S = play(play(S, 'd8e8'), 'a1b1')
  // Третий ход соперника: конь ходит, запись ещё есть.
  assert.ok(moves(S, 'd5').length > 0)
  assert.ok(S.pos.fx.some(f => f.kind === 'script.record'))
  assert.ok(!S.pos.fx.some(f => f.kind === 'script.silence'))
  S = play(S, 'e8d8')
  assert.ok(!S.pos.fx.some(f => f.kind === 'script.record'))
})

test('Молчание: под шахом недоступно', () => {
  const S = game('4k3/8/8/r2n4/8/8/8/K7 w - - 0 1')
  assert.equal(status(S, 'w')[0].ready, false)
})

test('Вычеркнуть: враг рядом со своей фигурой; по выбору — своя пешка на его поле', () => {
  const S = game('4k3/p7/8/3n4/4B3/8/8/K7 w - - 0 1', { lost: [{ c: 'w', t: 'p', home: 'b2' }] })
  assert.deepEqual(sq(S, 1), ['d5'])
  const view = next(S, 1, [s('d5')])
  assert.ok(view.end && view.opt.some(o => o.v === 'p'))
  const T = play(S, { p: 1, k: [s('d5')] })
  assert.equal(at(T, 'd5'), null)
  const U = play(S, { p: 1, k: [s('d5'), 'p'] })
  assert.equal(at(U, 'd5'), 'P')
})

test('Вычеркнуть: с записью «Молчания» — на любом расстоянии; пешку на крайний ряд не вернуть', () => {
  let S = game('3rk3/p7/8/8/8/8/7P/K7 w - - 0 1', { lost: [{ c: 'w', t: 'p', home: 'b2' }] })
  assert.equal(next(S, 1, []), null)
  S = play(S, { p: 0, k: [s('d8'), 'a1b1'] })
  S = play(S, 'a7a6')
  assert.deepEqual(sq(S, 1), ['d8'])
  const view = next(S, 1, [s('d8')])
  assert.ok(view.done && !view.opt)
  const T = play(S, { p: 1, k: [s('d8')] })
  assert.equal(at(T, 'd8'), null)
})

test('Приказ: враг берёт фигуру своего цвета; по выбору исполнитель вычеркнут', () => {
  const S = game('4k3/p7/8/3n4/8/8/3r3P/K7 w - - 0 1')
  assert.ok(sq(S, 2).includes('d2'))
  assert.deepEqual(sq(S, 2, [s('d2')]), ['d5'])
  const T = play(S, { p: 2, k: [s('d2'), s('d5')] })
  assert.equal(at(T, 'd5'), 'r')
  assert.equal(at(T, 'd2'), null)
  assert.equal(T.pos.turn, 'b')
  const U = play(S, { p: 2, k: [s('d2'), s('d5'), 'x'] })
  assert.equal(at(U, 'd5'), null)
  assert.equal(Object.values(U.pos.pc).filter(p => p.c === 'b' && p.fate === 'captured').length, 2)
})

test('Приказ: нельзя открыть шах королю исполнителя или поставить своего короля под удар', () => {
  // Конь e7 связан ладьёй e1; взятие им своей пешки c6 открыло бы короля e8.
  const S = game('4k3/4n3/2p5/8/8/8/8/K3R3 w - - 0 1')
  assert.deepEqual(sq(S, 2, [s('e7')]), [])
  // Ладья a8 берёт пешку a2: при короле d1 можно, при короле a1 это шах своему королю — нельзя.
  assert.deepEqual(sq(game('r3k3/8/8/8/8/8/p7/3K4 w - - 0 1'), 2), ['a8'])
  assert.equal(next(game('r3k3/8/8/8/8/8/p7/K7 w - - 0 1'), 2, []), null)
})

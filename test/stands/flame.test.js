import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, chars, legal } from '../../src/core/powers.js'
import { parseSq, name } from '../../src/core/chess.js'

const s = parseSq
const game = (fen, more) => newGame({ sets: { w: 'flame', b: 'flame' }, unlock: true, fen, ...more })
const play = (S, act) => {
  const out = apply(S, typeof act === 'string' ? { m: act } : act)
  assert.ok(out?.S, `не принято: ${JSON.stringify(act)}`)
  assert.deepEqual(apply(S, out.rec.act).S.pos, out.S.pos)
  return out.S
}
const at = (S, n) => chars(S.pos)[s(n)]
const sq = (S, i, k = []) => (next(S, i, k)?.sq ?? []).map(name).sort()

test('Искра: первый враг на свободной диагонали слона или ферзя, до трёх клеток, затем обычный ход', () => {
  // Слон c1: на диагонали e3 (враг) и за ним f4. Ферзь a8 смотрит на e4 (четыре клетки — далеко). Слон h1: первая фигура своя.
  const S = game('Q7/7k/8/8/4n3/4n3/6P1/K1B4B w - - 0 1')
  assert.deepEqual(sq(S, 0), ['e3'])
  const T = play(S, { p: 0, k: [s('e3'), 'c1d2'] })
  assert.equal(at(T, 'e3'), null)
  assert.equal(at(T, 'd2'), 'B')
  assert.equal(at(T, 'e4'), 'n')
  assert.ok(Object.values(T.pos.pc).some(p => p.t === 'n' && p.fate === 'captured' && p.lost.cause === 'power'))
})

test('Искра: подготовка не может дать шах', () => {
  // Сжечь коня d7 — открыть шах ферзём a4 королю e8: вариант не предлагается.
  const S = game('4k3/3n4/8/8/Q7/8/8/K7 w - - 0 1')
  assert.equal(next(S, 0, []), null)
})

test('Огненный крест: огонь до двух клеток по линиям ладьи, до первой фигуры; свои не горят', () => {
  const S = game('7k/8/4n3/8/2r2Pr1/4p3/8/K7 w - - 0 1')
  assert.ok(sq(S, 1).includes('e4'))
  const T = play(S, { p: 1, k: [s('e4')] })
  assert.equal(at(T, 'e6'), null)
  assert.equal(at(T, 'c4'), null)
  assert.equal(at(T, 'e3'), null)
  assert.equal(at(T, 'f4'), 'P')
  assert.equal(at(T, 'g4'), 'r')
  assert.equal(T.pos.turn, 'b')
  // Центр, от которого никто не сгорает, не предлагается.
  assert.ok(!sq(S, 1).includes('a5'))
})

test('Огненная линия: полоса из четырёх клеток, враги сгорают, стена на два хода соперника', () => {
  let S = game('r6k/8/8/1n1b4/8/8/8/K7 w - - 0 1')
  // Полоса с королём недопустима; полоса a8–d8 со взятием ладьи допустима.
  assert.ok(!sq(S, 2).includes('h8') && !sq(S, 2).includes('a1'))
  assert.deepEqual(sq(S, 2, [s('a8')]), ['a5', 'd8'])
  S = play(S, { p: 2, k: [s('a5'), s('d5')] })
  for (const n of ['a5', 'b5', 'c5', 'd5']) assert.equal(at(S, n), null)
  assert.ok(S.pos.fx.some(f => f.kind === 'wall' && f.cells.length === 4))
  // Ладья a8 не проходит сквозь стену и не встаёт на неё.
  assert.ok(!legal(S.pos, 'b').some(m => m.str === 'a8a4' || m.str === 'a8a5'))
  assert.ok(legal(S.pos, 'b').some(m => m.str === 'a8a6'))
  S = play(S, 'h8g8')
  S = play(S, 'a1b1')
  assert.ok(S.pos.fx.some(f => f.kind === 'wall'))
  S = play(S, 'g8h8')
  assert.ok(!S.pos.fx.some(f => f.kind === 'wall'))
  assert.ok(legal(S.pos, 'b').some(m => m.str === 'a8a4'))
})

test('Огненная линия: стена закрывает линии атак', () => {
  // Ладья a8 давала бы шах по вертикали королю a1, но стена a3–a6 закрывает линию.
  const S = game('r6k/8/8/8/8/8/8/K7 b - - 0 1')
  const T = play(S, { p: 2, k: [s('a2'), s('a5')] })
  assert.ok(T.pos.fx.some(f => f.kind === 'wall'))
  assert.equal(apply(T, { m: 'a1a2' }), null)
})

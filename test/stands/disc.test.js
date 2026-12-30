import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, chars, legal } from '../../src/core/powers.js'
import { parseSq, name } from '../../src/core/chess.js'

const s = parseSq
const game = (fen, more) => newGame({ sets: { w: 'disc', b: 'disc' }, unlock: true, fen, ...more })
const play = (S, act) => {
  const out = apply(S, typeof act === 'string' ? { m: act } : act)
  assert.ok(out?.S, `не принято: ${JSON.stringify(act)}`)
  assert.deepEqual(apply(S, out.rec.act).S.pos, out.S.pos)
  return out.S
}
const at = (S, n) => chars(S.pos)[s(n)]
const sq = (S, i, k = []) => (next(S, i, k)?.sq ?? []).map(name).sort()
const moves = (S, from) => legal(S.pos, S.pos.turn).filter(m => m.from === s(from)).map(m => m.str)

test('Изъятие: враг стоит два хода соперника, своя фигура в эту очередь ходит по его геометрии', () => {
  let S = game('4k3/p7/8/3n4/8/8/7P/K2R4 w - - 0 1')
  const view = next(S, 0, [s('d5')])
  assert.ok(view.mv.some(m => m.str === 'd1e3'))
  S = play(S, { p: 0, k: [s('d5'), 'd1e3'] })
  assert.equal(at(S, 'e3'), 'R')
  // Чужой диск только на эту очередь.
  assert.ok(!S.pos.fx.some(f => f.kind === 'disc.geo'))
  assert.deepEqual(moves(S, 'd5'), [])
  S = play(play(S, 'e8d8'), 'e3e4')
  assert.deepEqual(moves(S, 'd5'), [])
  S = play(play(S, 'd8c8'), 'e4e3')
  assert.ok(moves(S, 'd5').length > 0)
})

test('Изъятие у пешки: шаг вперёд на одно поле и взятие по диагонали вперёд по своему цвету', () => {
  const S = game('4k3/p7/8/8/2n5/3R4/8/K7 w - - 0 1')
  const mv = next(S, 0, [s('a7')]).mv.filter(m => m.from === s('d3')).map(m => m.str)
  // Ладья бьёт по диагонали вперёд, как белая пешка; тихо по диагонали и назад по диагонали — нет.
  assert.ok(mv.includes('d3c4') && !mv.includes('d3e4') && !mv.includes('d3c2'))
})

test('Копия: пешка ходит как фигура-донор, не на крайние ряды; при взятии можно заменить потерей', () => {
  const S = game('1b2k3/p7/8/5n2/8/8/2P5/K7 w - - 0 1', { lost: [{ c: 'w', t: 'b', home: 'f1' }] })
  // Донор — чёрный слон b8; пешка c2 ходит как слон.
  const to = sq(S, 1, [s('b8'), s('c2')])
  assert.ok(to.includes('f5') && to.includes('a4') && !to.includes('c3') && !to.includes('b1') && !to.includes('d1'))
  const T = play(S, { p: 1, k: [s('b8'), s('c2'), s('f5')] })
  assert.equal(at(T, 'f5'), 'P')
  const U = play(S, { p: 1, k: [s('b8'), s('c2'), s('f5'), 'y'] })
  assert.equal(at(U, 'f5'), 'B')
  const pawn = Object.values(U.pos.pc).find(p => p.c === 'w' && p.t === 'p')
  assert.equal(pawn.fate, 'captured')
  assert.equal(pawn.lost.cause, 'sacrifice')
  // Тихий ход замены не даёт.
  assert.ok(!next(S, 1, [s('b8'), s('c2'), s('a4')])?.opt)
})

test('Подмена: враг под ударом погибает, на его поле — своя потеря с геометрией жертвы на два своих хода', () => {
  let S = game('4k3/p7/8/3n4/8/8/7P/K2R4 w - - 0 1', { lost: [{ c: 'w', t: 'q', home: 'd1' }] })
  assert.deepEqual(sq(S, 2), ['d5'])
  S = play(S, { p: 2, k: [s('d5'), 'q'] })
  assert.equal(at(S, 'd5'), 'Q')
  S = play(S, 'e8f8')
  // Ферзь d5 ходит и как конь.
  assert.ok(moves(S, 'd5').includes('d5f6'))
  S = play(play(S, 'h2h3'), 'f8e8')
  assert.ok(moves(S, 'd5').includes('d5f6'))
  S = play(play(S, 'h3h4'), 'e8f8')
  assert.ok(!moves(S, 'd5').includes('d5f6'))
})

test('Подмена без потерь недоступна', () => {
  assert.equal(next(game('4k3/p7/8/3n4/8/8/7P/K2R4 w - - 0 1'), 2, []), null)
})

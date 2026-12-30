import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, chars, legal, status } from '../../src/core/powers.js'
import { parseSq as s } from '../../src/core/chess.js'

const game = fen => newGame({ sets: { w: 'bubble', b: 'bubble' }, unlock: true, fen })
const act = (S, a) => {
  const out = apply(S, typeof a === 'string' ? { m: a } : a)
  assert.ok(out?.S, 'не принято: ' + JSON.stringify(a))
  assert.equal(apply(S, out.rec.act)?.S.key, out.S.key, 'запись не воспроизводится')
  return out.S
}
const no = (S, a) => assert.equal(apply(S, a), null, JSON.stringify(a))
const at = (S, n) => chars(S.pos)[s(n)]
const sorted = list => [...list].sort((a, b) => a - b)

test('Скольжение: своя фигура скользит по свободному лучу до четырёх клеток и берёт первого врага', () => {
  const S = game('7k/8/8/8/5n2/8/8/K1B5 w - - 0 1')
  const sq = next(S, 0, [s('c1')]).sq
  // Слон по диагонали до f4 со взятием, дальше нельзя; по горизонтали и вертикали — до четырёх клеток.
  assert.ok(sq.includes(s('d2')) && sq.includes(s('e3')) && sq.includes(s('f4')))
  assert.ok(!sq.includes(s('g5')))
  assert.ok(sq.includes(s('c5')) && !sq.includes(s('c6')))
  assert.ok(sq.includes(s('g1')) && !sq.includes(s('h1')))
  const T = act(S, { p: 0, k: [s('c1'), s('f4')] })
  assert.equal(at(T, 'f4'), 'B')
  assert.equal(T.pos.turn, 'b')
  // Конь тоже скользит.
  const N = game('7k/8/8/8/8/8/8/K1N5 w - - 0 1')
  act(N, { p: 0, k: [s('c1'), s('c5')] })
})

test('Скольжение: пешка не выходит на крайнюю горизонталь, путь закрыт своей фигурой', () => {
  const S = game('7k/2P5/8/8/8/8/2P5/K1R5 w - - 0 1')
  no(S, { p: 0, k: [s('c7'), s('c8')] })
  no(S, { p: 0, k: [s('c1'), s('c3')] })
  act(S, { p: 0, k: [s('c7'), s('c6')] })
})

test('Похищение: враг обездвижен на два хода соперника, в эту очередь своя фигура проходит сквозь него', () => {
  const S = game('7k/p7/8/8/n7/8/8/R6K w - - 0 1')
  assert.ok(!legal(S.pos, 'w').some(m => m.str === 'a1a7'))
  const mv = next(S, 1, [s('a4')]).mv.map(m => m.str)
  assert.ok(mv.includes('a1a7') && mv.includes('a1a5'))
  assert.ok(!mv.includes('a1a4'), 'на поле пузыря не встать')
  let T = act(S, { p: 1, k: [s('a4'), 'a1a7'] })
  assert.equal(at(T, 'a7'), 'R')
  assert.equal(at(T, 'a4'), 'n')
  assert.ok(!legal(T.pos, 'b').some(m => m.from === s('a4')), 'похищенный не ходит')
  T = act(T, 'h8g8')
  T = act(T, 'a7a8')
  assert.ok(!legal(T.pos, 'b').some(m => m.from === s('a4')), 'второй ход соперника')
  T = act(T, 'g8g7')
  // Проход сквозь пузырь был только в очередь похищения.
  assert.ok(!legal(T.pos, 'w').some(m => m.str === 'a8a3'))
  T = act(T, 'h1g1')
  assert.ok(legal(T.pos, 'b').some(m => m.from === s('a4')), 'похищение кончилось')
})

test('Сквозной удар: сквозь фигуры, до двух врагов, стрелок на месте и может быть обездвижен, король останавливает', () => {
  const S0 = game('q7/k7/r7/n7/P7/p7/P7/R3K3 w - - 0 1')
  const rook = S0.pos.at[s('a1')]
  // Ладья обездвижена: умение всё равно доступно.
  const S = { ...S0, pos: { ...S0.pos, fx: [{ eid: 'test', kind: 'freeze', owner: 'b', of: 'b', until: 5, pid: rook }] } }
  assert.ok(status(S, 'w')[2].ready)
  const targets = sorted(next(S, 2, [s('a1')]).sq)
  assert.deepEqual(targets, [s('a3'), s('a5'), s('a6')])
  const T = act(S, { p: 2, k: [s('a1'), s('a3'), s('a6')] })
  assert.equal(at(T, 'a1'), 'R')
  assert.equal(at(T, 'a3'), null)
  assert.equal(at(T, 'a6'), null)
  assert.equal(at(T, 'a5'), 'n')
  const p = T.pos.pc[S.pos.at[s('a6')]]
  assert.equal(p.fate, 'captured', 'обычные потери')
  assert.equal(p.lost.cause, 'power')
  no(S, { p: 2, k: [s('a1'), s('a3'), s('a5'), s('a6')] })
})

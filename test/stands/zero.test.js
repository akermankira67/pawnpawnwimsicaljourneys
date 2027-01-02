// Помощники: партия, ход с проверкой воспроизводимости записи.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as C from '../../src/core/chess.js'
import * as P from '../../src/core/powers.js'
import { sha256 } from '../../src/core/sha256.js'

const s = C.parseSq
const game = (w, b, fen, more) => P.newGame({ sets: { w, b }, unlock: true, ...(fen && { fen }), ...more })
// Действие обязано пройти, а его запись — дать то же состояние из исходного S (в том числе после JSON-копии).
function play(S, act) {
  const out = P.apply(S, typeof act === 'string' ? { m: act } : act)
  assert.ok(out?.S, `не принято: ${JSON.stringify(act)}`)
  const again = P.apply(JSON.parse(JSON.stringify(S)), out.rec.act)
  assert.ok(again?.S, `запись не воспроизводится: ${JSON.stringify(out.rec.act)}`)
  assert.equal(JSON.stringify(again.S), JSON.stringify(out.S))
  return out
}
const go = (S, ...acts) => acts.reduce((S, act) => play(S, act).S, S)
const at = (S, n) => P.chars(S.pos)[s(n)]
const idAt = (S, n) => S.pos.at[s(n)]
const no = (S, act) => assert.equal(P.apply(S, act), null, JSON.stringify(act))
const squares = (S, i, k = []) => (P.next(S, i, k)?.sq ?? []).map(C.name).sort()

// Каждый предложенный выбор ведёт к допустимому завершению.
function walk(S, p, k = [], budget = { n: 3000 }) {
  const v = P.next(S, p, k)
  assert.ok(v, 'нет узла ' + JSON.stringify(k))
  if (--budget.n < 0) return
  const picks = v.sq ?? v.mv?.map(m => m.str) ?? v.opt?.map(o => o.v) ?? []
  if (v.end || v.done) assert.ok(P.apply(S, { p, k })?.S, 'завершение ' + JSON.stringify(k))
  else assert.ok(picks.length, 'тупик ' + JSON.stringify(k))
  for (const x of picks) walk(S, p, [...k, x], budget)
}

test('очистка: снимает вражеские метки и ограничения, затем обычный ход', () => {
  // Белые отмечают коня b8 «Прогнозом»; очистка снимает метку, права стереть у белых не будет.
  const S = go(game('foresight', 'zero'), { p: 0, k: [s('b8'), 'e2e4'] })
  assert.deepEqual(squares(S, 0), ['e8'])
  const T = go(S, { p: 0, k: [s('e8'), 'b8c6'] })
  assert.deepEqual([T.pos.fx.length, at(T, 'c6')], [0, 'n'])
  // Обездвиживание соперника тоже снимается, своя полезная метка остаётся.
  const Z = game('zero', 'pause'), pid = idAt(Z, 'g1'), own = idAt(Z, 'b1')
  const fx = [{ eid: 'b0freeze', kind: 'freeze', owner: 'b', of: 'b', until: 5, pid }, { eid: 'w0mine', kind: 'mine', owner: 'w', of: 'b', until: 3, pid: own }]
  const F = { ...Z, pos: { ...Z.pos, fx } }
  assert.equal(P.legal(F.pos, 'w').some(m => m.from === s('g1')), false)
  const U = go(F, { p: 0, k: [s('e1'), 'g1f3'] })
  assert.deepEqual([at(U, 'f3'), U.pos.fx.map(f => f.kind)], ['N', ['mine']])
  // Снимать нечего и вернуть некого — умение закрыто.
  assert.equal(P.next(Z, 0, []), null)
})

test('очистка: возврат пешки или лёгкой фигуры, погибшей в прошлую очередь соперника, на стартовое поле', () => {
  const S = go(game('pause', 'zero'), 'e2e4', 'd7d5', 'e4d5')
  assert.deepEqual(squares(S, 0), ['d7'])
  const T = go(S, { p: 0, k: [s('d7'), 'g8f6'] })
  assert.deepEqual([at(T, 'd7'), at(T, 'd5'), at(T, 'f6')], ['p', 'P', 'n'])
  assert.equal(T.pos.pc[idAt(T, 'd7')].moved, true)
  assert.equal(P.canRestore(S, 'b'), true)
  // Позже — уже нельзя.
  assert.equal(P.next(go(S, 'a7a6', 'a2a3'), 0, []), null)
})

test('сброс: удаляет зоны и ловушки, возвращает до двух потерь от способностей', () => {
  const fen = 'r1b1kb1r/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
  const lost = [{ c: 'b', t: 'n', home: 'b8', cause: 'power' }, { c: 'b', t: 'n', home: 'g8', cause: 'power' }, { c: 'b', t: 'q', home: 'd8', cause: 'capture' }]
  const S = go(game('charge', 'zero', fen, { lost }), { p: 0, k: [s('e2'), 'e2e4'] })
  assert.equal(S.pos.fx[0].kind, 'mine')
  assert.deepEqual(squares(S, 1), ['b8', 'e8', 'g8'])
  assert.equal(P.next(S, 1, [s('b8')]).end, true)
  const T = go(S, { p: 1, k: [s('b8'), s('g8')] })
  assert.deepEqual([at(T, 'b8'), at(T, 'g8'), at(T, 'd8'), T.pos.fx.length, T.pos.turn], ['n', 'n', null, 0, 'w'])
  const U = go(S, { p: 1, k: [s('e8')] })
  assert.deepEqual([at(U, 'b8'), U.pos.fx.length], [null, 0])
  assert.equal(P.canRestore(S, 'b'), true)
  // Без зон и потерь от способностей — закрыто.
  assert.equal(P.next(game('pause', 'zero', 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'), 1, []), null)
})

test('вето: отмена последней очереди соперника, его ход пропущен, сразу свой ход', () => {
  const S = go(game('zero', 'pause'), 'e2e4', 'd7d5', 'g1f3', 'd5e4')
  assert.equal(P.canRestore(S, 'w'), true)
  assert.deepEqual(squares(S, 2), ['e1'])
  const T = go(S, { p: 2, k: [s('e1'), 'f3g5'] })
  assert.deepEqual(['e4', 'd5', 'g5', 'd7'].map(x => at(T, x)), ['P', 'p', 'N', null])
  assert.deepEqual([T.pos.turn, T.led.played, T.led.ready.w[2] > 4, T.line.length], ['b', { w: 3, b: 2 }, true, 4])
  assert.equal(Object.values(T.pos.pc).some(p => p.fate), false)
  // Отменяется и обычная способность соперника, но её расход не возвращается.
  const M = go(game('zero', 'charge'), 'e2e4', { p: 0, k: [s('d7'), 'd7d5'] })
  const V = go(M, { p: 2, k: [s('e1'), 'd2d4'] })
  assert.deepEqual([at(V, 'd7'), at(V, 'd4'), V.pos.fx.length, V.led.ready.b, V.led.lock.b], ['p', 'P', 0, M.led.ready.b, M.led.lock.b])
})

test('вето отменяет звезду с перезаписью истории, расход остаётся', () => {
  const S = go(game('zero', 'charge'), 'e2e4', 'e7e5', 'g1f3', { p: 2, k: ['e7e6'] })
  assert.equal(at(S, 'e6'), 'p')
  const V = go(S, { p: 2, k: [s('e1'), 'd2d4'] })
  assert.deepEqual(['e6', 'e5', 'f3', 'd4'].map(x => at(V, x)), [null, 'p', 'N', 'P'])
  assert.deepEqual(V.led.ready.b, S.led.ready.b)
  assert.equal(V.led.lock.b, S.led.lock.b)
})

test('сброс и очистка: все выборы ведут к завершению', () => {
  const lost = [{ c: 'b', t: 'n', home: 'b8', cause: 'power' }, { c: 'b', t: 'n', home: 'g8', cause: 'power' }]
  const S = go(game('charge', 'zero', 'r1bqkb1r/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', { lost }), { p: 0, k: [s('e2'), 'e2e4'] })
  walk(S, 1)
  walk(go(game('pause', 'zero'), 'e2e4', 'd7d5', 'e4d5'), 0)
})

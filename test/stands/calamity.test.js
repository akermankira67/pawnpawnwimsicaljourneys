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

const dead = (S, c, t) => Object.values(S.pos.pc).filter(p => p.c === c && p.t === t && p.fate)

test('предупреждение: взявший враг погибает, даже издалека; король гасит', () => {
  const S = go(game('calamity', 'pause', '4k3/8/8/4p3/r2N4/8/7P/4K3 w - - 0 1'), { p: 0, k: [s('d4'), 'h2h3'] })
  assert.deepEqual(S.pos.fx.map(f => [f.kind, f.of, f.until]), [['calamity.warn', 'b', 2]])
  const T = go(S, 'e5d4')
  assert.deepEqual([at(T, 'd4'), dead(T, 'b', 'p')[0].lost.cause, T.pos.fx.length], [null, 'power', 0])
  const R = go(S, 'a4d4')
  assert.deepEqual([at(R, 'd4'), at(R, 'e5'), dead(R, 'b', 'r').length], [null, 'p', 1])
  const K = go(go(game('calamity', 'pause', '8/8/8/4k3/3N4/8/7P/4K3 w - - 0 1'), { p: 0, k: [s('d4'), 'h2h3'] }), 'e5d4')
  assert.equal(at(K, 'd4'), 'k')
  // Без взятия — ничего; метка держится два хода соперника.
  const Q = go(S, 'e8f8', 'h3h4', 'f8e8')
  assert.equal(Q.pos.fx.length, 0)
})

test('предупреждение не вскрывает короля взявшей стороны', () => {
  const S = go(game('calamity', 'pause', '4k3/8/4r3/8/4P3/8/7P/4RK2 w - - 0 1'), { p: 0, k: [s('e4'), 'h2h3'] })
  const T = go(S, 'e6e4')
  assert.equal(at(T, 'e4'), 'r')
})

test('преследование: в конце каждого из двух ходов соперника гибнет ближайший атакующий', () => {
  const S = go(game('calamity', 'pause', '3r1k2/b7/8/4p3/3N4/8/7P/4K3 w - - 0 1'), { p: 1, k: [s('d4'), 'h2h3'] })
  assert.equal(at(S, 'e5'), 'p') // в свою очередь не срабатывает
  const T = go(S, 'f8g8')
  assert.deepEqual([at(T, 'e5'), at(T, 'a7'), at(T, 'd8')], [null, 'b', 'r'])
  const U = go(T, 'h3h4', 'g8h8')
  assert.deepEqual([at(U, 'a7'), at(U, 'd8')], [null, 'r'])
  const V = go(U, 'h4h5', 'h8g8')
  assert.equal(at(V, 'd8'), 'r')
  assert.equal(V.pos.fx.length, 0)
  // Равная дальность: сначала по вертикали a…h.
  const W = go(game('calamity', 'pause', '5k2/8/8/2p1p3/3N4/8/7P/4K3 w - - 0 1'), { p: 1, k: [s('d4'), 'h2h3'] }, 'f8g8')
  assert.deepEqual([at(W, 'c5'), at(W, 'e5')], [null, 'p'])
})

test('расплата: до трёх врагов, бравших фигуры или атакующих, затем ход', () => {
  const S = go(game('calamity', 'pause', '4k3/8/2b5/3p4/4N3/8/r5P1/4K3 b - - 0 1'), 'd5e4')
  assert.deepEqual(P.next(S, 2, []).opt.map(o => o.v), ['1', '2'])
  assert.deepEqual(squares(S, 2, ['1']), ['a2', 'e4'])
  const T = go(S, { p: 2, k: ['2', s('e4'), s('a2'), 'g2g3'] })
  assert.deepEqual([at(T, 'e4'), at(T, 'a2'), at(T, 'c6'), at(T, 'g3'), T.led.ready.w[2] > 4], [null, null, 'b', 'P', true])
  assert.deepEqual(dead(T, 'b', 'r').map(p => p.lost.cause), ['power'])
  const U = go(S, { p: 2, k: ['1', s('a2'), 'e1d2'] })
  no(S, { p: 2, k: ['1', s('e4'), s('a2'), 'g2g3'] })
  assert.deepEqual([at(U, 'a2'), at(U, 'e4'), at(U, 'd2')], [null, 'p', 'K'])
  // Без потери в прошлую очередь — нельзя.
  assert.equal(P.next(go(S, 'g2g3', 'a2a3'), 2, []), null)
})

test('расплата: все выборы ведут к завершению', () => {
  walk(go(game('calamity', 'pause', '4k3/8/2b5/3p4/4N3/8/r5P1/4K3 b - - 0 1'), 'd5e4'), 2)
})

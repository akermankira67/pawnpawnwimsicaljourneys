// Помощники: партия, ход с проверкой воспроизводимости записи.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as C from '../../src/core/chess.js'
import * as P from '../../src/core/powers.js'

import { veil, Flow } from '../../src/ui/power-flow.js'
import { maskFor } from '../../src/core/bot.js'
import { plan } from '../../src/ui/vfx-plan.js'
import { stopsBetween } from '../../src/ui/history.js'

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

test('Эпитафия скрыта от соперника и бота, не отражается в записи и в сцене', () => {
  const S = game('foresight', 'pause')
  const cast = target => play(S, { p: 0, k: [s(target), 'e2e4'] })
  const a = cast('g8'), b = cast('b8')
  assert.deepEqual(a.rec.cells, b.rec.cells)
  assert.equal(veil(a.S, 'b').pos.fx[0].pid, null)
  assert.equal(maskFor(a.S, 'b').pos.fx[0].pid, null)
  const scene = x => plan({ before: S, after: x.S, rec: x.rec, viewer: 'b' })
  assert.deepEqual(scene(a), scene(b))
  assert.equal(a.S.key, b.S.key)
  assert.equal(go(a.S, 'b8c6', 'd2d3').pos.fx.length, 0)
})

test('Эпитафия срабатывает на возврат коня и не расходует новую перезарядку', () => {
  const S = game('foresight', 'pause')
  const T = go(S, { p: 0, k: [s('g8'), 'e2e4'] }, { p: 1, k: ['g8f6', 'f6g8'] })
  const U = { ...T, unlock: false }
  const action = 'm' + idAt(T, 'g8')
  assert.equal(P.status(U, 'w')[0].ready, true)
  assert.equal(P.status(U, 'w')[0].free, true)
  assert.ok(P.next(U, 0).opt.some(o => o.v === action))
  no(U, { p: 0, k: [action, s('b1'), s('b4'), 'g1f3'] })
  no(U, { p: 0, k: [action, s('e1'), s('e2'), 'g1f3'] })
  const V = go(U, { p: 0, k: [action, s('b1'), s('b3'), 'g1f3'] })
  assert.equal(at(V, 'b3'), 'N')
  assert.deepEqual(V.led.ready.w, T.led.ready.w)
  assert.equal(V.pos.fx.length, 0)
})

test('Эпитафия спасает только взятую целью фигуру, в пределах двух клеток', () => {
  const S = go(game('foresight', 'pause'), 'e2e4', 'd7d5', { p: 0, k: [s('d5'), 'g1f3'] }, 'd5e4')
  const r = P.next(S, 0).opt.find(x => x.v.startsWith('r')).v
  no(S, { p: 0, k: [r, s('b4'), 'b1c3'] })
  const T = go(S, { p: 0, k: [r, s('c4'), 'b1c3'] })
  assert.equal(at(T, 'c4'), 'P')
  assert.equal(at(T, 'e4'), 'p')
})

test('Стирание времени: спасение, перемещение и обычный ход вместе и по отдельности', () => {
  const S = go(game('foresight', 'pause'), 'e2e4', 'd7d5', 'g1f3', 'd5e4')
  const e = s('e4'), victim = P.next(S, 1, [e]).opt.find(x => x.v.startsWith('v')).v
  assert.deepEqual(P.next(S, 1).sq, [e])
  const rescue = [e, victim, s('b4')]
  no(S, { p: 1, k: [e, victim, s('a4'), 'go', 'b1c3'] })
  assert.equal(at(go(S, { p: 1, k: [...rescue, 'go', 'b1c3'] }), 'b4'), 'P')
  const jump = [s('b1'), s('d3'), 'd3f4']
  assert.equal(at(go(S, { p: 1, k: [e, 'skip', ...jump] }), 'f4'), 'N')
  const T = go(S, { p: 1, k: [...rescue, 'move', ...jump] })
  assert.deepEqual(['b4', 'e4', 'f4'].map(x => at(T, x)), ['P', 'p', 'N'])
})

test('Стёртое время спасает обе потери, сохраняет ход и расходы противника', () => {
  const S = game('foresight', 'pause', '4k3/8/8/8/8/r2B1N2/PP6/4K1N1 b - - 0 1')
  const T = go(S, { p: 1, k: ['a3d3', 'd3f3'] })
  const k = [s('c4'), s('g4'), 'move', s('a2'), s('a6'), 'move', s('b2'), s('b6'), 'g1f3']
  const flow = new Flow()
  flow.start(2)
  for (const x of k) flow.take(x, flow.scene(T, 'w'))
  const act = flow.scene(T, 'w').act
  assert.deepEqual(act, { p: 2, k })
  const { S: U, rec } = play(T, act)
  assert.deepEqual(['a6','b6','c4','g4','f3'].map(x => at(U,x)), ['P','P','B','N','N'])
  assert.deepEqual(U.led.ready.b, T.led.ready.b)
  assert.equal(U.led.ready.w[2], 9)
  assert.equal(U.fork, null)
  const historyStops = stopsBetween({ states: [T,U], moves: [rec] }, 0, 1)
  assert.equal(historyStops.length, 4)
  const [scene] = plan({ before: T, after: U, rec, viewer: 'w', historyStops })
  assert.equal(scene.steps.length, 4)
  assert.equal(scene.move.to, s('f3'))
  assert.ok(!P.next(T, 2, k.slice(0,3)).sq.includes(s('c4')))
  assert.ok(!P.next(T, 2, k.slice(0,6)).sq.includes(s('a6')))
})

test('Перенос не берёт, не даёт шах, не переносит короля и не превращает пешку', () => {
  const S = game('foresight', 'pause', '4k3/7p/8/8/8/8/P7/R3K3 w - - 0 1')
  assert.ok(!P.next(S, 2).sq.includes(s('e1')))
  assert.ok(!P.next(S, 2, [s('a1')]).sq.includes(s('e5')))
  assert.ok(!P.next(S, 2, [s('a1')]).sq.includes(s('h7')))
  assert.ok(!P.next(S, 2, [s('a2')]).sq.includes(s('a8')))
  const mate = go(game('foresight', 'pause'), 'f2f3','e7e5','g2g4','d8h4')
  assert.equal(mate.result.kind, 'checkmate')
  assert.equal(P.next(mate, 2), null)
})

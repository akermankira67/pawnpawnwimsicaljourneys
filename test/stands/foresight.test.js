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

test('прогноз: метка, бесплатное стирание сдвинувшегося врага', () => {
  const S = go(game('foresight', 'pause'), { p: 0, k: [s('g8'), 'e2e4'] })
  assert.deepEqual(S.pos.fx.map(f => [f.kind, f.pid]), [['foresight.mark', idAt(S, 'g8')]])
  const T = go(S, 'g8f6')
  assert.deepEqual(T.pos.fx.map(f => [f.kind, f.owner, f.pid]), [['foresight.erase', 'w', idAt(T, 'f6')]])
  assert.deepEqual(squares(T, 0), ['f6'])
  const ready = T.led.ready.w, lock = T.led.lock.w
  const { S: U } = play(T, { p: 0, k: [s('f6'), 'd2d4'] })
  assert.deepEqual([at(U, 'f6'), at(U, 'd4')], [null, 'P'])
  assert.equal(Object.values(U.pos.pc).find(p => p.c === 'b' && p.t === 'n' && p.fate).lost.cause, 'power')
  // Бесплатно: таймер и блокировка набора не тратятся.
  assert.deepEqual([U.led.ready.w, U.led.lock.w, U.pos.fx.length], [ready, lock, 0])
  // Не сдвинулся — права нет; не воспользовался — право сгорает.
  assert.equal(go(S, 'a7a6').pos.fx.length, 0)
  assert.equal(go(T, 'a2a3', 'a7a6').pos.fx.length, 0)
})

test('прогноз: стирание снимает начальный шах, но не даёт шах; метка под шахом недоступна', () => {
  const S = go(game('foresight', 'pause', '4k3/r7/8/8/8/8/8/4K3 w - - 0 1'), { p: 0, k: [s('a7'), 'e1f1'] }, 'a7f7')
  assert.equal(P.inCheck(S.pos, 'w'), true)
  const T = go(S, { p: 0, k: [s('f7'), 'f1g1'] })
  assert.deepEqual([at(T, 'f7'), at(T, 'g1')], [null, 'K'])
  // Слон d7 связан и остаётся на линии: стирание открыло бы шах.
  const B = go(game('foresight', 'pause', '4k3/3b3p/8/8/B7/8/7P/4K3 w - - 0 1'), { p: 0, k: [s('d7'), 'e1d1'] }, 'd7c6')
  assert.equal(B.pos.fx[0].kind, 'foresight.erase')
  assert.deepEqual(squares(B, 0), ['c6', 'h7']) // стирания нет, только обычный «Прогноз»
  const M = go(B, { p: 0, k: [s('c6'), 'd1e1'] })
  assert.deepEqual([at(M, 'c6'), M.pos.fx.map(f => f.kind), M.led.lock.w], ['b', ['foresight.mark'], 3])
  const C = game('foresight', 'pause', '4k3/8/8/8/8/8/4r3/4K3 w - - 0 1')
  assert.equal(P.next(C, 0, []), null)
})

test('вырезанный миг: возврат рядом с местом гибели, затем можно взять атакующего', () => {
  const S = go(game('foresight', 'pause'), 'e2e4', 'd7d5', 'a2a3', 'd5e4')
  assert.deepEqual(squares(S, 1), ['d3', 'd4', 'd5', 'e3', 'e5', 'f3', 'f4', 'f5'])
  const T = go(S, { p: 1, k: [s('d3'), 'a3a4'] })
  assert.deepEqual([at(T, 'd3'), at(T, 'e4')], ['P', 'p'])
  const U = go(S, { p: 1, k: [s('d3'), 'd3e4'] })
  assert.deepEqual([at(U, 'd3'), at(U, 'e4')], [null, 'P'])
  no(S, { p: 1, k: [s('d3')] })
  no(S, { p: 1, k: [s('c3'), 'a3a4'] })
  assert.equal(P.canRestore(S, 'w'), true)
  // Только в следующую очередь.
  no(go(S, 'h2h3', 'a7a6'), { p: 1, k: [s('d3'), 'a3a4'] })
})

test('вырезанный миг не предлагает поле, с которого фигура дала бы шах', () => {
  // Белый конь e6 взят пешкой d7; с d6 и f6 он дал бы шах королю e8.
  const S = go(game('foresight', 'pause', '4k3/3p4/4N3/8/8/8/7P/4K3 b - - 0 1'), 'd7e6')
  assert.deepEqual(squares(S, 1), ['d5', 'd7', 'e5', 'e7', 'f5', 'f7'])
})

test('развилка работает со взятиями', () => {
  const S = game('foresight', 'pause', '4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1')
  const node = P.next(S, 2, ['e4d5', 'e4e5'])
  assert.equal(node.done, true)
  let F = go(S, { p: 2, k: ['e4d5', 'e4e5'] })
  F = go(F, { r: 'e8d7' })
  const T = go(F, { c: 0 })
  assert.deepEqual([at(T, 'd5'), at(T, 'd7'), T.pos.turn, T.led.ready.w[2] > 4], ['P', 'k', 'w', true])
})

test('вырезанный миг и стирание: все выборы ведут к завершению', () => {
  walk(go(game('foresight', 'pause'), 'e2e4', 'd7d5', 'a2a3', 'd5e4'), 1)
  walk(go(game('foresight', 'pause'), { p: 0, k: [s('g8'), 'e2e4'] }, 'g8f6'), 0)
})

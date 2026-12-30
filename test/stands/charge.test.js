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
test('мина: взрыв при взятии, замена прежней, под шахом нельзя', () => {
  const S = go(game('charge', 'pause', '4k3/8/8/4p3/3N4/8/8/4K3 w - - 0 1'), { p: 0, k: [s('d4'), 'e1d1'] })
  assert.deepEqual(S.pos.fx.map(f => [f.kind, f.pid, f.until]), [['mine', idAt(S, 'd4'), 3]])
  const { S: T, rec } = play(S, 'e5d4')
  assert.deepEqual([at(T, 'd4'), rec.act.x, T.pos.fx.length, T.led.burned.length], [null, 1, 0, 1])
  assert.equal(Object.values(T.pos.pc).find(p => p.c === 'b' && p.t === 'p').lost.cause, 'power')
  // Новая мина заменяет прежнюю.
  const R = go(game('charge', 'pause'), { p: 0, k: [s('b1'), 'b1c3'] }, 'a7a6', { p: 0, k: [s('g1'), 'g1f3'] })
  assert.deepEqual(R.pos.fx.filter(f => f.kind === 'mine').map(f => f.pid), [idAt(R, 'f3')])
  // Король не заряжается, в записи нет клетки.
  assert.equal(squares(game('charge', 'pause'), 0).includes('e1'), false)
  assert.equal(play(game('charge', 'pause'), { p: 0, k: [s('b1'), 'e2e4'] }).rec.cells[0].text, 'Мина поставлена · e4')
  const C = game('charge', 'pause', '4k3/8/8/8/8/8/4r3/4K2N w - - 0 1')
  assert.equal(P.status(C, 'w')[0].why, 'Под шахом недоступно')
})

test('скрытая мина: чужая программа не знает клетку и сверяет ответ по sha256', () => {
  const fen = '4k3/8/8/4p3/3N4/8/7P/4K3 w - - 0 1'
  const S = game('charge', 'pause', fen), pid = idAt(S, 'd4'), h = sha256('соль:' + pid)
  const open = go(S, { p: 0, k: [s('d4'), 'e1d1'], h, s: 'соль' })
  // Программа соперника: те же наборы, клетка мины неизвестна.
  const veiled = go(game('charge', 'pause', fen), { p: 0, k: [null, 'e1d1'], h })
  assert.deepEqual(veiled.pos.fx.map(f => [f.kind, f.pid, f.h]), [['mine', null, h]])
  assert.equal(open.key, veiled.key)
  assert.deepEqual(P.apply(veiled, { m: 'e5d4' }), { need: true })
  no(veiled, { m: 'e5d4', x: 1, v: { id: pid, s: 'другая' } })
  const a = play(open, 'e5d4'), b = P.apply(veiled, a.rec.act)
  assert.deepEqual(a.rec.act, { m: 'e5d4', x: 1, v: { id: pid, s: 'соль' } })
  assert.deepEqual(b.S.pos, a.S.pos)
  assert.equal(at(b.S, 'd4'), null)
})

test('подрыв пешки: до двух соседних врагов на выбор', () => {
  const S = game('charge', 'pause', '4k3/8/8/3nbr2/4P3/8/8/4K3 w - - 0 1')
  assert.deepEqual(P.next(S, 1, []).opt.map(o => o.v), ['p'])
  assert.deepEqual(squares(S, 1, ['p']), ['e4'])
  assert.deepEqual(squares(S, 1, ['p', s('e4')]), ['d5', 'e5', 'f5'])
  assert.equal(P.next(S, 1, ['p', s('e4')]).end, true)
  const T = go(S, { p: 1, k: ['p', s('e4'), s('d5'), s('f5')] })
  assert.deepEqual(['e4', 'd5', 'e5', 'f5'].map(x => at(T, x)), [null, null, 'b', null])
  const gone = Object.values(T.pos.pc).filter(p => p.fate).map(p => [p.t, p.lost.cause]).sort()
  assert.deepEqual(gone, [['n', 'power'], ['p', 'sacrifice'], ['r', 'power']])
  assert.equal(T.pos.turn, 'b')
  no(S, { p: 1, k: ['p', s('e4'), s('d5'), s('f5'), s('e5')] })
  no(S, { p: 1, k: ['p', s('e4'), s('d5'), s('d5')] })
  assert.equal(at(go(S, { p: 1, k: ['p', s('e4')] }), 'e4'), null)
})

test('подрыв мины: все соседние враги, чужая программа проверяет соль', () => {
  const fen = '4k3/8/8/2pnb3/3N4/8/7P/4K3 w - - 0 1'
  const S = game('charge', 'pause', fen), pid = idAt(S, 'd4'), h = sha256('x:' + pid)
  const open = go(S, { p: 0, k: [s('d4'), 'e1d1'], h, s: 'x' }, 'e8f8')
  const veiled = go(game('charge', 'pause', fen), { p: 0, k: [null, 'e1d1'], h }, 'e8f8')
  assert.deepEqual(P.next(open, 1, []).opt.map(o => o.v), ['p', 'm'])
  assert.deepEqual(squares(open, 1, ['m']), ['d4'])
  assert.deepEqual(squares(veiled, 1, ['m']), ['d4', 'h2'])
  // Своя программа знает соль сама и дописывает её в действие.
  assert.equal(play(open, { p: 1, k: ['m', s('d4')] }).rec.act.s, 'x')
  no(open, { p: 1, k: ['m', s('d4')], s: 'y' })
  no(veiled, { p: 1, k: ['m', s('h2')], s: 'x' })
  const a = play(open, { p: 1, k: ['m', s('d4')], s: 'x' })
  assert.deepEqual(['d4', 'c5', 'd5', 'e5', 'h2'].map(x => at(a.S, x)), [null, null, null, null, 'P'])
  assert.equal(a.S.pos.fx.length, 0)
  const b = P.apply(veiled, a.rec.act)
  assert.deepEqual(b.S.pos, a.S.pos)
})

test('откат: возврат погибших и другой обычный ход, звезда соперника — граница', () => {
  const S = go(game('charge', 'pause', '4k3/8/3p4/8/8/5N2/P7/4K3 w - - 0 1'), 'f3e5', 'd6e5')
  assert.equal(P.canRestore(S, 'w'), true)
  no(S, { p: 2, k: ['f3e5'] })
  const T = go(S, { p: 2, k: ['f3g5'] })
  assert.deepEqual(['f3', 'g5', 'd6', 'e5'].map(x => at(T, x)), [null, 'N', 'p', null])
  assert.deepEqual([T.pos.turn, T.led.played.w, T.led.ready.w[2] > 4, T.line.length], ['b', 2, true, 1])
  assert.equal(Object.values(T.pos.pc).some(p => p.fate), false)
  // Откат чёрных (звезда) закрывает белым путь назад через неё.
  const U = go(game('charge', 'charge', '4k3/8/3p4/8/8/5N2/P7/4K3 w - - 0 1'), 'a2a3', 'e8d8', 'f3e5', { p: 2, k: ['e8e7'] })
  assert.deepEqual([at(U, 'f3'), at(U, 'e7'), at(U, 'a3')], ['N', 'k', 'P'])
  assert.equal(P.status(U, 'w')[2].ready, false)
})

test('подрыв и мина: все выборы ведут к завершению', () => {
  const S = game('charge', 'pause', '4k3/8/8/2pnbr2/3NP3/8/8/4K3 w - - 0 1')
  walk(S, 0)
  walk(S, 1)
})

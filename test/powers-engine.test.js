import test from 'node:test'
import assert from 'node:assert/strict'
import * as C from '../src/core/chess.js'
import * as P from '../src/core/powers.js'
import { SET_KEYS, SETS } from '../src/core/sets.js'
import { sha256 } from '../src/core/sha256.js'

const KIWI = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'
const s = C.parseSq
const game = (w, b, fen, more) => P.newGame({ sets: { w, b }, unlock: true, ...(fen && { fen }), ...more })
const go = (S, ...acts) => acts.reduce((S, act) => {
  const out = P.apply(S, typeof act === 'string' ? { m: act } : act)
  assert.ok(out?.S, `не принято: ${JSON.stringify(act)}`)
  return out.S
}, S)
const at = (S, n) => P.chars(S.pos)[s(n)]
const idAt = (S, n) => S.pos.at[s(n)]
const no = (S, act) => assert.equal(P.apply(S, act), null, JSON.stringify(act))
const perft = (S, d) => {
  const list = P.legal(S.pos, S.pos.turn)
  return d === 1 ? list.length : list.reduce((n, m) => n + perft(P.apply(S, { m: m.str }).S, d - 1), 0)
}
const squares = (S, i, k = []) => (P.next(S, i, k)?.sq ?? []).map(C.name)

test('без активаций работают обычные шахматы', () => {
  const S = P.newGame({ sets: { w: 'pause', b: 'gravity' } }), kiwi = P.newGame({ sets: { w: 'gates', b: 'parallel' }, fen: KIWI })
  for (const d of [1, 2, 3]) assert.equal(perft(S, d), [0, 20, 400, 8902][d])
  assert.equal(perft(S, 3), C.perft(C.initialState(), 3))
  for (const d of [1, 2]) assert.equal(perft(kiwi, d), C.perft(C.fromFen(KIWI), d))
  assert.equal(go(S, 'f2f3', 'e7e5', 'g2g4', 'd8h4').result.kind, 'checkmate')
})

test('таймеры: с 4-го хода, перерыв на один ход, возврат на 9-м', () => {
  let S = P.newGame({ sets: { w: 'pause', b: 'repair' } })
  const idle = [['g1f3', 'g8f6'], ['f3g1', 'f6g8'], ['b1c3', 'b8c6'], ['c3b1', 'c6b8']]
  for (let n = 1; n < 4; n++) {
    assert.deepEqual(P.status(S, 'w').map(x => x.wait), [4 - n, 4 - n, 0])
    assert.equal(P.next(S, 0, []), null)
    S = go(S, ...idle[n - 1])
  }
  assert.equal(P.status(S, 'w')[0].ready, true)
  S = go(S, { p: 0, k: [s('c3'), s('d3'), 'e2e4'] })
  assert.deepEqual([S.led.ready.w[0], S.led.lock.w], [9, 5])
  S = go(S, 'c6b8')
  assert.equal(P.status(S, 'w')[1].wait, 1)
  S = go(S, 'a2a3', 'a7a6')
  assert.equal(P.status(S, 'w')[1].ready, true)
  S = go(S, 'b2b3', 'b7b6', 'c2c3', 'c7c6')
  assert.deepEqual([P.status(S, 'w')[0].ready, P.status(S, 'w')[0].wait], [false, 1])
  S = go(S, 'h2h3', 'h7h6')
  assert.equal(P.status(S, 'w')[0].ready, true)
})

test('звезда открывается собственными потерями 13 и больше не закрывается', () => {
  const fen = '4k3/8/8/8/8/8/P7/R3K3 w - - 0 1', q = { t: 'q', home: 3 }, n = { t: 'n', home: 1 }, pawn = { t: 'p', home: s('e2') }
  const make = lost => P.newGame({ sets: { w: 'repair', b: 'pause' }, fen, lost })
  const own = list => list.map(x => ({ c: 'w', ...x })), foe = list => list.map(x => ({ c: 'b', ...x }))
  const less = make(own([q, n])), full = make(own([q, n, pawn])), alien = make(foe([q, n, pawn]))
  assert.equal(P.STAR_LOSS, 13)
  assert.deepEqual([less, full, alien].map(S => [P.lossOf(S.pos, 'w'), S.led.open.w]), [[12, false], [13, true], [0, false]])
  assert.equal(alien.led.open.b, true)
  const star = P.status(less, 'w')[2]
  assert.deepEqual([star.ready, star.wait, star.why, star.loss, star.need], [false, 0, 'Потери 12 из 13', 12, 13])
  assert.equal(P.status(full, 'w')[2].wait, 3)
  // Номер хода ≥ 4 действует и для открытой звезды.
  assert.equal(P.next(full, 2, []), null)
  let S = go(full, 'a1c1', 'e8d8', 'c1a1', 'd8e8', 'a1c1', 'e8d8')
  assert.equal(P.status(S, 'w')[2].ready, true)
  S = go(S, { p: 1, k: [s('e2')] })
  assert.deepEqual([P.lossOf(S.pos, 'w'), S.led.open.w], [12, true])
  S = go(S, 'd8e8', 'c1b1', 'e8d8')
  assert.equal(P.status(S, 'w')[2].why, 'Нет подходящих целей') // поле коня занято ладьёй
  S = go(S, 'b1c1', 'd8e8')
  assert.equal(P.status(S, 'w')[2].ready, true)
  // Открытие взятием посреди партии.
  S = P.newGame({ sets: { w: 'pause', b: 'pause' }, fen: '4k3/8/8/3p4/4P3/8/8/R3K3 b - - 0 1', lost: own([q, n]) })
  assert.equal(S.led.open.w, false)
  assert.equal(go(S, 'd5e4').led.open.w, true)
})

test('превращённая пешка стоит одно очко', () => {
  let S = P.newGame({ sets: { w: 'pause', b: 'pause' }, fen: '1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1' })
  S = go(S, 'a7a8q', 'b8a8')
  assert.equal(P.lossOf(S.pos, 'w'), 1)
})

test('подготовка: сначала снять шах, соседнее поле, ходит другая фигура', () => {
  const S = game('pause', 'pause', '4r1k1/8/8/8/8/8/3B4/R3K3 w - - 0 1')
  assert.deepEqual(squares(S, 0, [s('d2')]), ['e2', 'e3'])
  const done = go(S, { p: 0, k: [s('d2'), s('e3'), 'a1a7'] })
  assert.equal(at(done, 'e3'), 'B')
  no(S, { p: 0, k: [s('d2'), s('c3'), 'a1a7'] })
  no(S, { p: 0, k: [s('d2'), s('e3'), 'e3f4'] })
  no(S, { p: 0, k: [s('d2'), s('e3')] })
})

test('двойной темп и длинная пауза', () => {
  const S = game('pause', 'pause')
  let T = go(S, { p: 1, k: ['e2e4', 'd2d4'] })
  assert.equal(T.pos.ep.sq, s('d3'))
  T = go(S, { p: 1, k: ['e2e4', 'd2d3'] })
  assert.equal(T.pos.ep, null)
  no(S, { p: 1, k: ['e2e4', 'e4e5'] })
  no(S, { p: 1, k: ['e2e4', 'e1e2'] })
  const L = go(S, { p: 2, k: [s('b1'), s('c3'), s('d5'), s('c7')] })
  assert.equal(at(L, 'c7'), 'N')
  assert.equal(P.inCheck(L.pos, 'b'), true)
  assert.equal(P.next(S, 2, [s('b1'), s('c3')]).end, true)
  no(S, { p: 2, k: [s('b1'), s('c3'), s('b1')] })
  no(L, { p: 2, k: [s('b8'), s('c6')] }) // шах сначала снимают
})

test('ремонт: возврат, восстановление, сборка', () => {
  let S = go(game('repair', 'pause'), 'e2e3', 'a7a6')
  no(S, { p: 0, k: [s('e3'), 'e2e4'] })
  S = go(S, { p: 0, k: [s('e3'), 'g1f3'] })
  assert.equal(at(S, 'e2'), 'P')
  S = go(S, 'a6a5')
  assert.equal(P.legal(S.pos, 'w').some(m => m.str === 'e2e4'), false) // пешка уже ходила
  S = game('repair', 'pause', '4k3/8/8/8/8/8/P7/4K3 w - - 0 1', { lost: [{ c: 'w', t: 'p', home: s('b2') }, { c: 'w', t: 'n', home: s('b1') }] })
  assert.deepEqual(squares(S, 1), ['b2'])
  let T = go(S, { p: 1, k: [s('b2')] }, 'e8d8')
  assert.equal(P.next(T, 1, []), null)
  T = go(T, { p: 2, k: [s('a2'), s('b1')] })
  assert.deepEqual([at(T, 'a2'), at(T, 'b1'), Object.values(T.pos.pc).filter(p => p.fate === 'sacrificed').length], [null, 'N', 1])
  assert.equal(T.led.spent.w, true)
})

test('мина: взрыв, известная клетка и запрет противоречия', () => {
  const S = go(game('charge', 'pause'), { p: 0, k: [s('e2'), 'e2e4'] }, 'd7d5', 'a2a3')
  no(S, { m: 'd5e4', x: 0 })
  const { S: T, rec } = P.apply(S, { m: 'd5e4' })
  assert.deepEqual([at(T, 'e4'), rec.act.x, T.pos.fx.length, T.led.burned.length], [null, 1, 0, 1])
  assert.equal(Object.values(T.pos.pc).filter(p => p.fate === 'captured').length, 2)
  // Другая пешка не взрывается, запись x:0 всё равно есть.
  const Q = go(game('charge', 'pause'), { p: 0, k: [s('a2'), 'e2e4'] }, 'd7d5', 'h2h3')
  assert.equal(P.apply(Q, { m: 'd5e4' }).rec.act.x, 0)
})

test('мина гаснет от короля и при вскрытом шахе, работает на проходе и до превращения', () => {
  let S = go(game('charge', 'pause', '8/8/8/8/8/2k5/P7/3K4 w - - 0 1'), { p: 0, k: [s('a2'), 'd1e2'] }, 'c3b2', 'e2d2', 'b2a2')
  assert.equal(at(S, 'a2'), 'k')
  assert.equal(S.led.burned.length, 1)
  // Чёрная ладья e6 связана: после взрыва на e4 открылась бы вертикаль.
  S = go(game('charge', 'pause', '4k3/8/4r3/8/4P3/8/P7/4RK2 w - - 0 1'), { p: 0, k: [s('e4'), 'a2a3'] })
  const { S: T, rec } = P.apply(S, { m: 'e6e4' })
  assert.deepEqual([at(T, 'e4'), rec.act.x, T.pos.fx.length], ['r', 1, 0])
  S = go(game('charge', 'pause', '4k3/8/8/8/3p4/8/4P3/4K3 w - - 0 1'), { p: 0, k: [s('e2'), 'e2e4'] })
  const E = P.apply(S, { m: 'd4e3' })
  assert.deepEqual([at(E.S, 'e3'), at(E.S, 'e4'), E.rec.act.x], [null, null, 1])
})

test('скрытая мина: нужен ответ владельца, подделка не проходит', () => {
  const S = game('charge', 'pause'), pid = idAt(S, 'e2'), h = sha256('соль:' + pid)
  no(S, { p: 0, k: [null, 'e2e4'] })
  const open = go(S, { p: 0, k: [s('e2'), 'e2e4'], h, s: 'соль' }, 'd7d5', 'a2a3')
  const veiled = go(S, { p: 0, k: [null, 'e2e4'], h }, 'd7d5', 'a2a3')
  assert.equal(veiled.pos.fx[0].pid, null)
  assert.equal(open.key, veiled.key)
  assert.deepEqual(P.apply(veiled, { m: 'd5e4' }), { need: true })
  no(veiled, { m: 'd5e4', x: 1 })
  no(veiled, { m: 'd5e4', x: 1, v: { id: pid, s: 'другая' } })
  const a = P.apply(open, { m: 'd5e4' }), b = P.apply(veiled, a.rec.act)
  assert.deepEqual(a.rec.act, { m: 'd5e4', x: 1, v: { id: pid, s: 'соль' } })
  assert.deepEqual(b.S.pos, a.S.pos)
  assert.equal(at(P.apply(veiled, { m: 'd5e4', x: 0 }).S, 'e4'), 'p')
})

test('откат не возвращает расходы и погасшие метки', () => {
  let S = go(game('charge', 'pause'), { p: 0, k: [s('e2'), 'e2e4'] }, 'd7d5', 'a2a3', 'd5e4')
  const before = S
  assert.equal(at(S, 'e4'), null)
  no(S, { p: 2, k: ['a2a3'] })
  S = go(S, { p: 2, k: ['h2h3'] })
  assert.deepEqual([at(S, 'e4'), at(S, 'd5'), at(S, 'a2'), at(S, 'h3')], ['P', 'p', 'P', 'P'])
  assert.deepEqual([S.led.played.w, S.led.spent.w, S.pos.fx.length, S.line.length], [3, true, 0, 3])
  assert.deepEqual(S.led.burned, before.led.burned)
  S = go(S, 'd5e4')
  assert.equal(at(S, 'e4'), 'p') // мина уже сработала
  assert.equal(P.status(S, 'w')[2].spent, true)
  no(S, { p: 2, k: ['b2b3'] })
})

test('сдвиг: пропуск, стяжка, разрыв и потеря рокировки', () => {
  const S = game('shift', 'pause')
  let T = go(S, { p: 0, k: [s('a1'), s('a3')] })
  assert.deepEqual([at(T, 'a3'), T.pos.rights], ['R', 'Kkq'])
  no(S, { p: 0, k: [s('a1'), s('a4')] })
  no(S, { p: 0, k: [s('d1'), s('f1')] })
  const B = game('shift', 'pause', '4k3/8/8/p7/P7/8/8/R3K3 w - - 0 1')
  T = go(B, { p: 2, k: [s('a1'), s('a5')] })
  assert.deepEqual([at(T, 'a5'), at(T, 'a4')], ['R', 'P'])
  no(B, { p: 2, k: [s('a1'), s('a6')] })
  const J = game('shift', 'pause', '4k3/8/8/8/N1P5/8/8/4K3 w - - 0 1')
  T = go(J, { p: 1, k: [s('a4'), s('b4'), 'b4c6'] })
  assert.equal(at(T, 'c6'), 'N')
})

test('прогноз, вырезанный миг', () => {
  let S = go(game('foresight', 'pause'), { p: 0, k: [s('g8'), 'e2e4'] }, 'g8f6', 'a2a3')
  assert.equal(P.legal(S.pos, 'b').some(m => m.from === s('f6')), false)
  S = go(S, 'a7a6', 'b2b3')
  assert.equal(P.legal(S.pos, 'b').some(m => m.from === s('f6')), true)
  S = go(game('foresight', 'pause'), 'e2e4', 'd7d5', 'a2a3', 'd5e4')
  const T = go(S, { p: 1, k: [s('d3'), 'a3a4'] })
  assert.deepEqual([at(T, 'd3'), at(T, 'e4')], ['P', 'p'])
  no(S, { p: 1, k: [s('d3'), 'd3e4'] })
  no(S, { p: 1, k: [s('d3')] })
  no(go(S, 'h2h3', 'a7a6'), { p: 1, k: [s('d3'), 'a3a4'] })
})

test('развилка из задания', () => {
  const S = game('foresight', 'pause')
  const node = P.next(S, 2, ['e2e4', 'd2d4'])
  assert.equal(node.done, true)
  assert.ok(node.replies.includes('g8f6'))
  let F = go(S, { p: 2, k: ['e2e4', 'd2d4'] })
  assert.deepEqual([P.toAct(F), F.led.played.w, F.line.length], ['b', 0, 0])
  no(F, 'g8f6'); no(F, { m: 'g8f6' }); no(F, { c: 0 }); no(F, { r: 'e7e9' })
  F = go(JSON.parse(JSON.stringify(F)), { r: 'g8f6' })
  assert.equal(P.toAct(F), 'w')
  const { S: T, rec } = P.apply(F, { c: 1 })
  assert.deepEqual(['e2', 'e4', 'd4', 'f6'].map(x => at(T, x)), ['P', null, 'P', 'n'])
  assert.deepEqual([T.pos.turn, T.line.length, T.led.played, T.led.spent.w, T.fork], ['w', 2, { w: 1, b: 1 }, true, null])
  assert.ok(T.line.every(x => x.star))
  assert.deepEqual(rec.cells.map(x => x.c), ['w', 'b'])
  no(S, { p: 2, k: ['e2e4', 'e2e4'] })
})

test('развилка: ответ одного вида на обеих досках', () => {
  const S = game('foresight', 'pause', '4kr2/8/8/8/8/8/P6P/4K1N1 w - - 0 1'), k = ['g1f3', 'h2h3']
  const { replies } = P.next(S, 2, k)
  assert.equal(replies.includes('f8f3'), false) // взятие на одной доске, тихий ход на другой
  assert.ok(replies.includes('f8f4'))
  no(go(S, { p: 2, k }), { r: 'f8f3' })
  // Взятие одной и той же фигуры на обеих досках остаётся общим.
  const T = game('foresight', 'pause', '4kr2/8/8/8/8/5N2/P6P/4K3 w - - 0 1')
  assert.ok(P.next(T, 2, ['a2a3', 'h2h3']).replies.includes('f8f3'))
})

test('развилка: пустое пересечение из-за вида ответа отклоняет пару без расхода', () => {
  // У чёрных единственный ход h8g8: после c4g8 это взятие, после c4b5 — тихий ход.
  const S = game('foresight', 'pause', '7k/8/5KP1/8/2B5/8/8/8 w - - 0 1'), before = JSON.stringify(S)
  for (const m of ['c4g8', 'c4b5']) assert.deepEqual(P.legal(go(S, m).pos, 'b').map(x => x.str), ['h8g8'])
  no(S, { p: 2, k: ['c4g8', 'c4b5'] })
  no(S, { p: 2, k: ['c4b5', 'c4g8'] })
  assert.equal(P.next(S, 2, []).mv.some(m => m.str === 'c4g8'), false)
  assert.deepEqual(P.next(S, 2, ['c4b5', 'c4a6']).replies, ['h8g8'])
  assert.equal(JSON.stringify(S), before)
})

test('развилка: проход через ворота закрыт обеим сторонам', () => {
  const S = go(game('foresight', 'gates'), 'a2a3', { p: 1, k: [s('c6'), s('d4'), 'a7a6'] })
  assert.ok(P.legal(S.pos, 'b').some(m => m.str === 'b8c6@'))
  const { replies } = P.next(S, 2, ['e2e4', 'h2h3'])
  assert.ok(replies.includes('b8c6'))
  assert.equal(replies.some(x => x.includes('@')), false)
  no(go(S, { p: 2, k: ['e2e4', 'h2h3'] }), { r: 'b8c6@' })
  // Свои ворота у этого набора не появятся, но движок не должен на это полагаться.
  const own = { ...S, pos: { ...S.pos, fx: S.pos.fx.map(f => ({ ...f, owner: 'w', of: 'w', a: s('c3'), b: s('d5'), until: 9 })) } }
  assert.ok(P.legal(own.pos, 'w').some(m => m.str === 'b1c3@'))
  assert.equal(P.next(own, 2, []).mv.some(m => m.exit !== undefined), false)
  no(own, { p: 2, k: ['b1c3@', 'h2h3'] })
})

test('туннель, ворота, обмен', () => {
  const S = game('gates', 'pause')
  assert.deepEqual(squares(S, 0, [s('b1')]).sort(), ['a4', 'b3', 'c4', 'd3', 'e4'])
  const T = go(S, { p: 1, k: [s('c3'), s('d5'), 'b1c3@'] })
  assert.deepEqual([at(T, 'd5'), at(T, 'c3'), T.pos.fx.length], ['N', null, 0])
  let U = go(S, { p: 1, k: [s('c3'), s('d5'), 'a2a3'] }, 'a7a6')
  assert.ok(P.legal(U.pos, 'w').some(m => m.str === 'b1c3@'))
  U = go(U, 'h2h3', 'h7h6')
  assert.equal(P.legal(U.pos, 'w').some(m => m.exit !== undefined), false)
  no(S, { p: 1, k: [s('c3'), s('c3'), 'a2a3'] })
  const X = go(S, { p: 2, k: [s('a1'), s('b1')] })
  assert.deepEqual([at(X, 'a1'), at(X, 'b1'), X.pos.rights], ['N', 'R', 'Kkq'])
  no(S, { p: 2, k: [s('a1'), s('e1')] })
})

test('тяжесть: груз, якорь, поле', () => {
  const fen = '4k3/8/8/8/8/2r5/2P5/4K2R b K - 0 1'
  let S = go(game('pause', 'gravity', fen), { p: 0, k: [s('h1'), 'c3a3'] })
  assert.deepEqual(P.legal(S.pos, 'w').filter(m => m.from === s('h1')).map(m => m.str).sort(), ['h1f1', 'h1g1', 'h1h2', 'h1h3'])
  assert.ok(P.legal(S.pos, 'w').some(m => m.castle === 'k'))
  S = go(game('pause', 'gravity', fen), { p: 1, k: [s('c2'), 'c3b3'] })
  assert.equal(P.legal(S.pos, 'w').some(m => m.from === s('c2')), false)
  S = go(game('pause', 'gravity', fen), { p: 2, k: [s('c2'), 'c3b3'] })
  assert.deepEqual(P.legal(S.pos, 'w').filter(m => m.from === s('c2')).map(m => m.str), ['c2c3', 'c2c4'])
})

test('отголосок и двойник', () => {
  let S = go(game('parallel', 'pause'), 'b1c3', 'a7a6', 'c3d5', 'a6a5')
  assert.deepEqual(squares(S, 0, [s('d5')]).sort(), ['b1', 'c3'])
  S = go(S, { p: 0, k: [s('d5'), s('b1')] })
  assert.equal(at(S, 'b1'), 'N')
  S = game('parallel', 'pause', '4k3/8/8/8/8/8/3PP3/4K3 w - - 0 1', { lost: [{ c: 'w', t: 'n', home: 1 }] })
  no(S, { p: 1, k: [s('d2'), 'b'] })
  S = go(S, { p: 1, k: [s('d2'), 'n'] }, 'e8d8')
  assert.deepEqual(P.legal(S.pos, 'w').filter(m => m.from === s('d2')).map(m => m.str).sort(), ['d2b3', 'd2c4', 'd2e4', 'd2f3'])
  S = go(S, 'd2c4', 'd8c8', 'c4d6')
  assert.equal(P.inCheck(S.pos, 'b'), false) // срок вышел, пешка снова бьёт по-своему
})

test('боковая линия из задания', () => {
  let S = go(game('parallel', 'pause', 'rnbqkbnr/pppp1ppp/4p3/8/8/2N5/PPPPPPPP/R1BQKBNR w KQkq - 0 1'), 'c3d5', 'e6d5')
  const node = P.next(S, 2, [])
  assert.equal(node.board, 'B')
  assert.equal(node.mv.some(m => m.str === 'c3d5'), false)
  S = go(S, { p: 2, k: ['c3b5'] })
  assert.deepEqual([S.side.left, S.pos.turn, P.chars(S.side.pos)[s('b5')]], [3, 'b', 'N'])
  no(S, { m: 'h7h6' })
  no(S, { m: 'h7h6', b: 'h7h9' })
  S = go(S, { m: 'h7h6', b: 'h7h6' }, { m: 'a2a3', b: 'a2a3' })
  assert.equal(P.status(S, 'w')[2].ready, false)
  S = go(JSON.parse(JSON.stringify(S)), { m: 'g7g6', b: 'g7g6' })
  assert.deepEqual([S.side, P.giftOptions(S).map(x => C.name(x.sq))], [null, ['b5']])
  const { id } = P.giftOptions(S)[0], T = go(S, { t: id })
  assert.deepEqual([at(T, 'b5'), T.pos.pc[id].fate, T.gift, T.line.at(-1).star], ['N', null, null, true])
  assert.equal(T.pos.at.filter(x => x === id).length, 1)
  assert.equal(go(S, 'h2h3').gift, null)
  no(go(S, 'h2h3', 'a7a6'), { t: id })
})

test('мат на A завершает партию без ответа на B, мат на B закрывает B', () => {
  // Белые открыли линию, чёрные матуют на A.
  let S = go(game('parallel', 'pause'), 'f2f3', 'e7e5', { p: 2, k: ['a2a3'] })
  assert.equal(S.side.pos.turn, 'b')
  S = go(S, { m: 'a7a6', b: 'a7a6' }, { m: 'g2g4', b: 'b2b3' })
  const mate = go(S, { m: 'd8h4' })
  assert.deepEqual([mate.result.kind, mate.result.winner, mate.side], ['checkmate', 'b', null])
  S = go(game('parallel', 'pause', '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1'), 'g1f1', 'g8f8', { p: 2, k: ['a1a8'] })
  assert.deepEqual([S.side, S.gift, S.result], [null, null, null])
})

test('умения учитываются в поиске мата', () => {
  // Классический мат по последней горизонтали; туннель закрывает линию.
  const at = set => go(game(set, 'pause', '3r2k1/5ppp/8/8/2N5/8/5PPP/6K1 b - - 0 1'), 'd8d1')
  assert.equal(at('gates').result, null)
  assert.equal(at('gravity').result.kind, 'checkmate')
})

test('ничьи: повторение, материал и надежда на возврат', () => {
  let S = game('gravity', 'gravity')
  for (let i = 0; i < 2; i++) S = go(S, 'g1f3', 'g8f6', 'f3g1', 'f6g8')
  assert.equal(S.result.kind, 'repetition')
  const bare = '4k3/8/8/8/8/8/4p3/4K3 w - - 0 1'
  assert.equal(go(game('gravity', 'gravity', bare), 'e1e2').result.kind, 'material')
  assert.equal(go(game('gravity', 'repair', bare), 'e1e2').result, null)
  // Откат белых вернул бы снятую пешку, поэтому ничьей ещё нет.
  assert.equal(go(game('charge', 'gravity', bare), 'e1e2').result, null)
  // Без потерь звезда не откроется никогда.
  assert.equal(go(P.newGame({ sets: { w: 'charge', b: 'gravity' }, fen: bare }), 'e1e2').result.kind, 'material')
})

// ---------- ошибки из разбора правил ----------
test('скрытую мину нельзя привязать к уже превращённой фигуре', () => {
  const S = go(game('charge', 'pause', '4k3/1P6/8/8/8/8/P6r/4K3 w - - 0 1'), 'b7b8q', 'e8d7')
  const mine = (id, move) => ({ p: 0, k: [null, move], h: sha256('abc:' + id) }), queen = idAt(S, 'b8')
  const T = go(S, mine(queen, 'e1d1'), 'h2h8', 'a2a3')
  assert.deepEqual(P.apply(T, { m: 'h8b8' }), { need: true })
  no(T, { m: 'h8b8', x: 1, v: { id: queen, s: 'abc' } })
  assert.ok(P.apply(T, { m: 'h8b8', x: 0 }).S)
  // Пешка превратилась уже с миной, в том числе той же очередью: метка держится за ID.
  const Q = game('charge', 'pause', '3k4/1P6/8/8/8/8/P6r/4K3 w - - 0 1'), pawn = idAt(Q, 'b7')
  const same = go(Q, mine(pawn, 'b7b8q'), 'd8d7', 'e1d1', 'h2h8', 'a2a3'), later = go(Q, mine(pawn, 'e1d1'), 'd8d7', 'b7b8q', 'h2h8', 'a2a3')
  for (const U of [same, later]) {
    const out = P.apply(U, { m: 'h8b8', x: 1, v: { id: pawn, s: 'abc' } })
    assert.equal(at(out.S, 'b8'), null)
  }
})

test('запись мины не зависит от её клетки', () => {
  const S = game('charge', 'pause'), text = [8, 9, 12].map(k => {
    const h = sha256('x:' + S.pos.at[k])
    const open = P.apply(S, { p: 0, k: [k, 'b1c3'], h, s: 'x' }), veiled = P.apply(S, { p: 0, k: [null, 'b1c3'], h })
    assert.deepEqual(open.rec.cells, veiled.rec.cells)
    assert.deepEqual(open.rec.events, veiled.rec.events)
    assert.deepEqual([open.rec.from, open.rec.to], [veiled.rec.from, veiled.rec.to])
    assert.equal(P.textOf(S, { p: 0, k: [null, 'b1c3'], h }), open.rec.cells[0].text)
    return open.rec.cells[0].text
  })
  assert.deepEqual(text, Array(3).fill('Мина поставлена · Кc3'))
})

test('прогноз срабатывает, если фигура ушла и вернулась за одну очередь', () => {
  const S = go(game('shift', 'foresight', '4k3/8/8/8/8/8/8/R1N1K3 b - - 0 1'), { p: 0, k: [s('a1'), 'e8d8'] })
  const T = go(S, { p: 1, k: [s('a1'), s('b1'), 'b1a1'] })
  assert.deepEqual(T.pos.fx.map(f => [f.kind, f.pid]), [['freeze', idAt(T, 'a1')]])
  assert.equal(P.legal(go(T, 'd8c8').pos, 'w').some(m => m.from === s('a1')), false)
  assert.deepEqual(go(S, 'c1b3').pos.fx, [])
})

test('чужие типы в действии дают null и не портят кэш шагов', () => {
  const make = () => go(P.newGame({ sets: { w: 'pause', b: 'charge' } }), 'g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6'), k = [s('f3'), s('f4'), 'e2e4']
  let S = make()
  assert.equal(P.next(S, 0, k).done, true)
  no(S, { p: '0', k })
  S = make()
  const acts = [{ p: '0', k }, { p: 0, k: { length: 1, 0: 1 } }, { p: 0, k: [NaN] }, { p: 0, k: [undefined] }, { p: 0, k: [{}] }, { p: 0.5, k }, { p: -1, k }, { p: '__proto__', k }, { p: null, k },
    { p: 0, k: Array(5000).fill(1) }, { p: 0, k: Array(200000).fill(1) }, { p: 0, k: [...k, 1, 2] }, { p: 0, k: Array(3) }, { m: ['e2e4'] }, { m: 'e2e4', p: 0, k }, 'e2e4', 5, [], {}]
  for (const act of acts) no(S, act)
  for (const act of acts) if (act?.k && act.m === undefined) assert.equal(P.next(S, act.p, act.k), null)
  no(S, { p: 0, k, h: 5 })
  assert.equal(P.next(S, 0, '[]'), null)
  assert.equal(P.status(S, 'w')[0].ready, true)
  assert.deepEqual(go(S, { p: 0, k }).led.ready.w, [9, 4, 4])
  assert.deepEqual([P.status(S, 'z'), P.canRestore(S, 'z'), P.legal(S.pos, 'z')], [[], false, []])
})

test('обмен двух одинаковых фигур запрещён', () => {
  const S = game('gates', 'pause')
  assert.equal(squares(S, 2, [s('a1')]).includes('h1'), false)
  assert.ok(squares(S, 2, [s('a1')]).includes('b1'))
  no(S, { p: 2, k: [s('a1'), s('h1')] })
  assert.equal(P.next(game('gates', 'pause', '4k3/8/8/8/8/8/8/R3K2R w - - 0 1'), 2, []), null)
})

// ---------- скрытые наборы ----------
const SALT = { w: 'белая-соль', b: 'чёрная-соль' }
const hashOf = sets => ({ w: sha256(`${SALT.w}:${sets.w}`), b: sha256(`${SALT.b}:${sets.b}`) })
// Три программы: знает оба набора, только белый, только чёрный.
const trio = (w, b, more) => {
  const sets = { w, b }, hash = hashOf(sets)
  return [sets, { w, b: null }, { w: null, b }].map(known => P.newGame({ sets: known, hash, unlock: true, ...more }))
}
const show = (c, set) => ({ set, s: SALT[c] })
const strip = S => JSON.stringify({ ...S, sets: 0 })

test('скрытый набор: известная сторона играет как обычно, раскрытие сверяется с хешем', () => {
  const [, W, B] = trio('pause', 'gates')
  assert.deepEqual([W.sets, W.shown, W.needReveal], [{ w: 'pause', b: null }, { w: false, b: false }, []])
  assert.equal(W.key, B.key)
  // Свои умения доступны, чужие нет, и ничего не бросает.
  assert.equal(P.status(W, 'w')[1].ready, true)
  const S = go(W, 'e2e4'), hidden = P.status(S, 'b')
  assert.deepEqual(hidden.map(x => [x.ready, x.why]), Array(3).fill([false, 'Набор ещё не раскрыт']))
  assert.deepEqual([hidden[2].loss, hidden[2].need, P.next(S, 0, []), P.canRestore(S, 'b'), P.giftOptions(S), P.toAct(S)], [0, 13, null, null, [], 'b'])
  const act = { p: 0, k: [s('b8'), s('d6')] }
  no(S, act)
  no(S, { ...act, reveal: { set: 'gates', s: 'не та' } })
  no(S, { ...act, reveal: { set: 'pause', s: SALT.b } })
  no(S, { ...act, reveal: { set: 'gates' } })
  no(S, { ...act, reveal: { set: '__proto__', s: SALT.b } })
  no(S, { m: 'e7e5', reveal: show('b', 'gates') })
  assert.equal(P.textOf(S, act), 'Умение')
  assert.equal(P.apply(S, { ...act, k: [s('b8'), s('d5')], reveal: show('b', 'gates') }), null) // набор верный, выбор нет
  const full = { ...act, k: [s('b8'), s('c5')], reveal: show('b', 'gates') }, out = P.apply(S, full)
  assert.deepEqual([out.S.sets.b, out.S.shown, out.rec.events, out.rec.act], ['gates', { w: false, b: true }, ['Раскрыт набор: ' + SETS.gates.name], full])
  assert.equal(strip(go(B, 'e2e4', full)), strip(out.S))
  // Набор можно открыть и отдельно, в чужую очередь; ход при этом не тратится.
  const alone = P.apply(W, { reveal: show('b', 'gates') })
  assert.deepEqual([alone.S.sets.b, alone.S.pos.turn, alone.S.line.length, alone.rec.c, alone.rec.cells, alone.S.key], ['gates', 'w', 0, 'b', [], W.key])
  no(W, { reveal: { set: 'gates', s: 'нет' } })
  no(alone.S, { reveal: show('b', 'gates') })
  no(P.newGame({ sets: { w: 'pause', b: null } }), { reveal: show('b', 'gates') })
  // За одним экраном хешей нет, раскрытием считается первое умение.
  const local = go(game('pause', 'gates'), 'e2e4', { p: 0, k: full.k })
  assert.deepEqual(local.shown, { w: false, b: true })
})

test('скрытый набор: таймеры и звезда видны и без набора', () => {
  const W = P.newGame({ sets: { w: 'pause', b: null }, hash: hashOf({ w: 'pause', b: 'repair' }), lost: [{ c: 'b', t: 'q', home: 59 }, { c: 'b', t: 'n', home: 57 }] })
  assert.deepEqual(P.status(W, 'b').map(x => [x.wait, x.why]), [[3, 'Ждать ходов: 3'], [3, 'Ждать ходов: 3'], [0, 'Потери 12 из 13']])
})

test('мат стороне со скрытым набором объявляет её программа', () => {
  const fen = '3r2k1/5ppp/8/8/2N5/8/5PPP/6K1 b - - 0 1'
  const play = set => trio(set, 'pause', { fen }).map(S => go(S, 'd8d1'))
  let [both, own, foe] = play('gravity')
  assert.deepEqual([both.result.kind, own.result.kind, foe.result], ['checkmate', 'checkmate', null])
  no(foe, { mated: true })
  no(foe, { mated: true, reveal: { set: 'gravity', s: 'нет' } })
  no(foe, { mated: 1, reveal: show('w', 'gravity') })
  const act = { mated: true, reveal: show('w', 'gravity') }, seen = go(foe, act)
  assert.deepEqual(seen.result, { winner: 'b', kind: 'checkmate' })
  assert.deepEqual(P.apply(foe, act).rec.act, act)
  // Отдельного раскрытия тоже достаточно: набор всё решает.
  assert.deepEqual(go(foe, { reveal: act.reveal }).result, seen.result)
  assert.equal(strip(go(own, act)), strip(seen))
  // Туннель спасает: ложное признание отклоняется, а сам ход принимается.
  ;[both, own, foe] = play('gates')
  assert.deepEqual([both.result, own.result, foe.result], [null, null, null])
  no(foe, { mated: true, reveal: show('w', 'gates') })
  no(own, { mated: true, reveal: show('w', 'gates') })
  assert.equal(go(foe, { p: 0, k: [s('c4'), s('f1')], reveal: show('w', 'gates') }).pos.turn, 'b')
  // Признание при наличии обычных ходов.
  no(trio('gravity', 'pause')[2], { mated: true, reveal: show('w', 'gravity') })
})

test('ничья по материалу ждёт раскрытия наборов', () => {
  const fen = '4k3/8/8/8/8/8/4p3/4K3 w - - 0 1'
  let list = trio('gravity', 'pause', { fen }).map(S => go(S, 'e1e2'))
  for (const S of list) {
    assert.deepEqual([S.result, S.needReveal], [null, ['w', 'b']])
    no(S, 'e8d8')
    assert.equal(P.next(S, 0, []), null)
  }
  assert.equal(P.status(list[2], 'b')[0].why, 'Сначала раскрываются наборы')
  // Порядок раскрытий не важен.
  const white = { reveal: show('w', 'gravity') }, black = { reveal: show('b', 'pause') }
  assert.deepEqual(go(list[0], white).needReveal, ['b'])
  const ends = [go(list[0], white, black), go(list[1], black, white), go(list[2], white, black)]
  assert.deepEqual(ends[0].result, { winner: null, kind: 'material' })
  assert.deepEqual(ends.map(strip), Array(3).fill(strip(ends[0])))
  // Набор, который ещё вернёт пешку, партию продолжает.
  list = trio('gravity', 'repair', { fen }).map(S => go(S, 'e1e2', white, { reveal: show('b', 'repair') }))
  assert.deepEqual(list.map(S => [S.result, S.needReveal]), Array(3).fill([null, []]))
  go(list[1], 'e8d8')
})

test('мат на A при открытой второй доске и скрытом наборе соперника', () => {
  // Белые открыли линию и матуют: их программа мата ещё не видит и требует ход на B.
  const list = trio('parallel', 'gravity', { fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1' })
    .map(S => go(S, 'g1f1', 'g8h8', { p: 2, k: ['g1h1'], reveal: show('w', 'parallel') }, { m: 'h8g8', b: 'g8f8' }))
  no(list[1], 'a1a8')
  const act = { m: 'a1a8', b: 'h1g1' }, [both, own, foe] = list.map(S => P.apply(S, act))
  assert.deepEqual([both.S.result.kind, foe.S.result.kind, own.S.result], ['checkmate', 'checkmate', null])
  assert.deepEqual(foe.rec.act, act)
  const done = go(own.S, { mated: true, reveal: show('b', 'gravity') })
  assert.deepEqual([done.result.winner, done.side, done.gift, done.key], ['w', null, null, both.S.key])
})

// ---------- случайные партии ----------
const random = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const values = n => n.sq ?? n.mv?.map(m => m.str) ?? n.opt?.map(o => o.v) ?? []

test('случайные партии всех пар наборов', t => {
  const rnd = random(20261229), pick = list => list[Math.floor(rnd() * list.length)]
  let applied = 0, slow = 0, total = 0, turns = 0
  const used = {}
  const run = (S, act) => {
    const from = performance.now(), out = P.apply(S, act), ms = performance.now() - from
    slow = Math.max(slow, ms); total += ms; applied++
    return out
  }
  const check = S => {
    const ids = S.pos.at.filter(Boolean)
    assert.equal(new Set(ids).size, ids.length, 'ID повторяется')
    for (const [id, p] of Object.entries(S.pos.pc)) assert.equal(ids.includes(+id), !p.fate, 'фигура и доска расходятся')
    const board = P.chars(S.pos)
    assert.ok(board.includes('K') && board.includes('k'))
    if (!S.fork) assert.equal(P.inCheck(S.pos, C.other(S.pos.turn)), false, 'король оставлен под ударом')
    board.forEach((ch, i) => assert.ok(!(ch && 'Pp'.includes(ch) && (i < 8 || i > 55)), 'пешка на краю'))
  }
  // Все варианты узла раскрываются, и по каждому пути хоть одно завершение принимается.
  const explore = (S, i, b) => {
    const acts = []
    const finish = k => {
      let node = P.next(S, i, k)
      assert.ok(node, `вариант ведёт в тупик: ${S.sets[S.pos.turn]} ${i} ${k}`)
      while (!node.done && !(node.end && rnd() < 0.5)) {
        const list = values(node)
        assert.ok(list.length, 'узел без вариантов')
        k = [...k, pick(list)]
        node = P.next(S, i, k)
        assert.ok(node, `вариант ведёт в тупик: ${S.sets[S.pos.turn]} ${i} ${k}`)
      }
      acts.push({ p: i, k })
      return node
    }
    const root = P.next(S, i, [])
    if (!root) return acts
    const list = values(root), few = list.length > 12 ? list.filter(() => rnd() < 12 / list.length) : list
    for (const v of few) finish([v])
    finish([pick(list)])
    for (const act of acts) {
      const out = run(S, act) ?? run(S, { ...act, b })
      assert.ok(out?.S, `next предложил, apply отверг: ${S.sets[S.pos.turn]} ${JSON.stringify(act)}`)
      check(out.S)
    }
    return acts
  }
  let seed = 0
  for (const w of SET_KEYS) for (const b of SET_KEYS) {
    let S = P.newGame({ sets: { w, b }, unlock: seed++ % 2 === 0 }), frozen = JSON.stringify(S), twin = JSON.parse(frozen)
    for (let ply = 0; ply < 55 && !S.result; ply++) {
      const c = P.toAct(S)
      let act
      if (S.fork) act = S.fork.reply ? { c: +(rnd() < 0.5) } : { r: pick(S.fork.replies) }
      else {
        const side = S.side && pick(P.legal(S.side.pos, c)).str, gifts = P.giftOptions(S)
        const powers = [0, 1, 2].flatMap(i => { const a = ply % 3 ? [] : explore(S, i, side); assert.equal(P.status(S, c)[i].ready, !!P.next(S, i, [])); return a })
        const usual = P.legal(S.pos, c), takes = usual.filter(m => m.cap)
        act = gifts.length ? { t: pick(gifts).id }
          : powers.length && (rnd() < 0.6 || !usual.length) ? pick([0, 1, 2].map(i => powers.filter(a => a.p === i)).filter(l => l.length).map(l => pick(l)))
          : usual.length ? { m: pick(takes.length && rnd() < 0.5 ? takes : usual).str } : null
        if (!act) {
          // Остались только умения: раскрываем их вне очереди проверки.
          act = pick([0, 1, 2].flatMap(i => (SETS[S.sets[c]].powers[i].kind === 'reply' ? [] : explore(S, i, side))))
        }
        if (side && !(P.apply(S, act)?.S)) act = { ...act, b: side }
      }
      const out = run(S, act)
      assert.ok(out?.S, `не принято ${JSON.stringify(act)}`)
      if (act.p !== undefined) { const key = S.sets[c] + act.p; used[key] = (used[key] ?? 0) + 1 }
      if (act.t !== undefined) used.gift = (used.gift ?? 0) + 1
      assert.equal(typeof out.rec.cells, 'object')
      // Состояние после JSON ведёт себя так же, а запись повторяет действие буквально.
      const again = P.apply(twin, out.rec.act), text = JSON.stringify(out.S)
      assert.equal(JSON.stringify(again?.S), text)
      check(out.S)
      assert.equal(JSON.stringify(S), frozen, 'состояние изменилось после создания')
      S = out.S
      frozen = text
      twin = JSON.parse(text)
      turns++
    }
  }
  for (const set of SET_KEYS) for (const i of [0, 1, 2]) assert.ok(used[set + i], `умение не сыграло ни разу: ${set} ${i}`)
  t.diagnostic(`очередей ${turns}, apply ${applied}, в среднем ${(total / applied).toFixed(2)} мс, максимум ${slow.toFixed(1)} мс; ${JSON.stringify(used)}`)
})

test('программы с разным знанием наборов и мин видят одну партию', t => {
  const rnd = random(77), pick = list => list[Math.floor(rnd() * list.length)]
  const FENS = [C.START_FEN, KIWI, '4k3/2p2p2/8/8/3n4/8/1P3P2/2B1K3 w - - 0 1', '6k1/5ppp/8/8/8/8/5PPP/R2N2K1 w - - 0 1', '3qk3/8/8/8/8/8/8/3QK3 w - - 0 1']
  // Сравниваем всё, кроме наборов и секретов мин.
  const strip = S => JSON.stringify({ ...S, sets: 0 }, (k, v) => (v?.kind === 'mine' ? { ...v, pid: 0, s: 0 } : v))
  const seen = { turns: 0, mated: 0, reveals: 0, first: 0, mines: 0, hits: 0 }, ends = {}
  let g = 0
  for (const w of SET_KEYS) for (const b of SET_KEYS) for (let round = 0; round < 2; round++) {
    const sets = { w, b }, quiet = Math.floor(rnd() * 14)
    let all = trio(w, b, { fen: FENS[g++ % FENS.length], unlock: rnd() < 0.7 })
    for (let ply = 0; ply < 34; ply++) {
      const [S] = all, c = P.toAct(S), foe = c === 'w' ? 2 : 1
      if (S.needReveal.length) {
        const acts = S.needReveal.map(x => ({ reveal: show(x, sets[x]) }))
        all = all.map((S, i) => go(S, ...(i === 1 ? [...acts].reverse() : acts)))
        seen.reveals++
      } else if (S.result) break
      else {
        let act = null
        if (S.fork) act = S.fork.reply ? { c: +(rnd() < 0.5) } : { r: pick(S.fork.replies) }
        else {
          const usual = P.legal(S.pos, c), ready = [0, 1, 2].filter(i => P.next(S, i, [])), takes = usual.filter(m => m.cap)
          if (ready.length && ((ply >= quiet && rnd() < 0.5) || !usual.length)) {
            const i = pick(ready), k = []
            let node = P.next(S, i, k)
            while (!node.done && !node.end) { k.push(pick(values(node))); node = P.next(S, i, k) }
            act = { p: i, k }
            if (sets[c] === 'charge' && !i) { act.s = 'соль' + ply; act.h = sha256(`${act.s}:${S.pos.at[k[0]]}`); seen.mines++ }
            if (!S.shown[c]) {
              no(all[foe], S.side ? { ...act, b: P.legal(S.side.pos, c)[0].str } : act)
              act.reveal = show(c, sets[c])
              seen.first++
            }
          } else act = { m: pick(takes.length && rnd() < 0.6 ? takes : usual).str }
          if (S.side) act.b = pick(P.legal(S.side.pos, c)).str
        }
        // Владелец мины отвечает на взятие, соперник видит установку без клетки и соли.
        const first = P.apply(S, act)
        assert.ok(first?.S, JSON.stringify(act))
        const full = first.rec.act, open = { ...full }
        if (full.h) { open.k = [null, ...full.k.slice(1)]; delete open.s }
        if (full.x) seen.hits++
        const outs = all.map((S, i) => P.apply(S, i === foe ? open : full))
        outs.forEach((out, i) => {
          assert.ok(out?.S, `программа ${i}: ${w}-${b} ${JSON.stringify(act)}`)
          const text = out.rec.cells.map(x => x.text.replace(/[+#]/g, ''))
          assert.deepEqual(text, first.rec.cells.map(x => x.text.replace(/[+#]/g, '')).map((x, j) => (first.S.result && !out.S.result ? text[j] : x)))
          assert.deepEqual(out.rec.events.filter(x => x !== 'Вторая доска закрыта'), first.rec.events.filter(x => x !== 'Вторая доска закрыта'))
          if (full.h) assert.ok(text[0].startsWith('Мина поставлена · '))
        })
        all = outs.map(x => x.S)
      }
      // Конец без обычных ходов сначала видит только программа, знающая набор.
      const loser = all[0].pos.turn, blind = all[loser === 'w' ? 2 : 1]
      if (all[0].result && !blind.result) {
        assert.ok(['checkmate', 'stalemate'].includes(all[0].result.kind))
        all = all.map(S => go(S, { mated: true, reveal: show(loser, sets[loser]) }))
        seen.mated++
      } else if (!all[0].result && !blind.sets[loser] && !P.legal(blind.pos, loser).length) no(blind, { mated: true, reveal: show(loser, sets[loser]) })
      assert.equal(strip(all[1]), strip(all[0]), `${w}-${b}, белая программа`)
      assert.equal(strip(all[2]), strip(all[0]), `${w}-${b}, чёрная программа`)
      if (all[0].shown.w && all[0].shown.b) assert.deepEqual(all[1].sets, all[2].sets)
      for (const S of all) for (const x of ['w', 'b']) { P.status(S, x); P.canRestore(S, x); P.giftOptions(S) }
      seen.turns++
    }
    const kind = all[0].result?.kind ?? 'идёт'
    ends[kind] = (ends[kind] ?? 0) + 1
  }
  assert.ok(seen.mated && seen.reveals && seen.first && seen.hits)
  t.diagnostic(JSON.stringify({ ...seen, ends }))
})

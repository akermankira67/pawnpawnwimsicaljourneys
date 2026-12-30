// Независимая приёмка ядра режима умений. Ожидания взяты из docs/powers-catalog.md (усиленная редакция) и docs/powers-contract.md,
// не из кода движка. Сами умения наборов проверяют test/stands/*.test.js; здесь — общие правила ядра.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import * as C from '../src/core/chess.js'
import * as P from '../src/core/powers.js'
import { SETS, SET_KEYS } from '../src/core/sets.js'

const START = C.START_FEN
const sq = C.parseSq
const copy = x => JSON.parse(JSON.stringify(x))
const sha = s => createHash('sha256').update(s).digest('hex')
// Клетки в выборах пишем как 'e4', ходы остаются строками.
const pick = v => (typeof v === 'string' && /^[a-h][1-8]$/.test(v) ? sq(v) : v)
const use = (p, ...k) => ({ p, k: k.map(pick) })
const move = m => ({ m })
const asAct = a => (typeof a === 'string' ? move(a) : a)
const lost = (c, t, home) => ({ c, t, home: sq(home) })

// Партия с открытыми умениями. Заодно проверяет саму позицию, чтобы ошибка в FEN не выглядела ошибкой движка.
function game(fen, w = 'pause', b = 'pause', opt = {}) {
  const s = C.fromFen(fen), kw = C.kingSquare(s, 'w'), kb = C.kingSquare(s, 'b')
  assert.equal(s.board.length, 64, 'плохая FEN ' + fen)
  assert.equal(s.board.filter(p => p === 'K').length, 1, 'белый король ' + fen)
  assert.equal(s.board.filter(p => p === 'k').length, 1, 'чёрный король ' + fen)
  assert.ok(Math.max(Math.abs(C.fileOf(kw) - C.fileOf(kb)), Math.abs(C.rankOf(kw) - C.rankOf(kb))) > 1, 'короли рядом ' + fen)
  assert.ok(!C.inCheck(s, C.other(s.turn)), 'шах не той стороне ' + fen)
  return P.newGame({ sets: { w, b }, unlock: true, fen, ...opt })
}

const full = (S, a) => {
  const act = asAct(a), r = P.apply(S, act)
  assert.ok(r && r.S, 'действие должно пройти: ' + JSON.stringify(act) + ', ответ ' + JSON.stringify(r))
  sane(r.S)
  return r
}
const go = (S, ...acts) => acts.reduce((s, a) => full(s, a).S, S)
const no = (S, a, why) => {
  const act = asAct(a), before = copy(S)
  assert.equal(P.apply(S, act), null, (why ?? 'действие должно быть запрещено') + ': ' + JSON.stringify(act))
  assert.deepEqual(copy(S), before, 'отказ изменил состояние')
}
const at = (S, n) => P.chars(S.pos)[sq(n)]
const see = (S, map) => { for (const [n, p] of Object.entries(map)) assert.equal(at(S, n), p, 'клетка ' + n) }
const idAt = (S, n) => S.pos.at[sq(n)]
const strs = (pos, c) => P.legal(pos, c).map(m => m.str).sort()
const can = (S, m) => strs(S.pos, S.pos.turn).includes(m)
const fx = (S, kind) => S.pos.fx.filter(e => e.kind === kind)
const choices = n => [...(n.sq ?? []), ...(n.mv ?? []).map(m => m.str), ...(n.opt ?? []).map(o => o.v)]
// Пусто и когда узла нет, и когда в нём нечего выбрать.
const offers = (S, i, picks = []) => {
  const n = P.next(S, i, picks.map(pick))
  return n ? choices(n) : []
}

// Общие свойства любой позиции после завершённого действия.
function sane(S) {
  const on = S.pos.at.filter(Boolean)
  assert.equal(new Set(on).size, on.length, 'один ID стоит на двух клетках')
  const b = P.chars(S.pos)
  assert.equal(b.filter(p => p === 'K').length, 1)
  assert.equal(b.filter(p => p === 'k').length, 1)
  assert.ok(!P.inCheck(S.pos, C.other(S.pos.turn)), 'сторона оставила своего короля под шахом')
  for (const id of on) assert.equal(S.pos.pc[id].fate, null, 'фигура на доске числится потерянной')
  for (let f = 0; f < 8; f++) for (const r of [0, 7]) assert.ok(!/p/i.test(b[C.sq(f, r)] ?? ''), 'пешка на крайней горизонтали')
  assert.deepEqual(copy(S), S, 'состояние не является чистым JSON')
}

// Каждое действие играется дважды: из живого состояния и из сохранённого.
function goSaved(S, ...acts) {
  for (const a of acts) {
    const live = full(S, a), saved = full(copy(S), a)
    assert.deepEqual(saved.S, live.S)
    assert.deepEqual(copy(live.S), live.S)
    S = saved.S
  }
  return S
}

// Спокойные ходы: пешки сторон не соприкасаются, шахов и повторений нет.
const W = ['a2a3', 'b2b3', 'c2c3', 'd2d3', 'e2e3', 'f2f3', 'g2g3', 'h2h3', 'a3a4', 'b3b4']
const B = ['a7a6', 'b7b6', 'c7c6', 'd7d6', 'e7e6', 'f7f6', 'g7g6', 'h7h6', 'a6a5', 'b6b5']
const timed = (w, b = 'pause', gone = [], fen = START) => P.newGame({ sets: { w, b }, fen, lost: gone })
const rounds = (S, from, to) => {
  for (let n = from; n <= to; n++) S = go(S, W[n - 1], B[n - 1])
  return S
}
const ready = (S, c = 'w') => P.status(S, c).map(x => x.ready)

test('начало: 20 ходов и 400 продолжений без активаций, позиции совпадают с обычными шахматами', () => {
  const S = timed('charge', 'repair'), c0 = C.initialState()
  assert.equal(P.legal(S.pos, 'w').length, 20)
  let n = 0
  for (const a of C.legalMoves(c0)) {
    const S1 = go(S, C.toUci(a)), c1 = C.applyMove(c0, a)
    assert.equal(P.legal(S1.pos, 'b').length, 20)
    for (const b of C.legalMoves(c1)) {
      assert.deepEqual(P.chars(go(S1, C.toUci(b)).pos), C.applyMove(c1, b).board)
      n++
    }
  }
  assert.equal(n, 400)
})

for (const fen of [
  'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
  '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
  'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
  'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8'
]) test('обычные ходы на два полухода как в шахматах: ' + fen, () => {
  const S = game(fen), c0 = C.fromFen(fen)
  assert.deepEqual(strs(S.pos, 'w'), C.legalMoves(c0).map(C.toUci).sort())
  for (const m of C.legalMoves(c0)) {
    const c1 = C.applyMove(c0, m), S1 = go(S, C.toUci(m))
    if (S1.result) continue
    assert.deepEqual(P.chars(S1.pos), c1.board)
    assert.deepEqual(strs(S1.pos, 'b'), C.legalMoves(c1).map(C.toUci).sort(), 'после ' + C.toUci(m))
  }
})

test('мусорные действия отклоняются', () => {
  const S = game(START)
  for (const a of [{}, { m: 'e2e5' }, { m: 'e7e5' }, { m: 5 }, { p: 3, k: [] }, { p: 0 }, { p: 0, k: [] }, { r: 'g8f6' }, { c: 0 }, { t: 1 }]) no(S, a)
})

// ---------- Таймеры ----------
test('таймеры: умения закрыты на третьем ходу и открыты на четвёртом', () => {
  let S = rounds(timed('pause'), 1, 2)
  assert.deepEqual(ready(S), [false, false, false])
  assert.equal(P.status(S, 'w')[0].wait, 1)
  assert.equal(typeof P.status(S, 'w')[0].why, 'string')
  no(S, use(0, 'c1', 'b2', 'd2d3'), 'третий ход')
  no(S, use(1, 'd2d3', 'e2e3'), 'третий ход')
  S = rounds(S, 3, 3)
  assert.deepEqual(ready(S), [true, true, false])
  assert.equal(P.status(S, 'w')[0].why, null)
  see(go(S, use(0, 'c1', 'b2', 'd2d3')), { b2: 'B', c1: null, d3: 'P' })
  go(S, use(1, 'd2d3', 'e2e3'))
})

test('таймеры: после (5) на ходу 4 умение закрыто на 8-м и готово на 9-м, весь набор закрыт на 5-м', () => {
  // «Подрыв» (5) своей пешки a3 на ходу 4; «Мина» (4) не тратилась.
  let S = rounds(timed('charge'), 1, 3)
  S = go(S, use(1, 'p', 'a3'))
  assert.deepEqual([S.led.ready.w[1], S.led.lock.w], [9, 5])
  S = go(S, B[3])
  assert.deepEqual(ready(S), [false, false, false])
  assert.equal(P.status(S, 'w')[0].wait, 1, 'весь набор закрыт на 5-м ходу')
  no(S, use(0, 'b3', W[4]), 'пятый ход, набор закрыт')
  S = go(S, W[4], B[4])
  assert.deepEqual(ready(S).slice(0, 2), [true, false], 'шестой ход: «Мина» открыта, «Подрыв» ждёт')
  S = go(S, W[5], B[5], W[6], B[6])
  assert.equal(ready(S)[1], false)
  assert.equal(P.status(S, 'w')[1].wait, 1)
  no(S, use(1, 'p', 'b3'), 'восьмой ход')
  S = go(S, W[7], B[7])
  assert.equal(ready(S)[1], true)
  see(go(S, use(1, 'p', 'b3')), { b3: null })
})

test('таймеры: счёт идёт отдельно для каждой стороны', () => {
  const S = go(rounds(timed('pause', 'pause'), 1, 3), use(0, 'c1', 'b2', 'd2d3'))
  assert.deepEqual(ready(S, 'b'), [true, true, false])
  see(go(S, use(0, 'c8', 'b7', 'd7d6')), { b7: 'b', c8: null })
})

test('просмотр выборов без подтверждения ничего не списывает', () => {
  const S = rounds(timed('pause'), 1, 3), before = copy(S)
  assert.ok(P.next(S, 0, []))
  assert.ok(P.next(S, 0, [sq('c1')]))
  assert.ok(P.next(S, 0, [sq('c1'), sq('b2')]))
  const end = P.next(S, 0, [sq('c1'), sq('b2'), 'd2d3'])
  assert.ok(end.done || end.end)
  assert.equal(P.chars(end.pos)[sq('b2')], 'B')
  assert.deepEqual(copy(S), before)
  assert.deepEqual(ready(S), [true, true, false])
  assert.deepEqual(go(S, use(0, 'c1', 'b2', 'd2d3')), go(before, use(0, 'c1', 'b2', 'd2d3')))
})

// ---------- Звезда: один раз за партию с 8-го собственного хода ----------
const ARMY = c => [['q', 'd'], ['r', 'a'], ['r', 'h'], ['b', 'c'], ['b', 'f'], ['n', 'b'], ['n', 'g']].map(([t, f]) => lost(c, t, f + (c === 'w' ? 1 : 8)))
test('звезда: открывается после потери 13 очков и остаётся открытой', () => {
  assert.deepEqual([P.FIRST, P.STAR_LOSS, P.STAR_CD], [4, 13, 8])
  assert.deepEqual(timed('pause').led.ready, { w: [4, 4, 4], b: [4, 4, 4] })
  // До начала потеряны ферзь и конь: 12 очков, звезда закрыта.
  let S = rounds(timed('pause', 'pause', [lost('w', 'q', 'd1'), lost('w', 'n', 'b1')]), 1, 3)
  const star = P.status(S, 'w')[2]
  assert.deepEqual([star.ready, star.open, star.loss, star.need, star.why], [false, false, 12, 1, 'Откроется после потери 13 очков: осталось 1'])
  assert.deepEqual(ready(S), [true, true, false])
  no(S, use(2, 'e2e4'), 'двенадцать очков')
  // Чёрные берут пешку: 13 очков, звезда открыта сразу после их очереди.
  S = go(S, 'e2e4', 'd7d5', 'h2h3')
  const out = P.apply(S, { m: 'd5e4' })
  assert.ok(out.rec.events.includes('Звезда белых открыта'))
  S = out.S
  assert.deepEqual([S.led.open.w, S.led.open.b], [true, false])
  assert.deepEqual(ready(S), [true, true, true])
  see(go(S, use(2, 'h3h4', 'g2g3')), { h4: 'P', g3: 'P' })
  // Звезда не закрывается, когда потерянная фигура возвращается.
  const R = go(game(START, 'repair', 'pause', { lost: [lost('w', 'q', 'd1'), lost('w', 'r', 'a1')] }), 'e2e4', 'e7e5')
  assert.equal(R.led.open.w, true)
  assert.equal(go(R, use(1, 'e2', 'g1f3'), 'a7a6').led.open.w, true)
})
test('стоимость потерь (для показа) по исходному типу', () => {
  const price = gone => P.lossOf(timed('pause', 'pause', gone).pos, 'w')
  for (const [t, n] of [['p', 1], ['n', 3], ['b', 3], ['r', 5], ['q', 9]]) assert.equal(price([lost('w', t, 'a1')]), n, t)
  assert.equal(P.lossOf(timed('pause').pos, 'w'), 0)
  const S = go(game('r3k3/1P6/8/8/8/8/8/4K3 w - - 0 1'), 'b7b8q', 'a8b8')
  assert.equal(P.lossOf(S.pos, 'w'), 1, 'превращённая пешка стоит 1')
})
test('звезда: при больших потерях всё равно ждёт 4-го хода', () => {
  let S = timed('pause', 'pause', [...ARMY('w'), ...ARMY('b')])
  assert.deepEqual(S.led.open, { w: true, b: true })
  assert.deepEqual([P.status(S, 'w')[2].ready, P.status(S, 'w')[2].wait], [false, 3])
  S = rounds(S, 1, 3)
  assert.deepEqual(ready(S), [true, true, true])
})
test('звезда: закрыта вместе с набором на ход после активации', () => {
  // Ход 4 — «Подготовка», ход 5 — набор закрыт целиком, ход 6 — звезда доступна.
  let S = go(rounds(timed('pause', 'pause', ARMY('w')), 1, 3), use(0, 'c1', 'b2', W[3]), B[3])
  assert.deepEqual(ready(S), [false, false, false])
  assert.equal(P.status(S, 'w')[2].wait, 1)
  no(S, use(2, W[4]), 'пятый ход')
  S = go(S, W[4], B[4])
  assert.equal(ready(S)[2], true)
  go(S, use(2, W[5]))
})
test('звезда: многоразовая, перезарядка 8 ходов', () => {
  let S = go(rounds(timed('pause', 'pause', ARMY('w')), 1, 3), use(2, W[3]), B[3])
  assert.equal(S.led.ready.w[2], 12, 'применена на 4-м ходу — снова на 12-м')
  assert.deepEqual([ready(S)[2], P.status(S, 'w')[2].why], [false, 'Ждать ходов: 7'])
  no(S, use(2, W[4]))
  const shuffle = ['g1f3', 'g8f6', 'f3g1', 'f6g8']
  for (let n = 5; n <= 11; n++) S = go(S, shuffle[((n - 5) % 2) * 2], shuffle[((n - 5) % 2) * 2 + 1])
  assert.equal(S.led.played.w, 11)
  assert.equal(ready(S)[2], true)
  S = go(S, use(2, W[4]))
  assert.equal(S.led.ready.w[2], 20)
  // При открытых умениях звезду можно применять подряд.
  const U = go(game(START, 'pause'), use(2, 'e2e4'), 'a7a6')
  assert.equal(P.status(U, 'w')[2].ready, true)
  go(U, use(2, 'd2d4'))
})

// ---------- Подготовка «до», взятие на проходе, возвраты ----------
test('подготовка («до») не даёт шах', () => {
  no(game('4k3/8/8/3N4/8/8/4P3/4K3 w - - 0 1', 'pause'), use(0, 'd5', 'd6', 'e2e4'), 'шах первым шагом')
  no(game('4k3/8/3p4/3N4/8/8/4P3/4K3 w - - 0 1', 'pause'), use(0, 'd5', 'd6', 'e2e4'), 'взятие с шахом первым шагом')
  assert.ok(!offers(game('4k3/8/8/3N4/8/8/4P3/4K3 w - - 0 1', 'pause'), 0, ['d5']).includes(sq('d6')), 'шаг с шахом не предлагается')
})
test('Подготовка под шахом: первый шаг обязан снять шах', () => {
  const S = game('k3r3/8/8/8/8/3B4/7P/4K3 w - - 0 1', 'pause')
  see(go(S, use(0, 'd3', 'e2', 'h2h3')), { e2: 'B', h3: 'P' })
  no(S, use(0, 'd3', 'c4', 'h2h3'))
  no(S, use(0, 'd3', 'c4', 'e1d1'), 'шах снят только вторым шагом')
})
test('взятие на проходе возникает только от последнего шага очереди', () => {
  const S = go(game('4k3/8/8/8/3p4/8/2P1P3/4K3 w - - 0 1', 'pause'), use(1, 'c2c4', 'e2e4'))
  assert.ok(can(S, 'd4e3'))
  assert.ok(!can(S, 'd4c3'))
  no(S, 'd4c3')
  see(go(S, 'd4e3'), { e3: 'p', e4: null, c4: 'P' })
})
test('право взятия на проходе действует всю следующую очередь и не дольше', () => {
  // Чёрные сначала переставляют коня «Подготовкой», затем берут на проходе обычным ходом.
  const S = go(game('4k3/8/8/8/3p4/8/P3P3/4K2n w - - 0 1', 'pause', 'pause'), 'e2e4')
  see(go(S, use(0, 'h1', 'h2', 'd4e3')), { e3: 'p', e4: null, h2: 'n' })
  no(go(S, 'e8e7', 'a2a3'), 'd4e3', 'право истекло')
})
test('возврат превращённой пешки — в последнем облике', () => {
  const S = go(game('r3k3/1P6/8/8/8/8/8/4K3 w - - 0 1', 'repair'), 'b7b8q', 'a8b8')
  const id = Object.keys(S.pos.pc).find(k => S.pos.pc[k].fate === 'captured' && S.pos.pc[k].c === 'w')
  assert.deepEqual([S.pos.pc[id].o, S.pos.pc[id].t, S.pos.pc[id].lost.t], ['p', 'q', 'q'])
  assert.equal(P.canRestore(S, 'w'), true)
  // Стартовая клетка пешки b7 — ферзь на ней не даёт шах.
  const T = go(S, use(1, 'b7', 'e1e2'))
  see(T, { b7: 'Q' })
  assert.equal(idAt(T, 'b7'), +id)
  assert.equal(T.pos.pc[id].fate, null)
})

// ---------- Заряд ----------
const MINE = '4k3/8/5n2/8/4P3/8/P7/4K3 w - - 0 1'
test('Мина: взявшая фигура исчезает вместе с пешкой', () => {
  const S = go(game(MINE, 'charge'), use(0, 'e4', 'a2a3'))
  assert.equal(fx(S, 'mine').length, 1)
  const r = full(S, 'f6e4')
  see(r.S, { e4: null, f6: null, a3: 'P' })
  assert.equal(r.rec.act.x, 1)
  assert.equal(fx(r.S, 'mine').length, 0)
  assert.equal(r.S.pos.turn, 'w')
})
test('Мина: любая своя фигура, кроме короля; новая заменяет прежнюю; не под шахом', () => {
  const S = game(MINE, 'charge')
  no(S, use(0, 'f6', 'a2a3'), 'чужая фигура')
  no(S, use(0, 'e1', 'a2a3'), 'король')
  assert.ok(!offers(S, 0).includes(sq('e1')))
  const N = go(game('4k3/8/5n2/8/4B3/8/P7/4K3 w - - 0 1', 'charge'), use(0, 'e4', 'a2a3'))
  assert.deepEqual(fx(N, 'mine').map(f => f.pid), [idAt(N, 'e4')], 'мина на слоне')
  see(go(N, 'f6e4'), { e4: null, f6: null })
  const T = go(S, use(0, 'e4', 'a2a3'), 'e8e7', use(0, 'a3', 'e1e2'))
  assert.deepEqual(fx(T, 'mine').map(f => f.pid), [idAt(T, 'a3')], 'новая мина заменяет прежнюю')
  see(go(T, 'f6e4'), { e4: 'n' })
  no(game('4r2k/8/8/8/8/8/P7/4K3 w - - 0 1', 'charge'), use(0, 'a2', 'e1d1'), 'мина не ставится под шахом')
})
test('Мина: действует ровно три хода соперника', () => {
  const S = go(game(MINE, 'charge'), use(0, 'e4', 'a2a3'), 'e8d8', 'e1d1', 'd8e8', 'd1c1')
  see(go(S, 'f6e4'), { e4: null, f6: null })
  const T = go(S, 'e8d8', 'c1b1')
  assert.equal(fx(T, 'mine').length, 0)
  see(go(T, 'f6e4'), { e4: 'n' })
})
test('Мина и король: заряд гаснет, король берёт', () => {
  const S = go(game('8/8/8/8/4Pk2/8/P7/K7 w - - 0 1', 'charge'), use(0, 'e4', 'a2a3'), 'f4e4')
  see(S, { e4: 'k', f4: null })
  assert.equal(fx(S, 'mine').length, 0)
})
test('Мина при взятии на проходе', () => {
  const S = go(game('4k3/8/8/8/3p4/8/P3P3/4K3 w - - 0 1', 'charge'), use(0, 'e2', 'e2e4'), 'd4e3')
  see(S, { e4: null, e3: null, d4: null, a2: 'P' })
})
test('Мина гаснет, если взрыв открыл бы линию своему королю', () => {
  const S = go(game('4k3/8/5n2/8/4P3/8/P7/K3R3 w - - 0 1', 'charge'), use(0, 'e4', 'a2a3'))
  assert.ok(can(S, 'f6e4'), 'подсветка не выдаёт мину')
  const T = go(S, 'f6e4')
  see(T, { e4: 'n', e1: 'R' })
  assert.equal(fx(T, 'mine').length, 0)
})
test('Мина: взрыв может открыть шах королю владельца', () => {
  const r = full(go(game('4r2k/8/5n2/8/4P3/8/P7/4K3 w - - 0 1', 'charge'), use(0, 'e4', 'a2a3')), 'f6e4')
  see(r.S, { e4: null })
  assert.ok(P.inCheck(r.S.pos, 'w'))
  assert.equal(r.rec.check, true)
})
test('Мина остаётся на превратившейся пешке', () => {
  const S = go(game('r3k3/1P6/8/8/8/8/P7/4K3 w - - 0 1', 'charge'), use(0, 'b7', 'b7b8q'), 'a8b8')
  see(S, { b8: null, a8: null })
})
test('Мина: запись хода не называет клетку', () => {
  const r = full(game(START, 'charge'), use(0, 'b2', 'g1f3'))
  assert.ok(r.rec.cells.length > 0)
  for (const x of r.rec.cells) assert.doesNotMatch(x.text, /b2/)
})
test('скрытая мина: без ответа владельца взятие ждёт, ответ проверяется хешем', () => {
  const S0 = game(MINE, 'charge'), id = idAt(S0, 'e4'), s = 'соль'
  const S = go(S0, { p: 0, k: [null, 'a2a3'], h: sha(s + ':' + id) }), before = copy(S)
  assert.equal(fx(S, 'mine')[0].pid, null)
  assert.deepEqual(P.apply(S, move('f6e4')), { need: true })
  assert.deepEqual(copy(S), before)
  go(S, 'f6g4')
  see(go(S, { m: 'f6e4', x: 0 }), { e4: 'n' })
  see(go(S, { m: 'f6e4', x: 1, v: { id, s } }), { e4: null, f6: null })
  no(S, { m: 'f6e4', x: 1, v: { id, s: 'другая' } }, 'неверный секрет')
  no(S, { m: 'f6e4', x: 1 }, 'попадание без доказательства')
})
test('известная мина: ложный ответ о попадании отклоняется', () => {
  no(go(game(MINE, 'charge'), use(0, 'e4', 'a2a3')), { m: 'f6e4', x: 0 })
  no(go(game(MINE, 'charge'), use(0, 'a2', 'a2a3')), { m: 'f6e4', x: 1 })
})
test('скрытая мина на фигуре (не пешке): x/v решают попадание, ключ не выдаёт клетку', () => {
  const fen = '4k3/8/3n4/8/4B3/8/P6R/4K3 w - - 0 1', S0 = game(fen, 'charge'), bishop = idAt(S0, 'e4'), rook = idAt(S0, 'h2'), s = 'соль-слона'
  const h = sha(s + ':' + bishop)
  const open = go(S0, { p: 0, k: [sq('e4'), 'a2a3'], h, s }), veiled = go(S0, { p: 0, k: [null, 'a2a3'], h })
  assert.deepEqual(fx(open, 'mine').map(f => f.pid), [bishop])
  assert.deepEqual(fx(veiled, 'mine').map(f => [f.pid, f.h]), [[null, h]])
  assert.equal(open.key, veiled.key, 'ключ повторений не зависит от клетки мины')
  // Программа владельца решает сама и дописывает x и v; чужая требует их.
  const a = full(open, 'd6e4')
  assert.deepEqual(a.rec.act, { m: 'd6e4', x: 1, v: { id: bishop, s } })
  see(a.S, { e4: null, d6: null })
  assert.deepEqual(P.apply(veiled, move('d6e4')), { need: true })
  assert.deepEqual(full(veiled, a.rec.act).S.pos, a.S.pos)
  no(veiled, { m: 'd6e4', x: 1, v: { id: rook, s } }, 'чужой ID не подходит к хешу')
  see(go(veiled, { m: 'd6e4', x: 0 }), { e4: 'n' })
})
test('Мина срабатывает и при взятии способностью «возьми»', () => {
  // Чёрный «Туннель» берёт заминированную пешку d3 сквозь d4: ладья гибнет вместе с ней.
  const S = go(game('4k3/8/8/3r4/3p4/3P4/P7/4K3 w - - 0 1', 'charge', 'gates'), use(0, 'd3', 'a2a3'))
  const r = full(S, use(0, 'd5', 'd3'))
  see(r.S, { d3: null, d5: null, d4: 'p' })
  assert.equal(r.rec.act.x, 1)
  const rook = Object.values(r.S.pos.pc).find(p => p.t === 'r')
  assert.deepEqual([rook.fate, rook.lost.cause], ['captured', 'power'])
})
test('Мина: пешка, превращавшаяся взятием, погибает пешкой', () => {
  const S = go(game('4k3/P7/8/8/8/8/p6P/4K3 w - - 0 1', 'charge', 'pause'),
    use(0, 'a7', 'a7a8b'), 'e8e7', 'a8e4', 'e7e8', 'e4b1', 'a2b1q')
  see(S, { b1: null, a2: null })
  const pawn = Object.values(S.pos.pc).find(p => p.c === 'b' && p.o === 'p')
  assert.deepEqual([pawn.t, pawn.lost.t, pawn.fate], ['p', 'p', 'captured'])
  assert.equal(P.lossOf(S.pos, 'b'), 1)
})
test('Откат: возвращает начало прошлого хода и требует другой ход', () => {
  const S = go(game(START, 'charge'), 'e2e4', 'e7e5')
  const T = go(S, use(2, 'd2d4'))
  see(T, { e2: 'P', e4: null, d4: 'P', e7: 'p', e5: null })
  assert.equal(T.pos.turn, 'b')
  assert.deepEqual(T.led.played, { w: 2, b: 1 })
  no(S, use(2, 'e2e4'), 'тот же ход')
  no(S, use(2, 'e4e5'), 'ход из текущей позиции')
  no(game(START, 'charge'), use(2, 'd2d4'), 'прошлого хода нет')
})
test('Откат не возвращает перезарядку звезды', () => {
  const S = go(game(START, 'charge'), 'e2e4', 'e7e5', use(2, 'd2d4'), 'd7d5')
  assert.equal(S.led.ready.w[2], 2 + P.STAR_CD, 'применён на 2-м ходу')
})
test('Откат не пересекает другую звёздное умение', () => {
  no(go(game(START, 'charge', 'pause'), 'e2e4', use(2, 'a7a6')), use(2, 'd2d4'), 'звезда соперника')
  no(go(game(START, 'charge', 'charge'), 'e2e4', 'e7e5', use(2, 'd2d4')), use(2, 'd7d5'), 'чужой откат')
})
test('Откат не возмещает сопернику ожидание', () => {
  // Чёрные на 7-м ходу тратят «Двойной темп» (6), белые на 8-м откатывают свой 7-й ход вместе с ответом.
  let S = rounds(timed('charge', 'pause', ARMY('w')), 1, 6)
  S = go(S, W[6], use(1, 'g7g6', 'h7h6'))
  assert.deepEqual([S.led.ready.b[1], S.led.lock.b], [13, 8])
  S = go(S, use(2, 'h2h3'))
  see(S, { h3: 'P', g2: 'P', g7: 'p', h7: 'p', g6: null })
  assert.deepEqual(S.led.played, { w: 8, b: 7 })
  assert.deepEqual(ready(S, 'b'), [false, false, false], 'набор чёрных всё ещё закрыт на ход')
  S = go(S, 'g7g6', 'a3a4')
  assert.equal(ready(S, 'b')[0], true)
  assert.equal(ready(S, 'b')[1], false)
  assert.equal(P.status(S, 'b')[1].wait, 4)
})
test('Откат не возрождает погасшую мину', () => {
  const S = go(game('8/8/8/8/4Pk2/8/P7/K7 w - - 0 1', 'charge'), use(0, 'e4', 'a2a3'), 'f4f3', 'a3a4', 'f3e4', use(2, 'a1b1'))
  see(S, { f3: 'k', e4: 'P', a3: 'P', b1: 'K' })
  assert.equal(fx(S, 'mine').length, 0)
})

// ---------- Вето ----------
test('Вето: ход соперника отменён вместе со взятием, его очередь пропущена, сразу свой обычный ход', () => {
  const S = go(timed('zero', 'pause', ARMY('w')), 'e2e4', 'd7d5', 'g1f3', 'a7a6', 'a2a3', 'b7b6', 'b2b3', 'h7h6', 'h2h3', 'g7g6', 'g2g3', 'c7c6', 'c2c3', 'd5e4')
  assert.equal(P.status(S, 'w')[2].ready, true, 'восьмой ход белых')
  const before = S.led
  const r = full(S, use(2, 'e1', 'f3g5'))
  see(r.S, { e4: 'P', d5: 'p', g5: 'N', f3: null })
  assert.deepEqual([r.S.pos.turn, r.S.led.played], ['b', { w: before.played.w + 1, b: before.played.b }], 'отменённая очередь не возвращается')
  assert.equal(Object.values(r.S.pos.pc).some(p => p.fate && p.lost.ply >= 0), false, 'взятая пешка вернулась')
  assert.equal(r.S.led.ready.w[2], 8 + P.STAR_CD)
})
test('Вето отменяет обычную способность соперника без возврата расхода, звезду — нет', () => {
  const M = go(game(START, 'zero', 'pause'), 'e2e4', use(0, 'd7', 'd6', 'd6d5'))
  const V = go(M, use(2, 'e1', 'd2d4'))
  see(V, { d7: 'p', d6: null, d5: null, d4: 'P', e4: 'P' })
  assert.deepEqual([V.led.ready.b, V.led.lock.b], [M.led.ready.b, M.led.lock.b], 'таймер и блокировка чёрных остаются')
  const T = go(game(START, 'zero', 'pause'), 'e2e4', use(2, 'd7d5', 'd5d4'))
  assert.equal(P.next(T, 2, []), null)
  no(T, use(2, 'e1', 'd2d4'), 'звезду отменить нельзя')
})

// ---------- Сдвиг ----------
test('спецперемещение ладьи снимает рокировку только с её стороны', () => {
  // «Туннель» переносит ладью a1 сквозь пешку a2.
  const S = go(game('4k3/8/8/8/8/8/P7/R3K2R w KQ - 0 1', 'gates'), use(0, 'a1', 'a3'), 'e8e7')
  assert.equal(S.pos.rights, 'K')
  assert.ok(can(S, 'e1g1'))
  const T = go(S, 'a3b3', 'e7e8', 'b3b1', 'e8e7', 'b1a1', 'e7e8')
  assert.ok(!can(T, 'e1c1'), 'восстановление позиции права не возвращает')
  assert.ok(can(T, 'e1g1'))
})

// ---------- Предвидение ----------
test('Прогноз: без перемещения метка истекает', () => {
  const S = go(game(START, 'foresight'), use(0, 'g8', 'e2e4'), 'a7a6', 'd2d4', 'g8f6', 'a2a3')
  see(go(S, 'f6e4'), { e4: 'n' })
})
test('Прогноз: король и свои фигуры не цель', () => {
  const S = game(START, 'foresight')
  no(S, use(0, 'e8', 'e2e4'))
  no(S, use(0, 'g1', 'e2e4'))
  no(S, use(0, 'e5', 'e2e4'))
})

const FORK = '7k/8/8/8/8/8/8/K1R5 w - - 0 1'
test('Развилка: пример из задания и сохранение на каждом шаге', () => {
  let S = goSaved(game(START, 'foresight'), use(2, 'e2e4', 'd2d4'))
  assert.equal(P.toAct(S), 'b')
  assert.deepEqual(S.led.played, { w: 0, b: 0 }, 'до выбора ход не тратится')
  assert.ok(S.fork.replies.includes('g8f6'))
  S = goSaved(S, { r: 'g8f6' })
  assert.equal(P.toAct(S), 'w')
  see(goSaved(S, { c: 0 }), { e4: 'P', d2: 'P', d4: null, f6: 'n' })
  S = goSaved(S, { c: 1 })
  see(S, { e2: 'P', e4: null, d2: null, d4: 'P', f6: 'n', g8: null })
  assert.equal(S.fork, null)
  assert.equal(S.pos.turn, 'w')
  assert.equal(P.toAct(S), 'w')
  assert.deepEqual(S.led.played, { w: 1, b: 1 })
  assert.equal(S.line.length, 2, 'в истории ровно две очереди')
  assert.equal(S.led.ready.w[2], 1 + P.STAR_CD)
  S = goSaved(S, 'e2e4', 'f6e4', 'g1f3')
  see(S, { e4: 'n', f3: 'N', d4: 'P' })
})
test('Развилка: пока идёт выбор, другие действия закрыты', () => {
  const S = go(game(START, 'foresight', 'gates'), use(2, 'e2e4', 'd2d4'))
  no(S, 'g8f6')
  no(S, use(0, 'g8', 'e6'))
  no(S, { r: 'g8g5' })
  no(S, { c: 0 }, 'соперник ещё не ответил')
  const T = go(S, { r: 'g8f6' })
  no(T, { c: 2 })
  no(T, { r: 'b8c6' })
})
test('Развилка: одинаковые ходы, шах и пустое пересечение отклоняются без расхода', () => {
  const S = game(FORK, 'foresight')
  no(S, use(2, 'c1g1', 'c1g1'), 'одинаковые ходы')
  no(S, use(2, 'c1c8', 'c1c2'), 'шах')
  no(S, use(2, 'c1g1', 'c1c7'), 'нет общего ответа')
  assert.equal(S.led.ready.w[2], P.FIRST, 'без расхода')
  assert.equal(S.fork, null)
  const T = go(S, use(2, 'c1g1', 'c1c2'))
  assert.deepEqual(T.fork.replies, ['h8h7'])
  no(T, { r: 'h8g8' }, 'ответ есть только на одной доске')
})
test('Развилка: превращение, рокировка и взятие на проходе исключены', () => {
  no(game('8/P7/8/8/4k3/8/7P/K7 w - - 0 1', 'foresight'), use(2, 'a7a8n', 'h2h3'))
  no(game('4k3/8/8/8/8/8/P7/4K2R w K - 0 1', 'foresight'), use(2, 'e1g1', 'a2a3'))
  const S = go(game('4k3/3p4/8/4P3/8/8/P7/4K3 b - - 0 1', 'foresight'), 'd7d5')
  assert.ok(can(S, 'e5d6'))
  no(S, use(2, 'e5d6', 'a2a3'))
})
test('Развилка: при мине соперника взятие пешки не предлагается', () => {
  const S = go(game(START, 'foresight', 'charge'), 'e2e4')
  go(S, 'd7d5', use(2, 'e4d5', 'a2a3'))
  no(go(S, use(0, 'd7', 'd7d5')), use(2, 'e4d5', 'a2a3'), 'отказ был бы подсказкой о мине')
  no(go(S, use(0, 'h7', 'd7d5')), use(2, 'e4d5', 'a2a3'), 'и для непомеченной пешки')
})

// ---------- Порталы ----------
test('Ворота: проход один раз до конца следующего хода', () => {
  const S = go(game(START, 'gates'), use(1, 'c3', 'e5', 'e2e4'), 'a7a6')
  see(go(S, 'b1c3'), { c3: 'N', e5: null })
  const T = go(S, 'b1c3@')
  see(T, { c3: null, e5: 'N', b1: null })
  assert.equal(fx(T, 'gates').length, 0)
  assert.ok(!strs(go(T, 'b7b6').pos, 'w').some(m => m.includes('@')))
})
test('Ворота: можно пройти сразу, но второй раз нельзя', () => {
  const S = go(game(START, 'gates'), use(1, 'c3', 'e5', 'b1c3@'), 'a7a6')
  see(S, { e5: 'N' })
  assert.equal(fx(S, 'gates').length, 0)
  assert.ok(!strs(S.pos, 'w').some(m => m.includes('@')))
})
test('Ворота: истекают после следующего хода', () => {
  const S = go(game(START, 'gates'), use(1, 'c3', 'e5', 'e2e4'), 'a7a6', 'a2a3', 'b7b6')
  assert.equal(fx(S, 'gates').length, 0)
  no(S, 'b1c3@')
})
test('Ворота: взятие на входе не проходит насквозь', () => {
  const S = go(game('4k3/8/8/8/2p5/8/P7/1N2K3 w - - 0 1', 'gates'), use(1, 'c3', 'g5', 'a2a3'), 'c4c3')
  no(S, 'b1c3@')
  see(go(S, 'b1c3'), { c3: 'N', g5: null })
})

// ---------- Тяжесть ----------
test('Груз запрещает рокировку с этой ладьёй в ферзевую сторону', () => {
  const S = go(game('r3k2r/8/8/8/8/8/P7/4K3 w kq - 0 1', 'gravity'), use(0, 'a8', 'a2a3'))
  no(S, 'e8c8')
  go(S, 'e8g8')
  go(S, 'h8h7', 'a3a4', 'e8c8')
})
test('обездвиженная фигура продолжает контролировать поля', () => {
  // «Груз» придавил коня f4, но e2 всё ещё под его ударом.
  const S = game('4k3/8/8/8/5n2/8/P7/4K3 w - - 0 1', 'gravity')
  no(S, use(0, 'f4', 'e1e2'))
  const T = go(S, use(0, 'f4', 'e1f2'))
  assert.equal(P.legal(T.pos, 'b').some(m => m.from === sq('f4')), false, 'конь не ходит')
  assert.ok(!can(go(T, 'e8e7'), 'f2e2'), 'и всё равно держит e2')
})

// ---------- Параллель ----------

// ---------- Боковая линия ----------
const SIDE = '4k3/8/4p3/8/8/2N5/P7/4K3 w - - 0 1'
const both = (m, b) => ({ m, b })
const openSide = (fen, b = 'pause', w = 'c3b5') => {
  const S = game(fen, 'parallel', b), id = idAt(S, 'c3')
  return { id, S: goSaved(S, 'c3d5', 'e6d5', use(2, w)) }
}
test('Боковая линия: пример из задания, спасение коня b5', () => {
  let { S, id } = openSide(SIDE)
  assert.equal(S.pos.turn, 'b')
  see(S, { d5: 'p', c3: null, b5: null })
  const past = P.chars(S.side.pos)
  assert.deepEqual([past[sq('b5')], past[sq('e6')], past[sq('c3')]], ['N', 'p', null])
  no(S, 'd5d4', 'нужен ход и на B')
  no(S, both('d5d4', 'd5d4'), 'на B такой пешки нет')
  S = goSaved(S, both('d5d4', 'e6e5'))
  no(S, { t: [id], m: 'd5d4' }, 'линия ещё открыта')
  S = goSaved(S, both('a2a3', 'a2a4'), both('d4d3', 'e5e4'))
  assert.equal(S.side, null)
  assert.deepEqual(P.giftOptions(S), [{ id, sq: sq('b5') }])
  no(S, { t: [id] }, 'перенос идёт вместе с обычным ходом')
  no(S, { t: id, m: 'a3a4' }, 'список ID')
  no(S, { t: [id, id], m: 'a3a4' }, 'ID дважды')
  const T = goSaved(S, { t: [id], m: 'a3a4' })
  see(T, { b5: 'N', a4: 'P', a3: null, d3: 'p', e4: null })
  assert.equal(T.line.at(-1).star, true, 'очередь переноса — звёздная запись')
  assert.equal(idAt(T, 'b5'), id)
  assert.equal(T.pos.pc[id].fate, null)
  assert.equal(T.pos.turn, 'b')
  assert.equal(T.gift, null)
  assert.deepEqual(T.led.played, { w: 4, b: 3 }, 'за пару ходов идёт одна очередь')
  goSaved(T, 'd3d2', 'e1d2')
  const U = goSaved(S, 'a3a4', 'e8e7')
  assert.deepEqual(P.giftOptions(U), [], 'перенос живёт одну очередь')
  no(U, { t: [id], m: 'a4a5' })
})
test('Боковая линия: нужен прошлый ход, другой ход на B и отсутствие шаха', () => {
  no(game(SIDE, 'parallel'), use(2, 'c3b5'), 'прошлого хода нет')
  const S = go(game(SIDE, 'parallel'), 'c3d5', 'e6d5')
  no(S, use(2, 'c3d5'), 'тот же ход')
  no(S, use(2, 'c3c4'), 'невозможный ход')
  const K = go(game('4k2r/8/8/8/8/2N5/P7/4K3 w - - 0 1', 'parallel'), 'a2a3', 'h8h1')
  assert.ok(P.inCheck(K.pos, 'w'))
  no(K, use(2, 'c3b5'), 'под шахом')
})
test('Боковая линия: на B нет эффектов', () => {
  // Чёрный «Груз» придавил коня c3 на один ход белых; B открывается из начала этого хода, но без эффектов.
  const S = go(game('4k3/8/8/8/8/2N5/P6P/4K3 w - - 0 1', 'parallel', 'gravity'), 'h2h3', use(0, 'c3', 'e8e7'), 'a2a3', 'e7e8')
  assert.equal(S.line.at(-2).pos.fx.length, 1, 'в начале прошлого хода белых конь был придавлен')
  const node = P.next(S, 2, [])
  assert.equal(node.board, 'B')
  assert.ok(node.mv.some(m => m.str === 'c3b5'), 'на B конь ходит')
  const T = go(S, use(2, 'c3b5'))
  assert.deepEqual(T.side.pos.fx, [])
  assert.equal(P.chars(T.side.pos)[sq('b5')], 'N')
})
test('Боковая линия: живой на A конь не переносится (нет двух одинаковых ID)', () => {
  const S0 = game(SIDE, 'parallel'), id = idAt(S0, 'c3')
  const S = go(S0, 'c3e4', 'e6e5', use(2, 'c3b5'), both('e8e7', 'e6e5'), both('a2a3', 'a2a3'), both('e7e8', 'e5e4'))
  assert.deepEqual(P.giftOptions(S), [])
  no(S, { t: [id], m: 'a3a4' })
  go(S, 'a3a4')
})
test('Боковая линия: занятое на A поле', () => {
  const { S, id } = openSide('4k3/8/1p2p3/8/8/2N5/P7/4K3 w - - 0 1')
  const T = go(S, both('b6b5', 'e6e5'), both('a2a3', 'a2a3'), both('d5d4', 'e5e4'))
  assert.deepEqual(P.giftOptions(T), [])
  no(T, { t: [id], m: 'a3a4' })
})
test('Боковая линия: конь, взятый на B, не спасается', () => {
  const { S, id } = openSide('4k3/p7/4p3/8/8/2N5/P7/4K3 w - - 0 1')
  const T = go(S, both('d5d4', 'a7a6'), both('a2a3', 'a2a3'), both('d4d3', 'a6b5'))
  assert.deepEqual(P.giftOptions(T), [])
  no(T, { t: [id], m: 'a3a4' })
})
test('Боковая линия: перенос не даёт шах', () => {
  const { S, id } = openSide(SIDE)
  const T = go(S, both('e8e7', 'e6e5'), both('a2a3', 'a2a3'), both('e7d6', 'e5e4'))
  assert.equal(T.gift.by, 'w')
  // Конь b5 бьёт d6: перенос дал бы шах.
  assert.equal(P.giftPos(T, [id]), null)
  no(T, { t: [id], m: 'a3a4' })
  go(T, 'a3a4')
})
test('Боковая линия: перенос двух фигур с доски B вместе с обычным ходом', () => {
  // На A конь погиб до открытия, пешка — пока линия была открыта; на B оба живы.
  const S0 = game('4k3/8/4p3/8/1p6/2N5/P7/4K3 w - - 0 1', 'parallel', 'pause'), knight = idAt(S0, 'c3'), pawn = idAt(S0, 'a2')
  let S = goSaved(S0, 'c3d5', 'e6d5', use(2, 'c3b5'), both('e8e7', 'e6e5'), both('a2a3', 'a2a4'), both('b4a3', 'e5e4'))
  assert.equal(S.side, null)
  assert.deepEqual(P.giftOptions(S).sort((a, b) => a.id - b.id), [{ id: knight, sq: sq('b5') }, { id: pawn, sq: sq('a4') }].sort((a, b) => a.id - b.id))
  no(S, { t: [knight, pawn, knight], m: 'e1f2' }, 'не больше двух')
  no(S, { t: [knight, pawn] }, 'без обычного хода')
  no(S, { t: [knight, pawn], m: 'e1e9' }, 'обычный ход должен быть в правилах')
  assert.ok(P.giftPos(S, [knight, pawn]))
  // Обычный ход можно сделать только что перенесённой фигурой.
  const T = goSaved(S, { t: [knight, pawn], m: 'b5c7' })
  see(T, { c7: 'N', b5: null, a4: 'P', a3: 'p' })
  assert.deepEqual([T.pos.pc[knight].fate, T.pos.pc[pawn].fate, T.pos.turn, T.gift], [null, null, 'b', null])
  assert.deepEqual(T.led.played, { w: 4, b: 3 })
  // Можно перенести и одну фигуру; при отказе — обычная очередь.
  see(goSaved(S, { t: [pawn], m: 'e1f2' }), { a4: 'P', b5: null, f2: 'K' })
  see(goSaved(S, 'e1f2'), { a4: null, b5: null })
})
test('Боковая линия: владелец под шахом на B после последнего ответа — переноса нет', () => {
  const { S, id } = openSide('4k2r/8/4p3/8/8/2N5/P7/4K3 w - - 0 1')
  const T = go(S, both('d5d4', 'e6e5'), both('a2a3', 'a2a3'), both('d4d3', 'h8h1'))
  assert.equal(T.side, null)
  assert.equal(T.result, null)
  assert.deepEqual(P.giftOptions(T), [])
  no(T, { t: [id], m: 'a3a4' })
  go(T, 'a3a4')
})
const BACK = '1r4k1/8/4p3/8/8/2N5/5PPP/6K1 w - - 0 1'
test('Боковая линия: мат на A завершает партию сразу', () => {
  // Владелец линии матует на A: ход на B уже не нужен, вторая доска закрывается.
  const { S } = openSide('6k1/5ppp/4p3/8/8/2N5/1P6/R5K1 w - - 0 1')
  const T = go(S, both('d5d4', 'e6e5'))
  no(T, 'b2b3', 'без мата ход на B обязателен')
  const r = full(T, 'a1a8')
  assert.deepEqual(r.S.result, { winner: 'w', kind: 'checkmate' })
  assert.equal(r.S.side, null)
  assert.equal(r.rec.act.b, undefined)
  no(r.S, both('h7h6', 'h7h6'), 'партия окончена')
  // С ходом на B действие тоже принимается: программа без знания набора соперника его добавляет.
  assert.deepEqual(full(T, both('a1a8', 'b2b3')).S.result, r.S.result)
})
test('Боковая линия: мат на B закрывает её без награды', () => {
  const { S, id } = openSide(BACK, 'pause', 'c3e4')
  const T = go(S, both('g8f7', 'b8b1'))
  assert.equal(T.side, null)
  assert.equal(T.result, null)
  assert.equal(T.pos.turn, 'w')
  assert.deepEqual(P.giftOptions(T), [])
  no(T, { t: [id], m: 'h2h3' })
  go(T, 'h2h3')
})
test('Боковая линия: пат на B закрывает её без награды', () => {
  const { S } = openSide('7k/8/4p3/4P3/8/2N5/8/K5Q1 w - - 0 1', 'pause', 'g1g6')
  assert.equal(S.side, null)
  assert.equal(S.result, null)
  assert.ok(S.led.ready.w[2] > P.FIRST, 'звезда потрачена')
  assert.deepEqual(P.giftOptions(go(S, 'h8h7')), [])
})
test('Боковая линия: умения на A не действуют на B, шах на каждой доске снимается отдельно', () => {
  // Чёрный «Груз» придавил пешку a2 на A; на B та же пешка ходит.
  const { S } = openSide('4k2r/8/4p3/8/8/2N5/P7/4K3 w - - 0 1', 'gravity')
  const T = go(S, { ...use(0, 'a2', 'd5d4'), b: 'h8h1' })
  assert.deepEqual(T.side.pos.fx, [])
  no(T, both('a2a3', 'e1e2'), 'пешка A придавлена')
  no(T, both('e1e2', 'a2a3'), 'на B остался шах')
  go(T, both('e1f2', 'e1e2'))
})
test('Боковая линия: изменение истории и развилка закрыты, пока она открыта', () => {
  no(openSide(SIDE, 'charge').S, { ...use(2, 'e6e5'), b: 'e6e5' }, 'откат')
  no(openSide(SIDE, 'foresight').S, { ...use(2, 'd5d4', 'e8e7'), b: 'e6e5' }, 'развилка')
  no(openSide(SIDE, 'parallel').S, { ...use(2, 'e6e5'), b: 'e6e5' }, 'вторая линия')
})
test('Боковая линия: потери на B не попадают в потери A', () => {
  const { S } = openSide('4k3/p7/4p3/8/8/2N5/P7/4K3 w - - 0 1')
  const T = go(S, both('d5d4', 'a7a6'), both('a2a3', 'a2a3'), both('d4d3', 'a6b5'))
  assert.equal(P.lossOf(T.pos, 'w'), 3, 'только конь, взятый на A')
})

// ---------- Окончание партии ----------
const MATE = '4r1k1/8/8/8/6N1/8/P4PPP/6K1 w - - 0 1'
test('мат, от которого спасает умение, не мат', () => {
  assert.equal(C.legalMoves(C.fromFen('6k1/8/8/8/6N1/P7/5PPP/4r1K1 w - - 0 1')).length, 0, 'в обычных шахматах это мат')
  // «Туннель» переносит коня g4 на f1 сквозь фигуры и закрывает линию.
  const S = go(game(MATE, 'gates'), 'a2a3', 'e8e1')
  assert.equal(S.result, null)
  assert.equal(P.legal(S.pos, 'w').length, 0)
  see(go(S, use(0, 'g4', 'f1')), { f1: 'N' })
  // «Поле тяжести» с пешкой f2 в квадрате раздавливает ладью e1.
  const G = go(game(MATE, 'gravity'), 'a2a3', 'e8e1')
  assert.equal(G.result, null)
  see(go(G, use(2, 'e1', 'e1')), { e1: null })
  // У «Паузы» спасения нет: первый шаг серии обязан снять шах.
  const M = go(game(MATE, 'pause'), 'a2a3', 'e8e1')
  assert.deepEqual(M.result, { winner: 'b', kind: 'checkmate' })
  no(M, 'a3a4')
  no(M, use(0, 'g4', 'f2'))
})
test('закрытое по сроку умение от мата не спасает, «Ответы» (Откат, Вето) тоже', () => {
  assert.equal(go(game(MATE, 'gates', 'pause', { unlock: false }), 'a2a3', 'e8e1').result?.kind, 'checkmate')
  // Откат вернул бы начало хода a3a4, но на мат ответить откатом нельзя.
  const fen = '3r2k1/5ppp/8/8/2N5/P7/5PPP/6K1 w - - 0 1'
  const S = go(game(fen, 'charge'), 'a3a4', 'd8d1')
  assert.deepEqual(S.result, { winner: 'b', kind: 'checkmate' })
  no(S, use(2, 'c4e3'))
  // Вето — тоже ответ: мат остаётся матом.
  const V = go(game(fen, 'zero'), 'a3a4', 'd8d1')
  assert.deepEqual(V.result, { winner: 'b', kind: 'checkmate' })
  no(V, use(2, 'g1', 'c4e3'))
})
test('пат учитывает умения', () => {
  const fen = '7k/8/8/8/8/8/8/K5Q1 w - - 0 1', opt = { lost: [lost('b', 'p', 'a7')] }
  const S = go(game(fen, 'pause', 'pause', opt), 'g1g6')
  assert.equal(S.result?.kind, 'stalemate')
  assert.equal(S.result.winner, null)
  const T = go(game(fen, 'pause', 'repair', opt), 'g1g6')
  assert.equal(T.result, null)
  see(go(T, use(1, 'a7', 'a7a6')), { a7: null, a6: 'p' })
})
test('два голых короля: ничья, если вернуть некого', () => {
  const S = go(game('4k3/8/8/8/8/8/4p3/4K3 w - - 0 1', 'pause', 'pause'), 'e1e2')
  assert.equal(S.result?.kind, 'material')
  assert.equal(S.result.winner, null)
  const N = go(game('4k3/8/8/8/8/8/4n3/4K3 w - - 0 1', 'pause', 'gravity'), 'e1e2')
  assert.equal(N.result?.kind, 'material', 'у «Тяжести» возврата нет')
  assert.deepEqual([P.canRestore(N, 'w'), P.canRestore(N, 'b')], [false, false])
  // «Ремонт» вернёт взятого коня: ничьей нет.
  const R = go(game('4k3/8/8/8/8/8/4n3/4K3 w - - 0 1', 'pause', 'repair'), 'e1e2')
  assert.equal(R.result, null)
  assert.equal(P.canRestore(R, 'b'), true)
})
test('два голых короля: нет ничьей, пока возможен возврат пешки', () => {
  const S = go(game('4k3/8/8/8/8/8/4n3/4K3 w - - 0 1', 'pause', 'repair', { lost: [lost('b', 'p', 'a7')] }), 'e1e2')
  assert.equal(S.result, null)
  assert.equal(P.canRestore(S, 'b'), true)
  assert.equal(P.canRestore(S, 'w'), false)
  see(go(S, 'e8e7', 'e2e3', use(1, 'a7', 'a7a6')), { a6: 'p' })
})
test('два голых короля: «Вырезанный миг» отсрочивает ничью ровно на свою очередь', () => {
  const S = go(game('4k3/8/8/8/8/8/4p3/4K3 w - - 0 1', 'pause', 'foresight'), 'e1e2')
  assert.equal(S.result, null)
  see(go(S, use(1, 'e3', 'e8e7')), { e3: 'p' })
  assert.equal(go(S, 'e8e7').result?.kind, 'material')
})
test('троекратное повторение считает ожидание умений', () => {
  const loop = ['g1f3', 'g8f6', 'f3g1', 'f6g8']
  const S = go(game(START, 'pause'), ...loop, ...loop.slice(0, 3))
  assert.equal(S.result, null)
  assert.equal(go(S, loop[3]).result?.kind, 'repetition')
  assert.equal(go(timed('pause'), ...loop, ...loop).result, null, 'ожидание ещё идёт, позиции разные')
})
test('пятьдесят ходов без взятий и пешек', () => {
  const S = go(game('4k3/8/8/8/8/8/P7/R3K3 w - - 98 80', 'pause'), 'a1b1')
  assert.equal(S.result, null)
  const T = go(S, 'e8e7')
  assert.equal(T.result?.kind, 'fifty')
  assert.equal(T.result.winner, null)
})
test('взятие и возврат фигуры обнуляют счётчик 50 ходов', () => {
  assert.equal(go(game('4k3/8/8/3n4/8/8/P7/3RK3 w - - 99 80'), 'd1d5').result, null)
  const S = game('4k3/8/8/8/8/8/8/R3K3 w - - 99 80', 'repair', 'pause', { lost: [lost('w', 'p', 'e2')] })
  const T = go(S, use(1, 'e2', 'a1b1'))
  assert.deepEqual([T.result, T.pos.half], [null, 0])
  assert.equal(go(S, 'a1b1').result?.kind, 'fifty')
})
test('превращение сохраняет ID', () => {
  const S = game('8/P3k3/8/8/8/8/8/4K3 w - - 0 1'), id = idAt(S, 'a7')
  const T = go(S, 'a7a8q')
  see(T, { a8: 'Q' })
  assert.equal(idAt(T, 'a8'), id)
  no(S, 'a7a8', 'нужен выбор фигуры')
})

// ---------- Общие свойства выбора ----------
test('всякий предложенный вариант ведёт к допустимому действию, предпросмотр совпадает с итогом', () => {
  const some = (list, n) => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.floor(i * (list.length - 1) / (n - 1))]))
  const seen = {}
  const walk = (S, i, k, tag) => {
    const n = P.next(S, i, k)
    assert.ok(n, tag + ': тупик после ' + JSON.stringify(k))
    if (n.done || n.end) {
      const r = P.apply(S, { p: i, k })
      assert.ok(r?.S, tag + ': готовый выбор отклонён ' + JSON.stringify(k))
      sane(r.S)
      if (!r.S.fork && !r.S.side) assert.deepEqual(P.chars(n.pos), P.chars(r.S.pos), tag + ': предпросмотр не совпал ' + JSON.stringify(k))
      seen[tag] = true
      if (n.done) return
    }
    const list = choices(n)
    assert.ok(list.length || n.end, tag + ': пустой выбор после ' + JSON.stringify(k))
    for (const v of some(list, 3)) walk(S, i, [...k, v], tag)
  }
  const opening = ['e2e4', 'd7d5', 'g1f3', 'd5e4', 'f3e5', 'c8g4', 'a2a3', 'g8f6']
  for (const set of SET_KEYS) {
    const S = go(game(START, set), ...opening)
    for (let i = 0; i < 3; i++) if (offers(S, i).length) walk(S, i, [], set + ' ' + SETS[set].powers[i].name)
  }
  assert.ok(Object.keys(seen).length >= 14, 'проверено слишком мало умений: ' + Object.keys(seen))
})

test('случайные партии без активаций совпадают с обычными шахматами', () => {
  let seed = 7
  const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  for (let g = 0; g < 6; g++) {
    let S = timed(SET_KEYS[g], SET_KEYS[7 - g]), c = C.initialState()
    for (let ply = 0; ply < 80 && !S.result; ply++) {
      const list = C.legalMoves(c)
      if (!list.length) break
      const m = list[rnd(list.length)]
      assert.deepEqual(strs(S.pos, c.turn), list.map(C.toUci).sort())
      S = go(S, C.toUci(m))
      c = C.applyMove(c, m)
      assert.deepEqual(P.chars(S.pos), c.board)
    }
  }
})

test('случайные партии с умениями: инварианты, сохранение и честный конец партии', () => {
  let seed = 11, used = 0
  const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  // Полный набор выборов случайным спуском по узлам; null, если предложить нечего.
  const draft = (S, i) => {
    const k = []
    for (;;) {
      const n = P.next(S, i, k)
      assert.ok(n || !k.length, 'тупик ' + i + ' ' + JSON.stringify(k))
      if (!n) return null
      if (n.done || (n.end && rnd(2))) return { p: i, k }
      const list = choices(n)
      if (!list.length && n.end) return { p: i, k }
      assert.ok(list.length || !k.length, 'пустой выбор ' + i + ' ' + JSON.stringify(k))
      if (!list.length) return null
      k.push(list[rnd(list.length)])
    }
  }
  const past = S => ({ pos: S.side.pos, c: S.pos.turn })
  for (let g = 0; g < 32; g++) {
    let S = game(START, SET_KEYS[g % 8], SET_KEYS[(g * 3 + 1) % 8], { unlock: g % 4 !== 0 })
    for (let ply = 0; ply < 60 && !S.result; ply++) {
      let act
      if (S.fork) act = S.fork.reply ? { c: rnd(2) } : { r: S.fork.replies[rnd(S.fork.replies.length)] }
      else {
        const c = S.pos.turn, moves = P.legal(S.pos, c), gifts = P.giftOptions(S)
        const q = gifts.length && rnd(2) ? P.giftPos(S, [gifts[0].id]) : null
        if (q) {
          const list = P.legal(q, c)
          act = { t: [gifts[0].id], m: list[rnd(list.length)].str }
        } else if (rnd(3) === 0) {
          const i = rnd(3)
          if (P.status(S, c)[i].ready) act = draft(S, i)
          if (act) used++
        }
        if (!act && !moves.length) {
          for (let i = 0; i < 3 && !act; i++) if (P.status(S, c)[i].ready && SETS[S.sets[c]].powers[i].kind !== 'reply') act = draft(S, i)
          assert.ok(act, 'ходов нет, а партия не окончена')
        }
        act ??= { m: moves[rnd(moves.length)].str }
        if (S.side && !act.t) {
          const list = P.legal(past(S).pos, past(S).c)
          assert.ok(list.length, 'на B нет ходов, а линия открыта')
          act = { ...act, b: list[rnd(list.length)].str }
        }
      }
      const live = full(S, act), saved = P.apply(copy(S), act)
      assert.deepEqual(saved, live)
      assert.equal(typeof P.textOf(S, act), 'string')
      S = live.S
    }
    if (S.result?.kind === 'checkmate' || S.result?.kind === 'stalemate') {
      assert.equal(P.inCheck(S.pos, S.pos.turn), S.result.kind === 'checkmate')
      assert.equal(P.legal(S.pos, S.pos.turn).length, 0)
    }
  }
  assert.ok(used > 100, 'активаций слишком мало: ' + used)
})

// Независимая приёмка движка способностей. Ожидания взяты из docs/powers-task.md и docs/powers-contract.md, не из кода движка.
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
const W = ['a2a3', 'b2b3', 'c2c3', 'd2d3', 'e2e3', 'f2f3', 'g2g3', 'h2h3']
const B = ['a7a6', 'b7b6', 'c7c6', 'd7d6', 'e7e6', 'f7f6', 'g7g6', 'h7h6']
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
  let S = go(rounds(timed('pause'), 1, 3), use(0, 'c1', 'b2', 'd2d3'), B[3])
  assert.deepEqual(ready(S), [false, false, false])
  no(S, use(1, 'e2e3', 'f2f3'), 'пятый ход, набор закрыт')
  S = go(S, W[4], B[4])
  assert.deepEqual(ready(S), [false, true, false])
  S = rounds(S, 6, 7)
  assert.equal(ready(S)[0], false)
  assert.equal(P.status(S, 'w')[0].wait, 1)
  no(S, use(0, 'b2', 'c1', 'h2h3'), 'восьмой ход')
  S = rounds(S, 8, 8)
  assert.equal(ready(S)[0], true)
  go(S, use(0, 'b2', 'c1', 'a3a4'))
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

// ---------- Звезда: открывается от собственных потерь ----------
const LOST12 = [lost('w', 'q', 'd1'), lost('w', 'n', 'b1')]
const LOST13 = [...LOST12, lost('w', 'p', 'a2')]
const ARMY = c => [['q', 'd'], ['r', 'a'], ['r', 'h'], ['b', 'c'], ['b', 'f'], ['n', 'b'], ['n', 'g']].map(([t, f]) => lost(c, t, f + (c === 'w' ? 1 : 8)))
test('звезда: закрыта при потерях 12, открыта при 13', () => {
  assert.equal(P.STAR_LOSS, 13)
  const S = rounds(timed('pause', 'pause', LOST12), 1, 3), star = P.status(S, 'w')[2]
  assert.equal(P.lossOf(S.pos, 'w'), 12)
  assert.deepEqual([star.ready, star.wait, star.loss, star.need, star.why], [false, 0, 12, 13, 'Потери 12 из 13'])
  no(S, use(2, 'a1', 'a2'), 'потерь мало')
  const T = rounds(timed('pause', 'pause', LOST13), 1, 3)
  assert.equal(P.lossOf(T.pos, 'w'), 13)
  assert.equal(ready(T)[2], true)
  assert.equal(P.status(T, 'w')[2].why, null)
  see(go(T, use(2, 'a1', 'a2')), { a2: 'R', a1: null })
})
test('звезда: цена потерь по исходному типу', () => {
  const price = gone => P.lossOf(timed('pause', 'pause', gone).pos, 'w')
  for (const [t, n] of [['p', 1], ['n', 3], ['b', 3], ['r', 5], ['q', 9]]) assert.equal(price([lost('w', t, 'a1')]), n, t)
  assert.equal(P.lossOf(timed('pause').pos, 'w'), 0)
  const S = go(game('r3k3/1P6/8/8/8/8/8/4K3 w - - 0 1'), 'b7b8q', 'a8b8')
  assert.equal(P.lossOf(S.pos, 'w'), 1, 'превращённая пешка стоит 1')
})
test('звезда: потери соперника не помогают и не вычитаются', () => {
  const S = rounds(timed('pause', 'pause', ARMY('b')), 1, 3)
  assert.equal(ready(S)[2], false)
  no(S, use(2, 'a1', 'a2'))
  assert.equal(ready(rounds(timed('pause', 'pause', [...LOST13, ...ARMY('b')]), 1, 3))[2], true)
  assert.equal(ready(go(S, W[3]), 'b')[2], true, 'у потерявшего звезда открыта')
})
test('звезда: до четвёртого хода закрыта при любых потерях', () => {
  const S = rounds(timed('pause', 'pause', ARMY('w')), 1, 2)
  assert.equal(ready(S)[2], false)
  no(S, use(2, 'a1', 'a2'), 'третий ход')
  go(rounds(S, 3, 3), use(2, 'a1', 'a2'))
})
test('звезда: закрыта вместе с набором на ход после активации', () => {
  const S = go(rounds(timed('pause', 'pause', LOST13), 1, 3), use(0, 'c1', 'b2', 'd2d3'), B[3])
  assert.equal(ready(S)[2], false)
  no(S, use(2, 'a1', 'a2'), 'пятый ход')
  go(S, W[4], B[4], use(2, 'a1', 'a2'))
})
test('звезда: второй раз использовать нельзя', () => {
  let S = rounds(timed('pause', 'pause', LOST13), 1, 3)
  assert.equal(P.status(S, 'w')[2].spent, false)
  S = go(S, use(2, 'a1', 'a2'), B[3], W[3], B[4], W[4], B[5])
  assert.deepEqual([ready(S)[2], P.status(S, 'w')[2].spent], [false, true])
  no(S, use(2, 'a2', 'a1'))
  const U = go(game(START, 'gates'), use(2, 'a1', 'b1'), 'a7a6')
  assert.equal(P.status(U, 'w')[2].spent, true)
  no(U, use(2, 'b1', 'a1'), 'и при открытых умениях')
})
test('звезда: остаётся открытой после возврата фигуры', () => {
  const S = go(rounds(timed('repair', 'pause', LOST13, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/R1BQKBNR w KQkq - 0 1'), 1, 3), use(1, 'a2'), B[3], W[4], B[4])
  assert.equal(P.lossOf(S.pos, 'w'), 12)
  assert.equal(S.led.open.w, true)
  assert.equal(ready(S)[2], true)
  see(go(S, use(2, 'h2', 'b1')), { h2: null, b1: 'N' })
})
test('звезда: остаётся открытой после отката соперника', () => {
  const gone = [...LOST12, ...ARMY('b')]
  const S = go(timed('pause', 'charge', gone, '4k3/7p/8/3p4/8/8/PPP1P3/R3K3 w - - 0 1'),
    'a2a3', 'h7h6', 'b2b3', 'h6h5', 'c2c3', 'h5h4', 'e2e4')
  assert.equal(S.led.open.w, false)
  const T = go(S, 'd5e4')
  assert.equal(P.lossOf(T.pos, 'w'), 13)
  assert.equal(T.led.open.w, true)
  const U = go(T, 'a3a4', use(2, 'h4h3'))
  see(U, { e4: 'P', d5: 'p', a3: 'P', h3: 'p' })
  assert.equal(P.lossOf(U.pos, 'w'), 12)
  assert.equal(ready(U)[2], true)
  go(U, use(2, 'a1', 'b1'))
})
test('звезда: пешка, снятая «Сборкой», в потери не входит, снятые взрывом входят', () => {
  const S = go(game('4k3/8/8/8/8/8/P6P/4K3 w - - 0 1', 'repair', 'pause', { lost: [lost('w', 'n', 'b1')] }), use(2, 'a2', 'b1'))
  assert.equal(P.lossOf(S.pos, 'w'), 0)
  const M = go(game('4k3/8/5n2/8/4P3/8/P7/4K3 w - - 0 1', 'charge'), use(0, 'e4', 'a2a3'), 'f6e4')
  assert.deepEqual([P.lossOf(M.pos, 'w'), P.lossOf(M.pos, 'b')], [1, 3])
})

// ---------- Пауза ----------
test('Подготовка: сдвиг лёгкой фигуры и ход другой', () => {
  const S = game('4k3/8/8/8/8/2N5/4P3/4K3 w - - 0 1', 'pause')
  const T = go(S, use(0, 'c3', 'd3', 'e2e4'))
  see(T, { c3: null, d3: 'N', e4: 'P' })
  assert.equal(T.pos.turn, 'b')
  no(S, use(0, 'c3', 'd3', 'd3f4'), 'та же фигура')
  no(S, use(0, 'c3', 'e4', 'e2e3'), 'не соседнее поле')
  no(S, use(0, 'e2', 'e3', 'e1d1'), 'пешка не лёгкая фигура')
})
test('Подготовка: первый шаг без шаха и взятия', () => {
  no(game('4k3/8/8/3N4/8/8/4P3/4K3 w - - 0 1', 'pause'), use(0, 'd5', 'd6', 'e2e4'), 'шах первым шагом')
  no(game('4k3/8/3p4/3N4/8/8/4P3/4K3 w - - 0 1', 'pause'), use(0, 'd5', 'd6', 'e2e4'), 'занятое поле')
})
test('Подготовка под шахом: первый шаг обязан снять шах', () => {
  const S = game('k3r3/8/8/8/8/3B4/7P/4K3 w - - 0 1', 'pause')
  see(go(S, use(0, 'd3', 'e2', 'h2h3')), { e2: 'B', h3: 'P' })
  no(S, use(0, 'd3', 'c4', 'h2h3'))
  no(S, use(0, 'd3', 'c4', 'e1d1'), 'шах снят только вторым шагом')
})
test('Двойной темп: два хода разными фигурами', () => {
  const S = game(START, 'pause')
  const T = go(S, use(1, 'e2e4', 'd2d4'))
  see(T, { e4: 'P', d4: 'P', e2: null, d2: null })
  assert.equal(T.pos.turn, 'b')
  no(S, use(1, 'e2e4', 'e4e5'), 'та же фигура')
  no(S, use(1, 'e2e4', 'e1e2'), 'король не участвует')
})
test('Двойной темп: первый ход без шаха и взятия, второй без рокировки', () => {
  const S = game('4k3/8/8/3p4/4P3/8/P7/R3K2R w KQ - 0 1', 'pause')
  no(S, use(1, 'e4d5', 'a2a3'), 'взятие первым ходом')
  no(S, use(1, 'h1h8', 'a2a3'), 'шах первым ходом')
  no(S, use(1, 'a2a3', 'e1g1'), 'рокировка вторым ходом')
  see(go(S, use(1, 'a2a3', 'e4d5')), { d5: 'P', a3: 'P' })
  assert.ok(P.inCheck(go(S, use(1, 'a2a3', 'h1h8')).pos, 'b'))
})
test('Двойной темп: первый ход без превращения', () => {
  const S = game('8/P7/8/8/4k3/8/7P/K7 w - - 0 1', 'pause')
  no(S, use(1, 'a7a8n', 'h2h3'))
  see(go(S, use(1, 'h2h3', 'a7a8n')), { a8: 'N' })
})
test('взятие на проходе возникает только от последнего шага очереди', () => {
  const S = go(game('4k3/8/8/8/3p4/8/2P1P3/4K3 w - - 0 1', 'pause'), use(1, 'c2c4', 'e2e4'))
  assert.ok(can(S, 'd4e3'))
  assert.ok(!can(S, 'd4c3'))
  no(S, 'd4c3')
  see(go(S, 'd4e3'), { e3: 'p', e4: null, c4: 'P' })
})
test('право взятия на проходе действует всю следующую очередь и не дольше', () => {
  const S = go(game('4k3/8/8/8/3p4/8/P3P3/4K3 w - - 0 1', 'pause', 'gravity'), 'e2e4')
  see(go(S, use(1, 'a2', 'd4e3')), { e3: 'p', e4: null })
  no(go(S, 'e8e7', 'a2a3'), 'd4e3', 'право истекло')
})
test('Длинная пауза: до трёх шагов одной фигурой', () => {
  const S = game('4k3/8/8/8/8/8/3PP3/R3K3 w - - 0 1', 'pause')
  const r = full(S, use(2, 'a1', 'a4', 'h4', 'h8'))
  see(r.S, { h8: 'R', a1: null })
  assert.equal(r.rec.check, true)
  see(go(S, use(2, 'a1', 'a4')), { a4: 'R' })
  no(S, use(2, 'a1', 'a4', 'a1'), 'возврат на стартовое поле')
  no(S, use(2, 'a1', 'a4', 'b4', 'a4'), 'поле уже посещено')
  no(S, use(2, 'a1', 'a8', 'a4'), 'шах завершает серию')
  no(S, use(2, 'a1', 'a4', 'b4', 'c4', 'd4'), 'четыре шага')
  no(S, use(2, 'd2', 'd4'), 'пешка')
})
test('Длинная пауза: взятие только заключительным шагом', () => {
  const S = game('7k/8/8/8/p7/8/3PP3/R3K3 w - - 0 1', 'pause')
  see(go(S, use(2, 'a1', 'a3', 'a4')), { a4: 'R' })
  no(S, use(2, 'a1', 'a4', 'b4'))
})

// ---------- Ремонт ----------
test('Возврат: пешка отходит после одинарного шага, ходит другая фигура', () => {
  const S = go(game(START, 'repair'), 'e2e3', 'a7a6')
  const T = go(S, use(0, 'e3', 'g1f3'))
  see(T, { e2: 'P', e3: null, f3: 'N' })
  no(S, use(0, 'e3', 'e2e3'), 'та же пешка')
  const later = go(T, 'b7b6')
  no(later, 'e2e4', 'ходившая пешка не прыгает через поле')
  assert.ok(can(later, 'e2e3'))
})
test('Возврат: запрещён после двойного шага и после взятия', () => {
  no(go(game(START, 'repair'), 'e2e4', 'a7a6'), use(0, 'e4', 'g1f3'), 'двойной шаг')
  const S = go(game('4k3/8/8/3p4/4P3/8/P7/4K3 w - - 0 1', 'repair'), 'e4d5', 'e8e7')
  no(S, use(0, 'd5', 'a2a3'), 'последний ход был взятием')
})
test('Восстановление: взятая пешка возвращается на исходную клетку', () => {
  const S = go(game(START, 'repair'), 'e2e4', 'd7d5', 'a2a3', 'd5e4')
  const id = Object.keys(S.pos.pc).find(k => S.pos.pc[k].fate === 'captured')
  const T = go(S, use(1, 'e2'))
  see(T, { e2: 'P', e4: 'p' })
  assert.equal(String(idAt(T, 'e2')), String(id))
  assert.equal(T.pos.pc[id].fate, null)
  assert.equal(T.pos.turn, 'b')
  no(go(T, 'a7a6'), 'e2e4', 'восстановленная пешка уже ходила')
  no(S, use(1, 'd2'), 'на d2 никто не потерян')
})
test('Восстановление: занятая клетка и отсутствие потерь', () => {
  no(game(START, 'repair'), use(1, 'e2'))
  assert.deepEqual(offers(game(START, 'repair'), 1), [])
  no(go(game(START, 'repair'), 'e2e4', 'd7d5', 'a2a3', 'd5e4', 'g1h3', 'a7a6', 'f1e2', 'b7b6'), use(1, 'e2'), 'клетка занята')
})
test('Восстановление: превращённая пешка исключена', () => {
  const S = go(game('r3k3/1P6/8/8/8/8/8/4K3 w - - 0 1', 'repair'), 'b7b8q', 'a8b8')
  assert.deepEqual(offers(S, 1), [])
  assert.equal(P.canRestore(S, 'w'), false)
})
test('Восстановление: после повторного взятия пешка снова доступна', () => {
  const S = game('4k3/8/8/1b6/8/8/8/7K w - - 0 1', 'repair', 'pause', { lost: [lost('w', 'p', 'e2')] })
  const T = go(S, use(1, 'e2'))
  no(go(T, 'e8e7'), use(1, 'e2'), 'пешка на доске, второй такой нет')
  see(go(T, 'b5e2', 'h1h2', 'e2a6', use(1, 'e2')), { e2: 'P' })
})
test('Сборка: пешка меняется на взятую лёгкую фигуру или ладью', () => {
  const S = game('4k3/8/8/8/8/8/P6P/4K3 w - - 0 1', 'repair', 'pause', { lost: [lost('w', 'n', 'b1'), lost('w', 'q', 'd1'), lost('w', 'b', 'c1')] })
  const T = go(S, use(2, 'a2', 'b1'), 'e8e7')
  see(T, { a2: null, b1: 'N' })
  assert.deepEqual(offers(T, 1), [], 'снятая пешка не восстанавливается')
  assert.equal(P.status(T, 'w')[2].spent, true)
  no(S, use(2, 'a2', 'd1'), 'ферзя вернуть нельзя')
  no(S, use(2, 'e1', 'b1'), 'снять можно только пешку')
})
test('Сборка: занятое поле запрещено, ладья не возвращает рокировку', () => {
  no(game('4k3/8/8/8/8/8/P7/1R2K3 w - - 0 1', 'repair', 'pause', { lost: [lost('w', 'n', 'b1')] }), use(2, 'a2', 'b1'))
  const S = go(game('4k3/8/8/8/8/8/P7/4K3 w - - 0 1', 'repair', 'pause', { lost: [lost('w', 'r', 'a1')] }), use(2, 'a2', 'a1'), 'e8e7')
  see(S, { a1: 'R' })
  assert.ok(!S.pos.rights.includes('Q'))
  no(S, 'e1c1')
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
test('Мина: только своя пешка, одна за раз, не под шахом', () => {
  const S = game(MINE, 'charge')
  no(S, use(0, 'f6', 'a2a3'), 'чужая фигура')
  no(S, use(0, 'e1', 'a2a3'), 'не пешка')
  no(go(S, use(0, 'e4', 'a2a3'), 'e8e7'), use(0, 'a3', 'e1e2'), 'вторая мина')
  no(game('4r2k/8/8/8/8/8/P7/4K3 w - - 0 1', 'charge'), use(0, 'a2', 'e1d1'), 'мина не снимает шах')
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
test('Мина срабатывает и при взятии «Разрывом»', () => {
  const S = go(game('4k3/8/8/3r4/3p4/3P4/P7/4K3 w - - 0 1', 'charge', 'shift'), use(0, 'd3', 'a2a3'), use(2, 'd5', 'd3'))
  see(S, { d3: null, d5: null, d4: 'p' })
})
test('Мина: пешка, превращавшаяся взятием, погибает пешкой', () => {
  const S = go(game('4k3/P7/8/8/8/8/p6P/4K3 w - - 0 1', 'charge', 'repair'),
    use(0, 'a7', 'a7a8b'), 'e8e7', 'a8e4', 'e7e8', 'e4b1', 'a2b1q')
  see(S, { b1: null, a2: null })
  assert.equal(P.lossOf(S.pos, 'b'), 1)
  see(go(S, 'h2h3', use(1, 'a2')), { a2: 'p' })
})
test('Подрыв: снимаются своя и соседняя вражеская пешка', () => {
  const S = game('4k3/8/8/3pP3/8/8/P7/4K3 w - - 0 1', 'charge')
  see(go(S, use(1, 'e5', 'd5')), { e5: null, d5: null, a2: 'P' })
  no(S, use(1, 'a2', 'd5'), 'не соседняя')
  no(game('4k3/8/8/3nP3/8/8/P7/4K3 w - - 0 1', 'charge'), use(1, 'e5', 'd5'), 'конь не пешка')
  no(game('4r2k/8/8/3pP3/8/8/P7/4K3 w - - 0 1', 'charge'), use(1, 'e5', 'd5'), 'открывает шах своему королю')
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
test('Откат не возвращает звезду', () => {
  const S = go(game(START, 'charge'), 'e2e4', 'e7e5', use(2, 'd2d4'), 'd7d5')
  assert.equal(P.status(S, 'w')[2].spent, true)
  no(S, use(2, 'g1f3'))
})
test('Откат не пересекает другую звёздную способность', () => {
  no(go(game(START, 'charge', 'gates'), 'e2e4', use(2, 'a8', 'b8')), use(2, 'd2d4'), 'звезда соперника')
  no(go(game(START, 'charge', 'charge'), 'e2e4', 'e7e5', use(2, 'd2d4')), use(2, 'd7d5'), 'чужой откат')
})
test('Откат не возмещает сопернику ожидание', () => {
  let S = rounds(timed('charge', 'gravity', LOST13), 1, 6)
  S = go(S, W[6], use(1, 'h2', B[6]))
  no(S, 'h2h3', 'пешка на якоре')
  S = go(S, use(2, 'h2h3'))
  see(S, { h3: 'P', g2: 'P', g7: 'p' })
  assert.deepEqual(ready(S, 'b'), [false, false, false])
  S = go(S, B[6], 'a3a4')
  assert.equal(ready(S, 'b')[0], true)
  assert.equal(ready(S, 'b')[1], false)
  assert.equal(P.status(S, 'b')[1].wait, 4)
})
test('Откат не возрождает погасшую мину', () => {
  const S = go(game('8/8/8/8/4Pk2/8/P7/K7 w - - 0 1', 'charge'), use(0, 'e4', 'a2a3'), 'f4f3', 'a3a4', 'f3e4', use(2, 'a1b1'))
  see(S, { f3: 'k', e4: 'P', a3: 'P', b1: 'K' })
  assert.equal(fx(S, 'mine').length, 0)
})

// ---------- Сдвиг ----------
test('Пропуск: прыжок через одну фигуру на поле сразу за ней', () => {
  const S = game('4k3/8/8/8/8/8/P7/R3K3 w - - 0 1', 'shift')
  see(go(S, use(0, 'a1', 'a3')), { a3: 'R', a2: 'P', a1: null })
  no(S, use(0, 'a1', 'a4'), 'дальше первого поля')
  no(S, use(0, 'a1', 'b1'), 'без препятствия')
  no(S, use(0, 'a1', 'f1'), 'через короля')
  see(go(game('4k3/8/8/p7/8/8/8/R3K3 w - - 0 1', 'shift'), use(0, 'a1', 'a6')), { a6: 'R', a5: 'p' })
})
test('Пропуск: не берёт и не перепрыгивает двоих', () => {
  no(game('4k3/8/8/8/8/n7/P7/R3K3 w - - 0 1', 'shift'), use(0, 'a1', 'a3'), 'взятия нет')
  no(game('4k3/8/8/8/8/P7/P7/R3K3 w - - 0 1', 'shift'), use(0, 'a1', 'a4'), 'две фигуры')
})
test('спецперемещение ладьи снимает рокировку только с её стороны', () => {
  const S = go(game('4k3/8/8/8/8/8/P7/R3K2R w KQ - 0 1', 'shift'), use(0, 'a1', 'a3'), 'e8e7')
  assert.equal(S.pos.rights, 'K')
  assert.ok(can(S, 'e1g1'))
  const T = go(S, 'a3b3', 'e7e8', 'b3b1', 'e8e7', 'b1a1', 'e7e8')
  assert.ok(!can(T, 'e1c1'))
  assert.ok(can(T, 'e1g1'))
})
test('Стяжка: ровно одна пустая клетка между своими', () => {
  const S = game('4k3/8/8/8/8/8/7P/R1N1K3 w - - 0 1', 'shift')
  see(go(S, use(1, 'c1', 'b1', 'h2h3')), { b1: 'N', c1: null, h3: 'P' })
  no(S, use(1, 'c1', 'd1', 'h2h3'), 'король не участвует')
  no(game('4k3/8/8/8/8/8/7P/R2N2K1 w - - 0 1', 'shift'), use(1, 'd1', 'c1', 'h2h3'), 'две пустые клетки')
  no(game('4k3/8/8/8/8/8/7P/n1N3K1 w - - 0 1', 'shift'), use(1, 'c1', 'b1', 'h2h3'), 'к чужой фигуре')
})
test('Разрыв: взятие сразу за препятствием', () => {
  const S = game('4k3/8/8/8/8/n7/P7/R3K3 w - - 0 1', 'shift')
  const r = full(S, use(2, 'a1', 'a3'))
  see(r.S, { a3: 'R', a2: 'P', a1: null })
  assert.equal(r.rec.captured, true)
  no(game('4k3/8/8/8/8/8/P7/R3K3 w - - 0 1', 'shift'), use(2, 'a1', 'a3'), 'брать некого')
  no(game('4k3/8/8/8/8/N7/P7/R3K3 w - - 0 1', 'shift'), use(2, 'a1', 'a3'), 'своя фигура')
  no(game('8/8/8/8/8/k7/P7/R3K3 w - - 0 1', 'shift'), use(2, 'a1', 'a3'), 'короля брать нельзя')
})

// ---------- Предвидение ----------
test('Прогноз: сходившая фигура пропускает один ход и освобождается', () => {
  const S = go(game(START, 'foresight'), use(0, 'g8', 'e2e4'), 'g8f6', 'd2d4')
  assert.ok(!strs(S.pos, 'b').some(m => m.startsWith('f6')))
  no(S, 'f6e4')
  see(go(S, 'a7a6', 'a2a3', 'f6e4'), { e4: 'n' })
})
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
test('Вырезанный миг: жертва встаёт рядом, ходит другая фигура', () => {
  const S = go(game(START, 'foresight'), 'e2e4', 'd7d5', 'a2a3', 'd5e4')
  see(go(S, use(1, 'e3', 'b1c3')), { e3: 'P', e4: 'p', c3: 'N' })
  see(go(S, use(1, 'd4', 'b1c3')), { d4: 'P' })
  no(S, use(1, 'd4', 'd4d5'), 'спасённая фигура не ходит')
  no(S, use(1, 'e2', 'b1c3'), 'не соседнее поле')
  no(S, use(1, 'e4', 'b1c3'), 'занятое поле')
  no(S, use(1, 'e3'), 'обычный ход обязателен')
  no(go(S, 'a3a4', 'a7a6'), use(1, 'e3', 'b1c3'), 'последнее действие не взятие')
})
test('Вырезанный миг: взятая ладья и взятие на проходе исключены', () => {
  const R = go(game('3k4/8/8/3p4/4R3/8/P7/4K3 b - - 0 1', 'foresight'), 'd5e4')
  no(R, use(1, 'e3', 'a2a3'), 'ладья')
  const E = go(game('4k3/8/8/8/3p4/8/P3P3/4K3 w - - 0 1', 'foresight'), 'e2e4', 'd4e3')
  no(E, use(1, 'e4', 'a2a3'), 'взятие на проходе')
  no(E, use(1, 'd3', 'a2a3'), 'взятие на проходе')
})
test('Вырезанный миг: не после очереди с активацией и не под шахом', () => {
  const S = go(game(START, 'foresight', 'gravity'), 'e2e4', 'd7d5', 'a2a3', use(1, 'b1', 'd5e4'))
  no(S, use(1, 'e3', 'g1f3'))
  const K = go(game('4k3/8/8/8/7b/8/P4N2/4K3 b - - 0 1', 'foresight'), 'h4f2')
  assert.ok(P.inCheck(K.pos, 'w'))
  no(K, use(1, 'g3', 'e1f2'))
  no(K, use(1, 'g2', 'a2a3'))
})
test('Вырезанный миг: шах от спасённой фигуры завершает очередь', () => {
  const S = go(game('8/1b4k1/8/8/4N3/8/7P/4K3 b - - 0 1', 'foresight'), 'b7e4')
  const T = go(S, use(1, 'f5'))
  see(T, { f5: 'N', e4: 'b' })
  assert.equal(T.pos.turn, 'b')
  assert.ok(P.inCheck(T.pos, 'b'))
  no(S, use(1, 'f5', 'h2h3'), 'после шаха хода нет')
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
  assert.equal(P.status(S, 'w')[2].spent, true)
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
  assert.equal(P.status(S, 'w')[2].spent, false)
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
test('Туннель: тот же цвет поля, не дальше трёх клеток', () => {
  const S = game(START, 'gates')
  const T = go(S, use(0, 'b1', 'e4'))
  see(T, { e4: 'N', b1: null })
  assert.equal(T.pos.turn, 'b')
  no(S, use(0, 'b1', 'c3'), 'другой цвет')
  no(S, use(0, 'b1', 'f5'), 'четыре клетки')
  no(S, use(0, 'b1', 'd1'), 'занятое поле')
  no(S, use(0, 'a1', 'c3'), 'ладья')
})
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
test('Ворота: недопустимые клетки, занятый выход и ферзь', () => {
  const S = game(START, 'gates')
  no(S, use(1, 'c3', 'c3', 'e2e4'), 'одна клетка')
  no(S, use(1, 'c3', 'e2', 'g1f3'), 'занятая клетка')
  no(game('4k3/8/8/8/8/8/P7/R3K3 w - - 0 1', 'gates'), use(1, 'c3', 'c1', 'a2a3'), 'крайняя горизонталь')
  no(go(S, use(1, 'c3', 'e5', 'e2e4'), 'e7e5'), 'b1c3@', 'выход занят')
  const Q = go(game('4k3/8/8/8/8/8/P7/3QK3 w - - 0 1', 'gates'), use(1, 'd3', 'g3', 'a2a3'), 'e8f8')
  no(Q, 'd1d3@', 'ферзь не проходит')
  go(Q, 'd1d3')
})
test('Ворота: взятие на входе не проходит насквозь', () => {
  const S = go(game('4k3/8/8/8/2p5/8/P7/1N2K3 w - - 0 1', 'gates'), use(1, 'c3', 'g5', 'a2a3'), 'c4c3')
  no(S, 'b1c3@')
  see(go(S, 'b1c3'), { c3: 'N', g5: null })
})
test('Обмен: две свои фигуры меняются местами, право рокировки уходит', () => {
  const S = game(START, 'gates')
  const T = go(S, use(2, 'a1', 'b1'))
  see(T, { a1: 'N', b1: 'R' })
  assert.equal(T.pos.rights, 'Kkq')
  no(S, use(2, 'a1', 'a2'), 'пешка')
  no(S, use(2, 'a1', 'e1'), 'король')
  no(S, use(2, 'a1', 'a8'), 'чужая фигура')
  no(S, use(2, 'a1', 'a1'), 'одна фигура')
})

// ---------- Тяжесть ----------
test('Груз: один ход не дальше двух клеток', () => {
  const S = go(game('r3k3/8/8/8/8/8/P7/4K3 w - - 0 1', 'gravity'), use(0, 'a8', 'e1e2'))
  assert.deepEqual(strs(S.pos, 'b').filter(m => m.startsWith('a8')), ['a8a6', 'a8a7', 'a8b8', 'a8c8'])
  no(S, 'a8a2')
  see(go(S, 'a8a6', 'a2a3', 'a6f6'), { f6: 'r' })
})
test('Груз: цель только слон, ладья или ферзь соперника', () => {
  const S = game(START, 'gravity')
  for (const n of ['g8', 'e7', 'e8', 'a1']) no(S, use(0, n, 'e2e4'))
  go(S, use(0, 'd8', 'e2e4'))
})
test('Груз не мешает спецперемещению', () => {
  const S = go(game('r3k3/8/8/p7/8/8/7P/4K3 w - - 0 1', 'gravity', 'shift'), use(0, 'a8', 'h2h3'))
  see(go(S, use(0, 'a8', 'a4')), { a4: 'r', a5: 'p' })
})
test('Груз запрещает рокировку с этой ладьёй в ферзевую сторону', () => {
  const S = go(game('r3k2r/8/8/8/8/8/P7/4K3 w kq - 0 1', 'gravity'), use(0, 'a8', 'a2a3'))
  no(S, 'e8c8')
  go(S, 'e8g8')
  go(S, 'h8h7', 'a3a4', 'e8c8')
})
test('Якорь: фигура стоит один ход, включая спецперемещения', () => {
  const S = go(game(START, 'gravity', 'gates'), use(1, 'g8', 'e2e4'))
  no(S, 'g8f6')
  no(S, use(0, 'g8', 'e6'), 'спецперемещение')
  see(go(S, use(0, 'b8', 'd6')), { d6: 'n' })
  see(go(S, 'a7a6', 'a2a3', 'g8f6'), { f6: 'n' })
  no(game(START, 'gravity'), use(1, 'a8', 'e2e4'), 'ладья не цель')
  no(game(START, 'gravity'), use(1, 'b1', 'e2e4'), 'своя фигура')
})
test('обездвиженная фигура продолжает контролировать поля', () => {
  const S = game('4k3/8/8/8/5n2/8/P7/4K3 w - - 0 1', 'gravity')
  no(S, use(1, 'f4', 'e1e2'))
  go(S, use(1, 'f4', 'e1f2'))
})
test('Поле тяжести: два хода без взятий из квадрата', () => {
  const S = go(game('4k3/8/8/3r4/8/8/P2P4/4K3 w - - 0 1', 'gravity'), use(2, 'd5', 'a2a3'))
  no(S, 'd5d2')
  see(go(S, 'd5d3'), { d3: 'r' })
  const T = go(S, 'e8e7', 'a3a4')
  no(T, 'd5d2', 'второй ход')
  const U = go(T, 'e7e8', 'a4a5')
  assert.equal(fx(U, 'field').length, 0)
  see(go(U, 'd5d2'), { d2: 'r' })
})
test('Поле тяжести: король берёт, квадрат не выходит за доску', () => {
  const S = game('8/8/8/4k3/4P3/8/P7/K7 w - - 0 1', 'gravity')
  see(go(S, use(2, 'd5', 'a2a3'), 'e5e4'), { e4: 'k' })
  no(S, use(2, 'h5', 'a2a3'))
  no(S, use(2, 'd8', 'a2a3'))
})
test('Поле тяжести запрещает и взятие «Разрывом»', () => {
  const S = game('4k3/8/8/3r4/3p4/3P4/P7/4K3 w - - 0 1', 'gravity', 'shift')
  no(go(S, use(2, 'd5', 'a2a3')), use(2, 'd5', 'd3'))
  see(go(S, 'a2a3', use(2, 'd5', 'd3')), { d3: 'r' })
})

// ---------- Параллель ----------
test('Отголосок: поле из начала одного из двух прошлых ходов', () => {
  const S = go(game(START, 'parallel'), 'g1f3', 'a7a6', 'f3e5', 'b7b6')
  see(go(S, use(0, 'e5', 'g1')), { g1: 'N', e5: null })
  see(go(S, use(0, 'e5', 'f3')), { f3: 'N', e5: null })
  no(S, use(0, 'e5', 'd4'), 'фигура там не была')
  const T = go(S, 'a2a3', 'c7c6')
  no(T, use(0, 'e5', 'g1'), 'слишком давно')
  see(go(T, use(0, 'e5', 'f3')), { f3: 'N' })
  no(go(S, 'f2f3', 'c7c6'), use(0, 'e5', 'f3'), 'поле занято')
  no(game(START, 'parallel'), use(0, 'g1', 'f3'), 'прошлого ещё нет')
})
const DOUBLE = '4k3/8/8/8/8/8/P2P4/4K3 w - - 0 1'
test('Двойник: два хода конём, затем снова пешка', () => {
  const S = go(game(DOUBLE, 'parallel', 'pause', { lost: [lost('w', 'n', 'b1')] }), use(1, 'd2', 'n'), 'e8e7')
  assert.deepEqual(strs(S.pos, 'w').filter(m => m.startsWith('d2')), ['d2b3', 'd2c4', 'd2e4', 'd2f3'])
  see(S, { d2: 'P' })
  assert.equal(P.chars(S.pos, { effective: true })[sq('d2')], 'N')
  assert.equal(S.pos.pc[idAt(S, 'd2')].t, 'p')
  no(S, 'd2b1', 'крайняя горизонталь')
  no(S, 'd2d3', 'пешечный ход')
  const T = go(S, 'd2c4', 'e7e8', 'c4e5', 'e8e7')
  assert.equal(fx(T, 'double').length, 0)
  no(T, 'e5g4', 'срок вышел')
  see(go(T, 'e5e6'), { e6: 'P' })
})
test('Двойник: нужна своя взятая фигура именно этого вида', () => {
  const S = game(DOUBLE, 'parallel', 'pause', { lost: [lost('w', 'n', 'b1'), lost('b', 'b', 'c8')] })
  no(S, use(1, 'd2', 'b'))
  no(S, use(1, 'e1', 'n'))
  no(game(DOUBLE, 'parallel'), use(1, 'd2', 'n'))
})
test('Двойник атакует как слон', () => {
  const S = go(game('7k/8/8/8/8/8/P2P4/4K3 w - - 0 1', 'parallel', 'pause', { lost: [lost('w', 'b', 'c1')] }), use(1, 'd2', 'b'), 'h8h7')
  const T = go(S, 'd2c3')
  no(T, 'h7g7', 'поле под боем двойника')
  no(T, 'h7h8', 'поле под боем двойника')
  go(T, 'h7g8')
})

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
  no(S, { t: id }, 'линия ещё открыта')
  S = goSaved(S, both('a2a3', 'a2a4'), both('d4d3', 'e5e4'))
  assert.equal(S.side, null)
  assert.deepEqual(P.giftOptions(S), [{ id, sq: sq('b5') }])
  const T = goSaved(S, { t: id })
  see(T, { b5: 'N', a3: 'P', a4: null, d3: 'p', e4: null })
  assert.equal(idAt(T, 'b5'), id)
  assert.equal(T.pos.pc[id].fate, null)
  assert.equal(T.pos.turn, 'b')
  assert.equal(T.gift, null)
  assert.deepEqual(T.led.played, { w: 4, b: 3 }, 'за пару ходов идёт одна очередь')
  goSaved(T, 'd3d2', 'e1d2')
  const U = goSaved(S, 'a3a4', 'e8e7')
  assert.deepEqual(P.giftOptions(U), [], 'перенос живёт одну очередь')
  no(U, { t: id })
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
  const S = go(game(DOUBLE, 'parallel', 'pause', { lost: [lost('w', 'n', 'b1')] }), use(1, 'd2', 'n'), 'e8e7', 'a2a3', 'e7e8')
  no(S, use(2, 'd2c4'), 'двойник на B снова пешка')
  assert.equal(P.chars(go(S, use(2, 'd2d3')).side.pos)[sq('d3')], 'P')
})
test('Боковая линия: живой на A конь не переносится (нет двух одинаковых ID)', () => {
  const S0 = game(SIDE, 'parallel'), id = idAt(S0, 'c3')
  const S = go(S0, 'c3e4', 'e6e5', use(2, 'c3b5'), both('e8e7', 'e6e5'), both('a2a3', 'a2a3'), both('e7e8', 'e5e4'))
  assert.deepEqual(P.giftOptions(S), [])
  no(S, { t: id })
  go(S, 'a3a4')
})
test('Боковая линия: занятое на A поле', () => {
  const { S, id } = openSide('4k3/8/1p2p3/8/8/2N5/P7/4K3 w - - 0 1')
  const T = go(S, both('b6b5', 'e6e5'), both('a2a3', 'a2a3'), both('d5d4', 'e5e4'))
  assert.deepEqual(P.giftOptions(T), [])
  no(T, { t: id })
})
test('Боковая линия: конь, взятый на B, не спасается', () => {
  const { S, id } = openSide('4k3/p7/4p3/8/8/2N5/P7/4K3 w - - 0 1')
  const T = go(S, both('d5d4', 'a7a6'), both('a2a3', 'a2a3'), both('d4d3', 'a6b5'))
  assert.deepEqual(P.giftOptions(T), [])
  no(T, { t: id })
})
test('Боковая линия: перенос не даёт шах', () => {
  const { S, id } = openSide(SIDE)
  const T = go(S, both('e8e7', 'e6e5'), both('a2a3', 'a2a3'), both('e7d6', 'e5e4'))
  assert.deepEqual(P.giftOptions(T), [])
  no(T, { t: id })
})
test('Боковая линия: владелец под шахом на B после последнего ответа — переноса нет', () => {
  const { S, id } = openSide('4k2r/8/4p3/8/8/2N5/P7/4K3 w - - 0 1')
  const T = go(S, both('d5d4', 'e6e5'), both('a2a3', 'a2a3'), both('d4d3', 'h8h1'))
  assert.equal(T.side, null)
  assert.equal(T.result, null)
  assert.deepEqual(P.giftOptions(T), [])
  no(T, { t: id })
  go(T, 'a3a4')
})
const BACK = '1r4k1/8/4p3/8/8/2N5/5PPP/6K1 w - - 0 1'
test('Боковая линия: мат на A завершает партию сразу', () => {
  const r = full(openSide(BACK).S, 'b8b1')
  assert.equal(r.S.result.winner, 'b')
  assert.equal(r.S.result.kind, 'checkmate')
  no(r.S, both('h2h3', 'h2h3'), 'партия окончена')
})
test('Боковая линия: мат на B закрывает её без награды', () => {
  const { S, id } = openSide(BACK, 'pause', 'c3e4')
  const T = go(S, both('g8f7', 'b8b1'))
  assert.equal(T.side, null)
  assert.equal(T.result, null)
  assert.equal(T.pos.turn, 'w')
  assert.deepEqual(P.giftOptions(T), [])
  no(T, { t: id })
  go(T, 'h2h3')
})
test('Боковая линия: пат на B закрывает её без награды', () => {
  const { S } = openSide('7k/8/4p3/4P3/8/2N5/8/K5Q1 w - - 0 1', 'pause', 'g1g6')
  assert.equal(S.side, null)
  assert.equal(S.result, null)
  assert.equal(P.status(S, 'w')[2].spent, true)
  assert.deepEqual(P.giftOptions(go(S, 'h8h7')), [])
})
test('Боковая линия: умения на A не действуют на B, шах на каждой доске снимается отдельно', () => {
  const { S } = openSide('4k2r/8/4p3/8/8/2N5/P7/4K3 w - - 0 1', 'gravity')
  const T = go(S, { ...use(1, 'a2', 'd5d4'), b: 'h8h1' })
  no(T, both('a2a3', 'e1e2'), 'пешка A на якоре')
  no(T, both('e1e2', 'a2a3'), 'на B остался шах')
  go(T, both('e1f2', 'e1e2'))
})
test('Боковая линия: изменение истории и развилка закрыты, пока она открыта', () => {
  no(openSide(SIDE, 'charge').S, { ...use(2, 'e6e5'), b: 'e6e5' }, 'откат')
  no(openSide(SIDE, 'foresight').S, { ...use(2, 'd5d4', 'e8e7'), b: 'e6e5' }, 'развилка')
  no(openSide(SIDE, 'parallel').S, { ...use(2, 'e6e5'), b: 'e6e5' }, 'вторая линия')
})
test('Боковая линия: потери на B не открывают звезду', () => {
  const { S } = openSide('4k3/p7/4p3/8/8/2N5/P7/4K3 w - - 0 1')
  const T = go(S, both('d5d4', 'a7a6'), both('a2a3', 'a2a3'), both('d4d3', 'a6b5'))
  assert.equal(P.lossOf(T.pos, 'w'), 3, 'только конь, взятый на A')
})

// ---------- Окончание партии ----------
const MATE = '4r1k1/8/8/8/6N1/8/P4PPP/6K1 w - - 0 1'
test('мат, от которого спасает умение, не мат', () => {
  assert.equal(C.legalMoves(C.fromFen('6k1/8/8/8/6N1/P7/5PPP/4r1K1 w - - 0 1')).length, 0, 'в обычных шахматах это мат')
  const S = go(game(MATE, 'gates'), 'a2a3', 'e8e1')
  assert.equal(S.result, null)
  see(go(S, use(0, 'g4', 'f1')), { f1: 'N' })
  const M = go(game(MATE, 'gravity'), 'a2a3', 'e8e1')
  assert.equal(M.result?.kind, 'checkmate')
  assert.equal(M.result.winner, 'b')
  no(M, 'a3a4')
})
test('закрытое по сроку умение от мата не спасает, откат тоже', () => {
  assert.equal(go(game(MATE, 'gates', 'pause', { unlock: false }), 'a2a3', 'e8e1').result?.kind, 'checkmate')
  const S = go(game(MATE, 'charge'), 'a2a3', 'e8e1')
  assert.equal(S.result?.kind, 'checkmate')
  no(S, use(2, 'h2h3'))
})
test('пат учитывает умения', () => {
  const fen = '7k/8/8/8/8/8/8/K5Q1 w - - 0 1', opt = { lost: [lost('b', 'p', 'a7')] }
  const S = go(game(fen, 'pause', 'pause', opt), 'g1g6')
  assert.equal(S.result?.kind, 'stalemate')
  assert.equal(S.result.winner, null)
  const T = go(game(fen, 'pause', 'repair', opt), 'g1g6')
  assert.equal(T.result, null)
  see(go(T, use(1, 'a7')), { a7: 'p' })
})
test('два голых короля: ничья, если вернуть некого', () => {
  const S = go(game('4k3/8/8/8/8/8/4p3/4K3 w - - 0 1', 'pause', 'pause'), 'e1e2')
  assert.equal(S.result?.kind, 'material')
  assert.equal(S.result.winner, null)
  const N = go(game('4k3/8/8/8/8/8/4n3/4K3 w - - 0 1', 'pause', 'repair'), 'e1e2')
  assert.equal(N.result?.kind, 'material', 'для «Сборки» нет пешки')
})
test('два голых короля: нет ничьей, пока возможен возврат пешки', () => {
  const S = go(game('4k3/8/8/8/8/8/4n3/4K3 w - - 0 1', 'pause', 'repair', { lost: [lost('b', 'p', 'a7')] }), 'e1e2')
  assert.equal(S.result, null)
  assert.equal(P.canRestore(S, 'b'), true)
  assert.equal(P.canRestore(S, 'w'), false)
  see(go(S, 'e8e7', 'e2e3', use(1, 'a7')), { a7: 'p' })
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
  assert.equal(go(S, use(1, 'e2')).result, null)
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
        if (gifts.length && rnd(2)) act = { t: gifts[0].id }
        else if (rnd(3) === 0) {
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

import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, chars, legal } from '../../src/core/powers.js'
import { parseSq, name } from '../../src/core/chess.js'

const s = parseSq
const game = (fen, more) => newGame({ sets: { w: 'web', b: 'web' }, unlock: true, fen, ...more })
const play = (S, act) => {
  const out = apply(S, typeof act === 'string' ? { m: act } : act)
  assert.ok(out?.S, `не принято: ${JSON.stringify(act)}`)
  assert.deepEqual(apply(S, out.rec.act).S.pos, out.S.pos)
  return out.S
}
const at = (S, n) => chars(S.pos)[s(n)]
const sq = (S, i, k = []) => (next(S, i, k)?.sq ?? []).map(name).sort()
const moves = (S, from) => legal(S.pos, S.pos.turn).filter(m => m.from === s(from)).map(m => m.str)
const fx = (S, kind) => S.pos.fx.filter(f => f.kind === kind)

test('Нить: первый вошедший враг запутан до конца следующего хода соперника, нить исчезает', () => {
  let S = game('7k/p7/2n5/8/8/8/7P/K7 w - - 0 1')
  S = play(S, { p: 0, k: [s('e5'), 'a1b1'] })
  assert.equal(fx(S, 'web.thread').length, 1)
  S = play(S, 'c6e5')
  assert.equal(fx(S, 'web.thread').length, 0)
  assert.equal(fx(S, 'web.tangle').length, 1)
  S = play(S, 'b1a1')
  // Следующий ход соперника: конь стоит.
  assert.deepEqual(moves(S, 'e5'), [])
  S = play(S, 'h8g8')
  assert.equal(fx(S, 'web.tangle').length, 0)
  S = play(S, 'a1b1')
  assert.ok(moves(S, 'e5').length > 0)
})

test('Нить: исчезает через два хода соперника, если никто не вошёл', () => {
  let S = game('7k/p7/8/8/8/8/7P/K7 w - - 0 1')
  S = play(S, { p: 0, k: [s('e5'), 'a1b1'] })
  S = play(play(play(S, 'h8g8'), 'b1a1'), 'g8h8')
  assert.equal(fx(S, 'web.thread').length, 0)
})

test('Кукловод: шаг врага на свободное поле или взятие своей же фигуры, затем обычный ход', () => {
  const S = game('4k3/8/2p5/4n3/8/3B4/8/K7 w - - 0 1')
  const to = sq(S, 1, [s('e5')])
  // Конь e5: взять свою пешку c6 можно, белого слона d3 — нельзя.
  assert.ok(to.includes('c6') && !to.includes('d3') && to.includes('g4'))
  const T = play(S, { p: 1, k: [s('e5'), s('c6'), 'd3h7'] })
  assert.equal(at(T, 'c6'), 'n')
  assert.equal(at(T, 'h7'), 'B')
  assert.ok(Object.values(T.pos.pc).some(p => p.c === 'b' && p.t === 'p' && p.fate === 'captured'))
})

test('Кукловод: нельзя превратить пешку, открыть шах её королю или дать шах подготовкой', () => {
  // Пешка b2 у чёрных идёт на b1 — превращение запрещено. Конь e7 связан ладьёй e1 с королём e8.
  const S = game('4k3/4n3/8/8/8/8/1p6/K3R3 w - - 0 1')
  assert.deepEqual(sq(S, 1, [s('b2')]), [])
  assert.deepEqual(sq(S, 1, [s('e7')]), [])
})

test('Кукловод управляет врагом, запутанным своей «Нитью»', () => {
  let S = game('7k/p7/2n5/8/8/8/7P/K7 w - - 0 1')
  S = play(S, { p: 0, k: [s('e5'), 'a1b1'] })
  S = play(S, 'c6e5')
  assert.ok(sq(S, 1).includes('e5'))
  const T = play(S, { p: 1, k: [s('e5'), s('g6'), 'b1a1'] })
  assert.equal(at(T, 'g6'), 'n')
})

test('Изумрудный всплеск: сеть 3×3, гибель внутри и запутанных где угодно; срабатывает многократно', () => {
  let S = game('r3k3/p7/2n5/8/4b3/8/7P/K7 w - - 0 1')
  S = play(S, { p: 0, k: [s('a5'), 'a1a2'] })
  S = play(S, 'c6a5')
  assert.equal(fx(S, 'web.tangle').length, 1)
  // Сеть c3–e5: слон e4 гибнет внутри, конь a5 гибнет как запутанный.
  S = play(S, { p: 2, k: [s('c3')] })
  assert.equal(at(S, 'e4'), null)
  assert.equal(at(S, 'a5'), null)
  assert.equal(fx(S, 'web.net').length, 1)
  // Ладья пролетает сеть насквозь — жива; закончив ход в сети — гибнет.
  S = play(play(S, 'a8c8'), 'a2a1')
  const T = play(S, 'c8c2')
  assert.equal(at(T, 'c2'), 'r')
  const U = play(S, 'c8c4')
  assert.equal(at(U, 'c4'), null)
  assert.ok(Object.values(U.pos.pc).some(p => p.t === 'r' && p.fate === 'captured' && p.lost.cause === 'power'))
  // Сеть жива до конца третьего хода соперника и срабатывает снова.
  assert.equal(fx(U, 'web.net').length, 1)
  const V = play(play(U, 'a1a2'), 'e8d8')
  assert.equal(fx(V, 'web.net').length, 0)
})

test('Изумрудный всплеск: шаг врага в сеть, после которого гибель открыла бы его короля, запрещён', () => {
  // Сеть d4–f6. Ладья b2 шахует? Нет: слон чёрных e6 закрывает короля h3 от ферзя... простая связка по вертикали.
  let S = game('4k3/8/8/8/4r3/8/8/K3R3 w - - 0 1')
  S = play(S, { p: 2, k: [s('d1')] })
  // Ладья e4 стояла вне сети (сеть d1–f3); ход e4e3 в сеть открыл бы вертикаль e1–e8.
  assert.ok(!legal(S.pos, 'b').some(m => m.str === 'e4e3' || m.str === 'e4e2'))
  assert.ok(legal(S.pos, 'b').some(m => m.str === 'e4e5'))
})

test('Пример каталога: сеть c3–e5, затем «Кукловод» заводит ладью d7 на d5, она гибнет', () => {
  let S = game('4k3/3r4/8/8/3b4/8/8/K7 w - - 0 1')
  S = play(S, { p: 2, k: [s('c3')] })
  assert.equal(at(S, 'd4'), null)
  S = play(S, 'e8f8')
  const T = play(S, { p: 1, k: [s('d7'), s('d5'), 'a1b1'] })
  assert.equal(at(T, 'd5'), null)
  assert.equal(at(T, 'd7'), null)
  assert.equal(at(T, 'b1'), 'K')
})

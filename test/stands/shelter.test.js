import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, next, chars } from '../../src/core/powers.js'
import { parseSq as s, name } from '../../src/core/chess.js'

const game = (fen, more = {}) => newGame({ sets: { w: 'shelter', b: 'shelter' }, unlock: true, ...(fen && { fen }), ...more })
const run = (S, act) => {
  const out = apply(S, act)
  assert.ok(out?.S, 'не принято: ' + JSON.stringify(act))
  assert.deepEqual(apply(S, out.rec.act).S, out.S)
  return out.S
}
const go = (S, ...ms) => ms.reduce((S, m) => run(S, { m }), S)
const at = (S, n) => chars(S.pos)[s(n)]
const sq = (S, i, k = []) => (next(S, i, k)?.sq ?? []).map(name).sort()
const white = (S, t) => Object.values(S.pos.pc).find(p => p.c === 'w' && p.t === t)

test('Заслон: погибшая в прошлую очередь фигура встаёт на место своей пешки', () => {
  let S = game('4k3/8/3p4/4N3/8/8/P6P/4K3 w - - 0 1')
  assert.equal(next(S, 0, []), null)
  S = go(S, 'h2h3', 'd6e5')
  assert.deepEqual(sq(S, 0), ['a2', 'h3'])
  S = run(S, { p: 0, k: [s('a2'), 'a2c3'] })
  assert.equal(at(S, 'c3'), 'N')
  assert.equal(at(S, 'a2'), null)
  const pawns = Object.values(S.pos.pc).filter(p => p.c === 'w' && p.t === 'p')
  assert.equal(pawns.find(p => p.fate).lost.cause, 'sacrifice')
  // Через очередь заслон уже недоступен.
  let T = go(game('4k3/8/3p4/4N3/8/8/P6P/4K3 w - - 0 1'), 'h2h3', 'd6e5', 'h3h4', 'e8d7')
  assert.equal(next(T, 0, []), null)
})

test('Страховка: при гибели фигура возвращается на первое доступное поле', () => {
  const S0 = game('4k3/8/3p4/4N3/8/8/8/4K3 w - - 0 1')
  // Стартовое поле коня e5 займёт взявшая пешка, поэтому он встанет на запасное f4.
  let S = run(S0, { p: 1, k: [s('e5'), s('f4'), 'h', 'e1d1'] })
  assert.equal(S.pos.fx.length, 1)
  S = run(S, { m: 'd6e5' })
  assert.equal(at(S, 'f4'), 'N')
  assert.equal(at(S, 'e5'), 'p')
  assert.equal(white(S, 'n').fate, null)
  assert.equal(S.pos.fx.length, 0)
  // Приоритет: конь погибает на d6, стартовое e4 свободно.
  const P0 = game('4k3/2p5/8/8/4N3/8/8/4K3 w - - 0 1')
  let H = run(P0, { p: 1, k: [s('e4'), s('e3'), 'h', 'e4d6'] })
  H = run(H, { m: 'c7d6' })
  assert.equal(at(H, 'e4'), 'N')
  let R = run(P0, { p: 1, k: [s('e4'), s('e3'), 'r', 'e4d6'] })
  R = run(R, { m: 'c7d6' })
  assert.equal(at(R, 'e3'), 'N')
  assert.equal(at(R, 'e4'), null)
})

test('Страховка: оба поля заняты — не спасает; срок — два хода соперника', () => {
  const S0 = game('4k3/8/3pp3/4N3/8/8/8/4K3 w - - 0 1')
  let S = run(S0, { p: 1, k: [s('e5'), s('e6'), 'h', 'e1d1'] })
  S = run(S, { m: 'd6e5' })
  assert.equal(white(S, 'n').fate, 'captured')
  assert.equal(S.pos.fx.length, 0)
  let T = run(game('4k3/8/3p4/8/4N3/8/8/4K3 w - - 0 1'), { p: 1, k: [s('e4'), s('e3'), 'h', 'e1d1'] })
  T = go(T, 'e8e7', 'd1e1')
  assert.equal(T.pos.fx.length, 1)
  T = go(T, 'e7e8')
  assert.equal(T.pos.fx.length, 0)
})

test('Перенаправление: враг того же типа гибнет, своя потеря встаёт на его поле', () => {
  const S0 = game('4k3/8/2n5/8/8/5r2/8/4K3 w - - 0 1', { lost: [{ c: 'w', t: 'n', home: 'b1' }, { c: 'w', t: 'q', home: 'd1' }] })
  assert.deepEqual(sq(S0, 2), ['c6', 'f3'])
  // На коня годятся конь и (как несовпадение) ферзь.
  assert.deepEqual(next(S0, 2, [s('c6')]).opt.map(o => o.v).sort(), ['n', 'q'])
  const S = run(S0, { p: 2, k: [s('c6'), 'n', s('f3')] })
  assert.equal(at(S, 'c6'), 'N')
  assert.equal(at(S, 'f3'), 'Q')
  // Второе несовпадение запрещено: ферзь на коня, тогда на ладью конь уже не годится.
  assert.deepEqual(sq(S0, 2, [s('c6'), 'q']), [])
  assert.ok(next(S0, 2, [s('c6'), 'q']).done)
})

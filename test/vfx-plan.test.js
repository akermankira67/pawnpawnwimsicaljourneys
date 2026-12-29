// План сцен: каждое умение даёт свою сцену, а чужая мина ничего не выдаёт.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as P from '../src/core/powers.js'
import { parseSq as q } from '../src/core/chess.js'
import { SETS } from '../src/core/sets.js'
import { plan } from '../src/ui/vfx-plan.js'
import { SCENES } from '../src/ui/vfx-scenes.js'
import { CASES, build } from '../src/ui/vfx-lab.js'

const of = (key, viewer) => { const d = build(CASES.find(x => x.key === key)); return plan({ ...d, viewer: viewer ?? d.viewer }) }
const ids = list => list.map(x => x.id)
const keys = Array.isArray(SETS) ? SETS.map(x => x.id ?? x.key) : Object.keys(SETS)
const start = (w, b, fen) => P.newGame({ sets: { w, b }, unlock: true, fen })
const go = (S, act) => { const r = P.apply(S, act); assert.ok(r?.S, 'ход принят: ' + JSON.stringify(act)); return { before: S, after: r.S, rec: r.rec } }
const MID = 'r2q1rk1/pp2bppp/2n1bn2/3p4/3P4/2N1BN2/PP2BPPP/R2Q1RK1 w - - 0 1'
const cells = x => JSON.stringify(x).match(/"(sq|squares|at|cells)":/g)

test('у каждого из 24 умений есть сцена в плане и в наборе', () => {
  const seen = new Set(CASES.flatMap(x => ids(plan(build(x)))))
  const all = keys.flatMap(k => [0, 1, 2].map(i => k + i))
  assert.equal(all.length, 24)
  for (const id of all) { assert.ok(seen.has(id), id + ' в плане'); assert.equal(typeof SCENES[id], 'function', id + ' рисуется') }
  for (const id of seen) assert.equal(typeof SCENES[id], 'function', id + ' рисуется')
})

test('последствия найдены в своих случаях', () => {
  for (const id of ['boom', 'boomQuiet', 'forecastHit', 'gatePass', 'doubleMove', 'forkAnswer', 'forkPick', 'gift', 'sideClose']) assert.ok(ids(of(id)).includes(id), id)
  for (const kind of ['mine', 'forecast', 'freeze', 'weight', 'anchor', 'field', 'gates', 'double']) assert.ok(of('end-' + kind).some(x => x.id === 'effectEnd' && x.kind === kind), kind)
  assert.equal(of('sideClose-check')[0].why, 'check')
})

test('обычный ход и одни и те же данные', () => {
  const step = go(start('pause', 'gates', MID), { m: 'a2a3' })
  assert.deepEqual(plan({ ...step, viewer: 'w' }), [])
  for (const x of CASES) { const d = build(x), was = JSON.stringify(d); assert.deepEqual(plan(d), plan(d)); assert.equal(JSON.stringify(d), was, x.key + ' не меняет состояние') }
})

test('чужая мина на разных пешках даёт один и тот же план без клетки', () => {
  const plans = ['a2', 'b2', 'd4', 'f2', 'h2'].map(s => plan({ ...go(start('charge', 'gates', MID), { p: 0, k: [q(s), 'f3e5'] }), viewer: 'b' }))
  for (const x of plans) assert.deepEqual(x, plans[0])
  const { move, ...rest } = plans[0][0]
  assert.equal(rest.own, false)
  assert.equal(cells(rest), null)
  assert.equal(move.to, q('e5'))
  // Так запись приходит по сети: клетка скрыта, остаётся только обязательство.
  const hidden = plan({ ...go(start('charge', 'gates', MID), { p: 0, k: [null, 'f3e5'], h: 'a'.repeat(64) }), viewer: 'b' })
  assert.deepEqual(hidden, plans[0])
  assert.equal(of('charge0')[0].sq, q('d4'))
})

test('взрыв: одна клетка при обычном взятии, две при взятии на проходе', () => {
  const two = of('boom-ep').find(x => x.id === 'boom').cells
  assert.deepEqual(two, [q('b3'), q('b4')])
  const one = of('boom').find(x => x.id === 'boom').cells
  assert.deepEqual([...new Set(one)], [q('d4')])
  assert.deepEqual(ids(of('boomQuiet')), ['boomQuiet'])
})

test('своя мина гаснет на клетке, чужая молча; открытые метки видны обоим', () => {
  assert.deepEqual(of('end-mine', 'w').filter(x => x.id === 'effectEnd').map(x => [x.own, x.sq]), [[true, q('d4')]])
  assert.deepEqual(of('end-mine', 'b'), [])
  for (const key of ['end-weight', 'end-gates', 'end-field']) {
    const [a, b] = ['w', 'b'].map(v => of(key, v).find(x => x.id === 'effectEnd'))
    assert.deepEqual([a.own, b.own], [true, false])
    assert.deepEqual({ ...a, own: 0 }, { ...b, own: 0 })
  }
})

test('после одного взятия: Откат возвращает атакующего, Вырезанный миг оставляет', () => {
  const back = of('charge2')[0].undo.flatMap(d => [...d.moved, ...d.back.map(x => ({ ...x, back: true }))])
  assert.ok(back.some(x => x.from === q('e5') && x.to === q('c6')), 'конь ушёл с e5 на c6')
  const cut = of('foresight1')[0]
  assert.equal(cut.to, q('f4'))
  assert.equal(cut.by.sq, q('e5'))
  assert.equal(cut.undo, undefined)
})

test('Развилка и Боковая линия не похожи, проход ворот знает вход и выход', () => {
  assert.equal(of('foresight2')[0].moves.length, 2)
  assert.ok(of('parallel2')[0].men.length > 20)
  const { move } = of('gatePass')[0]
  assert.deepEqual([move.to, move.exit], [q('b5'), q('g4')])
})

test('набор соперника раскрыт: блик идёт первым и только у того, кто набора не знал', () => {
  assert.deepEqual(ids(of('reveal')), ['reveal', 'gates1'])
  assert.deepEqual(of('reveal')[0], { id: 'reveal', c: 'w', set: 'gates' })
  assert.deepEqual(ids(of('reveal', 'w')), ['gates1'])
  assert.deepEqual(ids(of('reveal-only')), ['reveal'])
  assert.deepEqual(of('reveal-only', 'w'), [])
  assert.ok(ids(of('gates1', 'b')).every(x => x !== 'reveal'), 'известный набор не раскрывают второй раз')
  // За одним экраном движок набор знает, но соперник его ещё не видел.
  const S = P.newGame({ sets: { w: 'gates', b: 'pause' }, hash: { w: 'f'.repeat(64) }, unlock: true, fen: MID })
  const d = { before: S, after: { ...S, shown: { w: true, b: false } }, rec: { act: { reveal: { set: 'gates' } }, c: 'w' } }
  assert.deepEqual(ids(plan({ ...d, viewer: 'b' })), ['reveal'])
  assert.deepEqual(plan({ ...d, viewer: 'w' }), [])
  // То же, когда интерфейс сам прячет чужой набор.
  const veiled = { ...build(CASES.find(x => x.key === 'gates1')), viewer: 'b' }
  veiled.before = { ...veiled.before, sets: { w: null, b: 'gravity' } }
  assert.deepEqual(ids(plan(veiled)), ['reveal', 'gates1'])
})

test('повтор партии глазами соперника не выдаёт мину ни на одном ходу', () => {
  // Состояния намеренно не очищены: в них клетка мины известна, как в общей партии за одним экраном.
  for (const cell of ['a2', 'b2', 'f2']) {
    const seen = []
    let S = start('charge', 'gates', MID)
    for (const a of [{ p: 0, k: [q(cell), 'f3e5'] }, { m: 'a7a6' }, { m: 'h2h3' }, { m: 'a6a5' }, { m: 'g2g3' }, { m: 'h7h6' }, { m: 'g3g4' }]) {
      const step = go(S, a)
      seen.push(plan({ ...step, viewer: 'b' }))
      S = step.after
    }
    assert.deepEqual(seen.map(ids), [['charge0'], [], [], [], [], [], []], cell)
    assert.equal(cells({ ...seen[0][0], move: 0 }), null)
    assert.deepEqual(Object.keys(seen[0][0]).sort(), ['c', 'id', 'move', 'own'])
  }
})

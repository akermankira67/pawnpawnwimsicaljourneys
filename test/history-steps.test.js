import test from 'node:test'
import assert from 'node:assert/strict'
import { createMatch, play } from '../src/core/match.js'
import { stopsBetween } from '../src/ui/history.js'

function match(w, ...acts) {
  const m = createMatch(null, { sets: { w, b: 'pause' }, unlock: true })
  for (const act of acts) assert.ok(play(m, act, 0)?.san)
  return m
}

test('три шага одной фигуры и взятие на последнем шаге в обе стороны', () => {
  const m = match('pause', { p: 2, k: ['b1c3', 'c3d5', 'd5e7'] })
  const [a, b] = m.states.map(s => s.pos)
  const knight = a.at[1], pawn = a.at[52]
  const forward = stopsBetween(m, 0, 1)
  assert.deepEqual([a, ...forward, b].map(p => p.at.indexOf(knight)), [1, 18, 35, 52])
  assert.deepEqual([a, ...forward, b].map(p => p.at.indexOf(pawn)), [52, 52, 52, -1])
  assert.deepEqual(stopsBetween(m, 1, 0), [...forward].reverse())
})

test('возврат на исходное поле не пропускает промежуточный ход', () => {
  const m = match('pause', { p: 1, k: ['b1c3', 'c3b1'] })
  const id = m.states[0].pos.at[1]
  assert.deepEqual(stopsBetween(m, 0, 1).map(p => p.at.indexOf(id)), [18])
})

test('пешки идут по очереди, выбор фигуры не добавляет пауз', () => {
  const m = match('pack', { p: 2, k: [8, 16, 9, 17, 10, 18] })
  const ids = m.states[0].pos.at.slice(8, 11)
  assert.deepEqual(stopsBetween(m, 0, 1).map(p => ids.map(id => p.at.indexOf(id))), [[16, 9, 10], [16, 17, 10]])
})

test('подготовка до обычного хода, в том числе при первом раскрытии набора', () => {
  const m = match('pause', { p: 0, k: [12, 20, 'e3e4'] })
  m.states[0] = { ...m.states[0], sets: { ...m.states[0].sets, w: null } }
  assert.deepEqual(stopsBetween(m, 0, 1).map(p => p.at[20]), [m.states[0].pos.at[12]])
  assert.equal(m.states[0].sets.w, null)
})

test('ворота показывают вход до выхода', () => {
  const m = match('gates', { p: 1, k: [18, 35, 'b1c3@'] })
  assert.deepEqual(stopsBetween(m, 1, 0).map(p => p.at[18]), [m.states[1].pos.at[35]])
})

test('обычный ход и прыжок через очередь не проигрывают серию', () => {
  const m = match('pause', { p: 1, k: ['a2a4', 'b2b3'] }, { m: 'e7e5' })
  assert.deepEqual(stopsBetween(m, 1, 2), [])
  assert.deepEqual(stopsBetween(m, 2, 0), [])
})

test('откат возвращает обе позиции перед новым ходом', () => {
  const m = match('charge', 'a2a4', 'b7b6', { p: 2, k: ['d2d4'] })
  assert.deepEqual(stopsBetween(m, 2, 3).map(p => p.at), [m.states[1].pos.at, m.states[0].pos.at])
})

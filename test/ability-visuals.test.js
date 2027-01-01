import test from 'node:test'
import assert from 'node:assert/strict'
import { SETS } from '../src/core/sets.js'
import { createMatch, play } from '../src/core/match.js'
import { powerIcon, effectIcon } from '../src/ui/power-icons.js'
import { plan } from '../src/ui/vfx-plan.js'
import { wordsOf } from '../src/ui/scenes/index.js'

test('у каждого умения отдельный рисунок', () => {
  const icons = Object.entries(SETS).flatMap(([key, set]) => set.powers.map((_, i) => powerIcon(key, i)))
  assert.equal(new Set(icons).size, icons.length)
  assert.ok(!icons.includes(powerIcon('unknown', 0)))
  assert.equal(effectIcon('calamity.chase'), powerIcon('calamity', 1))
})

function chase(move) {
  const m = createMatch(null, { sets: { w: 'calamity', b: 'pause' }, unlock: true })
  assert.ok(play(m, { p: 1, k: [12, 'e2e4'] }, 0))
  const rec = play(m, move, 0)
  assert.ok(rec)
  return { before: m.states[1], after: m.states[2], rec }
}

test('Преследование связывает метку с местом гибели, а не с началом хода', () => {
  const turn = chase('g8f6')
  assert.match(turn.rec.events.join(), /Преследование.*e4.*f6/)
  for (const viewer of ['w', 'b']) {
    const list = plan({ ...turn, viewer })
    const [victim] = list.find(p => p.id === 'aftermath').gone
    assert.deepEqual([victim.source, victim.sq, victim.death], [28, 45, 'bolt'])
    assert.ok(wordsOf(list).includes('Преследование: e4 → f6'))
  }
})

test('без атаки Преследование не объявляет срабатывание', () => {
  const turn = chase('g8h6')
  assert.doesNotMatch(turn.rec.events.join(), /Преследование/)
  assert.deepEqual(wordsOf(plan({ ...turn, viewer: 'w' })), [])
})

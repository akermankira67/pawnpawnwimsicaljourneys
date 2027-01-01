import test from 'node:test'
import assert from 'node:assert/strict'
import { SETS } from '../src/core/sets.js'
import { MODULES, SOUNDS } from '../src/ui/scenes/index.js'

// Слушаем события общей сцены, не запуская DOM и AudioContext.
function cues(id, own = true) {
  const events = []
  const T = { event(t, type, e) { if (type === 'sound') events.push(e); return this }, show() {}, at() { return this }, to() { return this } }
  MODULES.extra.scenes[id]({ T, put() {} }, { id, own, delta: { moved: [], gone: [], back: [] } }, 0)
  return events
}

test('звуки мины не выдают её положение, Преследование отличается от Подрыва', () => {
  assert.deepEqual(cues('charge0'), cues('charge0', false))
  assert.deepEqual(cues('charge1').map(e => e.kind), ['chargeFuse', 'chargeBoom'])
  assert.deepEqual([0, 1, 2].map(i => cues('calamity' + i)[0].kind), ['calamityRain', 'calamitySteps', 'calamityThunder'])
})

test('для каждого общего умения есть отдельный звуковой жест', () => {
  const signatures = new Set()
  for (const id of Object.keys(MODULES.extra.scenes)) {
    if (!SETS[id.slice(0, -1)]) continue
    const calls = []
    const kit = Object.fromEntries(['tone', 'bell', 'hiss'].map(k => [k, (_, t, options) => calls.push([k, t, options])]))
    for (const e of cues(id)) if (e.kind !== 'stamp') SOUNDS[e.kind](null, 0, e, kit)
    assert.ok(calls.length, id)
    const signature = JSON.stringify(calls)
    assert.ok(!signatures.has(signature), id)
    signatures.add(signature)
  }
  assert.equal(signatures.size, 78)
})

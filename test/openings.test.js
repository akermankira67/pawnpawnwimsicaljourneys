import test from 'node:test'
import assert from 'node:assert/strict'
import * as C from '../src/core/chess.js'
import { OPENINGS, openingName } from '../src/core/openings.js'

test('все дебюты записаны возможными ходами', () => {
  for (const [line, title] of OPENINGS) {
    let s = C.initialState()
    for (const san of line.split(' ')) {
      const m = C.legalMoves(s).find(x => C.toSan(s, x) === san)
      assert.ok(m, `${title}: ${san}`)
      s = C.applyMove(s, m)
    }
  }
})
test('берётся самое точное название', () => {
  const line = s => s.split(' ').map(san => ({ san }))
  assert.equal(openingName(line('e4 e5 Nf3 Nc6 Bb5 a6 Ba4')), 'Испанская партия, защита Морфи')
  assert.equal(openingName([]), null)
})

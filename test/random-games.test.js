import test from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import * as C from '../src/core/chess.js'

test('случайные партии совпадают с chess.js: ходы, запись, FEN', () => {
  let seed = 7
  const rnd = n => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n
  for (let g = 0; g < 40; g++) {
    const ref = new Chess()
    let s = C.initialState()
    for (let i = 0; i < 150; i++) {
      const mine = C.legalMoves(s), theirs = ref.moves({ verbose: true })
      assert.deepEqual(mine.map(m => C.toSan(s, m)).sort(), theirs.map(m => m.san).sort(), C.toFen(s))
      assert.equal(C.insufficientMaterial(s), ref.isInsufficientMaterial(), C.toFen(s))
      if (!mine.length) break
      const m = mine[rnd(mine.length)]
      ref.move(C.toUci(m).length === 5 ? { from: C.name(m.from), to: C.name(m.to), promotion: m.promotion } : { from: C.name(m.from), to: C.name(m.to) })
      s = C.applyMove(s, m)
      assert.equal(C.toFen(s).split(' ').slice(0, 3).join(), ref.fen().split(' ').slice(0, 3).join())
    }
  }
})

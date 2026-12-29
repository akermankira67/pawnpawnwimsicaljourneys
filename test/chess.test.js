import test from 'node:test'
import assert from 'node:assert/strict'
import * as C from '../src/core/chess.js'

const perft = [
  [C.START_FEN, [20, 400, 8902, 197281]],
  ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]]
]
for (const [fen, counts] of perft) {
  test('perft ' + fen, () => counts.forEach((n, i) => assert.equal(C.perft(C.fromFen(fen), i + 1), n)))
}

test('мусор вместо хода не принимается', () => {
  for (const u of [null, 5, '', 'e2e5', 'e7e5', 'e2e4q', 'zz', {}]) assert.equal(C.findMove(C.initialState(), u), null)
})

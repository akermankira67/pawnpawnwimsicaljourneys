import test from 'node:test'
import assert from 'node:assert/strict'
import * as M from '../src/core/match.js'

const run = (moves, tc) => { const m = M.createMatch(tc); let t = 0; for (const u of moves.split(' ')) assert.ok(M.play(m, u, t += 1000), u); return m }

test('мат, пат и повторение', () => {
  assert.deepEqual(run('f2f3 e7e5 g2g4 d8h4').result, { winner: 'b', kind: 'checkmate' })
  assert.deepEqual(run('e2e3 a7a5 d1h5 a8a6 h5a5 h7h5 h2h4 a6h6 a5c7 f7f6 c7d7 e8f7 d7b7 d8d3 b7b8 d3h7 b8c8 f7g6 c8e6').result, { winner: null, kind: 'stalemate' })
  assert.deepEqual(run('g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8').result, { winner: null, kind: 'repetition' })
})
test('часы: первые ходы бесплатны, потом время идёт и добавляется', () => {
  const m = M.createMatch({ base: 60, inc: 2 })
  M.play(m, 'e2e4', 5000); M.play(m, 'e7e5', 9000)
  assert.deepEqual(m.clocks, { w: 60000, b: 60000 })
  assert.equal(M.remaining(m, 'w', 19000), 50000)
  M.play(m, 'g1f3', 19000)
  assert.equal(m.clocks.w, 52000)
  M.play(m, 'b8c6', 20000, 9e9)
  assert.equal(m.clocks.b, 62000, 'нельзя приписать себе лишнее время')
  M.pause(m, 21000); M.resume(m, 99000)
  assert.equal(M.remaining(m, 'w', 100000), 50000, 'пауза не тратит время')
})
test('снимок восстанавливается, поддельный отвергается', () => {
  const m = run('e2e4 e7e5 g1f3', { base: 60, inc: 0 }), s = JSON.parse(JSON.stringify(M.snapshot(m, 5000)))
  assert.deepEqual(M.restore(s, 0).moves.map(x => x.san), ['e4', 'e5', 'Nf3'])
  assert.equal(M.restore({ ...s, moves: ['e2e5'] }, 0), null)
  assert.equal(M.restore({ ...s, result: { winner: 'w', kind: 'checkmate' } }, 0), null)
  assert.equal(M.restore({ ...s, clocks: { w: 'x', b: 1 } }, 0), null)
  assert.equal(M.restore(null, 0), null)
})
test('PGN', () => assert.match(M.toPgn(run('f2f3 e7e5 g2g4 d8h4'), { w: 'А "Б"', b: 'В' }), /White "А \\"Б\\""[\s\S]*1\. f3 e5 2\. g4 Qh4# 0-1/))
test('строгая проверка действий и скрытие мины', () => {
  const h = 'a'.repeat(64)
  assert.deepEqual(M.cleanAct('e2e4'), { m: 'e2e4' })
  assert.deepEqual(M.cleanAct({ p: 0, k: [null, 'e2e4'], h }), { p: 0, k: [null, 'e2e4'], h })
  assert.equal(M.cleanAct({ p: 0, k: [null, 'e2e4'] }), null)
  assert.equal(M.cleanAct({ m: 'e2e4', k: [1] }), null)
  assert.equal(M.cleanAct({ m: 'e2e4', x: 0, v: { id: 1, s: 'a' } }), null)
  assert.equal(M.cleanAct(JSON.parse('{"m":"e2e4","__proto__":{}}')), null)
  const act = { p: 0, k: [12, 'e2e4'], h, s: 'ab' }
  assert.deepEqual(M.publicAct(act), { p: 0, k: [null, 'e2e4'], h }); assert.equal(act.k[0], 12)
})
test('grace: часы, снимок и возврат', () => {
  const tc = { base: 60, inc: 0 }, m = M.createMatch(tc, null, { scenes: 'pause' })
  for (const [u, t, grace] of [['e2e4', 0, 0], ['e7e5', 1000, 1500], ['g1f3', 3500, 99999]]) M.play(m, u, t, null, { grace })
  assert.deepEqual(m.moves.map(x => x.grace), [0, 1500, 8000]); assert.equal(m.clocks.w, 59000)
  assert.equal(M.sceneLeft(m, 4500), 7000); assert.equal(M.remaining(m, 'b', 12500), 59000)
  const s = JSON.parse(JSON.stringify(M.snapshot(m, 4500))), fn = ({ rec }) => ({ e2e4: 0, e7e5: 1500, g1f3: 8000 })[rec.uci]
  const r = M.restore(s, 0, {}, { grace: fn }); M.resume(r, 100)
  assert.equal(M.sceneLeft(r, 100), 7000); assert.equal(M.remaining(r, 'b', 7200), 59900)
  assert.equal(M.restore({ ...s, graces: [0, 1499, 8000] }, 0, {}, { grace: fn }), null)
  for (const graces of [[0, 1500], [0, 1500, 8001], [0, 1500, 1.5], [0, -1, 8000], [0, '1', 8000]]) assert.equal(M.restore({ ...s, graces }, 0), null)
  assert.ok(M.truncate(m, 2, 5000)); assert.equal(M.sceneLeft(m, 5000), 0); assert.equal(m.moves.length, 2)
  const plain = M.createMatch(tc); M.play(plain, 'e2e4', 0, null, { grace: 5000 }); assert.equal(plain.moves[0].grace, 0)
  const p = M.snapshot(plain, 0); assert.ok(!('graces' in p)); assert.equal(M.restore({ ...p, graces: [5] }, 0), null)
})
test('вид доски и таблица ходов в классике', () => {
  const m = run('f2f3 e7e5 g2g4 d8h4')
  assert.deepEqual(M.rows(m), [[{ ply: 1, text: 'f3' }, { ply: 2, text: 'e5' }], [{ ply: 3, text: 'g4' }, { ply: 4, text: 'Qh4#' }]])
  const v = M.view(m)
  assert.equal(v.check, 4); assert.deepEqual(v.last, { from: 59, to: 31 }); assert.equal(v.turn, 'w'); assert.equal(v.S, null)
  assert.equal(M.view(m, 0).last, null); assert.equal(M.view(m, 0).board[3], 'Q')
})

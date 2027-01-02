// Помощники: партия, ход с проверкой воспроизводимости записи.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as C from '../../src/core/chess.js'
import * as P from '../../src/core/powers.js'
import { sha256 } from '../../src/core/sha256.js'

const s = C.parseSq
const game = (w, b, fen, more) => P.newGame({ sets: { w, b }, unlock: true, ...(fen && { fen }), ...more })
// Действие обязано пройти, а его запись — дать то же состояние из исходного S (в том числе после JSON-копии).
function play(S, act) {
  const out = P.apply(S, typeof act === 'string' ? { m: act } : act)
  assert.ok(out?.S, `не принято: ${JSON.stringify(act)}`)
  const again = P.apply(JSON.parse(JSON.stringify(S)), out.rec.act)
  assert.ok(again?.S, `запись не воспроизводится: ${JSON.stringify(out.rec.act)}`)
  assert.equal(JSON.stringify(again.S), JSON.stringify(out.S))
  return out
}
const go = (S, ...acts) => acts.reduce((S, act) => play(S, act).S, S)
const at = (S, n) => P.chars(S.pos)[s(n)]
const idAt = (S, n) => S.pos.at[s(n)]
const no = (S, act) => assert.equal(P.apply(S, act), null, JSON.stringify(act))
const squares = (S, i, k = []) => (P.next(S, i, k)?.sq ?? []).map(C.name).sort()

// Каждый предложенный выбор ведёт к допустимому завершению.
function walk(S, p, k = [], budget = { n: 3000 }) {
  const v = P.next(S, p, k)
  assert.ok(v, 'нет узла ' + JSON.stringify(k))
  if (--budget.n < 0) return
  const picks = v.sq ?? v.mv?.map(m => m.str) ?? v.opt?.map(o => o.v) ?? []
  if (v.end || v.done) assert.ok(P.apply(S, { p, k })?.S, 'завершение ' + JSON.stringify(k))
  else assert.ok(picks.length, 'тупик ' + JSON.stringify(k))
  for (const x of picks) walk(S, p, [...k, x], budget)
}
test('бомба: взрыв, замена и запрет установки под шахом', () => {
  const S = go(game('charge', 'pause', '4k3/8/8/4p3/3N4/8/8/4K3 w - - 0 1'), { p: 0, k: [s('d4'), 'e1d1'] })
  assert.deepEqual(S.pos.fx.map(f => [f.kind, f.pid, f.until]), [['mine', idAt(S, 'd4'), 1e9]])
  const { S: T, rec } = play(S, 'e5d4')
  assert.deepEqual([at(T, 'd4'), rec.act.x, T.pos.fx.length, T.led.burned.length], [null, 1, 0, 1])
  assert.equal(Object.values(T.pos.pc).find(p => p.c === 'b' && p.t === 'p').lost.cause, 'power')
  const R = go(game('charge', 'pause'), { p: 0, k: [s('b1'), 'b1c3'] }, 'a7a6')
  assert.deepEqual(P.status(R,'w').map(a=>a.ready),[true,true,true])
  // Король не заряжается, в записи нет клетки.
  assert.equal(squares(game('charge', 'pause'), 0).includes('e1'), false)
  assert.equal(play(game('charge', 'pause'), { p: 0, k: [s('b1'), 'e2e4'] }).rec.cells[0].text, 'Мина поставлена · e4')
  const C = game('charge', 'pause', '4k3/8/8/8/8/8/4r3/4K2N w - - 0 1')
  assert.equal(P.status(C, 'w')[0].why, 'Под шахом недоступно')
})

test('скрытая мина: чужая программа не знает клетку и сверяет ответ по sha256', () => {
  const fen = '4k3/8/8/4p3/3N4/8/7P/4K3 w - - 0 1'
  const S = game('charge', 'pause', fen), pid = idAt(S, 'd4'), h = sha256('соль:' + pid)
  const open = go(S, { p: 0, k: [s('d4'), 'e1d1'], h, s: 'соль' })
  // Программа соперника: те же наборы, клетка мины неизвестна.
  const veiled = go(game('charge', 'pause', fen), { p: 0, k: [null, 'e1d1'], h })
  assert.deepEqual(veiled.pos.fx.map(f => [f.kind, f.pid, f.h]), [['mine', null, h]])
  assert.equal(open.key, veiled.key)
  assert.deepEqual(P.apply(veiled, { m: 'e5d4' }), { need: true })
  no(veiled, { m: 'e5d4', x: 1, v: { id: pid, s: 'другая' } })
  const a = play(open, 'e5d4'), b = P.apply(veiled, a.rec.act)
  assert.deepEqual(a.rec.act, { m: 'e5d4', x: 1, v: { id: pid, s: 'соль' } })
  assert.deepEqual(b.S.pos, a.S.pos)
  assert.equal(at(b.S, 'd4'), null)
})

test('Ловушка на пустой клетке поражает обе стороны и оставляет королей', () => {
  const S=game('charge','pause','8/8/8/2pk4/2N1p3/8/7P/4K3 w - - 0 1')
  const B=go(S,{p:0,k:[s('d4'),'h2h3']})
  const T=go(B,'d5d4')
  assert.deepEqual(['d4','c5','e4','c4'].map(q=>at(T,q)),['k',null,null,null])
})

test('Пузырь проходит по две клетки, останавливается на первой занятой или на краю',()=>{
  const S=game('charge','pause','1k6/p5b1/8/8/8/8/1B2P3/1K6 w - - 0 1')
  const A=go(S,{p:1,k:[s('b2'),s('c3')]})
  assert.equal(A.pos.fx[0].sq,s('d4'))
  const B=go(A,'a7a6')
  assert.equal(B.pos.fx[0].sq,s('f6'))
  assert.ok(P.status(B,'w').every(x=>x.ready))
  const {S:C,rec}=play(B,'e2e3')
  assert.equal(C.pos.fx.length,0)
  assert.equal(at(C,'g7'),null)
  assert.equal(rec.bombs.blasts[0].sq,s('g7'))
  const edge=play(S,{p:1,k:[s('b2'),s('a3')]})
  assert.equal(edge.rec.bombs.blasts[0].sq,s('a3'))
  assert.equal(at(edge.S,'b2'),null)
})

test('Bites the Dust: носитель перемещается, захват возвращает момент установки и выбор умения',()=>{
  const S=game('charge','pause')
  const A=go(S,{p:2,k:[s('e2'),'e2e4']},'d7d5','a2a3')
  const {S:B,rec}=play(A,'d5e4')
  assert.equal(rec.bombs.rewind.sq,s('e4'))
  assert.deepEqual(B.pos,S.pos)
  assert.deepEqual(B.led,S.led)
  assert.ok(P.status(B,'w').every(x=>x.ready))
  go(B,{p:2,k:[s('g1'),'g1f3']})
  go(B,{p:1,k:[s('a2'),s('a3')]})
})

test('Секретные цели сверяются при срабатывании на обеих программах',()=>{
  for(const p of [0,2]) {
    const S=game('charge','pause')
    const cell=p?s('e2'):s('d5'), id=p?S.pos.at[cell]:'q'+cell
    const h=sha256('salt:'+id)
    const a=go(S,{p,k:[cell,'e2e4'],h,s:'salt'})
    const b=go(S,{p,k:[null,'e2e4'],h})
    assert.equal(a.key,b.key)
    const act={m:'d7d5'}
    const x=play(a,act)
    let y=play(b,x.rec.act)
    if(p){
      const A=go(x.S,'a2a3'),B=go(y.S,'a2a3')
      const r=play(A,'d5e4')
      assert.deepEqual(play(B,r.rec.act).S.pos,r.S.pos)
    }else assert.deepEqual(y.S.pos,x.S.pos)
  }
})

test('пузырь и мина: все выборы ведут к завершению', () => {
  const S = game('charge', 'pause', '4k3/8/8/2pnbr2/3NP3/8/8/4K3 w - - 0 1')
  walk(S, 0)
  walk(S, 1)
})

test('Все девять замен снимают старую бомбу до движения, не затрагивая чужую', () => {
  for (const old of [0,1,2]) for (const next of [0,1,2]) {
    const start = game('charge','charge')
    const A = go(start, {p:old,k:old===1 ? [s('a2'),s('a3')] : [s('e2'),'e2e4']},
      {p:0,k:[s('h7'),'d7d5']})
    const [first, foe] = A.pos.fx
    const action = {p:next,k:next===1 ? [s('b2'),s('b3')] : [s('g1'),'g1f3']}
    const {S:B, rec} = play(A,action)
    assert.equal(A.pos.fx[0],first)
    assert.equal(B.pos.fx.length,2)
    assert.deepEqual(B.pos.fx[0],foe)
    const fresh = B.pos.fx[1]
    assert.notEqual(fresh.eid,first.eid)
    assert.equal(fresh.kind,next===1 ? 'charge.bubble' : 'mine')
    assert.equal(!!fresh.dust,next===2)
    assert.ok(!rec.bombs?.blasts.length && !rec.bombs?.rewind)
    if (old!==1) {
      const C = go(B,'d5e4')
      assert.equal(at(C,'e4'),'p')
      assert.equal(C.pos.turn,'w')
    } else assert.equal(at(B,'a7'),'p')
  }
})

test('Снятая ловушка не реагирует на вход в том же ходу, перезарядка сохраняется', () => {
  const A = go(game('charge','pause'), {p:0,k:[s('f3'),'a2a3']}, 'a7a6')
  const B = go(A,{p:2,k:[s('b1'),'g1f3']})
  assert.equal(at(B,'f3'),'N')
  assert.equal(B.pos.fx.length,1)
  assert.ok(B.pos.fx[0].dust)
  const C = go(game('charge','pause',undefined,{unlock:false}),'e2e4','e7e5','b1c3','b8c6','d2d3','d7d6',{p:0,k:[s('f3'),'a2a3']},'a7a6')
  assert.ok(!P.status(C,'w')[1].ready)
  const D = go(C,'h2h3','h7h6')
  assert.ok(P.status(D,'w')[1].ready)
  assert.ok(!P.status(D,'w')[0].ready)
})

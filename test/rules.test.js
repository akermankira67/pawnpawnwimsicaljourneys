import test from 'node:test'
import assert from 'node:assert/strict'
import {newGame, apply, next, legal, chars, inCheck, status, LABELS} from '../src/core/powers.js'
import {parseSq as s} from '../src/core/chess.js'
import {EFFECTS} from '../src/core/kit.js'
import * as M from '../src/core/match.js'
// Правила отдельных умений проверяют test/stands/*.test.js. Здесь — общие правила партии и действия через проверку канала.
const game=(w,fen,b='pause',more={})=>newGame({sets:{w,b},unlock:true,fen,...more})
const power=(p,...args)=>({p,k:args.map(a=>typeof a==='string'&&a.length===2?s(a):a)})
function play(state,...actions) {
  for (const action of actions) {
    const act=typeof action==='string'?{m:action}:action
    assert.ok(M.cleanAct(act),'канал отверг '+JSON.stringify(act))
    const result=apply(state,act)
    assert.ok(result?.S,'недопустимый ход '+JSON.stringify(act))
    assert.ok(!inCheck(result.S.pos,state.pos.turn))
    // Запись воспроизводится и после JSON-копии.
    assert.deepEqual(apply(JSON.parse(JSON.stringify(state)),result.rec.act).S,result.S)
    state=result.S
  }
  return state
}
const at=(g,a)=>chars(g.pos)[s(a)]
const can=(g,m)=>legal(g.pos,g.pos.turn).some(x=>x.str===m)

test('Вето отменяет последнюю очередь соперника, пропускает её и сразу даёт свой ход',()=>{
  const a=play(game('zero'),'e2e4','d7d5','g1f3','d5e4')
  // Единственный первый выбор — свой король, затем обычный ход.
  assert.deepEqual(next(a,2).sq,[s('e1')])
  const b=play(a,power(2,'e1','f3g5'))
  assert.deepEqual(['e4','d5','g5'].map(t=>at(b,t)),['P','p','N'])
  assert.equal(b.led.ready.w[2] > 4,true)
  assert.equal(b.pos.turn,'b')
  // Отменённая очередь чёрных не возвращается в счёт: сыграно по-прежнему две.
  assert.deepEqual(b.led.played,{w:3,b:2})
  assert.ok(!Object.values(b.pos.pc).some(p=>p.fate))
  assert.ok(!b.pos.ban)
  const d=play(b,'d5e4')
  assert.equal(d.pos.turn,'w')
  assert.ok(next(d,2),'звезда многоразовая, а при открытых умениях перезарядки нет')
})
test('Снимок партии после вето восстанавливается',()=>{
  const m=M.createMatch(null,{sets:{w:'zero',b:'speed'},unlock:true})
  for(const a of ['e2e4','d7d5',power(2,'e1','d2d4'),'g8f6']) assert.ok(M.play(m,a,10),JSON.stringify(a))
  const copy=M.restore(JSON.parse(JSON.stringify(M.snapshot(m,20))),20,{},{allowUnlock:true})
  assert.deepEqual(M.current(copy),M.current(m))
  assert.equal(at(M.current(m),'d4'),'P')
  assert.equal(at(M.current(m),'d7'),'p')
  assert.equal(at(M.current(m),'d5'),null)
  assert.equal(at(M.current(m),'f6'),'n')
})
test('Обычные умения — с четвёртого собственного хода, звезда — после потерь на 13 очков, перезарядка 8',()=>{
  const moves=['a2a3','a7a6','b2b3','b7b6','c2c3','c7c6','d2d3','d7d6']
  // Без потерь звезда закрыта и на четвёртом ходу.
  let S=play(newGame({sets:{w:'pause',b:'pause'}}),...moves.slice(0,6))
  const four=status(S,'w')
  assert.equal(four[0].ready,true); assert.equal(four[1].ready,true)
  assert.deepEqual([four[2].ready,four[2].open,four[2].need],[false,false,13])
  // Потеряны ферзь и ладья (14 очков): звезда открыта с четвёртого хода.
  S=play(newGame({sets:{w:'pause',b:'pause'},lost:[{c:'w',t:'q',home:3},{c:'w',t:'r',home:0}]}),...moves.slice(0,6))
  assert.equal(status(S,'w')[2].ready,true)
  const T=play(S,power(2,'g1h3','h3f4','f4h5'))
  assert.equal(T.led.ready.w[2],12)
  // Весь набор закрыт на следующий собственный ход, звезда ждёт до 12-го.
  assert.ok(status(play(T,'h7h6'),'w').every(x=>!x.ready))
  assert.equal(status(play(T,'h7h6'),'w')[2].wait,7)
})
test('Мину можно поставить на любую свою фигуру, но не на короля',()=>{
  const a=game('charge','4k3/8/8/3p4/4N3/8/8/4K3 w - - 0 1')
  const offered=next(a,0).sq
  assert.ok(offered.includes(s('e4')))
  assert.ok(!offered.includes(s('e1')))
  const b=play(a,power(0,'e4','e1d1'))
  assert.deepEqual(b.pos.fx.map(f=>f.kind),['mine'])
  // Взявшая пешка погибает вместе с конём.
  const d=play(b,'d5e4')
  assert.equal(at(d,'e4'),null)
  assert.ok(Object.values(d.pos.pc).some(p=>p.c==='b'&&p.t==='p'&&p.fate==='captured'))
})
test('Эффекты наборов называются «набор.имя», встроенные — freeze, wall, gates, mine',()=>{
  const builtin=['freeze','wall','gates','mine']
  for (const kind of Object.keys(EFFECTS)) assert.ok(builtin.includes(kind)||/^[a-z]+\.[a-z]+$/.test(kind),kind)
  for (const kind of Object.keys(LABELS)) assert.ok(builtin.includes(kind)||/^[a-z]+\.[a-z]+$/.test(kind),kind)
  const S=play(game('gravity','4k3/8/8/3p4/8/8/8/4K3 w - - 0 1'),power(0,'d5','e1d1'))
  assert.ok(S.pos.fx.every(f=>/^gravity\./.test(f.kind)||builtin.includes(f.kind)))
})
test('Бесконечное вращение Tusk доступно сразу, без прежних стадий',()=>{
  const a=game('spin','4k3/p7/8/8/8/8/8/R3K3 w - - 0 1')
  assert.deepEqual(next(a,2).sq,[s('a1')])
  const b=play(a,power(2,'a1','a7'))
  assert.equal(at(b,'a7'),null)
  assert.equal(at(b,'a1'),'R')
  // Уничтоженный Tusk не возвращается.
  assert.equal(Object.values(b.pos.pc).find(p=>p.c==='b'&&p.t==='p').fate,'erased')
})
test('Предупреждение: взявший помеченную фигуру враг погибает',()=>{
  const a=play(game('calamity','7k/8/8/8/2Nr4/8/P7/K7 w - - 0 1'),power(0,'c4','a1b1'),'d4c4')
  assert.equal(at(a,'c4'),null)
  assert.ok(can(a,'a2a3'))
})
test('Преследование уничтожает ближайшего атакующего в конце хода соперника',()=>{
  const a=play(game('calamity','7k/8/8/8/2Rr4/8/P7/K7 w - - 0 1'),power(1,'c4','a1b1'))
  assert.equal(at(a,'d4'),'r','в свою очередь не срабатывает')
  const b=play(a,'h8g8')
  assert.equal(at(b,'d4'),null)
})

test('Бот выбирает легальное действие каждым набором и не видит чужой мины',async()=>{
  const {think,maskFor}=await import('../src/core/bot.js')
  const {SET_KEYS}=await import('../src/core/sets.js')
  for(const [j,key] of SET_KEYS.entries()) {
    const state=play(game('charge',undefined,key),power(0,'b1','e2e4'))
    assert.equal(maskFor(state,'b').pos.fx.find(f=>f.kind==='mine').pid,null)
    const r=think({kind:'power',state,color:'b',level:'easy',budgetMs:15,seed:j+1})
    assert.ok(apply(state,r.act)?.S,key)
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {newGame, apply, next, legal, chars, inCheck} from '../src/core/powers.js'
import {parseSq as s} from '../src/core/chess.js'
import {effectsFor} from '../src/ui/power-flow.js'
import {plan} from '../src/ui/vfx-plan.js'
import * as M from '../src/core/match.js'
const game=(w,fen,b='pause')=>newGame({sets:{w,b},unlock:true,fen})
const power=(p,...args)=>({p,k:args.map(a=>a.length===2?s(a):a)})
function play(state,...actions) {
  for (const action of actions) {
    const act=typeof action==='string'?{m:action}:action
    assert.ok(M.cleanAct(act))
    const result=apply(state,act)
    assert.ok(result?.S,'недопустимый ход '+JSON.stringify(act))
    assert.ok(!inCheck(result.S.pos,state.pos.turn))
    state=result.S
  }
  return state
}
const at=(g,a)=>chars(g.pos)[s(a)]
const can=(g,m)=>legal(g.pos,g.pos.turn).some(x=>x.str===m)

test('Вето восстанавливает взятую пешку, сохраняет расходы и требует другой ход',()=>{
  const a=play(game('zero'),'e2e4','d7d5','g1f3','d5e4')
  const b=play(a,power(2,'e4'))
  assert.equal(at(b,'e4'),'P')
  assert.equal(at(b,'d5'),'p')
  assert.equal(b.led.spent.w,true)
  assert.equal(b.pos.turn,'b')
  assert.equal(b.led.played.b,2)
  assert.ok(!apply(b,{m:'d5e4'}))
  assert.ok(!next(b,0))
  const d=play(b,'b8c6')
  assert.equal(d.pos.turn,'w')
  assert.ok(!d.pos.ban)
})
test('Снимок партии после вето и повторного ответа восстанавливается',()=>{
  const m=M.createMatch(null,{sets:{w:'zero',b:'speed'},unlock:true})
  for(const a of ['e2e4','d7d5',power(2,'d5'),'g8f6']) assert.ok(M.play(m,a,10))
  const copy=M.restore(JSON.parse(JSON.stringify(M.snapshot(m,20))),20,{},{allowUnlock:true})
  assert.deepEqual(M.current(copy),M.current(m))
})
test('Запас и расход темпа. Обычный ход после серии обязателен',()=>{
  const a=play(game('speed'),power(1,'e1'))
  assert.equal(a.pos.tempo.w,2)
  const b=play(a,'e7e5')
  assert.equal(b.pos.tempo.w,3)
  assert.ok(!apply(b,power(2,'a2')))
  const d=play(b,power(2,'a2','b2','c2','g1f3'))
  assert.deepEqual(['a3','b3','c3','f3'].map(t=>at(d,t)),['P','P','P','N'])
  assert.equal(d.pos.tempo.w,0)
})
test('Страховка восстанавливает тот же ID и не тратит звезду',()=>{
  const a=game('shelter','7k/8/8/8/2Nr4/8/P7/K7 w - - 0 1')
  const id=a.pos.at[s('c4')]
  const b=play(a,power(1,'c4','a2','a1b1'),'d4c4')
  assert.ok(b.pos.fx.some(f=>f.kind==='claim'))
  const d=play(b,power(1,'a2'))
  assert.equal(d.pos.at[s('a2')],id)
  assert.equal(d.led.spent.w,false)
})
test('Предупреждение обездвиживает только взявшую фигуру',()=>{
  const a=play(game('calamity','7k/8/8/8/2Nr4/8/P7/K7 w - - 0 1'),power(0,'c4','a1b1'),'d4c4','a2a3')
  assert.ok(!can(a,'c4c5'))
  assert.ok(can(a,'h8g8'))
})
test('Преследование лишает взятия при двух последовательных угрозах',()=>{
  const a=play(game('calamity','7k/8/8/8/2Rr4/8/P7/K7 w - - 0 1'),power(1,'c4','a1b1'),'h8g8','a2a3','g8h8','a3a4')
  assert.ok(!can(a,'d4c4'))
  assert.ok(can(a,'d4d5'))
})
test('Волна двигает обе стороны по одному снимку, не толкает цепочки',()=>{
  const a=play(game('repel','7k/8/8/3n4/2R1pp2/3B4/8/K7 w - - 0 1'),power(1,'d4'))
  assert.deepEqual(['d6','b4','e4','f4','d2'].map(t=>at(a,t)),['n','R','p','p','B'])
})
test('Новая пешка не имеет двойного хода, ID не повторяются',()=>{
  const a=play(game('bloom'),'e2e4','a7a5',power(0,'e2'),'a5a4')
  assert.ok(!can(a,'e2e4'))
  assert.ok(can(a,'e2e3'))
  assert.equal(new Set(a.pos.at.filter(Boolean)).size,33)
  assert.equal(a.pos.pc[a.pos.at[s('e2')]].created,true)
})
test('Скрытые нити скрыты на доске и в сцене противника',()=>{
  const a=game('web'), action=power(2,'a6','b6','c6')
  const {S:b,rec}=apply(a,action)
  assert.equal(effectsFor(b,'b').zones.length,0)
  assert.equal(effectsFor(b,'w').zones[0].squares.length,3)
  const list=plan({before:a,after:b,rec,viewer:'b'})
  assert.ok(!list.find(p=>p.id==='web2').squares.includes(s('a6')))
  const d=play(b,'a7a6','g1f3')
  assert.ok(!can(d,'a6a5'))
  assert.equal(effectsFor(d,'w').zones[0].squares.length,2)
})
test('Огненная стена перекрывает атаку и дальние ходы',()=>{
  const a=game('flame','3r3k/8/8/8/8/8/8/3K4 w - - 0 1')
  assert.ok(inCheck(a.pos,'w'))
  const b=play(a,power(2,'c4'))
  assert.ok(!inCheck(b.pos,'w'))
  assert.ok(!can(b,'d8d2'))
})
test('Укрытие прозрачно для лучей и резервирует клетку',()=>{
  const a=play(game('void','7k/8/8/8/r2N4/8/P7/1K6 w - - 0 1'),power(0,'d4'))
  assert.ok(can(a,'a4e4'))
  assert.ok(!can(a,'a4d4'))
  assert.equal(at(play(a,'a4e4'),'d4'),'N')
})
test('Облако снимает фигуру после двух окончаний хода в зоне',()=>{
  const a=play(game('haze','7k/8/8/8/3n4/8/P7/K7 w - - 0 1'),power(1,'d4'),'h8g8')
  assert.equal(at(a,'d4'),'n')
  assert.equal(at(play(a,'a2a3','g8h8'),'d4'),null)
})
test('Доспехи добавляют коневую атаку, затем ладья отдыхает',()=>{
  const a=play(game('blade','7k/8/8/8/3R4/8/P7/K7 w - - 0 1'),power(2,'d4','d4f5'),'h8g8')
  assert.ok(can(a,'f5d4'))
  const b=play(a,'a2a3','g8h8')
  assert.ok(!can(b,'f5f4'))
})
test('Подмена меняет геометрию обеих фигур и восстанавливает её',()=>{
  const a=play(game('disc','7k/8/5n2/8/3R4/8/P7/K7 w - - 0 1'),power(2,'d4','f6','d4b5'))
  assert.ok(can(a,'f6f5'))
  const b=play(a,'f6f5')
  assert.ok(can(b,'b5b4'))
  assert.ok(!can(b,'b5d4'))
})
test('Сдвиг не считает укрытие фигурой, росток не появляется в огне',()=>{
  const a=play(game('void','r6k/8/8/8/N7/8/P7/1K6 w - - 0 1','shift'),power(0,'a4'))
  assert.doesNotThrow(()=>next(a,0))
  const b=play(game('bloom','7k/8/8/8/8/8/P7/K7 b - - 0 1','flame'),power(0,'b2','h8g8'))
  assert.ok(!next(b,0).sq.includes(s('b2')))
  assert.ok(next(b,0).sq.includes(s('c2')))
})
test('Игрок может потратить один жетон из трёх и сберечь остальные',()=>{
  const a=play(game('speed'),power(1,'e1'),'e7e5')
  const b=play(a,power(2,'h2','n','g1f3'))
  assert.equal(at(b,'h3'),'P')
  assert.equal(b.pos.tempo.w,2)
})
test('Третья стадия позволяет переброску, четвёртая открывает прорыв',()=>{
  const a=game('spin','8/1P5k/8/8/8/r7/P7/R6K w - - 0 1')
  assert.ok(!next(a,2))
  const b=play(a,power(1,'a1','c7'))
  assert.equal(at(b,'c7'),'R')
  const d=play(a,'b7b8q','h7h6',power(2,'a1','a3'))
  assert.equal(at(d,'a3'),'R')
})
test('Миграция позволяет выбрать две несмежные пешки',()=>{
  const a=play(game('pack'),power(2,'a2','h2'))
  assert.deepEqual(['a3','h3','b2'].map(t=>at(a,t)),['P','P','P'])
})

test('Бот выбирает легальное действие каждым новым набором и не видит скрытых нитей',async()=>{
  const {think,maskFor}=await import('../src/core/bot.js')
  const {EXTRA}=await import('../src/core/extra.js')
  for(const [j,key] of Object.keys(EXTRA).entries()) {
    const state=play(game('web',undefined,key),power(2,'a6','b6','c6'))
    assert.deepEqual(maskFor(state,'b').pos.fx[0].cells,[])
    const r=think({kind:'power',state,color:'b',level:'easy',budgetMs:15,seed:j+1})
    assert.ok(apply(state,r.act)?.S,key)
  }
})

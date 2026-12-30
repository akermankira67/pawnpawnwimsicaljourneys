import test from 'node:test'
import assert from 'node:assert/strict'
import { SET_KEYS, SETS } from '../src/core/sets.js'
import { apply, next, newGame, inCheck, legal } from '../src/core/powers.js'
import * as M from '../src/core/match.js'
import { Time } from '../src/ui/vfx-scenes.js'
import { windup, afterglow } from '../src/ui/vfx-loud.js'
import { plan, timeline, sceneTime, menOf, introOf, DUR } from '../src/ui/vfx-plan.js'
import { SCENES } from '../src/ui/scenes/index.js'
import { setIcon, powerIcon } from '../src/ui/power-icons.js'

const positions = [
  undefined,
  '7k/8/2r5/8/B7/8/8/7K w - - 0 1',
  '7k/8/8/8/B2R4/8/8/7K w - - 0 1',
  '7k/4r3/8/2P5/8/8/8/7K w - - 0 1',
  '7k/8/8/8/3P4/2n5/8/7K w - - 0 1',
  '4k3/2p2p2/3n1b2/1r2p1q1/1RPBP3/2NP1Q2/2P1P3/4K3 w - - 0 1',
  '6k1/1n1r4/2p1pb2/1Rp5/2BPp3/1N2P3/1P3Q2/6K1 w - - 0 1',
  '7k/8/2p5/2R1p3/3P4/8/8/7K w - - 0 1',
  '7k/8/8/1R2p3/4P3/8/8/7K w - - 0 1',
  '7k/8/8/8/2Pp4/8/8/7K w - - 0 1',
  '7k/8/8/8/R2r1R2/8/8/7K w - - 0 1'
]
// Потери белых до начала: для возвратов и «сшивания».
const LOST = [{ c: 'w', t: 'n', home: 'b1', sq: 'd4' }, { c: 'w', t: 'q', home: 'd1', sq: 'd5' }, { c: 'w', t: 'p', home: 'a2', sq: 'a4' }, { c: 'w', t: 'r', home: 'a1', sq: 'a5' }, { c: 'w', t: 'b', home: 'c1', sq: 'f4' }]
test('27 наборов с разными значками',()=>{
  assert.equal(SET_KEYS.length,27)
  assert.equal(new Set(SET_KEYS.map(setIcon)).size,27)
})
const play=(initial,...moves)=>moves.reduce((s,m)=>{ const r=apply(s,typeof m==='string'?{m}:m); assert.ok(r?.S,'ход '+JSON.stringify(m)); return r.S },initial)
// Позиция, где умение p набора key доступно. Особые условия — в setup, остальное ищем по общему списку.
function findStart(key,p) {
  const start=(fen,lost=[])=>newGame({sets:{w:key,b:'pause'},unlock:true,fen,lost})
  // Прошлые свои ходы (откаты, отголосок, вторая доска, вето).
  const history=()=>play(start(),'e2e4','e7e5','g1f3','b8c6')
  // Белая пешка погибла в прошлую очередь соперника.
  const died=()=>play(start(),'e2e4','d7d5','g1f3','d5e4')
  const setup={
    // Сброс: свои потери, погибшие от способности, и свободные стартовые поля.
    zero1:()=>start('4k3/8/8/8/8/8/3P4/4K3 w - - 0 1',[{c:'w',t:'n',home:'b1',cause:'power'},{c:'w',t:'r',home:'a1',cause:'power'}])
  }
  if (setup[key+p]) return setup[key+p]()
  const list=[...positions.flatMap(fen=>[()=>start(fen),()=>start(fen,LOST)]),history,died]
  for (const mk of list) {
    const S=mk()
    if (S.pos.turn==='w'&&!inCheck(S.pos,'b')&&next(S,p)) return S
  }
  return null
}
// Первые варианты на каждом шаге до завершения. Кнопка «Завершить» — только когда выбирать больше нечего.
function walk(S,p) {
  const k=[]
  for (;;) {
    const node=next(S,p,k)
    assert.ok(node,'шаг '+JSON.stringify(k))
    if (node.done) return k
    const x=node.sq?.[0] ?? node.mv?.[0]?.str ?? node.opt?.[0]?.v
    if (x===undefined) { assert.ok(node.end,'нет выбора: '+JSON.stringify(k)); return k }
    k.push(x)
    assert.ok(k.length<=16)
  }
}
// Известные ошибки вне этих тестов: такие проверки помечены todo, описание — в сообщении.
const TODO={}
// Действие умения p и всё, что из него следует, для проверок движка и сцен.
function run(key,p) {
  const before=findStart(key,p)
  assert.ok(before,'нет тестовой позиции')
  assert.ok(!inCheck(before.pos,'b'))
  const k=walk(before,p)
  const original=JSON.stringify(before)
  assert.ok(!apply(before,{p,k:[-1]}))
  const {S:after,rec}=apply(before,{p,k})
  assert.equal(JSON.stringify(before),original)
  assert.deepEqual(apply(JSON.parse(original),rec.act).S,after)
  return {before,after,rec,k}
}
for (const key of SET_KEYS) SETS[key].powers.forEach((spec,p)=>{
  const id=key+p, title=SETS[key].name+' / '+spec.name
  test(title,()=>{
    const {after,rec,k}=run(key,p)
    assert.equal(inCheck(after.pos,'w'),false)
    if (id==='foresight2') {
      // Развилка: ход остаётся за белыми, пока чёрные не дали общий ответ и белые не выбрали пару.
      assert.ok(after.fork); assert.equal(after.pos.turn,'w')
      const answered=play(after,{r:after.fork.replies[0]}), fin=play(answered,{c:0})
      // В историю входят две очереди: выбранный ход белых и ответ чёрных.
      assert.equal(fin.pos.turn,'w'); assert.equal(fin.fork,null)
    } else assert.equal(after.pos.turn,'b')
    if (id==='parallel2') {
      // Вторая доска открыта: ответы идут на обеих досках.
      assert.ok(after.side)
      assert.ok(apply(after,{m:legal(after.pos,'b')[0].str,b:legal(after.side.pos,'b')[0].str})?.S)
    }
    assert.ok(powerIcon(key,p).includes('svg'))
    // Действие проходит проверку канала: иначе его нельзя сыграть по сети.
    if (id!=='calamity2') assert.ok(M.cleanAct(rec.act),'канал отверг '+JSON.stringify(k))
  })
  if (id==='calamity2') test(title+' · канал',()=>{
    const {rec}=run(key,p)
    assert.ok(M.cleanAct(rec.act),'канал отверг '+JSON.stringify(rec.act))
  })
  test(title+' · сцены',{todo:TODO[id]},()=>{
    const {before,after,rec}=run(key,p)
    const args={before,after,rec}
    const list=plan({...args,viewer:'w'})
    assert.ok(list.some(item=>item.id===id),'в плане нет '+id+': '+list.map(x=>x.id).join())
    for(const item of list) assert.equal(typeof SCENES[item.id],'function','нет сцены '+item.id)
    assert.ok(sceneTime(args)>0)
    assert.equal(timeline(list).total,timeline(plan({...args,viewer:'b'})).total)
    // Во время развилки доска показывает два варианта, а не итог: сверяем только ход сцен.
    checkScenes(args,!after.fork)
    if (id==='foresight2') {
      let S=after
      for (const [act,scene] of [[{r:after.fork.replies[0]},'forkAnswer'],[{c:0},'forkPick']]) {
        const r=apply(S,act), next={before:S,after:r.S,rec:r.rec}
        assert.ok(plan({...next,viewer:'w'}).some(x=>x.id===scene),scene)
        checkScenes(next,false)
        S=r.S
      }
    }
  })
})

// Любой элемент или помощник сцены без DOM: вызывается, читается и пишется без ошибок, в строке пуст, в числе 0.
const any=new Proxy(function(){},{
  get:(t,k)=>k===Symbol.toPrimitive?(hint=>hint==='number'?0:''):k==='then'?undefined:any,
  apply:()=>any, set:()=>true, construct:()=>any
})
// Сцена получает помощников, которых здесь нет (рамки, листы, кнопки): им отвечает any.
const stage=base=>new Proxy(base,{get:(t,k)=>k in t?t[k]:any})

// Обе шкалы времени без DOM. Сравниваем движения на сцене с итогом движка.
function checkScenes(args,same=true) {
 for(const mode of ['full','loud']){
 const T=new Time(); T.mode=mode
 const men=menOf(args.before)
 const A=stage({
   T, mute(){},line(){return {el:{},ink:{},len:25}}, dust(){}, men:new Map(), c:s=>[s%8*100+50,750-100*(s>>3)],
   put(layer,x,y,html){ assert.ok(!/undefined|NaN/.test(html)); return any },
   slide(id,to){men.find(m=>m.id===id).sq=to},
   turn(id,ch){men.find(m=>m.id===id).ch=ch},
   off(id){men.splice(men.findIndex(m=>m.id===id),1)},
   // Как у настоящей сцены: уже стоящую фигуру не дублирует.
   man(id,ch,sq){if(!men.some(m=>m.id===id))men.push({id,ch,sq});return {body:{},root:{}}},
   on(){},smash(){},panel(){},sheet(){return ''},
   // Как у настоящей сцены: возвращает время окончания хода.
   move(m,t,dur=150){
     const man=men.find(x=>x.id===m.id)
     assert.equal(man.sq,m.from)
     man.sq=m.to
     if(m.cap) men.splice(men.findIndex(x=>x.id===m.cap.id),1)
     if(m.castle) men.find(x=>x.id===m.castle.id).sq=m.castle.to
     if(m.promo) man.ch=m.promo
     return t+dur+60
   }
 })
 const list=plan({...args,viewer:'w'})
 const {items,total}=timeline(list,mode)
 for(const {p,t0,d,gaps} of items){
 const intro=introOf(p,mode)
 T.frame()
 const held=intro?windup(A,p,t0,t0+intro,{mode,star:p.id.endsWith('2')}):{}
 T.frame(t0+intro,DUR[mode].k)
 const e=T.map(SCENES[p.id](A,p,t0+intro))
 T.frame()
 assert.ok(e<=t0+d+1,`${p.id}: сцена до ${e}, место до ${t0+d}`)
 if(intro)afterglow(A,p,e,t0+d,{mode,held})
 }
 if(same) assert.deepEqual(men.sort((a,b)=>a.id-b.id),menOf(args.after).sort((a,b)=>a.id-b.id))
 }
}

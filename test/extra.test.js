import test from 'node:test'
import assert from 'node:assert/strict'
import { EXTRA } from '../src/core/extra.js'
import { SET_KEYS } from '../src/core/sets.js'
import { apply, next, newGame, inCheck } from '../src/core/powers.js'
import { Time } from '../src/ui/vfx-scenes.js'
import { windup, afterglow } from '../src/ui/vfx-loud.js'
import { plan, timeline, sceneTime, menOf, introOf, DUR } from '../src/ui/vfx-plan.js'
import { SCENES } from '../src/ui/scenes/index.js'
import { setIcon, powerIcon } from '../src/ui/power-icons.js'

const positions = [
  '7k/8/2r5/8/B7/8/8/7K w - - 0 1',
  '7k/8/8/8/B2R4/8/8/7K w - - 0 1',
  '7k/4r3/8/2P5/8/8/8/7K w - - 0 1',
  '7k/8/8/8/3P4/2n5/8/7K w - - 0 1',
  '4k3/2p2p2/3n1b2/1r2p1q1/1RPBP3/2NP1Q2/2P1P3/4K3 w - - 0 1',
  '6k1/1n1r4/2p1pb2/1Rp5/2BPp3/1N2P3/1P3Q2/6K1 w - - 0 1',
  '7k/8/2p5/2R1p3/3P4/8/8/7K w - - 0 1',
  '7k/8/8/1R2p3/4P3/8/8/7K w - - 0 1',
  '7k/8/8/8/2Pp4/8/8/7K w - - 0 1'
]
test('27 наборов с разными значками',()=>{
  assert.equal(SET_KEYS.length,27)
  assert.equal(new Set(SET_KEYS.map(setIcon)).size,27)
})
for (const [key,set] of Object.entries(EXTRA)) set.powers.forEach((spec,p)=>{
  test(set.name+' / '+spec.name,()=>{
    const start=(fen)=>newGame({sets:{w:key,b:'pause'},unlock:true,fen})
    const play=(initial,...moves)=>moves.reduce((s,m)=>apply(s,{m}).S,initial)
    const setup={
      zero0:()=>apply(newGame({sets:{w:key,b:'gravity'},unlock:true,fen:'4k3/8/8/8/8/8/3P4/4K3 b - - 0 1'}),{p:1,k:[11,'e8e7']}).S,
      zero1:()=>apply(newGame({sets:{w:key,b:'gravity'},unlock:true,fen:'4k3/8/8/8/8/8/3P4/4K3 b - - 0 1'}),{p:2,k:[0,'e8e7']}).S,
      zero2:()=>play(start(),'e2e4','e7e5'),
      calamity2:()=>play(start('7k/8/8/8/3Qr3/8/8/K7 b - - 0 1'),'e4d4'),
      shelter2:()=>play(start(),'g1f3','a7a6','b1c3','a6a5'),
      speed2:()=>play(apply(start(),{p:1,k:[4]}).S,'e7e5'),
      spin2:()=>play(start('8/1P5k/8/8/8/r7/P7/R6K w - - 0 1'),'b7b8q','h7h6')
    }
    const before=setup[key+p]?.()??positions.map(fen=>newGame({sets:{w:key,b:'pause'},fen,unlock:true})).find(s=>next(s,p))
    assert.ok(before,'нет тестовой позиции')
    assert.ok(!inCheck(before.pos,'b'))
    const k=[]
    for (;;) {
      const node=next(before,p,k)
      if (node.done) break
      k.push(node.sq?.[0] ?? node.mv[0].str)
    }
    const original=JSON.stringify(before)
    assert.ok(!apply(before,{p,k:[-1]}))
    const {S:after,rec}=apply(before,{p,k})
    assert.equal(JSON.stringify(before),original)
    assert.equal(inCheck(after.pos,'w'),false)
    assert.equal(after.pos.turn,'b')
    assert.deepEqual(apply(JSON.parse(original),rec.act).S,after)
    const args={before,after,rec}
    const list=plan({...args,viewer:'w'})
    assert.ok(list.some(item=>item.id===key+p))
    assert.ok(powerIcon(key,p).includes('svg'))
    for(const item of list) assert.equal(typeof SCENES[item.id],'function')
    assert.ok(sceneTime(args)>0)
    assert.equal(timeline(list).total,timeline(plan({...args,viewer:'b'})).total)
    checkScenes(args)
  })
})

// Обе шкалы времени без DOM. Сравниваем движения на сцене с итогом движка.
function checkScenes(args) {
 for(const mode of ['full','loud']){
 const T=new Time(); T.mode=mode
 const men=menOf(args.before)
 const A={
   T, mute(){},line(){return {el:{},ink:{},len:25}}, dust(){}, men:new Map(), c:s=>[s%8*100+50,750-100*(s>>3)],
   put(layer,x,y,html){ assert.ok(!/undefined|NaN/.test(html)); return {} },
   slide(id,to){men.find(m=>m.id===id).sq=to},
   turn(id,ch){men.find(m=>m.id===id).ch=ch},
   off(id){men.splice(men.findIndex(m=>m.id===id),1)},
   man(id,ch,sq){men.push({id,ch,sq});return {body:{}}},
   on(){},smash(){},
   move(m){
     const man=men.find(x=>x.id===m.id)
     assert.equal(man.sq,m.from)
     man.sq=m.to
     if(m.cap) men.splice(men.findIndex(x=>x.id===m.cap.id),1)
   }
 }
 const list=plan({...args,viewer:'w'})
 const {items,total}=timeline(list,mode)
 for(const {p,t0,d,gaps} of items){
 const intro=introOf(p,mode)
 T.frame()
 const held=intro?windup(A,p,t0,t0+intro,{mode,star:p.id.endsWith('2')}):{}
 T.frame(t0+intro,DUR[mode].k)
 const e=T.map(SCENES[p.id](A,p,t0+intro))
 T.frame()
 assert.ok(e<=t0+d+1)
 if(intro)afterglow(A,p,e,t0+d,{mode,held})
 }
 assert.deepEqual(men.sort((a,b)=>a.id-b.id),menOf(args.after).sort((a,b)=>a.id-b.id))
 }
}

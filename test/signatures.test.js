import { Board } from '../src/ui/board.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply } from '../src/core/powers.js'
import { parseSq } from '../src/core/chess.js'
import { plan, timeline } from '../src/ui/vfx-plan.js'
import { signature } from '../src/ui/scenes/signatures.js'
import { Time } from '../src/ui/vfx-scenes.js'

const cases = [
  ['repair0',null,'g5 f3e5',[],['g1f3','e7e5','f3g5','b8c6']],
  ['repair1','4k3/8/8/8/8/8/8/4K3','d5 d5c7',['nb1e5']],
  ['repair2','4k3/8/8/8/8/8/1p6/R3K3','b1 h1 d1',['nb1f5','rh1h1','qd1a1']],
  ['disc0','4k3/p7/8/3n4/8/8/7P/K2R4','d5 d1e3'],
  ['disc1','1b2k3/p7/8/5n2/8/8/2P5/K7','b8 c2 f5'],
  ['disc2','4k3/p7/8/3n4/8/8/7P/K2R4','d5 q',['qd1']],
  ['script0','4k3/p7/8/3n4/8/8/7P/K7','d5 a1b1'],
  ['script1','4k3/p7/8/3n4/4B3/8/8/K7','d5'],
  ['script2','4k3/p7/8/3n4/8/8/3r3P/K7','d2 d5'],
  ['gravity0','7k/8/8/3n4/8/8/8/K5R1','d5 g1f1'],
  ['gravity1','7k/8/2p1p3/3n4/3R4/8/8/K7','d5'],
  ['gravity2','7k/8/8/2n1n3/3p4/3R4/8/K7','c3 c5'],
  ['thread0','4k3/8/8/1r6/8/8/1R6/4K3','b2 b5 b2b3'],
  ['thread1','4k3/8/8/8/R1npb2R/8/8/4K3','a4 h4 c4 e4'],
  ['thread2','4k3/8/8/8/8/8/K7/R1b4R','a1 h1 d1 n s f1 a2b3',['nb1','bc1']],
  ['web0','7k/p7/2n5/8/8/8/7P/K7','e5 a1b1'],
  ['web1','4k3/8/2p5/4n3/8/3B4/8/K7','e5 c6 d3h7'],
  ['web2','4k3/3r4/8/8/3b4/8/8/K7','c3']
]
for (const [id, board, choices, losses=[], moves=[]] of cases) test('постановка '+id, () => {
  const key=id.slice(0,-1), lost=losses.map(s=>({c:'w', t:s[0],home:s.slice(1,3),sq:s.slice(3)||s.slice(1,3)}))
  let before=newGame({sets:{w:key,b:'pause'},unlock:true,lost,...(board?{fen:board+' w - - 0 1'}:{})})
  for(const m of moves) before=apply(before,{m}).S
  const k=choices.split(' ').map(x=>/^[a-h][1-8]$/.test(x)?parseSq(x):x)
  const {S:after,rec}=apply(before,{p:Number(id.at(-1)),k})
  const list=plan({before,after,rec,viewer:'b'}), p=list.find(s=>s.id===id)
  const T=new Time(), men=new Map()
  before.pos.at.forEach((v,sq)=>{if(v)men.set(v,{sq,id:v,ch:before.pos.pc[v].t,body:{}})})
  const stage={T,men,c:s=>[s%8*100+50,750-100*Math.floor(s/8)],put:()=>({}),ghost:()=>({}),
    shards:()=>[{el:{}}],gather(){},dust(){},line:()=>({el:{}}),draw(){}}
  assert.ok(signature(stage,p,key,0,id.endsWith('2')?520:340))
  assert.ok(T.tracks.size>0 && T.events.length>0)
  for(const props of T.tracks.values()) for(const frames of Object.values(props))
    assert.ok(frames.every((f,i)=>f.t>=0 && f.t<=timeline(list,'full').total && (!i||frames[i-1].t<=f.t) && !String(f.v).includes('NaN')))
})

test('эффекты тяжести и извлечения снимаются вместе с метками', () => {
  const active = new Set()
  const el = { classList: { toggle(name, on) { on ? active.add(name) : active.delete(name) } } }
  const board = { pieces: [{ s: 7, el }], badges: [] }
  for (const [kind, name] of [['freeze', 'weighted'], ['disc.out', 'extracted']]) {
    board.badges = [{ sq: 7, kind }]
    Board.prototype.statusArt.call(board)
    assert.deepEqual([...active], [name])
    board.badges = [{ sq: 8, kind }]
    Board.prototype.statusArt.call(board)
    assert.equal(active.size, 0)
  }
})

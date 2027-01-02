import test from 'node:test'
import assert from 'node:assert/strict'
import { newGame, apply, chars } from '../src/core/powers.js'
import { parseSq } from '../src/core/chess.js'
import { plan, timeline, MAX_SCENE } from '../src/ui/vfx-plan.js'
import { vetoTiming, veto } from '../src/ui/scenes/veto.js'
import { Time } from '../src/ui/vfx-scenes.js'

function example(set, steps) {
  const start = newGame({ sets:{ w:set, b:'zero' }, unlock:true })
  const before = apply(start, { p:2, k:steps }).S
  const { S:after, rec } = apply(before,{ p:2, k:[parseSq('e8'),'e7e5'] })
  return { before, after, rec, viewer:'w' }
}

for (const set of ['pause','speed']) test('Вето после звезды '+set, () => {
  const o = example(set,['g1f3','b1c3'])
  const list = plan(o), p = list.find(x=>x.id==='zero2')
  assert.equal(p.simultaneous,set==='pause')
  assert.deepEqual(p.paths.map(path=>path[0].to),['b1','g1'].map(parseSq))
  assert.equal(chars(o.after.pos)[parseSq('e5')],'p')
  assert.deepEqual(o.before.led.ready.w,o.after.led.ready.w)
  const { copies, origins } = vetoTiming(p)
  assert.equal(copies.length,8)
  assert.equal(origins[0].appear,set==='pause'?1:.5)
  assert.deepEqual(plan({...o,historyStops:[],viewer:'b'}).find(x=>x.id==='zero2').paths,p.paths)
  const T = new Time()
  const S = { T, c:s=>[s%8*100,(s>>3)*100], men:new Map(p.paths.map(([m])=>[m.id,{root:{},ch:m.as}])),
    ghost:()=>({}), jump(){}, dust(){}, move(m,t,d){return t+d} }
  veto(S,p,0)
  for (const kind of ['vetoAppear','vetoGlass']) assert.equal(T.events.filter(e=>e.kind===kind).length,8)
  for (const mode of ['full','loud']) assert.ok(timeline(list,mode).total<=MAX_SCENE)
})

test('Вето помнит все шаги одной фигуры, даже с возвратом', () => {
  const o = example('pause',['b1c3','c3b1'])
  const p = plan(o).find(x=>x.id==='zero2')
  assert.deepEqual(p.paths[0].map(m=>m.to),['c3','b1'].map(parseSq))
  assert.equal(vetoTiming(p).copies.length,8)
})

test('Вето оставляет время на проход ворот и подрыв', () => {
  const p = plan(example('speed',['g1f3','b1c3'])).find(x=>x.id==='zero2')
  const result = timeline([p,{ id:'gatePass' },{ id:'boom' }])
  assert.ok(result.total<=MAX_SCENE)
  assert.ok(result.items[0].scale>0)
})

test('После звёздного взятия восстановленная фигура может сразу ходить', () => {
  const start = newGame({ sets:{ w:'pause', b:'zero' }, unlock:true })
  const before = apply(start,{ p:2, k:['e2e4','e4e5','e5e6'] }).S
  const next = apply(before, { m:'d7e6' }).S
  const taken = apply(next,{ p:2,k:['d2d4','d4d5','d5e6'] }).S
  const {S:after,rec} = apply(taken,{ p:2,k:[parseSq('e8'),'e6e5'] })
  const p = plan({before:taken,after,rec,viewer:'b'}).find(x=>x.id==='zero2')
  assert.equal(p.delta.back[0].id,p.move.id)
  assert.equal(p.move.to,parseSq('e5'))
})

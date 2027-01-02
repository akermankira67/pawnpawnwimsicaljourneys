import test from 'node:test'
import assert from 'node:assert/strict'
import { createMatch, play, cleanAct } from '../src/core/match.js'
import { plan, sceneTime } from '../src/ui/vfx-plan.js'
import { stopsBetween } from '../src/ui/history.js'
import { Time } from '../src/ui/vfx-scenes.js'
import { stoppedTime, fastForward } from '../src/ui/time-effects.js'

function match(stand, act) {
  const m = createMatch(null, { sets: { w: stand, b: 'gravity' }, unlock: true })
  const rec = play(m, act, 0)
  assert.ok(rec?.san, JSON.stringify(act))
  return { m, before: m.states[0], after: m.states[1], rec, viewer: 'b' }
}

test('остановка времени показывает два снимка без промежуточных движений', () => {
  for (const act of [{ p: 0, k: [12, 20, 'e3e4'] }, { p: 1, k: ['b1c3','c3b1'] }, { p: 2, k: ['b1c3','c3d5','d5e7'] }]) {
    const o = match('pause', act)
    const p = plan(o).find(p => p.id.startsWith('pause'))
    assert.equal(p.own, false)
    const T = new Time(), sheets = [], made = []
    const S = { T, crew: {}, air: {}, sheet(men) { sheets.push(men); return String(men) }, put(layer, x, y, html) { const el = { layer, x, y, html }; made.push(el); return el } }
    const total = sceneTime(o)
    assert.equal(stoppedTime(S, ['before'], ['after'], total), total)
    assert.deepEqual(sheets, [['before'], ['after']])
    assert.equal(T.events.length, 1)
    assert.equal(T.events[0].kind, 'timeStop')
    const snap = T.events[0].dur
    assert.ok(snap < total && snap <= 2750)
    assert.equal(T.tracks.get(made[0]).opacity.at(-1).t, snap)
    assert.equal(T.tracks.get(made[1]).opacity.at(-1).t, snap)
    assert.equal(T.tracks.get(made[2]).clipPath.at(-1).v, 'circle(620px at 400px 400px) view-box')
    assert.ok([...T.tracks.values()].every(props => !props.translate))
  }
})

test('Made in Heaven: все шаги в живой игре и истории одинаковы, в том числе возврат на исходное поле', () => {
  for (const act of [
    { p: 0, k: ['b1c3','c3b1'] },
    { p: 1, k: ['gain+','b1c3','g1f3'] },
    { p: 2, k: ['b1c3','c3b1'] }
  ]) {
    const o = match('speed', act), live = plan(o)[0], replay = plan({ ...o, historyStops: stopsBetween(o.m, 0, 1) })[0]
    assert.equal(live.id, 'speed' + act.p)
    assert.deepEqual(live.steps, replay.steps)
    assert.deepEqual(live.steps.flatMap(d => d.moved.map(m => m.to)), act.p === 1 ? [18, 21] : [18, 1])
    if (act.p !== 1) assert.equal(live.steps[0].moved[0].id, live.steps[1].moved[0].id)
  }
})

test('ускорение размывает вражеские фигуры, шаги идут быстро, звук повышается, в конце размытие исчезает', () => {
  const o = match('speed', { p: 2, k: ['b1c3','c3b1'] }), p = plan(o)[0], T = new Time()
  const id = p.steps[0].moved[0].id
  const man = { ch: 'N', id, sq: 1, body: {} }, ally = { ch: 'K', id: 100, sq: 4, body: {} }, enemy = { ch: 'k', id: 101, sq: 60, body: {} }
  const motion = []
  const S = { T, men: new Map([[id,man],[100,ally],[101,enemy]]), c(s) { return [s%8*100, (s>>3)*100] }, low: { firstChild: { insertAdjacentHTML() {} } },
    ghost() { return {} }, slide(id,to,t0,t1) { motion.push([id,to,t0,t1]); this.men.get(id).sq=to; T.event(t0,'sound',{kind:'swish',dur:t1-t0}) } }
  const end = fastForward(S,p,0,2600)
  assert.ok(end < 1000)
  assert.deepEqual(motion.map(x=>x[1]), [18,1])
  assert.ok(motion.every((m,i)=>m[3]-m[2]<200 && (!i||m[2]>=motion[i-1][3])))
  for (const m of [man,ally]) assert.equal(T.tracks.get(m.body).filter.at(-1).v,'none')
  assert.equal(T.tracks.has(enemy.body),false)
  const sounds = T.events.filter(e=>e.kind==='swish')
  assert.ok(sounds[1].pitch>sounds[0].pitch)
  for(const el of T.tracks.keys())el.animate=()=>({pause(){}})
  T.build(end,2,true)
  assert.equal(T.end,end/2)
  assert.equal(sounds[0].pitch,2.3)
  assert.ok(sounds[1].t<sounds[0].t)
})


test('проверка записи принимает только известные варианты с плюсом', () => {
  for (const k of ['gain+', 'refill+']) {
    const act = { p: 1, k: [k, 'b1c3', 'g1f3'] }
    assert.deepEqual(cleanAct(act), act)
    assert.equal(cleanAct({ ...act, p: 0 }), null)
  }
  assert.equal(cleanAct({ p: 1, k: ['invented+', 'b1c3'] }), null)
  assert.equal(cleanAct({ p: 1, k: ['b1c3', 'gain+'] }), null)
})


test('Made in Heaven: последний шаг перед взрывом мины виден, взятие предшествует взрыву', () => {
  const m = createMatch(null, { sets: { w: 'speed', b: 'charge' }, unlock: true })
  for (const act of ['e2e4', 'd7d5', 'a2a3', { p: 0, k: [35, 'a7a6'] }, { p: 0, k: ['b1c3','e4d5'] }]) assert.ok(play(m, act, 0)?.san)
  const [speed, boom] = plan({ before: m.states.at(-2), after: m.states.at(-1), rec: m.moves.at(-1), viewer: 'b' })
  assert.equal(boom.id, 'chargeAfter')
  const last = speed.steps.at(-1)
  assert.equal(last.moved[0].to, 35)
  assert.deepEqual(last.gone.map(m => m.id), [m.states.at(-2).pos.at[35]])
  assert.equal(boom.frames[0].find(m => m.sq === 35).id, last.moved[0].id)
  assert.deepEqual(boom.blasts[0].dead, [{ id: last.moved[0].id, sq: 35 }])
})

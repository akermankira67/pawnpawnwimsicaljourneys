import test from 'node:test'
import assert from 'node:assert/strict'
import { createMatch, play } from '../src/core/match.js'
import { stopsBetween } from '../src/ui/history.js'
import { plan } from '../src/ui/vfx-plan.js'
import { SCENES } from '../src/ui/scenes/index.js'
import { Time } from '../src/ui/vfx-scenes.js'

test('ускорение сохраняет положение ключевых кадров и синхронизирует звук', () => {
  for (const rate of [1, 2]) {
    const time = new Time()
    const el = { animate(frames, opts) {
      assert.equal(opts.duration, 1200 / rate)
      assert.equal(frames[1].offset, .25)
      return { pause() {} }
    } }
    time.to(el, 'opacity', 0, 300, 0)
    time.event(300, 'sound', { kind: 'swish', dur: 100 })
    time.build(1200, rate)
    assert.equal(time.end, 1200 / rate)
    assert.equal(time.events[0].t, 300 / rate)
    assert.equal(time.events[0].dur, 100 / rate)
  }
})

test('быстрый показ сохраняет сцену и все шаги коня, включая возврат', () => {
  const m = createMatch(null, { sets: { w: 'pause', b: 'speed' }, unlock: true })
  const rec = play(m, { p: 2, k: ['b1c3', 'c3b1', 'b1a3'] }, 0)
  const opts = { before: m.states[0], after: m.states[1], rec, viewer: 'w' }
  const [p] = plan({ ...opts, historyStops: stopsBetween(m, 0, 1) })
  assert.equal(p.id, 'pause2')
  const moves = [], T = new Time()
  SCENES[p.id]({ T, c: s => [s % 8 * 100, Math.floor(s / 8) * 100], put: () => ({}),
    slide: (id, to, start, end) => moves.push({ id, to, start, end }) }, p, 0)
  assert.deepEqual(moves.map(x => x.to), [18, 1, 16])
  assert.ok(moves.every((x, i) => x.id === opts.before.pos.at[1] && (!i || x.start >= moves[i - 1].end)))
  assert.ok(T.events.some(e => e.kind === 'castSweep'))
  assert.equal(plan(opts)[0].steps, undefined)
})

test('взятие остаётся на своём шаге серии', () => {
  const m = createMatch(null, { sets: { w: 'pause', b: 'speed' }, unlock: true })
  const rec = play(m, { p: 2, k: ['b1c3', 'c3d5', 'd5e7'] }, 0)
  const [p] = plan({ before: m.states[0], after: m.states[1], rec, viewer: 'b', historyStops: stopsBetween(m, 0, 1) })
  assert.deepEqual(p.steps.map(x => x.gone.length), [0, 0, 1])
  assert.deepEqual(p.smash, [[m.states[0].pos.at[52]]])
})

import { historyJump, opponentSkip } from '../src/ui/history-jump.js'

test('обратный шаг разворачивает кадры и переносит звук на зеркальный интервал', () => {
  const T = new Time()
  const el = { animate(frames, opts) {
    assert.equal(opts.direction, 'reverse')
    assert.equal(opts.duration, 600)
    return { pause() {} }
  } }
  T.to(el, 'opacity', 0, 300, 0).event(200, 'sound', { dur: 100 })
  T.build(1200, 2, true)
  assert.equal(T.events[0].t, 450)
  assert.equal(T.events[0].dur, 50)
})

test('скачки вперёд и назад используют снимки в порядке просмотра', () => {
  for (const reverse of [false, true]) {
    const T = new Time(), seen = []
    const S = { T, sheet(men) { seen.push(men[0].sq); return '<use/>' }, put: () => ({}) }
    const order = reverse ? [3, 2, 1] : [1, 3]
    const end = historyJump(S, order.map(i => ({ board: Array(i).fill(null).concat('K') })), reverse)
    assert.deepEqual(seen, order)
    assert.deepEqual(T.events.map(e=>e.kind),reverse ? ['chargeBoom','chargeRewind'] : ['foreSkip'])
    if (!reverse) assert.equal(end, 840)
    assert.ok([...T.tracks.values()].some(p => reverse ? p.rotate : p.translate))
    for (const props of T.tracks.values()) for (const keys of Object.values(props)) {
      assert.ok(keys.every((k, i) => k.t <= end && (!i || keys[i - 1].t <= k.t)))
    }
  }
})

test('King Crimson: один звук пропуска времени на каждое умение', () => {
  for (const id of ['foresight0', 'foresight1', 'foresight2']) {
    const T = new Time()
    const delta = { moved: [], gone: [], back: [] }
    SCENES[id]({ T, put: () => ({}), panel() {} }, { id, delta }, 100)
    assert.deepEqual(T.events.filter(e => e.type === 'sound').map(e => [e.kind, e.t]), [['foreSkip', 100]])
  }
})

test('Стирание времени: спасение и перенос скрыты, затем виден обычный ход той же фигуры', () => {
  const m = createMatch(null, { sets: { w: 'foresight', b: 'pause' }, unlock: true })
  for (const a of ['e2e4','d7d5','g1f3','d5e4']) play(m, a, 0)
  const before = m.states.at(-1)
  const victim = before.line.at(-1).pos.at[28]
  const act = { p: 1, k: [28, 'v' + victim, 25, 'move', 1, 19, 'd3f4'] }
  assert.ok(play(m, act, 0)?.san)
  const args = {before, after:m.states.at(-1), rec:m.moves.at(-1)}
  const [p] = plan({...args, viewer:'b'})
  assert.equal(p.own, false)
  assert.equal(plan({...args, viewer:'w'})[0].own, true)
  const T = new Time(), calls = []
  const S = {T, put:()=>({}), man(){}, on:(id,t)=>calls.push([id,t]),
    jump:(id,sq,t)=>calls.push([id,sq,t]), move:(m,t,d)=>{calls.push([m.id,m.from,m.to,t]); return t+d}}
  opponentSkip(S,p,100)
  assert.deepEqual(T.events.map(e=>[e.kind,e.t]), [['foreSkip',100]])
  assert.deepEqual(calls, [[before.pos.at[1],19,510],[victim,510],[before.pos.at[1],19,29,1120]])
})

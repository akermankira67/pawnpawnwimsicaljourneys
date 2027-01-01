// План сцен: у каждого умения общая сцена по разнице позиций, обычный ход после умения виден, чужая мина ничего не выдаёт.
// Сами умения пишутся по наборам отдельно, поэтому ходы умений здесь собраны вручную (см. CASES в vfx-lab.js).
import test from 'node:test'
import assert from 'node:assert/strict'
import * as P from '../src/core/powers.js'
import { parseSq as q } from '../src/core/chess.js'
import { SETS } from '../src/core/sets.js'
import { plan, sceneTime, timeline, isPower, DUR, MAX_SCENE, DEATH } from '../src/ui/vfx-plan.js'
import { STYLE_NAMES } from '../src/ui/scenes/deaths.js'
import { maskFor } from '../src/core/bot.js'
import { sha256 } from '../src/core/sha256.js'
import * as Chess from '../src/core/chess.js'
import { readMs } from '../src/ui/vfx-scenes.js'
import { SCENES, wordsOf } from '../src/ui/scenes/index.js'
import { CASES, build, fakePower } from '../src/ui/vfx-lab.js'

const data = key => build(CASES.find(x => x.key === key))
const of = (key, viewer) => { const d = data(key); return plan({ ...d, viewer: viewer ?? d.viewer }) }
const ids = list => list.map(x => x.id)
const keys = Object.keys(SETS)
const start = (w, b, fen) => P.newGame({ sets: { w, b }, unlock: true, fen })
const go = (S, act) => { const r = P.apply(S, act); assert.ok(r?.S, 'ход принят: ' + JSON.stringify(act)); return { before: S, after: r.S, rec: r.rec } }
const MID = 'r2q1rk1/pp2bppp/2n1bn2/3p4/3P4/2N1BN2/PP2BPPP/R2Q1RK1 w - - 0 1'
const cells = x => JSON.stringify(x).match(/"(sq|squares|at|cells)":/g)

test('у каждого из 81 умения есть сцена, длительность и признак умения', () => {
  assert.equal(keys.length, 27)
  for (const k of keys) for (const i of [0, 1, 2]) {
    const id = k + i
    assert.equal(typeof SCENES[id], 'function', id + ' рисуется')
    assert.ok(isPower({ id }), id + ' — умение')
    for (const m of ['loud', 'full']) assert.ok(DUR[m][id] > 0, `${m}.${id}`)
  }
  for (const id of ['boom', 'gift', 'sideClose', 'effectEnd', 'gatePass', 'reveal']) assert.ok(!isPower({ id }), id)
  // Все сцены случаев страницы просмотра существуют.
  for (const x of CASES) for (const id of ids(plan(build(x)))) assert.equal(typeof SCENES[id], 'function', id)
})

test('последствия найдены в своих случаях', () => {
  for (const id of ['boom', 'gatePass', 'forkAnswer', 'forkPick', 'gift', 'sideClose', 'charge2', 'parallel2', 'foresight2']) assert.ok(ids(of(id)).includes(id), id)
  assert.equal(of('end-mine').find(x => x.id === 'effectEnd').kind, 'mine')
  assert.deepEqual(of('end-cells').find(x => x.id === 'effectEnd').squares, [q('c4'), q('d4')])
  assert.equal(of('end-pid').find(x => x.id === 'effectEnd').sq, q('d8'))
  assert.deepEqual(of('end-gates').find(x => x.id === 'effectEnd').squares, [q('b5'), q('g4')])
  assert.equal(of('sideClose-check')[0].why, 'check')
})

test('обычный ход и одни и те же данные', () => {
  const step = go(start('pause', 'gates', MID), { m: 'a2a3' })
  assert.deepEqual(plan({ ...step, viewer: 'w' }), [])
  for (const x of CASES) { const d = build(x), was = JSON.stringify(d); assert.deepEqual(plan(d), plan(d)); assert.equal(JSON.stringify(d), was, x.key + ' не меняет состояние') }
})

test('общая сцена: сдвиги, возвращения и снятия по разнице, клетки из выборов и новых меток', () => {
  const [a] = of('pause0')
  assert.deepEqual(a.delta.moved.map(m => [m.from, m.to]), [[q('c3'), q('b5')]], 'обычный ход в разницу не входит')
  assert.deepEqual([a.move.from, a.move.to], [q('f3'), q('e5')], 'обычный ход после умения показан')
  assert.deepEqual(a.squares.sort(), [q('c3'), q('b5')].sort())
  const [k] = of('shift0')
  assert.deepEqual(k.smash, [[k.delta.gone[0].id]], 'стирание снимает фигуру умением')
  assert.equal(k.death, 'erase', 'стирание — срез пустотой, а не град ударов')
  assert.equal(k.move, undefined)
  const [r] = of('repair1')
  assert.deepEqual(r.delta.back.map(m => m.sq), [q('b1')])
  assert.deepEqual([r.move.from, r.move.to], [q('b1'), q('d2')], 'вернувшаяся фигура сразу ходит')
  const [f] = of('flame2')
  for (const s of ['c6', 'd6', 'e6', 'f6']) assert.ok(f.squares.includes(q(s)), 'клетки стены ' + s)
  assert.equal(f.smash[0].length, 3)
  assert.ok(of('gravity0')[0].squares.includes(q('d8')), 'метка на фигуре — её клетка')
  assert.deepEqual(of('speed1')[0].squares, [])
  // Серия из нескольких ходов показывается целиком по разнице: взятия в ней — град умения.
  const [two] = of('pause1-foe')
  assert.equal(two.move, undefined)
  assert.deepEqual(two.delta.moved.map(m => [m.from, m.to]).sort(), [[q('c3'), q('d5')], [q('d1'), q('b3')]].sort())
  assert.deepEqual(two.smash, [[two.delta.gone[0].id]])
  // Взятие обычным ходом после умения — не град умения.
  const [after] = plan({ ...fakePower('gravity', 0, ['d8'], null, { foe: 'pause', then: 'c3d5' })(), viewer: 'w' })
  assert.equal(after.move.cap.sq, q('d5'))
  assert.equal(after.smash, undefined)
  assert.deepEqual(after.delta.gone, [])
})

test('обычный ход после умения: превращение, рокировка, ворота', () => {
  const promo = plan({ ...fakePower('pause', 0, [], null, { fen: '8/P5k1/8/8/8/8/6K1/8 w - - 0 1', then: 'a7a8q' })(), viewer: 'w' })[0]
  assert.equal(promo.move.promo, 'Q')
  assert.deepEqual(promo.delta, { moved: [], back: [], gone: [] }, 'пешка до хода — та же пешка')
  const castle = plan({ ...fakePower('pause', 0, [], null, { fen: 'r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1', then: 'e1g1' })(), viewer: 'w' })[0]
  assert.deepEqual([castle.move.castle.from, castle.move.castle.to], [q('h1'), q('f1')])
  assert.deepEqual(castle.delta.moved, [])
  // Ворота, поставленные умением, и сразу проход: вход, выход.
  const gate = of('gates1')
  assert.deepEqual(ids(gate), ['gates1', 'gatePass'])
  assert.deepEqual([gate[1].move.to, gate[1].move.exit], [q('b5'), q('g4')])
  // Направленные ворота: взятие на выходе.
  const { move } = of('gatePass')[0]
  assert.deepEqual([move.to, move.exit, move.cap.sq], [q('b5'), q('e6'), q('e6')])
})

test('чужая мина на разных фигурах даёт один и тот же план без клетки', () => {
  const mine = s => fakePower('charge', 0, [s], (qq, pos) => { qq.fx = [...qq.fx, { eid: 'm', kind: 'mine', owner: 'w', of: 'b', until: 3, pid: pos.at[q(s)] }] }, { foe: 'gates', then: 'f3e5' })()
  const plans = ['a2', 'b2', 'd4', 'f2', 'h2'].map(s => plan({ ...mine(s), viewer: 'b' }))
  for (const x of plans) assert.deepEqual(x, plans[0])
  const { move, ...rest } = plans[0][0]
  assert.equal(rest.own, false)
  assert.equal(cells(rest), null)
  assert.deepEqual(Object.keys(plans[0][0]).sort(), ['c', 'delta', 'id', 'move', 'own'])
  assert.equal(move.to, q('e5'))
  // Так запись приходит по сети: клетка скрыта.
  const d = mine('d4')
  assert.deepEqual(plan({ ...d, rec: { ...d.rec, act: { ...d.rec.act, k: [null, 'f3e5'] } }, viewer: 'b' }), plans[0])
  assert.deepEqual(of('charge0')[0].squares, [q('d4')])
})

test('взрыв мины снимает обе фигуры', () => {
  const list = of('boom'), b = list.find(x => x.id === 'boom')
  assert.deepEqual([...new Set(b.cells)], [q('d4')])
  assert.deepEqual(ids(list), ['boom'])
  assert.ok(b.move.hold, 'взятие держит взрыв')
})

test('своя мина гаснет на клетке, чужая молча; открытые метки видны обоим', () => {
  assert.deepEqual(of('end-mine', 'w').filter(x => x.id === 'effectEnd').map(x => [x.own, x.sq]), [[true, q('d4')]])
  assert.deepEqual(of('end-mine', 'b'), [])
  for (const key of ['end-cells', 'end-pid', 'end-gates']) {
    const [a, b] = ['w', 'b'].map(v => of(key, v).find(x => x.id === 'effectEnd'))
    assert.deepEqual([a.own, b.own], [true, false])
    assert.deepEqual({ ...a, own: 0 }, { ...b, own: 0 })
  }
})

test('Откат, Стёртое время и Боковая линия остаются своими сценами', () => {
  const back = of('charge2')[0].undo.flatMap(d => [...d.moved, ...d.back.map(x => ({ ...x, back: true }))])
  assert.ok(back.some(x => x.from === q('e5') && x.to === q('c6')), 'конь ушёл с e5 на c6')
  assert.deepEqual([of('charge2')[0].move.from, of('charge2')[0].move.to], [q('e2'), q('b5')])
  assert.equal(of('foresight2')[0].delta.moved.length, 2)
  assert.ok(of('parallel2')[0].men.length > 20)
  assert.equal(of('parallel2')[0].moveB.to, q('d3'))
  assert.deepEqual(of('forkPick-take')[0].smash, [[of('forkPick-take')[0].moves[0].cap.id]])
})

test('перенос с доски B: до двух фигур на их клетках, затем обычный ход', () => {
  const [one] = of('gift')
  assert.deepEqual(one.men.map(m => [m.ch, m.sq]), [['N', q('b1')]])
  assert.deepEqual([one.move.from, one.move.to], [q('b1'), q('d2')], 'перенесённая фигура может сразу ходить')
  const [two] = of('gift-two')
  assert.deepEqual(two.men.map(m => [m.ch, m.sq]), [['N', q('b1')], ['B', q('c1')]])
  assert.equal(two.move.to, q('h3'))
  assert.deepEqual(wordsOf([two]), ['С доски B перенесены:', 'Конь b1, Слон c1'])
  assert.ok(!ids(of('gift')).includes('sideClose'), 'после переноса доска B закрывается молча')
})

test('набор соперника раскрыт: блик идёт первым и только у того, кто набора не знал', () => {
  assert.deepEqual(ids(of('reveal')), ['reveal', 'gates1'])
  assert.deepEqual(of('reveal')[0], { id: 'reveal', c: 'w', set: 'gates' })
  assert.deepEqual(ids(of('reveal', 'w')), ['gates1'])
  assert.deepEqual(ids(of('reveal-only')), ['reveal'])
  assert.deepEqual(of('reveal-only', 'w'), [])
  assert.ok(ids(of('gates1', 'b')).every(x => x !== 'reveal'), 'известный набор не раскрывают второй раз')
  // За одним экраном движок набор знает, но соперник его ещё не видел.
  const S = P.newGame({ sets: { w: 'gates', b: 'pause' }, hash: { w: 'f'.repeat(64) }, unlock: true, fen: MID })
  const d = { before: S, after: { ...S, shown: { w: true, b: false } }, rec: { act: { reveal: { set: 'gates' } }, c: 'w' } }
  assert.deepEqual(ids(plan({ ...d, viewer: 'b' })), ['reveal'])
  assert.deepEqual(plan({ ...d, viewer: 'w' }), [])
  // То же, когда интерфейс сам прячет чужой набор.
  const veiled = { ...data('gates1'), viewer: 'b' }
  veiled.before = { ...veiled.before, sets: { w: null, b: 'gravity' } }
  assert.deepEqual(ids(plan(veiled)), ['reveal', 'gates1', 'gatePass'])
})

test('повтор партии глазами соперника не выдаёт мину ни на одном ходу', () => {
  for (const cell of ['a2', 'b2', 'f2']) {
    const d = fakePower('charge', 0, [cell], (qq, pos) => { qq.fx = [...qq.fx, { eid: 'm', kind: 'mine', owner: 'w', of: 'b', until: 3, pid: pos.at[q(cell)] }] }, { foe: 'gates', then: 'f3e5' })()
    const seen = [plan({ ...d, viewer: 'b' })]
    let S = d.after
    for (const m of ['a7a6', 'h2h3', 'a6a5', 'g2g3', 'h7h6', 'g3g4']) { const step = go(S, { m }); seen.push(plan({ ...step, viewer: 'b' })); S = step.after }
    assert.deepEqual(seen.map(ids), [['charge0'], [], [], [], [], [], []], cell)
    assert.equal(cells({ ...seen[0][0], move: 0 }), null)
  }
})

test('слова после сцены: причина верная, времени на чтение хватает, чужая мина молчит', () => {
  assert.deepEqual(['sideClose', 'sideClose-none', 'sideClose-check'].map(k => of(k).find(x => x.id === 'sideClose').why), ['unused', 'none', 'check'])
  for (const x of CASES) {
    const lines = wordsOf(plan(build(x)))
    if (lines.length) assert.ok(readMs(lines) >= Math.max(2500, 1000 + 70 * lines.join(' ').length), x.key)
  }
  for (const k of ['parallel2', 'gift', 'boom', 'foresight2', 'sideClose-none', 'pause0', 'flame2']) assert.ok(wordsOf(of(k)).length, k)
  for (const k of ['charge0', 'charge0-foe', 'charge0-foe-first', 'end-mine']) for (const v of ['w', 'b']) assert.deepEqual(wordsOf(of(k, v)), [], k)
})

// ---------- длительность для режима «пауза» ----------
// Свой генератор: повторяемый, без Math.random, чтобы падение воспроизводилось.
const rng = seed => n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n }
const SALT = 'соль'
const hashOf = set => sha256(SALT + ':' + set)
// Ход так, как его видит одна сторона: чужие мины без клетки, нераскрытый чужой набор — null, у скрытой мины в записи нет клетки,
// мат стороне со скрытым набором ещё не виден.
const eyes = ({ before, after, rec }, color) => {
  const act = rec.c !== color && rec.act.p === 0 && (before.sets[rec.c] ?? after.sets[rec.c]) === 'charge' ? { ...rec.act, k: [null, ...rec.act.k.slice(1)] } : rec.act
  return { before: maskFor(before, color), after: { ...maskFor(after, color), result: null }, rec: { ...rec, act } }
}
// Умения пробуем, если наборы их уже дают; ошибки недописанных наборов здесь не проверяются.
function tryPower(S, c, rnd) {
  try {
    const i = S.sets[c] === 'charge' && rnd(2) ? 0 : rnd(3)
    if (!P.status(S, c)[i]?.ready) return null
    const k = []
    for (let step = 0; step < 6; step++) {
      const node = P.next(S, i, k)
      if (!node) return null
      if (node.done || (node.end && rnd(2))) return { p: i, k, ...(!S.shown[c] && { reveal: { set: S.sets[c], s: SALT } }) }
      const opts = node.sq ?? node.mv?.map(m => m.str) ?? node.opt?.map(o => o.v) ?? []
      if (!opts.length) return null
      k.push(opts[rnd(opts.length)])
    }
  } catch { return null }
  return null
}
function randomStep(S, rnd) {
  const c = P.toAct(S)
  if (S.fork) return S.fork.reply ? { c: rnd(2) } : { r: S.fork.replies[rnd(S.fork.replies.length)] }
  const withB = act => (S.side ? { ...act, b: P.legal(S.side.pos, S.side.pos.turn)[rnd(P.legal(S.side.pos, S.side.pos.turn).length)]?.str } : act)
  const gift = P.giftOptions(S)
  if (gift.length && rnd(2)) {
    const t = [gift[0].id], pos = P.giftPos(S, t), m = pos && P.legal(pos, c)[0]
    if (m) return { t, m: m.str }
  }
  if (rnd(10) < 5) { const a = tryPower(S, c, rnd); if (a) return withB(a) }
  // Взятия чаще: так чаще идёт град ударов.
  const L = P.legal(S.pos, c), caps = L.filter(m => m.cap)
  const pick = caps.length && rnd(2) ? caps : L
  return pick.length ? withB({ m: pick[rnd(pick.length)].str }) : null
}

test('sceneTime: одинаков для полного вида и для глаз каждой стороны в случайных партиях со скрытыми наборами', () => {
  const rnd = rng(20261229), names = Object.keys(SETS)
  let steps = 0, powers = 0, worst = 0
  for (let game = 0; steps < 220 && game < 200; game++) {
    const w = names[rnd(names.length)], b = names[rnd(names.length)]
    let S = P.newGame({ sets: { w, b }, hash: { w: hashOf(w), b: hashOf(b) }, unlock: true, fen: rnd(2) ? MID : undefined })
    for (let i = 0; i < 30 && !S.result; i++) {
      const act = randomStep(S, rnd)
      let r = null
      try { r = act && P.apply(S, act) } catch { r = null }
      if (!r?.S) break
      const step = { before: S, after: r.S, rec: r.rec }
      const full = sceneTime(step)
      assert.ok(full >= 0 && full <= MAX_SCENE, 'в пределах 8 с: ' + full)
      for (const c of ['w', 'b']) assert.equal(sceneTime(eyes(step, c)), full, `${JSON.stringify(r.rec.act)} глазами ${c}`)
      for (const c of ['w', 'b']) for (const m of ['loud', 'full']) assert.ok(timeline(plan({ ...step, viewer: c }), m).total <= MAX_SCENE)
      assert.equal(sceneTime(step), full, 'повторяемо')
      if (r.rec.act.p !== undefined) { powers++; assert.ok(full > 0, 'у умения есть сцена') }
      worst = Math.max(worst, full)
      steps++
      S = r.S
    }
  }
  assert.ok(steps >= 200, 'ходов ' + steps)
  console.log(`# ходов ${steps}, умений ${powers}, самая длинная очередь ${worst} мс`)
  // И все готовые случаи страницы просмотра, включая взрыв и чужую мину.
  for (const x of CASES) { const d = build(x); for (const c of ['w', 'b']) assert.equal(sceneTime(eyes(d, c)), sceneTime(d), x.key + ' глазами ' + c) }
})

test('sceneTime: классика и пустые данные дают 0 без ошибок, у умений > 0, град удлиняет сцену', () => {
  assert.equal(sceneTime({ before: Chess.fromFen(MID), after: Chess.fromFen(MID), rec: { san: 'a3' } }), 0)
  assert.equal(sceneTime({}), 0)
  assert.equal(sceneTime({ before: null, after: undefined, rec: null }), 0)
  assert.equal(sceneTime(go(start('pause', 'gates', MID), { m: 'a2a3' })), 0)
  const of2 = key => sceneTime(data(key))
  for (const x of CASES) if (build(x).rec.act.p !== undefined) assert.ok(of2(x.key) > 0, x.key)
  assert.equal(sceneTime({ ...data('pause1-foe'), viewer: 'w' }), of2('pause1-foe'), 'сторона зрителя не влияет')
  assert.equal(of2('charge0'), of2('charge0-foe'), 'своя и чужая мина — одна длительность')
  assert.ok(of2('shift0') >= of2('speed1') + DUR.loud.kill, 'снятие умением добавляет постановку гибели')
  assert.ok(of2('pause1') >= of2('speed1') + DUR.loud.smash, 'град ударов — у остановки времени')
  // Одно и то же умение у разных наборов идёт по общей длительности.
  for (const k of keys) assert.equal(DUR.loud[k + '0'], DUR.loud.pause0, k)
  for (const x of CASES) assert.ok(sceneTime(build(x)) <= MAX_SCENE, x.key)
})

test('таблица длительностей собрана из модулей: у каждой сцены есть loud и full, бюджет не превышен', () => {
  for (const id of Object.keys(SCENES)) for (const m of ['loud', 'full']) assert.ok(DUR[m][id] > 0, `${m}.${id}`)
  for (const id of Object.keys(SCENES)) assert.ok(DUR.loud[id] <= 3400, id + ' не длиннее 3,4 с')
})

test('самая длинная очередь урезается до 8 с: поздние грады убираются, первый укорачивается', () => {
  for (const list of [
    [{ id: 'reveal' }, { id: 'pause2', smash: [[1, 2, 3]] }, { id: 'boom', smash: [[4, 5]] }, { id: 'effectEnd', move: {} }],
    [{ id: 'reveal' }, { id: 'gates1' }, { id: 'gatePass', smash: [[1]] }, { id: 'boom', smash: [[1, 2]] }],
    [{ id: 'flame2', smash: [[1, 2, 3]] }, { id: 'boom', smash: [[4, 5]] }, { id: 'effectEnd' }, { id: 'effectEnd' }]
  ]) for (const m of ['loud', 'full']) {
    const { items, total } = timeline(list, m)
    assert.ok(total <= MAX_SCENE, `${m}: ${total}`)
    const gaps = items.flatMap(x => x.gaps)
    assert.ok(gaps[0] >= 800, 'первый град остаётся')
    assert.ok(gaps.every(g => g === 0 || g >= 400), 'обрезков нет: ' + gaps)
  }
  // Короткая очередь не трогается.
  assert.deepEqual(timeline([{ id: 'shift0', smash: [[1]] }]).items[0].gaps, [DUR.loud.smash])
})

test('гибель по смыслу умения: стиль у каждого умения, град у бойцов ближнего боя', () => {
  for (const k of keys) for (const i of [0, 1, 2]) {
    const id = k + i
    if (['charge2', 'foresight2', 'parallel2'].includes(id)) continue
    assert.ok(DEATH[id] === 'hit' || STYLE_NAMES.includes(DEATH[id]), id + ': ' + DEATH[id])
  }
  assert.deepEqual(Object.keys(DEATH).filter(id => DEATH[id] === 'hit').sort(), ['bubble0', 'bubble1', 'gates0', 'pause0', 'pause1', 'pause2', 'precision0', 'precision1', 'precision2', 'repair0', 'repair1', 'repair2'])
  assert.equal(of('pause2')[0].death, undefined, 'остановка времени — град ударов')
  for (const [key, style] of [['shift0', 'erase'], ['repel0', 'crash'], ['gravity1', 'crush'], ['flame0', 'burn'], ['thread0', 'strangle'], ['pack0', 'bite'], ['blade0', 'slice'], ['charge1', 'blast'], ['gates2', 'sink'], ['bubble2', 'bubble'], ['void2', 'vortex'], ['calamity2', 'bolt'], ['haze1', 'dissolve'], ['script1', 'cross'], ['bloom1', 'fade']]) {
    const [p] = of(key)
    assert.equal(p.death, style, key)
    assert.deepEqual(p.doom.map(x => x.id).sort(), [...p.kill].sort(), key + ': у каждой жертвы своя запись')
  }
  // Двойник: копия врага на выбранной клетке, своя пешка встаёт на её место.
  const [dbl] = of('parallel1')
  assert.deepEqual([dbl.death, dbl.doom[0].twin, dbl.delta.back[0].sq], ['double', q('c5'), q('c5')])
  // Толчок: враг e4 летит от слона e3 вверх по вертикали, одна свободная клетка, удар о слона e6.
  const [push] = of('repel0'), e6 = build(CASES.find(x => x.key === 'repel0')).before.pos.at[q('e6')]
  assert.deepEqual(push.doom[0], { id: push.kill[0], style: 'crash', from: q('e3'), dir: [0, 1], run: 1, stop: e6 })
  // Инверсия: удары о фигуры вплотную и о край доски.
  const inv = of('repel2')[0].doom
  assert.ok(inv.some(x => x.stop === 'edge' && x.run === 1) && inv.some(x => typeof x.stop === 'number' && x.run === 0))
  // Коллапс: центр раздавлен, притянутые разбиваются о него.
  const col = of('magnet2')[0].doom
  assert.deepEqual(col.map(x => x.style).sort(), ['crash', 'crash', 'crush'])
  // После хода: гибель от споры — растворение.
  assert.equal(of('aftermath-spore').find(x => x.id === 'aftermath').gone[0].death, 'dissolve')
  // Глазами обеих сторон план гибели один и тот же.
  for (const key of ['repel2', 'magnet2', 'charge1']) assert.deepEqual(of(key, 'w')[0].doom, of(key, 'b')[0].doom, key)
  // Гибель короче града: вставка kill вместо smash.
  assert.deepEqual(timeline([{ id: 'shift0', smash: [[1]], death: 'erase' }]).items[0].gaps, [DUR.loud.kill])
  assert.deepEqual(timeline([{ id: 'shift0', smash: [[1]], death: 'erase' }], 'full').items[0].gaps, [DUR.full.kill])
})

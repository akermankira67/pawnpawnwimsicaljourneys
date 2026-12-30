// План сцен: каждое умение даёт свою сцену, а чужая мина ничего не выдаёт.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as P from '../src/core/powers.js'
import { parseSq as q } from '../src/core/chess.js'
import { SETS } from '../src/core/sets.js'
import { plan, sceneTime, timeline, DUR, MAX_SCENE } from '../src/ui/vfx-plan.js'
import { maskFor } from '../src/core/bot.js'
import { sha256 } from '../src/core/sha256.js'
import * as Chess from '../src/core/chess.js'
import { readMs } from '../src/ui/vfx-scenes.js'
import { SCENES, wordsOf } from '../src/ui/scenes/index.js'
import { CASES, build } from '../src/ui/vfx-lab.js'

const of = (key, viewer) => { const d = build(CASES.find(x => x.key === key)); return plan({ ...d, viewer: viewer ?? d.viewer }) }
const ids = list => list.map(x => x.id)
const keys = Array.isArray(SETS) ? SETS.map(x => x.id ?? x.key) : Object.keys(SETS)
const start = (w, b, fen) => P.newGame({ sets: { w, b }, unlock: true, fen })
const go = (S, act) => { const r = P.apply(S, act); assert.ok(r?.S, 'ход принят: ' + JSON.stringify(act)); return { before: S, after: r.S, rec: r.rec } }
const MID = 'r2q1rk1/pp2bppp/2n1bn2/3p4/3P4/2N1BN2/PP2BPPP/R2Q1RK1 w - - 0 1'
const cells = x => JSON.stringify(x).match(/"(sq|squares|at|cells)":/g)

test('у каждого умения всех наборов есть сцена в плане и в наборе', () => {
  const seen = new Set(CASES.flatMap(x => ids(plan(build(x)))))
  const all = keys.flatMap(k => [0, 1, 2].map(i => k + i))
  assert.equal(all.length, keys.length * 3)
  // Случаи в CASES пока есть только для первых восьми наборов: «в плане» проверяем для них, «рисуется» — для всех
  const cased = ['pause', 'repair', 'charge', 'shift', 'foresight', 'gates', 'gravity', 'parallel']
  for (const id of all) { if (cased.includes(id.slice(0, -1))) assert.ok(seen.has(id), id + ' в плане'); assert.equal(typeof SCENES[id], 'function', id + ' рисуется') }
  for (const id of seen) assert.equal(typeof SCENES[id], 'function', id + ' рисуется')
})

test('последствия найдены в своих случаях', () => {
  for (const id of ['boom', 'boomQuiet', 'forecastHit', 'gatePass', 'doubleMove', 'forkAnswer', 'forkPick', 'gift', 'sideClose']) assert.ok(ids(of(id)).includes(id), id)
  for (const kind of ['mine', 'forecast', 'freeze', 'weight', 'anchor', 'field', 'gates', 'double']) assert.ok(of('end-' + kind).some(x => x.id === 'effectEnd' && x.kind === kind), kind)
  assert.equal(of('sideClose-check')[0].why, 'check')
})

test('обычный ход и одни и те же данные', () => {
  const step = go(start('pause', 'gates', MID), { m: 'a2a3' })
  assert.deepEqual(plan({ ...step, viewer: 'w' }), [])
  for (const x of CASES) { const d = build(x), was = JSON.stringify(d); assert.deepEqual(plan(d), plan(d)); assert.equal(JSON.stringify(d), was, x.key + ' не меняет состояние') }
})

test('чужая мина на разных пешках даёт один и тот же план без клетки', () => {
  const plans = ['a2', 'b2', 'd4', 'f2', 'h2'].map(s => plan({ ...go(start('charge', 'gates', MID), { p: 0, k: [q(s), 'f3e5'] }), viewer: 'b' }))
  for (const x of plans) assert.deepEqual(x, plans[0])
  const { move, ...rest } = plans[0][0]
  assert.equal(rest.own, false)
  assert.equal(cells(rest), null)
  assert.equal(move.to, q('e5'))
  // Так запись приходит по сети: клетка скрыта, остаётся только обязательство.
  const hidden = plan({ ...go(start('charge', 'gates', MID), { p: 0, k: [null, 'f3e5'], h: 'a'.repeat(64) }), viewer: 'b' })
  assert.deepEqual(hidden, plans[0])
  assert.equal(of('charge0')[0].sq, q('d4'))
})

test('взрыв: одна клетка при обычном взятии, две при взятии на проходе', () => {
  const two = of('boom-ep').find(x => x.id === 'boom').cells
  assert.deepEqual(two, [q('b3'), q('b4')])
  const one = of('boom').find(x => x.id === 'boom').cells
  assert.deepEqual([...new Set(one)], [q('d4')])
  assert.deepEqual(ids(of('boomQuiet')), ['boomQuiet'])
})

test('своя мина гаснет на клетке, чужая молча; открытые метки видны обоим', () => {
  assert.deepEqual(of('end-mine', 'w').filter(x => x.id === 'effectEnd').map(x => [x.own, x.sq]), [[true, q('d4')]])
  assert.deepEqual(of('end-mine', 'b'), [])
  for (const key of ['end-weight', 'end-gates', 'end-field']) {
    const [a, b] = ['w', 'b'].map(v => of(key, v).find(x => x.id === 'effectEnd'))
    assert.deepEqual([a.own, b.own], [true, false])
    assert.deepEqual({ ...a, own: 0 }, { ...b, own: 0 })
  }
})

test('после одного взятия: Откат возвращает атакующего, Вырезанный миг оставляет', () => {
  const back = of('charge2')[0].undo.flatMap(d => [...d.moved, ...d.back.map(x => ({ ...x, back: true }))])
  assert.ok(back.some(x => x.from === q('e5') && x.to === q('c6')), 'конь ушёл с e5 на c6')
  const cut = of('foresight1')[0]
  assert.equal(cut.to, q('f4'))
  assert.equal(cut.by.sq, q('e5'))
  assert.equal(cut.undo, undefined)
})

test('Развилка и Боковая линия не похожи, проход ворот знает вход и выход', () => {
  assert.equal(of('foresight2')[0].moves.length, 2)
  assert.ok(of('parallel2')[0].men.length > 20)
  const { move } = of('gatePass')[0]
  assert.deepEqual([move.to, move.exit], [q('b5'), q('g4')])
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
  const veiled = { ...build(CASES.find(x => x.key === 'gates1')), viewer: 'b' }
  veiled.before = { ...veiled.before, sets: { w: null, b: 'gravity' } }
  assert.deepEqual(ids(plan(veiled)), ['reveal', 'gates1'])
})

test('повтор партии глазами соперника не выдаёт мину ни на одном ходу', () => {
  // Состояния намеренно не очищены: в них клетка мины известна, как в общей партии за одним экраном.
  for (const cell of ['a2', 'b2', 'f2']) {
    const seen = []
    let S = start('charge', 'gates', MID)
    for (const a of [{ p: 0, k: [q(cell), 'f3e5'] }, { m: 'a7a6' }, { m: 'h2h3' }, { m: 'a6a5' }, { m: 'g2g3' }, { m: 'h7h6' }, { m: 'g3g4' }]) {
      const step = go(S, a)
      seen.push(plan({ ...step, viewer: 'b' }))
      S = step.after
    }
    assert.deepEqual(seen.map(ids), [['charge0'], [], [], [], [], [], []], cell)
    assert.equal(cells({ ...seen[0][0], move: 0 }), null)
    assert.deepEqual(Object.keys(seen[0][0]).sort(), ['c', 'id', 'move', 'own'])
  }
})

test('слова после сцены: причина верная, времени на чтение хватает, чужая мина молчит', () => {
  assert.deepEqual(['sideClose', 'sideClose-none', 'sideClose-check'].map(k => of(k).find(x => x.id === 'sideClose').why), ['unused', 'none', 'check'])
  for (const x of CASES) {
    const lines = wordsOf(plan(build(x)))
    if (lines.length) assert.ok(readMs(lines) >= Math.max(2500, 1000 + 70 * lines.join(' ').length), x.key)
  }
  for (const k of ['parallel2', 'gift', 'forecastHit', 'boom', 'foresight2', 'sideClose-none']) assert.ok(wordsOf(of(k)).length, k)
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
function randomStep(S, rnd) {
  const c = P.toAct(S)
  if (S.fork) return S.fork.reply ? { c: rnd(2) } : { r: S.fork.replies[rnd(S.fork.replies.length)] }
  const withB = act => (S.side ? { ...act, b: P.legal(S.side.pos, S.side.pos.turn)[rnd(P.legal(S.side.pos, S.side.pos.turn).length)]?.str } : act)
  const gift = P.giftOptions(S)
  if (gift.length && rnd(2)) return { t: gift[0].id }
  if (rnd(10) < 5) {
    // Мину ставим охотно: иначе взрывы в случайных партиях редки.
    const i = S.sets[c] === 'charge' && rnd(2) ? 0 : rnd(3)
    if (P.status(S, c)[i]?.ready) {
      const k = []
      for (let step = 0; step < 4; step++) {
        const node = P.next(S, i, k)
        if (!node) break
        if (node.done || (node.end && rnd(2))) return withB({ p: i, k, ...(!S.shown[c] && { reveal: { set: S.sets[c], s: SALT } }) })
        const opts = node.sq ?? node.mv?.map(m => m.str) ?? node.opt?.map(o => o.v) ?? []
        if (!opts.length) break
        k.push(opts[rnd(opts.length)])
      }
    }
  }
  // Взятия чаще: так чаще рвутся мины и идёт град ударов.
  const L = P.legal(S.pos, c), caps = L.filter(m => m.cap), pawns = caps.filter(m => S.pos.pc[m.cap]?.t === 'p')
  if (pawns.length && rnd(3)) return withB({ m: pawns[rnd(pawns.length)].str })
  const pick = caps.length && rnd(2) ? caps : L
  return pick.length ? withB({ m: pick[rnd(pick.length)].str }) : null
}

test('sceneTime: одинаков для полного вида и для глаз каждой стороны на 200+ ходах с умениями, минами и скрытыми наборами', () => {
  const rnd = rng(20261229), names = Object.keys(SETS)
  let steps = 0, booms = 0, hidden = 0, smash = 0, worst = 0
  for (let game = 0; (steps < 220 || !booms) && game < 600; game++) {
    const w = rnd(2) ? 'charge' : names[rnd(names.length)], b = rnd(2) ? 'charge' : names[rnd(names.length)]
    let S = P.newGame({ sets: { w, b }, hash: { w: hashOf(w), b: hashOf(b) }, unlock: true, fen: rnd(2) ? MID : undefined })
    for (let i = 0; i < 40 && !S.result; i++) {
      const act = randomStep(S, rnd), r = act && P.apply(S, act)
      if (!r?.S) break
      const step = { before: S, after: r.S, rec: r.rec }
      if (r.rec.act.p !== undefined || r.rec.act.x !== undefined || S.side || S.gift || S.fork || S.pos.fx.length) {
        const full = sceneTime(step)
        assert.ok(full >= 0 && full <= MAX_SCENE, 'в пределах 8 с: ' + full)
        for (const c of ['w', 'b']) assert.equal(sceneTime(eyes(step, c)), full, `${JSON.stringify(r.rec.act)} глазами ${c}`)
        // Настоящая очередь у каждого зрителя тоже не длиннее 8 с: предел держит timeline, а не только min в sceneTime.
        for (const c of ['w', 'b']) for (const m of ['loud', 'full']) assert.ok(timeline(plan({ ...step, viewer: c }), m).total <= MAX_SCENE, `${m} ${c}: ${timeline(plan({ ...step, viewer: c }), m).total}`)
        worst = Math.max(worst, full)
        assert.equal(sceneTime(step), full, 'повторяемо')
        steps++
        if (r.rec.act.x === 1) booms++
        if (!S.shown[r.rec.c]) hidden++
        if (plan({ ...step, viewer: 'w' }).some(p => p.smash)) smash++
      }
      S = r.S
    }
  }
  assert.ok(steps >= 200, 'ходов с умениями ' + steps)
  console.log(`# ходов ${steps}, взрывов ${booms}, скрытых наборов ${hidden}, градов ${smash}, самая длинная очередь ${worst} мс`)
  assert.ok(booms > 0 && hidden > 0 && smash > 0, `взрывов ${booms}, скрытых наборов ${hidden}, градов ${smash}`)
  // И все готовые случаи страницы просмотра, включая взрывы и чужую мину.
  for (const x of CASES) { const d = build(x); for (const c of ['w', 'b']) assert.equal(sceneTime(eyes(d, c)), sceneTime(d), x.key + ' глазами ' + c) }
})

test('sceneTime: классика и пустые данные дают 0 без ошибок, град удлиняет сцену', () => {
  assert.equal(sceneTime({ before: Chess.fromFen(MID), after: Chess.fromFen(MID), rec: { san: 'a3' } }), 0)
  assert.equal(sceneTime({}), 0)
  assert.equal(sceneTime({ before: null, after: undefined, rec: null }), 0)
  const step = go(start('pause', 'gates', MID), { m: 'a2a3' })
  assert.equal(sceneTime(step), 0)
  const of2 = key => sceneTime(build(CASES.find(x => x.key === key)))
  assert.equal(of2('shift2') - of2('shift2-foe'), 0, 'сторона зрителя не влияет')
  assert.equal(of2('charge0'), of2('charge0-foe'), 'своя и чужая мина — одна длительность')
  assert.ok(of2('pause1') >= of2('pause0') + DUR.loud.smash, 'взятие умением добавляет град')
  for (const x of CASES) assert.ok(sceneTime(build(x)) <= MAX_SCENE, x.key)
})

test('таблица длительностей собрана из модулей: у каждой сцены есть loud и full, бюджет не превышен', () => {
  for (const id of Object.keys(SCENES)) for (const m of ['loud', 'full']) assert.ok(DUR[m][id] > 0, `${m}.${id}`)
  for (const id of Object.keys(SCENES)) assert.ok(DUR.loud[id] <= 3400, id + ' не длиннее 3,4 с')
})

test('самая длинная очередь урезается до 8 с: поздние грады убираются, первый укорачивается', () => {
  // Самые длинные возможные сочетания: звёздное умение с тремя взятиями и взрыв чужой мины; ворота, проход со взятием и взрыв;
  // три взятия и закрытие чужой доски B. Прогноз и мина, мина и доска B вместе не бывают: это наборы одного соперника.
  for (const list of [
    [{ id: 'reveal' }, { id: 'pause2', smash: [[1], [2], [3]] }, { id: 'boom', smash: [[4, 5]] }, { id: 'effectEnd', move: {} }],
    [{ id: 'reveal' }, { id: 'gates1' }, { id: 'gatePass', smash: [[1]] }, { id: 'boom', smash: [[1, 2]] }],
    [{ id: 'pause2', smash: [[1], [2], [3]] }, { id: 'sideClose' }, { id: 'effectEnd' }]
  ]) for (const m of ['loud', 'full']) {
    const { items, total } = timeline(list, m)
    assert.ok(total <= MAX_SCENE, `${m}: ${total}`)
    const gaps = items.flatMap(x => x.gaps)
    assert.ok(gaps[0] >= 800, 'первый град остаётся')
    assert.ok(gaps.every(g => g === 0 || g >= 400), 'обрезков нет: ' + gaps)
  }
  // Короткая очередь не трогается.
  assert.deepEqual(timeline([{ id: 'shift2', smash: [[1]] }]).items[0].gaps, [DUR.loud.smash])
})

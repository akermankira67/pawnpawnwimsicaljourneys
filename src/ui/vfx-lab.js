// Просмотр сцен для разработки: готовые позиции, пауза, покадровый шаг, смена стороны. В игру не входит.
import * as P from '../core/powers.js'
import { parseSq as q } from '../core/chess.js'
import { SETS } from '../core/sets.js'
import { h } from './dom.js'
import { Board } from './board.js'
import { vfx, sfx } from './vfx.js'
import { plan, sceneTime, timeline } from './vfx-plan.js'
import { readMs } from './vfx-scenes.js'
import { wordsOf, OWNER } from './scenes/index.js'
import { effectsFor } from './power-flow.js'
import { setBadge } from './power-view.js'
import { sha256 } from '../core/sha256.js'

const MID = 'r2q1rk1/pp2bppp/2n1bn2/3p4/3P4/2N1BN2/PP2BPPP/R2Q1RK1 w - - 0 1'
const K = list => list.map(x => (typeof x === 'string' && /^[a-h][1-8]$/.test(x) ? q(x) : x))
const p = (i, ...k) => ({ p: i, k: K(k) }), W = (t, home) => ({ c: 'w', t, home })
// Случай: имя, наборы, позиция, что сыграно до, показываемое действие, глазами кого.
// showB: доска B уже на экране, когда сцена начинается (так бывает в игре, если экран открыл её раньше сцены).
const c = (key, title, w, b, acts, last, { fen = MID, lost = [], viewer = 'w', secret = false, showB = false } = {}) => ({ key, title, w, b, acts, last, fen, lost, viewer, secret, showB })
const SALT = 'соль', reveal = set => ({ reveal: { set, s: SALT } })
const EP = 'r2q1rk1/pp2bppp/2n1bn2/8/2p5/2N1BN2/PP2BPPP/R2Q1RK1 w - - 0 1'
const PAIR = '2r2rk1/pp2bppp/2n1bn2/3p4/3PP3/2N1BN2/PP2BPPP/R2Q1RK1 w - - 0 1'
const NOKNIGHT = 'r2q1rk1/pp2bppp/2n1bn2/3p4/3P4/4BN2/PP2BPPP/R2Q1RK1 w - - 0 1'
const side = ['f3e5', 'a7a6', 'h2h3', 'a6a5', p(2, 'e2d3')]

export const CASES = [
  c('pause0', 'Подготовка', 'pause', 'gravity', [], p(0, 'c3', 'c4', 'f3e5')),
  c('pause1', 'Двойной темп', 'pause', 'gravity', [], p(1, 'd1b3', 'c3d5')),
  c('pause1-foe', 'Двойной темп со взятием, вид соперника', 'pause', 'gravity', [], p(1, 'd1b3', 'c3d5'), { viewer: 'b' }),
  c('pause2', 'Длинная пауза, три шага', 'pause', 'gravity', [], p(2, 'c3', 'b5', 'c7', 'a8')),
  c('pause2-one', 'Длинная пауза, один шаг', 'pause', 'gravity', [], p(2, 'e3', 'g5')),
  c('repair0', 'Возврат', 'repair', 'gravity', ['b2b3', 'a7a6'], p(0, 'b3', 'f3e5')),
  c('repair1', 'Восстановление', 'repair', 'gravity', [], p(1, 'c2'), { lost: [W('p', 'c2')] }),
  c('repair2', 'Сборка', 'repair', 'gravity', [], p(2, 'g2', 'b1'), { lost: [W('n', 'b1')] }),
  c('charge0', 'Мина, вид владельца', 'charge', 'gravity', [], p(0, 'd4', 'f3e5')),
  c('charge0-foe', 'Мина, вид соперника', 'charge', 'gravity', [], p(0, 'd4', 'f3e5'), { viewer: 'b' }),
  c('charge0-foe-first', 'Мина первым умением: набор раскрыт', 'charge', 'gravity', [], { ...p(0, 'd4', 'f3e5'), ...reveal('charge') }, { viewer: 'b', secret: true }),
  c('reveal', 'Набор раскрыт первым умением', 'gates', 'gravity', [], { ...p(1, 'b5', 'f4', 'f3e5'), ...reveal('gates') }, { viewer: 'b', secret: true }),
  c('reveal-only', 'Набор раскрыт без хода', 'parallel', 'gravity', [], reveal('parallel'), { viewer: 'b', secret: true }),
  c('charge1', 'Подрыв', 'charge', 'gravity', [], p(1, 'e4', 'd5'), { fen: PAIR }),
  c('charge1-foe', 'Подрыв, вид соперника', 'charge', 'gravity', [], p(1, 'e4', 'd5'), { fen: PAIR, viewer: 'b' }),
  c('charge2', 'Откат', 'charge', 'gravity', ['f3e5', 'c6e5'], p(2, 'e2b5')),
  c('shift0', 'Пропуск', 'shift', 'gravity', [], p(0, 'e3', 'c5')),
  c('shift0-line', 'Пропуск по вертикали', 'shift', 'gravity', [], p(0, 'a1', 'a3')),
  c('shift1', 'Стяжка', 'shift', 'gravity', [], p(1, 'c3', 'd3', 'f3e5')),
  c('shift2', 'Разрыв', 'shift', 'gravity', [], p(2, 'd1', 'd5')),
  c('shift2-foe', 'Разрыв, вид соперника', 'shift', 'gravity', [], p(2, 'd1', 'd5'), { viewer: 'b' }),
  c('shift2-edge', 'Разрыв по крайней вертикали', 'shift', 'gravity', [], p(2, 'a1', 'a6'), { fen: '6k1/5ppp/p7/P7/8/8/5PPP/R5K1 w - - 0 1' }),
  c('shift2-corner', 'Разрыв из угла по диагонали', 'shift', 'gravity', [], p(2, 'h1', 'd5'), { fen: '6k1/5ppp/8/3p4/4P3/8/5P1P/6KB w - - 0 1' }),
  c('charge1-side', 'Подрыв рядом по горизонтали', 'charge', 'gravity', [], p(1, 'e5', 'd5'), { fen: 'r2q1rk1/pp2bppp/2n1bn2/3pP3/3P4/2N1BN2/PP2BPPP/R2Q1RK1 w - - 0 1' }),
  c('foresight0', 'Прогноз', 'foresight', 'gravity', [], p(0, 'c6', 'f3e5')),
  c('forecastHit', 'Прогноз сбылся', 'foresight', 'gravity', [p(0, 'c6', 'f3e5')], 'c6a5'),
  c('foresight1', 'Вырезанный миг', 'foresight', 'gravity', ['f3e5', 'c6e5'], p(1, 'f4', 'd4e5')),
  c('foresight2', 'Развилка: построение и раскрытие', 'foresight', 'gravity', [], p(2, 'f3e5', 'd1b3')),
  c('forkAnswer', 'Развилка: общий ответ', 'foresight', 'gravity', [p(2, 'f3e5', 'd1b3')], { r: 'd8d7' }, { viewer: 'b' }),
  c('forkPick', 'Развилка: выбор будущего', 'foresight', 'gravity', [p(2, 'f3e5', 'd1b3'), { r: 'd8d7' }], { c: 1 }),
  c('forkPick-take', 'Развилка: сбылась ветка со взятием', 'foresight', 'gravity', [p(2, 'c3d5', 'd1b3'), { r: 'a7a6' }], { c: 0 }),
  c('gates0', 'Туннель', 'gates', 'gravity', [], p(0, 'c3', 'f4')),
  c('gates1', 'Ворота', 'gates', 'gravity', [], p(1, 'b5', 'f4', 'f3e5')),
  c('gatePass', 'Проход через ворота', 'gates', 'gravity', [p(1, 'b5', 'g4', 'h2h3'), 'a7a6'], 'c3b5@'),
  c('gatePass-now', 'Ворота и сразу проход', 'gates', 'gravity', [], p(1, 'b5', 'g4', 'c3b5@')),
  c('gates2', 'Обмен', 'gates', 'gravity', [], p(2, 'f3', 'd1')),
  c('gravity0', 'Груз', 'gravity', 'pause', [], p(0, 'd8', 'f3e5')),
  c('gravity1', 'Якорь на защитнике', 'gravity', 'pause', [], p(1, 'c6', 'f3e5')),
  c('gravity2', 'Поле тяжести', 'gravity', 'pause', [], p(2, 'c5', 'f3e5')),
  c('parallel0', 'Отголосок', 'parallel', 'gravity', ['f3e5', 'a7a6'], p(0, 'e5', 'f3')),
  c('parallel1', 'Двойник', 'parallel', 'gravity', [], p(1, 'd4', 'n'), { lost: [W('n', 'b1')], fen: NOKNIGHT }),
  c('doubleMove', 'Ход двойника', 'parallel', 'gravity', [p(1, 'd4', 'n'), 'a7a6'], 'd4b5', { lost: [W('n', 'b1')], fen: NOKNIGHT }),
  c('doubleMove-take', 'Ход двойника со взятием', 'parallel', 'gravity', [p(1, 'd4', 'n'), 'a7a6'], 'd4e6', { lost: [W('n', 'b1')], fen: NOKNIGHT }),
  c('parallel2', 'Боковая линия', 'parallel', 'gravity', side.slice(0, 4), side[4]),
  c('parallel2-shown', 'Боковая линия, доска B уже видна', 'parallel', 'gravity', side.slice(0, 4), side[4], { showB: true }),
  c('gift', 'Перенос с доски B', 'parallel', 'gravity', ['f3e5', 'c6e5', p(2, 'f3h4'), { m: 'a7a6', b: 'a7a6' }, { m: 'h2h3', b: 'h2h3' }, { m: 'b7b6', b: 'b7b6' }], { t: 'h4' }),
  c('sideClose', 'Перенос не выбран', 'parallel', 'gravity', ['f3e5', 'c6e5', p(2, 'f3h4'), { m: 'a7a6', b: 'a7a6' }, { m: 'h2h3', b: 'h2h3' }, { m: 'b7b6', b: 'b7b6' }], 'b2b3'),
  c('sideClose-none', 'Переносить некого', 'parallel', 'gravity', ['h2h3', 'a7a6', p(2, 'a2a3'), { m: 'a6a5', b: 'a7a6' }, { m: 'b2b3', b: 'b2b3' }, { m: 'a5a4', b: 'a6a5' }], 'g1h1'),
  c('sideClose-check', 'Шах на доске B закрывает её', 'parallel', 'gravity', ['h2h3', 'a7a6', p(2, 'a2a3'), { m: 'a6a5', b: 'e7d6' }, { m: 'b2b3', b: 'b2b3' }], { m: 'a5a4', b: 'd6h2' }, { viewer: 'b' }),
  c('boom', 'Мина сработала', 'charge', 'gravity', [p(0, 'd4', 'h2h3')], 'c6d4', { viewer: 'b' }),
  c('boom-ep', 'Взрыв при взятии на проходе', 'charge', 'gravity', [p(0, 'b2', 'h2h3'), 'a7a6', 'b2b4'], 'c4b3', { fen: EP }),
  c('boom-pause', 'Взрыв во время паузы', 'charge', 'pause', [p(0, 'd4', 'h2h3')], p(1, 'a7a6', 'c6d4')),
  c('boomQuiet', 'Мину взял король', 'charge', 'gravity', [p(0, 'e4', 'a2a3')], 'e5e4', { fen: '8/pp6/8/4k3/4P3/8/PP6/6K1 w - - 0 1' }),
  c('end-mine', 'Мина истекла, вид владельца', 'charge', 'gravity', [p(0, 'd4', 'h2h3'), 'a7a6', 'a2a3', 'b7b6', 'b2b3'], 'h7h6'),
  c('end-forecast', 'Прогноз не сбылся', 'foresight', 'gravity', [p(0, 'c6', 'f3e5')], 'a7a6'),
  c('end-freeze', 'Запрет хода закончился', 'foresight', 'gravity', [p(0, 'c6', 'f3e5'), 'c6a5', 'h2h3'], 'a7a6'),
  c('end-weight', 'Груз снят', 'gravity', 'pause', [p(0, 'd8', 'f3e5')], 'a7a6'),
  c('end-anchor', 'Якорь снят', 'gravity', 'pause', [p(1, 'c6', 'f3e5')], 'a7a6'),
  c('end-field', 'Поле тяжести закрылось', 'gravity', 'pause', [p(2, 'c5', 'f3e5'), 'a7a6', 'h2h3'], 'b7b6'),
  c('end-gates', 'Ворота закрылись', 'gates', 'gravity', [p(1, 'b5', 'g4', 'h2h3'), 'a7a6'], 'a2a3'),
  c('end-double', 'Двойник исчез', 'parallel', 'gravity', [p(1, 'd4', 'n'), 'a7a6', 'h2h3', 'b7b6'], 'a2a3', { lost: [W('n', 'b1')], fen: NOKNIGHT })
]

const act = (S, a) => (typeof a === 'string' ? { m: a } : a.t ? { t: P.giftOptions(S).find(x => x.sq === q(a.t)).id } : a)
export function build(x) {
  // secret: набор белых этой программе ещё неизвестен, есть только хеш.
  let S = P.newGame({ sets: { w: x.secret ? null : x.w, b: x.b }, ...(x.secret && { hash: { w: sha256(SALT + ':' + x.w) } }), unlock: true, fen: x.fen, lost: x.lost }), out = null, before = null
  for (const a of [...x.acts, x.last]) {
    before = S
    out = P.apply(S, act(S, a))
    if (!out?.S) throw new Error(`${x.key}: не принято ${JSON.stringify(a)}`)
    S = out.S
  }
  return { before, after: S, rec: out.rec, viewer: x.viewer }
}

// ---------- страница ----------
const FRAME = 1000 / 60
function charsOf(S, tag) {
  if (S.fork) return S.fork.moves.map(m => {
    const at = P.chars(S.pos), go = s => { const a = q(s.slice(0, 2)), b = q(s.slice(2, 4)); at[b] = at[a]; at[a] = null }
    go(m)
    if (S.fork.reply) go(S.fork.reply)
    return at
  })[tag === 'A' ? 0 : 1]
  const pos = tag === 'A' ? S.pos : (S.side ?? S.gift)?.pos
  return pos ? P.chars(pos) : null
}

function start() {
  const board = new Board(), boardB = new Board(), pair = h('div', { class: 'pair' }, board.el), foe = h('div', { class: 'foe' }), box = h('div', { class: 'box' }, foe, pair)
  // Карточка соперника, как в панели игры: до раскрытия «Набор скрыт».
  const card = S => foe.replaceChildren(setBadge(S.sets[data.viewer === 'w' ? 'b' : 'w']))
  let now = 0, data = null, calls = 0, flipped = false, speed = 1
  const draw = (S, rec) => {
    card(S)
    const b = charsOf(S, 'B'), fx = effectsFor(S, data.viewer)
    pair.classList.toggle('two', !!b)
    if (!!b !== boardB.el.isConnected) pair.replaceChildren(...(b ? [board.el, boardB.el] : [board.el]))
    const last = rec && rec.from !== null && rec.to !== null ? { from: rec.from, to: rec.to } : null
    board.set(charsOf(S, 'A'), { animate: false, last, check: P.inCheck(S.pos, S.pos.turn) ? P.kingSq(S.pos, S.pos.turn) : null })
    board.setTag(b ? 'A' : null)
    board.setBadges(S.fork ? [] : fx.badges)
    board.setZones(S.fork ? [] : fx.zones)
    if (b) { boardB.set(b, { animate: false }); boardB.setTag('B') }
  }
  const show = i => {
    vfx.clear()
    now = (i + CASES.length) % CASES.length
    data = build(CASES[now])
    calls = 0
    for (const x of [board, boardB]) { x.set(Array(64).fill(null), { animate: false }); x.flip(flipped) }
    draw(data.before)
    if (CASES[now].showB) {
      pair.classList.add('two')
      pair.replaceChildren(board.el, boardB.el)
      boardB.set(charsOf(data.after, 'B'), { animate: false })
      boardB.setTag('B')
    }
    note.textContent = `${CASES[now].title} · глазами ${data.viewer === 'w' ? 'белых' : 'чёрных'}`
    code.textContent = JSON.stringify(plan(data), null, 1)
    list.value = now
  }
  const go = (badge = true) => { show(now); card(data.after); const done = vfx.play({ ...data, board, boardB, badge: badge ? foe.firstChild : null, settle: () => { calls++; draw(data.after, data.rec) } }); const r = vfx.dev.run; if (r) for (const a of r.time.anims) a.playbackRate = speed; return done }
  const step = d => { const r = vfx.dev.run; if (r) { r.seek(r.at() + d * FRAME) } }
  const btn = (label, onclick) => h('button', { type: 'button', onclick }, label)
  const list = h('select', { onchange: e => show(+e.target.value) }, CASES.map((x, i) => h('option', { value: String(i) }, `${x.key} · ${x.title}`)))
  const note = h('b'), code = h('pre'), line = h('input', { type: 'range', min: '0', max: '1000', value: '0', oninput: e => { const r = vfx.dev.run ?? (go(), vfx.dev.run); r?.seek(r.total * e.target.value / 1000) } }), clock = h('span')
  const pause = () => { const r = vfx.dev.run; if (!r) { go(); vfx.dev.run?.seek(0) } else r.paused ? r.resume() : r.pause() }
  document.body.append(h('main', {}, box, h('aside', {},
    h('h1', {}, 'Сцены'), list, note,
    h('div', { class: 'bar' }, btn('‹', () => show(now - 1)), btn('Показать', () => go()), btn('Пауза', pause), btn('Кадр −', () => step(-1)), btn('Кадр +', () => step(1)), btn('Пропустить', () => vfx.skip()), btn('›', () => show(now + 1))),
    line, clock,
    h('div', { class: 'bar' },
      btn('Другая сторона', () => { flipped = !flipped; show(now) }),
      h('select', { onchange: e => vfx.setMode(e.target.value) }, [['loud', 'Яркие'], ['full', 'Обычные'], ['calm', 'Спокойные']].map(([v, l]) => h('option', { value: v }, l))),
      h('label', {}, h('input', { type: 'checkbox', checked: true, onchange: e => sfx.setMuted(!e.target.checked) }), 'Звук'),
      h('select', { onchange: e => { speed = +e.target.value } }, [1, .5, .25, .1].map(x => h('option', { value: String(x) }, `×${x}`))),
      h('select', { onchange: e => { document.documentElement.dataset.board = e.target.value } }, ['mist', 'clay', 'plum', 'slate'].map(x => h('option', { value: x }, x)))),
    code)))
  vfx.dev.input = false // кнопки страницы не должны завершать сцену
  const tick = () => { const r = vfx.dev.run; clock.textContent = r ? `${Math.round(r.at())} / ${r.total} мс` : 'итог'; if (r && document.activeElement !== line) line.value = String(1000 * r.at() / r.total); requestAnimationFrame(tick) }
  tick()
  show(Math.max(0, CASES.findIndex(x => x.key === location.hash.slice(1))))
  // Ручки для автопроверки.
  // owners(i) — модули scenes/*, чьи сцены есть в случае i: по ним работает --set.
  window.lab = { owners: i => [...new Set(plan(build(CASES[i])).map(x => OWNER[x.id]))], plan, sceneTime, timeline, sfx, wordsOf, readMs, CASES, SETS, show, go, board, boardB, vfx, draw, get data() { return data }, get calls() { return calls }, flip: v => { flipped = v }, viewer: v => { data.viewer = v } }
}
if (typeof document !== 'undefined') start()

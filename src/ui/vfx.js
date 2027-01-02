// Показ эффектов: один вызов на одну запись хода. Правил не знает, партию не ждёт и не задерживает.
import { toAct } from '../core/powers.js'
import { plan, menOf, timeline, introOf, sceneTime, DUR } from './vfx-plan.js'
import { Time, Stage, Card, outline, unmark, note, readMs } from './vfx-scenes.js'
import { SCENES, SOUNDS, wordsOf } from './scenes/index.js'
import { windup, afterglow, setOf } from './vfx-loud.js'
import { historyJump, opponentSkip } from './history-jump.js'
import { stoppedTime, fastForward } from './time-effects.js'
import { sfx } from './sfx.js'

for (const [name, fn] of Object.entries(SOUNDS)) sfx.register(name, fn)

const CALM = 100 // два неподвижных кадра, с запасом на запуск и отрисовку укладываются в 150
const seen = el => !!el?.isConnected && el.offsetWidth > 0
let mode = 'loud', run = null, frozen = false
const bare = e => ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)

// Табличка после сцены висит столько, сколько нужно для чтения. Ход не держит: уходит при любом действии, новом положении на доске, новой сцене, skip и clear.
let left = null, hold = null
const wipe = () => { left?.(); left = null; hold = null }
function linger(el, board, ms) {
  const was = board.position.join(), press = e => { if (!bare(e)) wipe() }
  const watch = new MutationObserver(() => { if (!el.isConnected || board.position.join() !== was) wipe() })
  watch.observe(board.layer, { subtree: true, childList: true, attributes: true })
  // В свёрнутом окне и в паузе (обрыв связи) отсчёт ждёт; потом идёт остаток, а не всё заново.
  let timer, rest = ms, since = 0
  const stop = () => { if (since) rest -= performance.now() - since; since = 0; clearTimeout(timer) }
  const count = () => { stop(); if (!document.hidden && !frozen) { since = performance.now(); timer = setTimeout(wipe, Math.max(0, rest)) } }
  count()
  document.addEventListener('visibilitychange', count)
  if (Run.input) for (const k of ['pointerdown', 'keydown']) addEventListener(k, press, true)
  hold = count
  left = () => {
    clearTimeout(timer)
    watch.disconnect()
    document.removeEventListener('visibilitychange', count)
    for (const k of ['pointerdown', 'keydown']) removeEventListener(k, press, true)
    el.remove()
  }
}
const calm = () => mode === 'calm' || matchMedia('(prefers-reduced-motion: reduce)').matches

class Run {
  constructor(settle) {
    this.settle = settle
    this.time = new Time()
    this.stages = []
    this.paused = false
    this.total = 0
    this.promise = new Promise(done => { this.done = done })
  }
  stage(board, men) { const s = new Stage(board, men, this.time); this.stages.push(s); return s }
  build({ before, after, board, boardB, badge, lock }, list) {
    const live = b => seen(b?.el)
    // Карточка набора соперника: блик раскрытия и щелчок его мины.
    const card = seen(badge) && list.some(p => p.id === 'reveal' || ((p.id === 'charge0' || p.id === 'charge2') && !p.own)) ? new Card(badge, this.time) : null
    if (card) this.stages.push(card)
    const men = menOf(before, 'B'), B = live(boardB) ? boardB : null
    if (calm()) {
      // Кадр до и кадр после, обведены только затронутые клетки.
      const last = list.some(p => p.id === 'sideClose' || p.id === 'gift' || p.id === 'forkPick')
      const A1 = this.stage(board, menOf(before)), A2 = this.stage(board, menOf(after)), half = CALM / 2, pairs = [[A1, A2]]
      if (B && men) pairs.push([this.stage(B, men), this.stage(B, last ? men : menOf(after, 'B') ?? men)])
      for (const [a, b] of pairs) {
        this.time.at(a.root, 'opacity', half, 0)
        this.time.at(b.root, 'opacity', 0, 0).at(b.root, 'opacity', half, 1)
      }
      outline(A1, list, 0, half, pairs[1]?.[0])
      outline(A2, list, half, CALM, pairs[1]?.[1])
      card?.still(list, CALM)
      if (!before.fork) unmark(A1, before.pos, after.pos, list, half)
      return CALM
    }
    const bomb = list.at(-1)
    if (bomb?.id === 'chargeAfter') {
      const prior = list.slice(0,-1)
      let at = 0
      if (prior.length) {
        const pos = {...after.pos,at:Array(64).fill(0),pc:{...after.pos.pc}}
        for (const m of bomb.frames[0]) {
          pos.at[m.sq] = m.id
          pos.pc[m.id] = {...pos.pc[m.id],t:m.ch.toLowerCase(),c:m.ch === m.ch.toLowerCase() ? 'b':'w'}
        }
        at = this.build({before,after:{...after,pos},board,boardB,badge,lock},prior)
        this.time.frame()
        for (const s of this.stages) if (s.root) this.time.at(s.root,'opacity',at,0)
      }
      const A = this.stage(board,bomb.move ? menOf(before) : bomb.frames[0])
      this.time.show(A.root,at,null)
      if (bomb.move) { A.move(bomb.move,at,180); at+=240 }
      const end = SCENES.chargeAfter(A,bomb,at)
      this.bombRate = Math.max(1,end/8000)
      return end
    }
    const stopped = list.find(p => /^pause[012]$/.test(p.id) && !p.own)
    if (stopped) {
      const budget = timeline(list, mode).total
      const total = lock ? budget : Math.min(budget, 2970)
      this.time.frame()
      stoppedTime(this.stage(board, []), menOf(before), menOf(after), total)
      if (B && men) stoppedTime(this.stage(B, []), men, menOf(after, 'B') ?? men, total, false)
      // Раскрытие набора остаётся на карточке. Никаких движений или ударов на доске.
      if (card && list.some(p => p.id === 'reveal')) card.still(list, total)
      return total
    }
    const A = this.stage(board, menOf(before)), side = B && (men || list.some(p => p.id === 'parallel2')) ? this.stage(B, men ?? []) : null
    // Фигуру уже перетащили на место: не возвращаем её ради повтора движения.
    const dropped = board.justDropped, T = this.time, { items, total } = timeline(list, mode), k = DUR[mode].k
    T.mode = mode
    this.slack = []
    let saved = 0
    for (const { p, t0: planned, d, gaps, scale } of items) {
      const t0 = planned - saved
      if (dropped && p.move && p.move.from === dropped.s && p.move.exit === undefined && !p.move.hold && list[0] === p && ['effectEnd', 'sideClose', 'boomQuiet'].includes(p.id)) A.jump(p.move.id, p.move.to, 0)
      const skip = !p.own && /^foresight[012]$/.test(p.id)
      if (skip || /^speed[012]$/.test(p.id)) {
        T.frame()
        A.item = null
        A.lens = []
        A.used = []
        const e = skip ? opponentSkip(A, p, t0) : fastForward(A, p, t0, d)
        const left = Math.max(0, Math.round(t0 + d - e))
        this.slack.push({ id: p.id, left })
        // В свободном показе и истории не ждём остаток сетевого бюджета.
        if (!lock) saved += left
        continue
      }
      const intro = introOf(p, mode), big = intro && p.id.endsWith('2')
      T.frame()
      const held = intro ? windup(A, p, t0, t0 + intro, { mode, card, star: big }) : {}
      // Сама постановка: в своих мс, медленнее в k раз, с градом ударов там, где умение снимает фигуру.
      A.item = p
      A.lens = [...gaps]
      A.used = []
      T.frame(t0 + intro, scale ?? k)
      const e = T.map(SCENES[p.id](A, p, t0 + intro, side, card))
      T.frame()
      A.item = null
      // Хвост заполняет остаток отведённого времени. У угасаний меток хвоста нет: они идут вместе.
      this.slack.push({ id: p.id, left: Math.round(t0 + d - e) })
      if (p.id !== 'effectEnd' && p.id !== 'reveal') afterglow(A, p, Math.min(e, t0 + d), t0 + d, { mode, held })
      else if (held.veil) T.at(held.veil, 'opacity', t0 + d, 0)
    }
    const end = Math.max(total - saved, ...items.filter(x => x.p.id === 'reveal').map(x => x.d), 1)
    shake(T, end)
    return end
  }
  play(total, rate = 1, reverse = false) {
    this.time.build(total, rate * (this.bombRate ?? 1), reverse)
    this.total = this.time.end
    this.time.start()
    this.sound(0)
    this.wait(this.total)
    this.t0 = performance.now()
    // lock — режим «пауза»: нажатие не пропускает сцену, пока стоят часы.
    this.stop = e => { if (!bare(e) && !(this.lock && this.at() < this.lock - 1)) this.finish() }
    this.hide = () => { if (document.hidden) this.finish(true) }
    if (Run.input) for (const k of ['pointerdown', 'keydown']) addEventListener(k, this.stop, true)
    document.addEventListener('visibilitychange', this.hide)
  }
  // Таймер — запасной: в свёрнутом окне анимации стоят.
  wait(ms) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.finish(true), ms + 150)
    this.time.anims[0]?.finished.then(() => { if (!this.paused) this.finish(true) }, () => {})
  }
  sound(from) { this.voice?.stop(); this.voice = mode === 'calm' ? null : sfx.play(this.time.events.filter(e => e.type === 'sound'), from, mode) }
  pause() { if (!this.paused) { this.now = this.at(); this.seek(this.now) } }
  at() { return this.paused ? this.now : Math.min(this.total, Number(this.time.anims[0]?.currentTime ?? 0)) }
  seek(t) { clearTimeout(this.timer); this.voice?.stop(); this.paused = true; this.now = Math.min(this.total, Math.max(0, t)); this.time.seek(this.now) }
  resume() { if (this.paused) { this.paused = false; this.time.start(this.now); this.sound(this.now); this.wait(this.total - this.now) } }
  // Единственное место, где рисуется итог и убирается всё лишнее.
  // whole — сцена дошла до конца сама, тогда после неё остаётся табличка со словами.
  finish(whole = false) {
    if (this.over) return
    this.over = true
    if (run === this) run = null
    clearTimeout(this.timer)
    if (this.stop) for (const k of ['pointerdown', 'keydown']) removeEventListener(k, this.stop, true)
    if (this.hide) document.removeEventListener('visibilitychange', this.hide)
    try { this.settle?.() } catch (e) { console.error(e) } finally {
      this.voice?.stop()
      this.time.stop()
      for (const s of this.stages) s.root.remove()
      this.stages = []
      if (whole) try { this.say?.() } catch (e) { console.error(e) }
      this.done()
    }
  }
}
Run.input = true

export const vfx = {
  get active() { return !!run },
  get mode() { return mode },
  // 'loud' — яркие (по умолчанию), 'full' — обычные, 'calm' — спокойные: два кадра без звука.
  setMode(v) { mode = v === 'calm' || v === 'full' ? v : 'loud'; if (mode === 'calm') run?.finish() },
  play(o) {
    wipe()
    run?.finish()
    const r = new Run(o.settle)
    try {
      if (o.jump) {
        if (calm() || document.hidden || !seen(o.board.el)) { r.finish(); return r.promise }
        run = r
        r.play(historyJump(r.stage(o.board, []), o.jump, o.reverse))
        return r.promise
      }
      const list = plan(o).filter(p => p.id !== 'reveal' || seen(o.badge))
      const lines = wordsOf(list)
      // Место для таблички считаем после settle: доска уже стоит в итоге и своего размера.
      if (!o.reverse && lines.length) r.say = () => { if (seen(o.board.el)) linger(note(o.board, lines, list, menOf(o.after), toAct(o.after)), o.board, readMs(lines)) }
      if (!list.length || document.hidden || !o.board.el.isConnected) { r.finish(true); return r.promise }
      run = r
      if (o.lock) r.lock = sceneTime(o)
      r.play(r.build(o, list), o.historyStops && !calm() && !o.lock ? 2 : 1, o.reverse)
      if (frozen) r.pause()
    } catch (e) {
      console.error('Эффект не показан', e)
      r.finish()
    }
    return r.promise
  },
  skip() { wipe(); run?.finish() },
  // Обрыв связи в режиме паузы: сцена, её звук, тряска и отсчёт таблички замирают и потом идут с того же места.
  // Повторы безопасны, skip и clear работают и в паузе, settle по-прежнему ровно один раз.
  pause() { if (frozen) return; frozen = true; run?.pause(); hold?.() },
  resume() { if (!frozen) return; frozen = false; run?.resume(); hold?.() },
  get paused() { return frozen },
  clear() { wipe(); run?.finish() },
  // Только для страницы просмотра.
  dev: {
    get run() { return run },
    set input(v) { Run.input = v }
  }
}
export const { play, skip, clear, setMode } = vfx
export { sfx, sceneTime }

// Тряска: события quake превращаются в ключевые кадры. on: 'board' — вся доска (град ударов, до 0,15 клетки),
// 'deco' — только слои рисунка без фигур и координат (до 0,04 клетки). Амплитуда в долях клетки.
// Что двигаем при 'board': слои самой доски (клетки, метки) и слои внутри SVG сцены — фигуры и рисунок. Рамка с обрезкой
// стоит. Сам блок .vfx не двигаем никогда: его сдвиг в Chromium то и дело раздувал память до гигабайтов (журнал MEGACOOK,
// серии по 8 попыток: блок трясётся — 3/8 падений, не трясётся — 0/8).
function shake(T, total) {
  const per = new Map()
  const add = (el, unit, e) => { if (!el) return; if (!per.has(el)) per.set(el, { unit, list: [] }); per.get(el).list.push(e) }
  for (const e of T.events) if (e.type === 'quake') {
    const S = e.stage
    // Внутри SVG единица — 100 на клетку; у слоёв доски — пиксели клетки на момент сборки.
    for (const el of [S.ground, S.trail, S.air]) add(el, 100, e)
    if (e.on !== 'board') continue
    add(S.crew, 100, e)
    const cell = S.board.el.offsetWidth / 8
    for (const el of S.board.el.children) if (el !== S.root && !el.classList.contains('vfx') && !el.classList.contains('vfx-note')) add(el, cell, e)
    for (const el of S.root.children) if (el.tagName !== 'svg') add(el, cell, e)
  }
  let seed = 7
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1
  // Одна случайная дорожка на всё: слои трясутся в ногу, иначе доска «расслаивается».
  const all = [...per.values()].flatMap(x => x.list), marks = [...new Set(all.flatMap(e => { const out = []; for (let t = e.t; t <= e.t + e.dur; t += 33) out.push(Math.round(t)); out.push(Math.round(e.t + e.dur)); return out }))].filter(t => t <= total).sort((a, b) => a - b)
  const path = marks.map(t => [t, rnd(), rnd() * .7])
  for (const [el, { unit, list }] of per) {
    const power = t => Math.max(0, ...list.map(e => (t >= e.t && t < e.t + e.dur ? e.amp * (1 - (t - e.t) / e.dur) : 0)))
    // Один ключ на отметку, между ними — плавно.
    const keys = T.keys(el, 'translate'), px = unit === 100 ? v => (v * 100).toFixed(2) : v => Math.trunc(v * unit) // к нулю: целый пиксель не превышает настоящую амплитуду на маленькой доске
    if (!keys.length) keys.push({ t: 0, v: '0px 0px' })
    for (const [t, x, y] of path) {
      if (t < keys.at(-1).t) continue
      const a = power(t)
      keys.push({ t, v: a ? `${px(x * a)}px ${px(y * a)}px` : '0px 0px' })
    }
  }
}
export default vfx


// Показ эффектов: один вызов на одну запись хода. Правил не знает, партию не ждёт и не задерживает.
import { plan, menOf } from './vfx-plan.js'
import { Time, Stage, Card, SCENES, outline, unmark, note } from './vfx-scenes.js'

const CALM = 110, NOTE = 2000 // два неподвижных кадра, с запасом на запуск и отрисовку укладываются в 150; табличка с причиной остаётся после них до двух секунд
const seen = el => !!el?.isConnected && el.offsetWidth > 0
let mode = 'full', run = null
const bare = e => ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)

// Табличка после сцены. Ход не держит: уходит при любом действии, новом положении на доске, новой сцене, skip и clear.
let left = null
const wipe = () => { left?.(); left = null }
function linger(el, board) {
  const was = board.position.join(), press = e => { if (!bare(e)) wipe() }
  const watch = new MutationObserver(() => { if (!el.isConnected || board.position.join() !== was) wipe() })
  watch.observe(board.layer, { subtree: true, childList: true, attributes: true })
  const timer = setTimeout(wipe, NOTE)
  if (Run.input) for (const k of ['pointerdown', 'keydown']) addEventListener(k, press, true)
  left = () => {
    clearTimeout(timer)
    watch.disconnect()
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
  build({ before, after, board, boardB, badge }, list) {
    const live = b => seen(b?.el)
    // Карточка набора соперника: блик раскрытия и щелчок его мины.
    const card = seen(badge) && list.some(p => p.id === 'reveal' || (p.id === 'charge0' && !p.own)) ? new Card(badge, this.time) : null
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
      this.note = note(board, list)
      this.board = board
      if (!before.fork) unmark(A1, before.pos, after.pos, list, half)
      return CALM
    }
    const A = this.stage(board, menOf(before)), side = B && (men || list.some(p => p.id === 'parallel2')) ? this.stage(B, men ?? []) : null
    // Фигуру уже перетащили на место: не возвращаем её ради повтора движения.
    const dropped = board.justDropped
    let t = 0, end = 0
    for (const p of list) {
      if (dropped && p.move && p.move.from === dropped.s && p.move.exit === undefined && !p.move.hold && list[0] === p && ['effectEnd', 'forecastHit', 'sideClose', 'boomQuiet'].includes(p.id)) A.jump(p.move.id, p.move.to, 0)
      const e = SCENES[p.id](A, p, t, side, card)
      end = Math.max(end, e)
      // Угасания меток идут одновременно: после хода, если он есть.
      if (p.id === 'effectEnd') t = p.move ? t + 150 : t
      else t = e
    }
    return Math.max(1, Math.round(end))
  }
  play(total) {
    this.total = total
    this.time.build(total)
    this.time.start()
    this.wait(total)
    this.stop = e => { if (!bare(e)) this.finish() }
    this.hide = () => { if (document.hidden) this.finish() }
    if (Run.input) for (const k of ['pointerdown', 'keydown']) addEventListener(k, this.stop, true)
    document.addEventListener('visibilitychange', this.hide)
  }
  // Таймер — запасной: в свёрнутом окне анимации стоят.
  wait(ms) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.finish(true), ms + 150)
    this.time.anims[0]?.finished.then(() => { if (!this.paused) this.finish(true) }, () => {})
  }
  pause() { if (!this.paused) { this.now = this.at(); this.seek(this.now) } }
  at() { return this.paused ? this.now : Math.min(this.total, Number(this.time.anims[0]?.currentTime ?? 0)) }
  seek(t) { clearTimeout(this.timer); this.paused = true; this.now = Math.min(this.total, Math.max(0, t)); this.time.seek(this.now) }
  resume() { if (this.paused) { this.paused = false; this.time.start(this.now); this.wait(this.total - this.now) } }
  // Единственное место, где рисуется итог и убирается всё лишнее.
  // whole — сцена дошла до конца сама, тогда табличка с причиной ещё остаётся.
  finish(whole = false) {
    if (this.over) return
    this.over = true
    if (run === this) run = null
    clearTimeout(this.timer)
    if (this.stop) for (const k of ['pointerdown', 'keydown']) removeEventListener(k, this.stop, true)
    if (this.hide) document.removeEventListener('visibilitychange', this.hide)
    try { this.settle?.() } catch (e) { console.error(e) } finally {
      this.time.stop()
      for (const s of this.stages) s.root.remove()
      this.stages = []
      if (this.note) { if (whole && !document.hidden && this.note.isConnected) linger(this.note, this.board); else this.note.remove() }
      this.done()
    }
  }
}
Run.input = true

export const vfx = {
  get active() { return !!run },
  setMode(v) { mode = v === 'calm' ? 'calm' : 'full'; if (mode === 'calm') run?.finish() },
  play(o) {
    wipe()
    run?.finish()
    const r = new Run(o.settle)
    try {
      const list = plan(o).filter(p => p.id !== 'reveal' || seen(o.badge))
      if (!list.length || document.hidden || !o.board.el.isConnected) { r.finish(); return r.promise }
      run = r
      r.play(r.build(o, list))
    } catch (e) {
      console.error('Эффект не показан', e)
      r.finish()
    }
    return r.promise
  },
  skip() { wipe(); run?.finish() },
  clear() { wipe(); run?.finish() },
  // Только для страницы просмотра.
  dev: {
    get run() { return run },
    set input(v) { Run.input = v }
  }
}
export const { play, skip, clear, setMode } = vfx
export default vfx

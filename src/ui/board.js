// Доска: рисует позицию и превращает мышь, касания и клавиши в ходы. Правил не знает.
import { h } from './dom.js'
import { pieceSvg, pieceName } from './pieces.js'
import { effectIcon } from './power-icons.js'
import { name, colorOf, fileOf, rankOf, sq } from '../core/chess.js'

const STILL = { canPick: () => false, targets: () => [], tryMove: () => false, cancel() {} } // доска только для показа
const HELP = 'Шахматная доска. Стрелки перемещают курсор, Enter выбирает фигуру и клетку.'
let boards = 0 // номера узоров svg: на экране может быть две доски

export class Board {
  // ctl: canPick(from) → bool, targets(from) → [клетка], tryMove(from, to), cancel() → сброс предхода
  constructor(ctl = STILL) {
    this.ctl = ctl
    this.uid = 'bd' + ++boards
    this.pick = null
    this.badges = []
    this.zones = []
    this.diff = []
    this.tag = null
    this.flipped = false
    this.pieces = []
    this.position = Array(64).fill(null)
    this.selected = null
    this.marks = new Map()
    this.cursor = 12
    this.squares = h('div', { class: 'squares' })
    this.cells = []
    for (let i = 0; i < 64; i++) this.cells.push(h('div', { class: 'cell ' + ((fileOf(i) + rankOf(i)) & 1 ? 'light' : 'dark') }))
    this.layer = h('div', { class: 'layer' })
    this.arrows = h('div', { class: 'arrows' })
    this.over = h('div', { class: 'over' })
    this.under = h('div', { class: 'fx-under', 'aria-hidden': 'true' }) // узоры и рамки под фигурами
    this.fx = h('div', { class: 'fx' }) // значки и подписи над фигурами
    this.aim = h('div', { class: 'fx-aim', 'aria-hidden': 'true' }) // скобка и зона под указателем или курсором
    this.aimed = null // клетка под указателем при выборе цели
    this.spot = h('div', { class: 'fx-spot', 'aria-hidden': 'true' }) // курсор клавиатуры при выборе цели
    this.el = h('div', { class: 'board', tabindex: '0', role: 'application', 'aria-label': HELP }, this.squares, this.under, this.aim, this.layer, this.fx, this.spot, this.arrows, this.over)
    this.say = h('div', { class: 'sr', 'aria-live': 'polite' })
    this.el.addEventListener('pointerdown', e => this.down(e))
    this.el.addEventListener('pointermove', e => this.moveDrag(e))
    this.el.addEventListener('pointerup', e => this.up(e))
    this.el.addEventListener('pointercancel', () => { this.drop(); this.point(null) })
    this.el.addEventListener('pointerleave', () => this.point(null))
    this.el.addEventListener('focus', () => this.drawAim())
    this.el.addEventListener('blur', () => this.drawAim())
    this.el.addEventListener('contextmenu', e => e.preventDefault())
    // Windows начинает родное перетаскивание и выделение текста (координат) поверх нашего: запрещаем оба
    this.el.addEventListener('dragstart', e => e.preventDefault())
    this.el.addEventListener('selectstart', e => e.preventDefault())
    this.el.addEventListener('keydown', e => this.key(e))
    this.layout()
  }

  xy(s) { return this.flipped ? [7 - fileOf(s), rankOf(s)] : [fileOf(s), 7 - rankOf(s)] }
  place(el, s) { const [x, y] = this.xy(s); el.style.transform = `translate(${x * 100}%, ${y * 100}%)` }
  layout() {
    const order = [...Array(64).keys()].sort((a, b) => { const A = this.xy(a), B = this.xy(b); return A[1] - B[1] || A[0] - B[0] })
    this.squares.replaceChildren(...order.map(s => {
      const [x, y] = this.xy(s), c = this.cells[s]
      c.replaceChildren(...[x === 0 && h('i', { class: 'rank' }, rankOf(s) + 1), y === 7 && h('i', { class: 'file' }, name(s)[0])].filter(Boolean))
      return c
    }))
    for (const p of this.pieces) this.place(p.el, p.s)
    this.place(this.spot, this.cursor)
    this.drawMarks()
    this.drawFx()
  }
  flip(v = !this.flipped) { if (v !== this.flipped) { this.flipped = v; this.closePromotion(); this.layout() } }

  // Переставляет существующие фигуры, чтобы ход был виден как движение.
  set(position, { animate = true, ids = null, last = null, check = null, premove = null } = {}) {
    const old = this.pieces, keep = [], free = []
    const need = new Set(position.flatMap((p, i) => (p ? [i] : [])))
    // В истории несколько одинаковых фигур могут сменить места за одну очередь.
    // Сверяем и неподвижные клетки: на них могла прийти другая фигура.
    const tracked = ids && this.ids
    const matches = (p, s) => p.p === position[s] && (!tracked || this.ids[p.s] === ids[s])
    for (const p of old) {
      if (need.has(p.s) && matches(p, p.s)) {
        if (!animate) p.el.classList.add('still')
        keep.push(p)
        need.delete(p.s)
      } else free.push(p)
    }
    for (const s of need) {
      const ch = position[s]
      let i = !tracked && last && last.to === s ? free.findIndex(p => p.p === ch && p.s === last.from) : -1
      if (i < 0) i = free.findIndex(p => matches(p, s))
      let p
      if (i >= 0) [p] = free.splice(i, 1)
      else { p = { p: ch, el: h('div', { class: 'piece', html: pieceSvg(ch) }) }; this.layer.append(p.el) }
      p.el.classList.toggle('still', !animate || p.s === undefined || p === this.justDropped)
      p.s = s
      this.place(p.el, s)
      keep.push(p)
    }
    for (const p of free) p.el.remove()
    this.justDropped = null
    if (this.drag && !keep.includes(this.drag.piece)) this.drop()
    this.pieces = keep
    this.statusArt()
    this.position = position
    this.ids = ids
    if (this.badges.some(b => b.kind === 'gates')) this.drawFx()
    this.hl = { last, check, premove }
    if (this.selected !== null && !this.ctl.canPick(this.selected)) this.selected = null
    this.paint()
  }

  paint() {
    this.place(this.spot, this.cursor)
    const { last, check, premove } = this.hl ?? {}
    const targets = this.selected === null ? [] : this.ctl.targets(this.selected)
    this.cells.forEach((c, s) => {
      c.classList.toggle('last', !!last && (last.from === s || last.to === s))
      c.classList.toggle('check', check === s)
      c.classList.toggle('pre', !!premove && (premove.from === s || premove.to === s))
      c.classList.toggle('sel', this.selected === s)
      c.classList.toggle('dot', targets.includes(s) && !this.position[s])
      c.classList.toggle('ring', targets.includes(s) && !!this.position[s])
      c.classList.toggle('cursor', this.cursor === s)
    })
  }
  // Доступ для эффектов: рисунок фигуры и значки на клетке. Поведения не меняют.
  pieceEl(s) { return this.pieces.find(p => p.s === s)?.el ?? null }
  badgeEl(s) { const [x, y] = this.xy(s), at = `translate(${x * 100}%, ${y * 100}%)`; return [...this.fx.children].find(el => el.classList.contains('fx-cell') && el.style.transform === at) ?? null }
  clear() { this.selected = null; this.drop(); this.closePromotion(); this.marks.clear(); this.drawMarks(); this.paint() }

  at(e) {
    const r = this.el.getBoundingClientRect()
    const x = Math.floor(((e.clientX - r.left) / r.width) * 8), y = Math.floor(((e.clientY - r.top) / r.height) * 8)
    if (x < 0 || y < 0 || x > 7 || y > 7) return null
    return this.flipped ? sq(7 - x, y) : sq(x, 7 - y)
  }
  down(e) {
    if (this.over.contains(e.target)) return
    const s = this.at(e)
    if (s === null) return
    if (this.pick) { if (e.button === 0) { this.cursor = s; this.pressed = s; this.paint(); this.point(s) } return }
    if (e.button === 2) { this.markFrom = s; this.drop(); return }
    if (e.button !== 0) return
    this.cursor = s
    if (this.marks.size) { this.marks.clear(); this.drawMarks() }
    if (this.selected !== null && s !== this.selected && this.ctl.targets(this.selected).includes(s)) {
      const from = this.selected
      this.selected = null
      this.ctl.tryMove(from, s)
      return this.paint()
    }
    if (!this.ctl.canPick(s)) { this.selected = null; this.ctl.cancel(); return this.paint() }
    const again = this.selected === s
    this.selected = s
    const piece = this.pieces.find(p => p.s === s)
    if (piece) {
      this.drag = { piece, from: s, again, x: e.clientX, y: e.clientY, moved: false }
      this.el.setPointerCapture(e.pointerId)
    }
    this.paint()
  }
  moveDrag(e) {
    if (this.pick) {
      this.point(this.at(e))
      return
    }
    const d = this.drag
    if (!d) return
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return
    d.moved = true
    const r = this.el.getBoundingClientRect(), c = r.width / 8
    d.piece.el.classList.add('drag')
    d.piece.el.style.transform = `translate(${e.clientX - r.left - c / 2}px, ${e.clientY - r.top - c / 2}px)`
    const s = this.at(e)
    this.cells.forEach((el, i) => el.classList.toggle('hover', i === s))
  }
  up(e) {
    if (this.pick) {
      const s = this.at(e), same = e.button === 0 && s !== null && s === this.pressed && !this.over.contains(e.target)
      this.pressed = null
      if (same) this.choose(s)
      return
    }
    if (e.button === 2 && this.markFrom !== undefined) {
      const to = this.at(e)
      if (to !== null) { const k = this.markFrom + '-' + to; this.marks.has(k) ? this.marks.delete(k) : this.marks.set(k, [this.markFrom, to]); this.drawMarks() }
      this.markFrom = undefined
      return
    }
    const d = this.drag
    if (!d) return
    const to = this.at(e)
    if (d.moved && to !== null && to !== d.from && this.ctl.targets(d.from).includes(to)) {
      this.selected = null
      d.piece.el.classList.remove('drag')
      d.piece.el.classList.add('still')
      this.place(d.piece.el, to)
      this.justDropped = d.piece
      this.drag = null
      if (!this.ctl.tryMove(d.from, to)) { this.justDropped = null; this.place(d.piece.el, d.piece.s) }
    } else {
      this.drop()
      if (d.again && !d.moved) this.selected = null
    }
    this.cells.forEach(el => el.classList.remove('hover'))
    this.paint()
  }
  drop() {
    if (!this.drag) return
    const { piece } = this.drag
    piece.el.classList.remove('drag', 'still')
    this.place(piece.el, piece.s)
    this.drag = null
    this.cells.forEach(el => el.classList.remove('hover'))
  }
  choose(s) { if (this.pick?.squares.includes(s)) this.pick.onPick?.(s) }
  key(e) {
    if (e.target !== this.el) return
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]
    if (step) {
      const k = this.flipped ? -1 : 1, f = fileOf(this.cursor) + step[0] * k, r = rankOf(this.cursor) + step[1] * k
      if (f >= 0 && f < 8 && r >= 0 && r < 8) this.cursor = sq(f, r)
      const p = this.position[this.cursor]
      this.say.textContent = name(this.cursor) + (p ? `, ${colorOf(p) === 'w' ? 'белые' : 'чёрные'}, ${pieceName(p)}` : ', пусто') + this.fxText(this.cursor)
    } else if (this.pick) {
      this.aimed = null
      // Escape и прочие клавиши при выборе цели достаются экрану.
      if (e.key !== 'Enter' && e.key !== ' ') return
      if (!e.repeat) this.choose(this.cursor)
    } else if (e.key === 'Enter' || e.key === ' ') {
      const s = this.cursor
      if (this.selected !== null && this.ctl.targets(this.selected).includes(s)) { const from = this.selected; this.selected = null; this.ctl.tryMove(from, s) }
      else this.selected = this.selected !== s && this.ctl.canPick(s) ? s : null
    } else if (e.key === 'Escape') { this.selected = null; this.closePromotion(); this.ctl.cancel() }
    else return
    e.preventDefault()
    e.stopPropagation()
    if (step) this.aimed = null
    this.paint()
    this.drawAim()
  }

  drawMarks() {
    const mid = s => this.xy(s).map(v => v * 100 + 50)
    let out = ''
    for (const [a, b] of this.marks.values()) {
      const [x1, y1] = mid(a), [x2, y2] = mid(b)
      if (a === b) { out += `<circle cx="${x1}" cy="${y1}" r="43"/>`; continue }
      const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len
      const p = (d, w) => `${x1 + ux * d - uy * w} ${y1 + uy * d + ux * w}`
      out += `<path d="M${p(30, 7)}L${p(len - 32, 7)}L${p(len - 32, 22)}L${p(len - 2, 0)}L${p(len - 32, -22)}L${p(len - 32, -7)}L${p(30, -7)}Z"/>`
    }
    this.arrows.innerHTML = `<svg viewBox="0 0 800 800" aria-hidden="true">${out}</svg>`
  }

  // ---------- режим «С наборами» ----------
  // Выбор цели: доступны только squares, chosen — уже выбранные по порядку. null возвращает обычные ходы.
  // preview(sq) → [клетки]: что накроет выбор этой клетки, видно под указателем и курсором.
  setPick(v) {
    this.drop()
    this.selected = null
    this.markFrom = undefined
    if (!v) this.pressed = null
    this.pick = v ? { squares: v.squares ?? [], chosen: v.chosen ?? [], onPick: v.onPick, preview: v.preview } : null
    if (!v) this.aimed = null
    this.el.classList.toggle('picking', !!v)
    this.el.classList.toggle('can', !!v && this.pick.squares.includes(this.aimed))
    this.cells.forEach(el => el.classList.remove('hover'))
    this.paint()
    this.drawFx()
  }
  point(s) {
    if (!this.pick || s === this.aimed) return
    this.aimed = s
    this.el.classList.toggle('can', this.pick.squares.includes(s))
    this.drawAim()
  }
  previewOf(s) { return this.pick?.squares.includes(s) ? (this.pick.preview?.(s) ?? []).filter(x => Number.isInteger(x) && x >= 0 && x < 64) : [] }
  // Уголки клетки; у угла с подписью координаты — разрыв под неё.
  corners(s, pad, arm) {
    const [x, y] = this.xy(s), a = pad, b = 100 - pad
    const c = (px, py, sx, sy) => `M${x * 100 + px} ${y * 100 + py + arm * sy}v${-arm * sy}h${arm * sx}`
    const gap = (px, py, k) => `M${x * 100 + px + 24 * k} ${y * 100 + py}h${12 * k}M${x * 100 + px} ${y * 100 + py + 24 * k}v${12 * k}`
    return (x > 0 ? c(a, a, 1, 1) : gap(a, a, 1)) + c(b, a, -1, 1) + c(a, b, 1, -1) + (y < 7 ? c(b, b, -1, -1) : gap(b, b, -1))
  }
  // Внешний контур набора клеток.
  outline(squares) {
    const cells = squares.map(s => this.xy(s)), has = (x, y) => cells.some(c => c[0] === x && c[1] === y)
    let edge = ''
    for (const [x, y] of cells) {
      if (!has(x, y - 1)) edge += `M${x * 100} ${y * 100 + 4}h100`
      if (!has(x, y + 1)) edge += `M${x * 100} ${y * 100 + 96}h100`
      if (!has(x - 1, y)) edge += `M${x * 100 + 4} ${y * 100}v100`
      if (!has(x + 1, y)) edge += `M${x * 100 + 96} ${y * 100}v100`
    }
    return edge
  }
  drawAim() {
    const can = s => !!this.pick?.squares.includes(s)
    const s = can(this.aimed) ? this.aimed : this.el.matches(':focus-visible') && can(this.cursor) ? this.cursor : null
    if (s === null) { this.aim.innerHTML = ''; return }
    const zone = this.previewOf(s), d = this.corners(s, 8, 24), id = this.uid + '-aim'
    let out = zone.map(z => { const [x, y] = this.xy(z); return `<rect class="af" x="${x * 100}" y="${y * 100}" width="100" height="100"/><rect x="${x * 100}" y="${y * 100}" width="100" height="100" fill="url(#${id})"/>` }).join('')
    if (zone.length) { const edge = this.outline(zone); out += `<path class="zu" d="${edge}"/><path class="zo z-foe" d="${edge}"/>` }
    this.aim.innerHTML = `<svg viewBox="0 0 800 800"><defs><pattern id="${id}" width="20" height="20" patternUnits="userSpaceOnUse"><path class="hatch" d="M-5 5L5 -5M0 20L20 0M15 25L25 15"/></pattern></defs>${out}<path class="pu" d="${d}"/><path class="po" d="${d}"/></svg>`
  }
  statusArt() {
    for (const { s, el } of this.pieces) {
      el.classList.toggle('weighted', this.badges.some(b => b.sq === s && b.kind === 'freeze'))
      el.classList.toggle('extracted', this.badges.some(b => b.sq === s && b.kind === 'disc.out'))
    }
  }
  setBadges(list) { this.badges = list ?? []; this.statusArt(); this.drawFx() }
  setZones(list) { this.zones = list ?? []; this.drawFx() }
  setDiff(list) { this.diff = list ?? []; this.drawFx() }
  setTag(tag) {
    this.tag = tag ?? null
    this.el.classList.toggle('tag-a', tag === 'A')
    this.el.classList.toggle('tag-b', tag === 'B')
    this.el.setAttribute('aria-label', (tag ? `Доска ${tag}. ` : '') + HELP)
    this.drawFx()
  }
  // Что сказать о клетке вслух сверх фигуры.
  fxText(s) {
    const out = [
      ...this.badges.filter(b => b.sq === s).map(b => b.label),
      ...this.zones.filter(z => z.squares.includes(s)).map(z => z.label),
      this.diff.includes(s) && 'отличается'
    ]
    if (this.pick) {
      const n = this.pick.chosen.flatMap((x, i) => (x === s ? [i + 1] : []))
      out.push(n.length > 0 && 'выбрано: ' + n.join(', '), this.pick.squares.includes(s) && 'можно выбрать')
      const zone = this.previewOf(s)
      if (zone.length) out.push('накроет ' + zone.map(name).join(' '))
    }
    return out.filter(Boolean).map(t => ', ' + t).join('')
  }
  drawFx() {
    const id = this.uid, box = s => this.xy(s).map(v => v * 100), tone = t => (t === 'foe' ? 'foe' : 'mine')
    const rect = (s, pad, cls) => { const [x, y] = box(s); return `<rect class="${cls}" x="${x + pad}" y="${y + pad}" width="${100 - 2 * pad}" height="${100 - 2 * pad}"/>` }
    const top = [], nums = []
    let out = ''
    for (const z of this.zones) {
      const cells = z.squares.map(s => this.xy(s)), t = tone(z.tone), edge = this.outline(z.squares)
      if (!cells.length) continue
      for (const [x, y] of cells) out += `<rect x="${x * 100}" y="${y * 100}" width="100" height="100" fill="url(#${id}-${t})"/>`
      out += `<path class="zu" d="${edge}"/><path class="zo z-${t}" d="${edge}"/>`
      if (!z.label) continue
      const short = z.label.split(/[:,]/)[0], count = z.count ?? z.label.match(/\d+(?= ход)/)?.[0] // целиком подпись в title
      const xs = cells.map(c => c[0]), x0 = Math.min(...xs), x1 = Math.max(...xs) + 1, y1 = Math.max(...cells.map(c => c[1])) + 1
      const shift = this.tag && x0 === 0 && y1 === 8 ? 0.32 : 0.04
      top.push(h('span', { class: `fx-zone fx-${t}${y1 === 8 ? ' low' : ''}`, title: z.label, role: 'img', 'aria-label': z.label, style: `left:${(x0 + shift) * 12.5}%;top:${y1 * 12.5}%;max-width:${(x1 - x0 - shift) * 12.5}%` }, h('span', { html: effectIcon('field') }), count && h('b', {}, count), h('span', {}, short[0].toUpperCase() + short.slice(1))))
    }
    // Пара ворот одного игрока соединена точками.
    for (const t of ['mine', 'foe']) {
      const pair = this.badges.filter(b => b.kind === 'gates' && tone(b.tone) === t)
      for (let i = 0; i + 1 < pair.length; i += 2) {
        const [a, b] = [pair[i], pair[i + 1]].map(p => box(p.sq).map(v => v + 50)), len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
        const k = Math.min(38, len / 2) / len, dx = (b[0] - a[0]) * k, dy = (b[1] - a[1]) * k
        const path = `M${a[0] + dx} ${a[1] + dy}L${b[0] - dx} ${b[1] - dy}`
        out += `<path class="gu" d="${path}"/><path class="go z-${t}" d="${path}"/>`
      }
    }
    for (const s of this.diff) out += rect(s, 5, 'du') + rect(s, 5, 'do')
    if (this.pick) {
      const { squares, chosen } = this.pick, order = new Map()
      chosen.forEach((s, i) => order.set(s, [...(order.get(s) ?? []), i + 1]))
      for (let s = 0; s < 64; s++) if (!squares.includes(s) && !order.has(s)) out += rect(s, 0, 'dim')
      // Доступные клетки помечены легко: точка на пустой, тонкая рамка вокруг фигуры или значка.
      for (const s of squares) {
        if (order.has(s)) continue
        const [x, y] = box(s)
        if (!this.position[s] && !this.badges.some(b => b.sq === s)) { out += `<circle class="pd" cx="${x + 50}" cy="${y + 50}" r="10"/>`; continue }
        const l = x === 0 ? 24 : 0, r = y === 700 ? 24 : 0 // разрыв у подписи координаты
        const d = `M${x + 7 + l} ${y + 7}H${x + 93}V${y + 93 - r}M${x + 93 - r} ${y + 93}H${x + 7}V${y + 7 + l}`
        out += `<path class="ru" d="${d}"/><path class="ro" d="${d}"/>`
      }
      for (const [s, n] of order) {
        out += rect(s, 3, 'cu') + rect(s, 3, 'co')
        const [x, y] = this.xy(s)
        nums.push(h('b', { class: 'fx-num', style: `left:${x * 12.5}%;bottom:${(7 - y) * 12.5}%` }, n.join('·')))
      }
    }
    const hatch = (t, d) => `<pattern id="${id}-${t}" width="20" height="20" patternUnits="userSpaceOnUse"><path class="hatch" d="${d}"/></pattern>`
    this.under.innerHTML = out && `<svg viewBox="0 0 800 800"><defs>${hatch('mine', 'M-5 5L5 -5M0 20L20 0M15 25L25 15')}${hatch('foe', 'M-5 15L5 25M0 0L20 20M15 -5L25 5')}</defs>${out}</svg>`
    const by = new Map()
    for (const b of this.badges) by.set(b.sq, [...(by.get(b.sq) ?? []), b])
    for (const [s, list] of by) {
      const big = !this.position[s] && list.some(b => b.kind === 'gates')
      const cell = h('div', { class: 'fx-cell' + (big ? ' big' : '') + (list.length > 2 ? ' many' : '') }, list.map(b => {
        const n = b.count ?? null, text = b.label + (n === null || /\d/.test(b.label) ? '' : `, осталось ходов: ${n}`)
        return h('span', { class: `fx-badge fx-${tone(b.tone)}`, 'data-kind': b.kind, role: 'img', title: text, 'aria-label': text }, h('span', { html: effectIcon(b.kind) }), n !== null && h('b', {}, n))
      }))
      this.place(cell, s)
      top.push(cell)
    }
    if (this.tag) top.push(h('b', { class: 'fx-tag' }, this.tag))
    this.fx.replaceChildren(...top, ...nums)
    this.drawAim()
  }

  // Выбор фигуры при превращении пешки, прямо у поля превращения.
  promote(to, color) {
    this.closePromotion()
    return new Promise(done => {
      const [x, y] = this.xy(to)
      const pick = v => { this.over.replaceChildren(); this.over.classList.remove('on'); this.closer = null; done(v) }
      this.closer = () => pick(null)
      const list = [...'qnrb'].map(t => {
        const p = color === 'w' ? t.toUpperCase() : t
        return h('button', { type: 'button', 'aria-label': pieceName(p), html: pieceSvg(p), onclick: () => pick(t) })
      })
      this.over.classList.add('on')
      this.over.onclick = e => { if (e.target === this.over) pick(null) }
      this.over.append(h('div', { class: 'promo' + (y > 3 ? ' up' : ''), style: `left:${x * 12.5}%` }, y > 3 ? list.reverse() : list))
      list.find(b => b.getAttribute('aria-label') === 'ферзь').focus()
    })
  }
  closePromotion() { this.closer?.() }
}

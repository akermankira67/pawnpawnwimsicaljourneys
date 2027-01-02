import { EXTRA } from '../core/extra.js'
// Шкала времени, сцена поверх доски, общий набор приёмов и из него — постановка каждого умения.
// Всё движение — функция времени в мс от начала показа, поэтому работают пауза и покадровый шаг.
// Единица геометрии: 100 на клетку, поле 800×800.
import { h } from './dom.js'
import { pieceSvg } from './pieces.js'
import { barrage, setOf } from './vfx-loud.js'
import { doom } from './scenes/deaths.js'

const NS = 'http://www.w3.org/2000/svg'
const n1 = v => Math.round(v * 10) / 10
const px = (x, y) => `${n1(x)}px ${n1(y)}px`
const poly = pts => `polygon(${pts.map(p => px(...p)).join(',')}) view-box`
const path = pts => 'M' + pts.map(p => p.map(n1).join(' ')).join('L') + 'Z'
const polar = (r, a) => [r * Math.cos(a), r * Math.sin(a)]
const TAU = Math.PI * 2
export const HIT = 'cubic-bezier(.7,0,.9,.3)', OUT = 'cubic-bezier(.1,.8,.3,1)', SOFT = 'cubic-bezier(.4,0,.3,1)'

// Повторяемая случайность: от позиции не зависит, поэтому ничего о ней не выдаёт.
function dice(seed) {
  let a = seed * 0x9e3779b1 >>> 0
  return (lo = 0, hi = 1) => {
    a = a + 0x6d2b79f5 | 0
    let t = Math.imul(a ^ a >>> 15, 1 | a)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return lo + (hi - lo) * ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

// ---------- время ----------
const REST = { opacity: 1, translate: '0px 0px', scale: '1 1', rotate: '0deg', clipPath: 'none', strokeDashoffset: 0, filter: 'none' }
export class Time {
  constructor() { this.tracks = new Map(); this.anims = []; this.end = 0; this.events = []; this.frame() }
  keys(el, prop) {
    let own = this.tracks.get(el)
    if (!own) this.tracks.set(el, own = {})
    return own[prop] ??= []
  }
  // Сцена пишет время в своих мс от base; на шкалу оно ложится в k раз медленнее и раздвигается вставками (градом ударов).
  frame(base = 0, k = 1) { this.base = base; this.k = k; this.gaps = []; this.raw = 0 }
  map(t) {
    if (this.raw || t <= this.base) return t
    let out = this.base + (t - this.base) * this.k
    for (const g of this.gaps) if (t > g.at) out += g.len
    return out
  }
  // Вставка len мс в момент at (время сцены): всё, что уже записано позже, сдвигается. Возвращает начало вставки на шкале.
  gap(at, len) {
    const A = this.map(at)
    for (const props of this.tracks.values()) for (const keys of Object.values(props)) for (const k of keys) if (k.t > A) k.t += len
    for (const e of this.events) if (e.t > A) e.t += len
    this.gaps.push({ at, len })
    return A
  }
  // Внутри fn время пишется прямо по шкале.
  abs(fn) { this.raw++; try { return fn() } finally { this.raw-- } }
  // Звук, тряска, вспышка: события на шкале. Вставки сдвигают их вместе с картинкой.
  event(t, type, o = {}) { this.events.push({ ...o, type, t: Math.round(this.map(t)) }); return this }
  // Мгновенная смена значения в момент t.
  at(el, prop, t, v) {
    t = this.map(t)
    const k = this.keys(el, prop), last = k.at(-1)
    if (t > 0 || last) { const from = Math.max(t, last?.t ?? 0); k.push({ t: from, v: last?.v ?? REST[prop] ?? v }, { t: from, v }) } else k.push({ t: 0, v })
    return this
  }
  // Плавный переход к v за время t0…t1.
  to(el, prop, t0, t1, v, ease = 'linear') {
    t0 = this.map(t0); t1 = this.map(t1)
    const k = this.keys(el, prop), last = k.at(-1), from = Math.max(t0, last?.t ?? 0)
    k.push({ t: from, v: last?.v ?? REST[prop], ease }, { t: Math.max(from, t1), v })
    return this
  }
  // Движение по формуле: fn(0…1) возвращает { свойство: значение }.
  run(el, t0, t1, fn, steps = 8) {
    for (let i = 0; i <= steps; i++) {
      for (const [prop, v] of Object.entries(fn(i / steps))) i ? this.to(el, prop, t0 + (t1 - t0) * (i - 1) / steps, t0 + (t1 - t0) * i / steps, v) : this.at(el, prop, t0, v)
    }
    return this
  }
  // Элемент виден только между t0 и t1; появление и уход за fi и fo мс.
  show(el, t0, t1, fi = 0, fo = 0, max = 1) {
    this.at(el, 'opacity', 0, 0)
    fi ? this.to(el, 'opacity', t0, t0 + fi, max) : this.at(el, 'opacity', t0, max)
    if (t1 !== null) fo ? this.to(el, 'opacity', t1 - fo, t1, 0) : this.at(el, 'opacity', t1, 0)
    return this
  }
  build(total, rate = 1, reverse = false) {
    // Смещения кадров остаются относительными, а звук и перемотка идут по реальному времени.
    this.end = total / rate
    if (reverse || rate !== 1) for (const e of this.events) {
      if (reverse) e.t = Math.max(0, total - e.t - (e.dur ?? 0))
      e.t /= rate
      if (e.dur !== undefined) e.dur /= rate
      if (e.pitch !== undefined) e.pitch *= rate
    }
    for (const [el, props] of this.tracks) {
      for (const [prop, keys] of Object.entries(props)) {
        const frames = keys.map(k => ({ offset: Math.min(1, k.t / total), [prop]: k.v, easing: k.ease ?? 'linear' }))
        if (frames[0].offset > 0) frames.unshift({ ...frames[0], offset: 0 })
        if (frames.at(-1).offset < 1) frames.push({ ...frames.at(-1), offset: 1 })
        const a = el.animate(frames, { duration: this.end, fill: 'both', direction: reverse ? 'reverse' : 'normal' })
        a.pause()
        this.anims.push(a)
      }
    }
  }
  seek(t) { for (const a of this.anims) { a.pause(); a.currentTime = Math.min(this.end, Math.max(0, t)) } }
  start(t = 0) { for (const a of this.anims) { a.currentTime = t; a.play() } } // начатые вместе идут в ногу
  stop() { for (const a of this.anims) a.cancel(); this.anims = []; this.tracks.clear(); this.events = [] }
}

// ---------- рисунки ----------
const inner = ch => pieceSvg(ch).replace(/^<svg[^>]*>|<\/svg>$/g, '')
export const art = (ch, cls = '') => `<g class="pc pc-${ch < 'a' ? 'w' : 'b'} ${cls}" transform="translate(2.4 2.4) scale(.952)">${inner(ch)}</g>`
const mid = html => `<g transform="translate(-50 -50)">${html}</g>` // рисунок фигуры серединой клетки в начало координат
const circle = (r, attrs = '', x = 0, y = 0) => `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r)}" ${attrs}/>`
const shape = (d, attrs = '') => `<path d="${d}" ${attrs}/>`
const text = (s, size, attrs = '') => `<text class="vs-t" font-size="${size}" text-anchor="middle" dominant-baseline="central" ${attrs}>${s}</text>`
const dot = (x, y, r) => `M${n1(x - r)} ${n1(y)}a${n1(r)} ${n1(r)} 0 1 0 ${n1(2 * r)} 0a${n1(r)} ${n1(r)} 0 1 0 ${n1(-2 * r)} 0`

// Полутон: точки редеют от середины к краю.
function tone(r, step = 13, hole = 0) {
  let d = ''
  for (let i = -Math.ceil(r / step); i <= r / step; i++) for (let j = -Math.ceil(r / step); j <= r / step; j++) {
    const x = (i + (j & 1) / 2) * step, y = j * step * .87, q = Math.hypot(x, y)
    if (q < r && q >= hole) d += dot(x, y, Math.max(.8, step * .58 * (1 - (q - hole) / (r - hole)) ** .7))
  }
  return d
}
// Рваная звезда удара.
function star(r, n, seed, deep = .5) {
  const d = dice(seed)
  return path(Array.from({ length: n * 2 }, (_, i) => polar(i % 2 ? r * d(deep - .08, deep + .08) : r * d(.74, 1), (i + d(-.25, .25)) * Math.PI / n)))
}
// Линии скорости сходятся остриём к середине.
function rays(r0, r1, n, seed, w = 5, a0 = 0, a1 = TAU) {
  const d = dice(seed)
  let out = ''
  for (let i = 0; i < n; i++) {
    const a = a0 + (a1 - a0) * (i + d(.1, .9)) / n, b = w * d(.4, 1.3) / r1, far = r1 * d(.82, 1)
    out += path([polar(r0 * d(1, 1.35), a), polar(far, a - b), polar(far, a + b)])
  }
  return out
}
const crack = (r, n, seed, r0 = 0) => {
  const d = dice(seed)
  let out = ''
  for (let i = 0; i < n; i++) {
    let a = TAU * (i + d(-.2, .2)) / n
    out += 'M' + polar(r0, a).map(n1).join(' ')
    for (let q = 1; q <= 4; q++) { a += d(-.32, .32); out += 'L' + polar(r0 + (r - r0) * q / 4, a).map(n1).join(' ') }
  }
  return out
}
// Зубчатый обод циферблата; a0…a1 — какая часть видна.
function gear(r, teeth, deep, a0 = 0, a1 = TAU) {
  const pts = [], n = Math.round(teeth * (a1 - a0) / TAU)
  for (let i = 0; i < n; i++) for (const [q, k] of [[0, r - deep], [.25, r], [.55, r], [.8, r - deep]]) pts.push(polar(k, a0 + (a1 - a0) * (i + q) / n))
  const full = a1 - a0 >= TAU - .01
  for (let i = 0; i <= 40; i++) pts.push(polar(r - deep * 2.4, a1 - (a1 - a0) * i / 40))
  return full ? path(pts.slice(0, n * 4)) + path(pts.slice(n * 4)) : path(pts)
}
const ticks = (r, n, len, a0 = 0, a1 = TAU) => Array.from({ length: n }, (_, i) => {
  const a = a0 + (a1 - a0) * i / n, l = i % 5 ? len : len * 1.9
  return `M${polar(r, a).map(n1).join(' ')}L${polar(r - l, a).map(n1).join(' ')}`
}).join('')
// Куски, на которые раскалывается клетка 100×100: общая сетка неровных узлов.
const PIECES = (() => {
  const d = dice(7), X = [0, 37, 63, 100], Y = [0, 32, 56, 76, 100]
  const at = Y.map((y, j) => X.map((x, i) => [i % 3 ? x + d(-9, 9) : x, j % 4 ? y + d(-7, 7) : y]))
  return Y.slice(1).flatMap((_, j) => X.slice(1).map((_, i) => [at[j][i], at[j][i + 1], at[j + 1][i + 1], at[j + 1][i]]))
})()
// Швы между кусками внутри контура самой фигуры.
const BODY = Object.fromEntries([...'prnbqk'].map(t => [t, inner(t).match(/class="bd" d="([^"]+)"/)[1]]))
const seams = (ch, ink = '#FF83A8', back = '#17111f') => `<g transform="translate(2.4 2.4) scale(.952)" style="clip-path:path('${BODY[ch.toLowerCase()]}') view-box"><path d="${PIECES.map(path).join('')}" fill="none" stroke="${back}" stroke-width="8" stroke-linejoin="round"/><path d="${PIECES.map(path).join('')}" fill="none" stroke="${ink}" stroke-width="4.500" stroke-linejoin="round"/></g>`
const STRIPES = '<pattern id="vs-cloth" width="44" height="44" patternUnits="userSpaceOnUse" patternTransform="rotate(28)"><rect width="44" height="44" fill="#8CE8DC"/><rect x="22" width="22" height="44" fill="#B798EF"/><path d="M22 0V44M44 0V44M0 0V44" stroke="#5b4a86" stroke-width="2.4"/></pattern>' +
  '<pattern id="vs-hatch" width="11" height="11" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 5.500H11" stroke="#D72849" stroke-width="4.500"/></pattern>' +
  '<pattern id="vs-dots" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="8" cy="8" r="3.4" fill="#5b4a86"/></pattern>' +
  '<pattern id="vs-lime" width="18" height="18" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="9" cy="9" r="6.200" fill="#262333"/></pattern>' +
  '<radialGradient id="vs-press"><stop offset=".25" stop-color="#262333" stop-opacity=".75"/><stop offset="1" stop-color="#262333" stop-opacity="0"/></radialGradient>'
// Звёздная глубина: белые точки трёх размеров.
function stars(x, y, w, hh, n, seed) {
  const d = dice(seed)
  let out = ''
  for (let i = 0; i < n; i++) out += dot(x + d(0, w), y + d(0, hh), [1.1, 1.9, 3.1][i % 7 ? i % 3 ? 0 : 1 : 2])
  return `<rect x="${x}" y="${y}" width="${w}" height="${hh}" fill="#160E24"/>` + shape(out, 'fill="#fff"')
}
const checker = (light, dark) => {
  const d = ['', '']
  for (let i = 0; i < 64; i++) d[(i + (i >> 3)) & 1] += `M${(i & 7) * 100} ${(i >> 3) * 100}h100v100h-100z`
  return shape(d[0], `style="fill:${light}"`) + shape(d[1], `style="fill:${dark}"`)
}

// ---------- карточка набора ----------
// Рисует поверх карточки соперника, саму её не меняет: слой лежит в body и повторяет её рамку.
export class Card {
  constructor(el, time) {
    const r = el.getBoundingClientRect()
    Object.assign(this, { el, T: time, w: r.width, h: r.height })
    this.root = h('div', { class: 'vfx-card', 'aria-hidden': 'true', style: `left:${n1(r.left)}px;top:${n1(r.top)}px;width:${n1(r.width)}px;height:${n1(r.height)}px` })
    this.svg = document.createElementNS(NS, 'svg')
    this.svg.setAttribute('viewBox', `0 0 ${n1(this.w)} ${n1(this.h)}`)
    this.root.append(this.svg)
    document.body.append(this.root)
  }
  put(...a) { return Stage.prototype.put.call(this, this.svg, this.w / 2, this.h / 2, ...a) }
  pill(gap, attrs) { const w = this.w + gap * 2, hh = this.h + gap * 2; return `<rect x="${n1(-w / 2)}" y="${n1(-hh / 2)}" width="${n1(w)}" height="${n1(hh)}" rx="${n1(hh / 2)}" ${attrs}/>` }
  ring(gap, color) { return this.pill(gap, 'fill="none" stroke="#17111f" stroke-width="5"') + this.pill(gap, `fill="none" stroke="${color}" stroke-width="2.500"`) }
  // Щелчок: карточка утапливается, от неё расходятся два кольца.
  click(t, end) {
    const { T, w, h: hh } = this
    T.to(this.el, 'scale', t + 60, t + 110, '.93 .86', HIT).to(this.el, 'scale', t + 110, t + 190, '1 1', OUT)
    for (const q of [0, 1]) {
      const el = this.put(this.ring(1, '#FF89B3')), t0 = t + 110 + q * 50, g = 13 - q * 4
      T.show(el, t0, end, 0, 90)
      T.to(el, 'scale', t0, end, `${n1((1 + 2 * g / w) * 100) / 100} ${n1((1 + 2 * g / hh) * 100) / 100}`, OUT)
    }
  }
  // Взвод перед щелчком: рамка трижды подтягивается к карточке. Одинаково для любой клетки мины.
  charge(t0, t1) {
    const { T, w, h: hh } = this, step = (t1 - t0) / 3
    for (let i = 0; i < 3; i++) {
      const el = this.put(this.ring(6, '#FF89B3')), s = t0 + step * i
      T.show(el, s, s + step, step * .3, step * .3)
      T.at(el, 'scale', 0, `${n1((1 + 30 / w) * 100) / 100} ${n1((1 + 30 / hh) * 100) / 100}`).to(el, 'scale', s, s + step, '1 1', 'ease-in')
    }
  }
  // Блик: косая полоса света проходит по карточке, рамка вспыхивает цветом набора.
  glint(t, end, color) {
    const { T, w, h: hh } = this, r = hh / 2
    const box = this.put(`<g style="clip-path:path('M${n1(r - w / 2)} ${n1(-r)}H${n1(w / 2 - r)}A${n1(r)} ${n1(r)} 0 0 1 ${n1(w / 2 - r)} ${n1(r)}H${n1(r - w / 2)}A${n1(r)} ${n1(r)} 0 0 1 ${n1(r - w / 2)} ${n1(-r)}Z') view-box"><g>${shape(path([[-26, r], [-6, -r], [18, -r], [-2, r]]), `fill="${color}" opacity=".85"`)}${shape(path([[-14, r], [6, -r], [13, -r], [-7, r]]), 'fill="#fff"')}</g></g>`)
    const beam = box.firstChild.lastChild
    T.show(box, t, t + 170)
    T.at(beam, 'translate', 0, px(-w / 2 - 24, 0)).to(beam, 'translate', t, t + 160, px(w / 2 + 30, 0), SOFT)
    const rim = this.put(this.ring(2, color) + shape([-1, 1].flatMap(v => [-.8, -.45, 0, .45, .8].map(u => { const x = u * w / 2, y = v * (r + 7), k = u * 7; return path([[x - 1.800, y], [x + 1.800, y], [x + k, y + v * 9]]) })).join(''), `fill="${color}" stroke="#17111f" stroke-width="1"`))
    T.show(rim, t + 60, end, 30, 90)
    return end
  }
  // Спокойный режим: неподвижная рамка.
  still(list, total) {
    const p = list.find(x => x.id === 'reveal')
    this.T.show(this.put(this.ring(2, p ? TINT[p.set] : '#FF89B3')), 0, total)
  }
}

// ---------- сцена на одной доске ----------
let sheets = 0
export class Stage {
  constructor(board, men, time) {
    this.board = board
    this.T = time
    const svg = html => { const el = document.createElementNS(NS, 'svg'); el.setAttribute('viewBox', '0 0 800 800'); el.innerHTML = html; return el }
    this.low = svg(`<defs>${STRIPES}</defs><g></g>`)
    this.top = svg('<g></g><g></g><g></g>')
    // Копия координат и рамки шаха: перекрашенное поле их не закрывает.
    const co = board.squares.cloneNode(true)
    co.classList.add('vfx-co')
    this.root = h('div', { class: 'vfx', 'aria-hidden': 'true' }, this.low, co, this.top)
    this.ground = this.low.lastChild
    ;[this.trail, this.crew, this.air] = this.top.children
    this.men = new Map()
    this.smashed = []
    this.used = []
    for (const m of men) this.enlist(m)
    board.layer.after(this.root)
  }
  c(s) { const [x, y] = this.board.xy(s); return [x * 100 + 50, y * 100 + 50] }
  // Край доски, за которым лоток потерь стороны c.
  tray(c) { return (c === 'w') !== this.board.flipped ? 830 : -30 }

  // Рисунок с началом координат в (x, y). Возвращает группу, которую можно двигать.
  put(layer, x, y, html, rot = 0) {
    const out = document.createElementNS(NS, 'g')
    out.setAttribute('transform', `translate(${n1(x)} ${n1(y)})${rot ? ` rotate(${n1(rot)})` : ''}`)
    out.innerHTML = `<g>${html}</g>`
    layer.append(out)
    return out.firstChild
  }
  enlist({ id, ch, sq }) {
    const [x, y] = this.c(sq), root = document.createElementNS(NS, 'g')
    root.innerHTML = `<g><g transform="translate(50 88)"><g><g transform="translate(-50 -88)">${art(ch)}</g></g></g></g>`
    this.crew.append(root)
    const lift = root.firstChild, body = lift.firstChild.firstChild, man = { id, ch, sq, root, lift, body, art: body.firstChild }
    root.style.translate = px(x - 50, y - 50)
    this.T.at(root, 'translate', 0, px(x - 50, y - 50))
    this.men.set(id, man)
    return man
  }
  man(id, ch, sq) {
    let m = this.men.get(id)
    if (!m) { m = this.enlist({ id, ch, sq }); this.T.at(m.root, 'opacity', 0, 0) }
    return m
  }
  raise(id) { const m = this.men.get(id); this.crew.append(m.root); return m }
  // Значок на клетке: чужие для сцены остаются, снимаемый уходит вместе с меткой.
  mute(s, t, kind = null) {
    const cell = this.board.badgeEl?.(s), el = kind ? cell?.querySelector(`[data-kind="${kind}"]`) : cell
    if (el) this.T.at(el, 'opacity', t, 0)
  }
  // Пунктир между воротами, если пара на доске одна.
  untie(t) { const all = this.board.under.querySelectorAll('.gu, .go'); if (all.length === 2) for (const el of all) this.T.at(el, 'opacity', t, 0) }
  xy(s) { const [x, y] = this.c(s); return px(x - 50, y - 50) }
  slide(id, to, t0, t1, ease = SOFT) {
    const m = this.raise(id)
    if (m.sq !== to) this.T.event(t0, 'sound', { kind: 'swish', dur: t1 - t0 })
    this.mute(m.sq, t0)
    this.T.to(m.root, 'translate', t0, t1, this.xy(to), ease)
    m.sq = to
    return m
  }
  jump(id, to, t) { const m = this.raise(id); this.mute(m.sq, t); this.T.at(m.root, 'translate', t, this.xy(to)); m.sq = to; return m }
  off(id, t) { const m = this.men.get(id); if (m) { this.T.at(m.root, 'opacity', t, 0); this.mute(m.sq, t) } }
  on(id, t) { this.T.at(this.men.get(id).root, 'opacity', t, 1) }
  // Копия фигуры на клетке: отпечаток, призрак, силуэт.
  ghost(ch, s, cls, layer = this.trail) { return this.put(layer, ...this.c(s), mid(art(ch, cls))) }

  // Поле в других тонах; без clip закрывает всю доску.
  world(light, dark, extra = '') { return this.put(this.ground, 0, 0, checker(light, dark) + extra) }
  shards(ch, s, cls = '') {
    const [x, y] = this.c(s)
    return PIECES.map(p => {
      const cx = p.reduce((a, q) => a + q[0], 0) / 4, cy = p.reduce((a, q) => a + q[1], 0) / 4
      const el = this.put(this.air, x - 50 + cx, y - 50 + cy, `<g transform="translate(${n1(-cx)} ${n1(-cy)})"><g style="clip-path:${poly(p)}">${art(ch, cls)}</g></g>`)
      return { el, dx: cx - 50, dy: cy - 50 }
    })
  }
  // Осколки разлетаются от середины и гаснут.
  scatter(list, t0, t1, r = 60, seed = 3) {
    const d = dice(seed), { T } = this
    for (const { el, dx, dy } of list) {
      const a = Math.atan2(dy, dx) + d(-.5, .5), q = r * d(.6, 1.2)
      T.show(el, t0, t1, 0, (t1 - t0) * .5)
      T.to(el, 'translate', t0, t1, px(Math.cos(a) * q, Math.sin(a) * q + 12), OUT).to(el, 'rotate', t0, t1, `${n1(d(-120, 120))}deg`, OUT)
    }
  }
  // Осколки слетаются из точки from по дугам и доворачиваются перед посадкой.
  gather(list, from, s, t0, t1, seed = 5, spread = 40) {
    const [x, y] = this.c(s), d = dice(seed), { T } = this
    const order = [...list].sort((a, b) => b.dy - a.dy), len = (t1 - t0) * .62, gap = (t1 - t0 - len) / Math.max(1, order.length - 1)
    order.forEach(({ el, dx, dy }, i) => {
      const a = t0 + gap * i, sx = from[0] - x - dx + d(-spread, spread), sy = from[1] - y - dy + d(-spread, spread) / 2, bend = d(60, 150) * (i % 3 ? -1 : -.5), turn = d(-260, 260)
      T.show(el, a, null)
      T.run(el, a, a + len, k => {
        const e = k * k * (3 - 2 * k), up = Math.sin(e * Math.PI)
        return { translate: px(sx * (1 - e), sy * (1 - e) + bend * up), rotate: `${n1(turn * (1 - e) ** 2)}deg` }
      })
    })
  }
  // Пыль и искры: k — от 0 до 1 вдоль жизни частицы.
  dust(x, y, n, t0, t1, { r = 60, r0 = 8, color = '#262333', size = 5, fall = 10, seed = 11, flat = 1, layer = this.air, gems = false } = {}) {
    const d = dice(seed), { T } = this
    for (let i = 0; i < n; i++) {
      const a = TAU * (i + d()) / n, q = d(.45, 1) * r, z = size * d(.45, 1.2)
      const el = this.put(layer, x, y, gems ? shape(path([[-z, 0], [0, -z * .7], [z, z * .2], [-z * .1, z]]), `fill="${color}"`) : circle(z, `fill="${color}"`))
      T.show(el, t0, t1, 0, (t1 - t0) * .6)
      T.at(el, 'translate', 0, px(Math.cos(a) * r0, Math.sin(a) * r0 * flat)).to(el, 'translate', t0, t1, px(Math.cos(a) * q, Math.sin(a) * q * flat + fall), OUT)
    }
  }
  // Кадр удара: тушь, полутон и линии скорости. Держится 60–90 мс.
  ink(x, y, t, { r = 78, dur = 75, color = '#fff', seed = 21, lines = 22, core = true } = {}) {
    const { T } = this
    T.event(t, 'sound', { kind: 'hit', power: Math.min(1, r / 90) }).event(t, 'quake', { stage: this, on: 'deco', amp: T.mode === 'loud' ? .04 : .025, dur: 160 })
    const back = this.put(this.trail, x, y, shape(tone(r * 1.5, 13, r * .3), 'fill="#17111f" opacity=".85"') + shape(rays(r * .8, r * 2.1, lines, seed, 7), 'fill="#17111f"'))
    T.show(back, t, t + dur)
    if (!core) return
    const s = this.put(this.trail, x, y, shape(star(r, 13, seed), 'fill="#17111f"') + shape(star(r * .74, 13, seed), `fill="${color}"`))
    T.show(s, t, t + dur)
  }
  // Косая рамка панели на краях доски, под фигурами.
  panel(t0, t1, color, tilt = 1) {
    const q = tilt > 0 ? [[26, 58], [782, 14], [768, 748], [12, 786]] : [[14, 14], [772, 56], [788, 786], [30, 744]]
    const el = this.put(this.ground, 0, 0, `<path fill-rule="evenodd" fill="#17111f" d="M0 0H800V800H0Z${path(q)}"/>` + shape(path(q), `fill="none" stroke="${color}" stroke-width="7"`))
    // Рамка закрывает края всей доски: появляется и уходит плавно — не быстрее 200 мс по шкале и в обычном режиме (k 1,15).
    const f = Math.min(180, (t1 - t0) * .35)
    this.T.show(el, t0, t1, f, f)
  }
  line(a, b, attrs, layer = this.trail) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), el = this.put(layer, 0, 0, shape(`M${n1(a[0])} ${n1(a[1])}L${n1(b[0])} ${n1(b[1])}`, `fill="none" stroke-linecap="round" ${attrs}${attrs.includes('dasharray') ? '' : ` stroke-dasharray="${n1(len)} ${n1(len + 40)}"`}`))
    return { el, ink: el.firstChild, len }
  }
  // Линия, которая прочерчивается за t0…t1.
  draw(l, t0, t1, ease = 'linear') { this.T.at(l.ink, 'strokeDashoffset', 0, l.len + 20).to(l.ink, 'strokeDashoffset', t0, t1, 0, ease); return l }
  // Клиновидный след быстрого движения.
  streak(from, to, t0, t1, color, w = 26, layer = this.trail) {
    const a = this.c(from), b = this.c(to), len = Math.hypot(b[0] - a[0], b[1] - a[1]), el = this.put(layer, ...a, '', Math.atan2(b[1] - a[1], b[0] - a[0]) * 360 / TAU)
    el.innerHTML = shape(path([[0, 0], [len * .9, -w], [len, 0], [len * .9, w]]), `fill="${color}" opacity=".5"`) + [-.62, -.2, .25, .66].map((k, i) => shape(path([[len * (.12 + .1 * (i % 2)), k * w * .4], [len, k * w - 1.8], [len, k * w + 1.8]]), 'fill="#17111f"')).join('')
    this.T.show(el, t0, t1, 0, (t1 - t0) * .5)
    return el
  }
  tag(s, x, y, t0, t1, bg, fg, w = 34) {
    const el = this.put(this.air, x, y, `<rect x="${-w / 2}" y="-15" width="${w}" height="30" rx="4" fill="${bg}" stroke="#17111f" stroke-width="3"/>` + text(s, 21, `fill="${fg}"`))
    this.T.show(el, t0, t1, 0, 40)
    return el
  }

  // Обычный ход. С hold жертва остаётся на месте: её судьбу покажет взрыв.
  // Град ударов по фигурам ids в момент at (время сцены). Длина берётся из плана: пустая очередь — града нет.
  smash(ids, at, by = null, wave = false) {
    // lens — длины градов по группам item.smash; 0 — град вырезан ради предела очереди, фигура снимается как обычно.
    const g = this.group(ids[0])
    if (g < 0) return false
    this.used.push(g)
    const len = this.lens[g], death = this.item?.death
    if (!len && !death) return false
    this.smashed.push(...ids)
    const men = ids.map(id => this.men.get(id)).filter(Boolean), set = setOf(this.item)
    // Гибель по смыслу умения (p.death, scenes/deaths.js). Вставку, вырезанную ради предела очереди, играем коротко
    // поверх хвоста сцены: фигура всё равно уходит своей постановкой.
    if (death) {
      const info = this.item.doom ?? []
      doom(this, men.map(man => ({ style: death, ...info.find(x => x.id === man.id), man })), len ? this.T.gap(at, len) : this.T.map(at), len || 420, { mode: this.T.mode, set })
      return true
    }
    barrage(this, men, this.T.gap(at, len), len, { by, wave, mode: this.T.mode, set })
    return true
  }
  group(id) { return (this.item?.smash ?? []).findIndex((g, i) => g.includes(id) && !this.used.includes(i)) }
  // Будет ли град по фигуре id (группа есть, ещё не сыграна и не вырезана).
  smashing(id) { const g = this.group(id); return g >= 0 && !this.smashed.includes(id) && this.lens?.[g] > 0 }
  move(m, t, dur = 150, ease = SOFT) {
    const { T } = this, man = this.man(m.id, m.ch, m.from), end = t + dur
    if (m.cap && !m.hold && this.smashing(m.cap.id)) {
      // Атакующий останавливается перед жертвой, град, и только потом занимает поле.
      const a = this.c(man.sq), b = this.c(m.to), len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, back = m.cap.sq === m.to ? 34 : 0
      this.raise(m.id)
      this.mute(man.sq, t)
      T.to(man.root, 'translate', t, end, px(b[0] - 50 - (b[0] - a[0]) / len * back, b[1] - 50 - (b[1] - a[1]) / len * back), ease)
      this.T.event(t, 'sound', { kind: 'swish', dur })
      this.smash([m.cap.id], end, { ch: m.ch, sq: m.from })
      T.to(man.root, 'translate', end + 1, end + 60, this.xy(m.to), SOFT)
      man.sq = m.to
      if (m.castle) this.slide(m.castle.id, m.castle.to, t, end)
      if (m.promo) this.turn(m.id, m.promo, end + 60)
      return end + 60
    }
    if (m.hold) {
      const a = this.c(man.sq), b = this.c(m.to), len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, back = m.cap.sq === m.to ? 34 : 0
      this.raise(m.id)
      this.mute(man.sq, t)
      T.to(man.root, 'translate', t, end, px(b[0] - 50 - (b[0] - a[0]) / len * back, b[1] - 50 - (b[1] - a[1]) / len * back), ease)
      man.sq = m.to
      return end
    }
    if (man.sq !== m.to) this.slide(m.id, m.to, t, end, ease)
    if (m.cap && this.men.has(m.cap.id)) {
      this.off(m.cap.id, end - 25)
      this.dust(...this.c(m.cap.sq), 7, end - 25, end + 130, { r: 62, color: m.cap.ch < 'a' ? '#fbf6ea' : '#38415a', size: 8, gems: true })
    }
    if (m.castle) this.slide(m.castle.id, m.castle.to, t, end)
    if (m.promo) this.turn(m.id, m.promo, end)
    return end + (m.cap ? 60 : 0)
  }
  // Смена рисунка фигуры в момент t.
  turn(id, ch, t) {
    const m = this.men.get(id), g = document.createElementNS(NS, 'g')
    g.innerHTML = art(ch)
    m.art.append(g)
    this.T.at(m.art.firstChild, 'opacity', t, 0).at(g, 'opacity', 0, 0).at(g, 'opacity', t, 1)
    m.ch = ch
  }

  // ---------- застёжка-молния ----------
  // Прямая молния шириной с клетку. Бегунок идёт первым, зубцы расходятся только за ним.
  zip(x, y, { L = 47, H = 19, rot = 0, lining = '', layer = this.trail } = {}) {
    const { T } = this, wide = (u, b) => (u >= b || b <= -L ? 0 : H * Math.sin(Math.PI * Math.min(1, (u + L) / (b + L))) ** .6)
    const xs = Array.from({ length: 17 }, (_, i) => -L + 2 * L * i / 16), lip = b => path([...xs.map(u => [u, -wide(u, b)]), ...[...xs].reverse().map(u => [u, wide(u, b)])])
    const flat = lip(-L), box = this.put(layer, x, y, shape(flat, 'fill="#0f2a42" stroke="#198BD8" stroke-width="15" stroke-linejoin="round"') + shape(flat, 'fill="#0b1c30" stroke="#0b1c30" stroke-width="3"') + `<g>${lining}</g><g></g><g></g>`, rot)
    const [rim, hole, back, comb, slider] = box.children, teeth = []
    for (let i = 0; i < 15; i++) for (const side of [-1, 1]) {
      const u = -L + 4 + (2 * L - 8) * (i + (side > 0 ? .5 : 0)) / 14.5
      const el = this.put(comb, u, 0, `<rect x="-2.600" y="${side < 0 ? -9 : 0}" width="5.200" height="9" rx="1" fill="#E7BD59" stroke="#4a3510" stroke-width="1"/>`)
      teeth.push({ el, u, side })
    }
    slider.innerHTML = '<g><path d="M-9 -12H9L13 0L9 12H-9Z" fill="#f3d27c" stroke="#4a3510" stroke-width="2"/><path d="M-7 -4H-26V4H-7Z" fill="#E7BD59" stroke="#4a3510" stroke-width="2"/></g>'
    const go = (a, b, t0, t1) => {
      const N = 8, at = i => a + (b - a) * i / N, when = i => t0 + (t1 - t0) * i / N
      for (let i = 0; i <= N; i++) {
        const p = at(i), step = (el, prop, v) => (i ? T.to(el, prop, when(i - 1), when(i), v) : T.at(el, prop, t0, v))
        for (const el of [rim, hole]) step(el, 'd', `path("${lip(p)}")`)
        for (const { el, u, side } of teeth) step(el, 'translate', px(0, side * wide(u, p)))
        step(slider.firstChild, 'translate', px(p, 0))
      }
      if (lining) T.at(back, 'opacity', 0, 0).at(back, 'opacity', b > a ? t0 + (t1 - t0) / N : t0, 1).at(back, 'opacity', b > a ? t1 : t1 - (t1 - t0) / N, b > a ? 1 : 0)
      if (lining) for (let i = 0; i <= N; i++) { const p = `path("${lip(at(i))}") view-box`; i ? T.to(back, 'clipPath', when(i - 1), when(i), p) : T.at(back, 'clipPath', t0, p) }
    }
    return { el: box, open: (t0, t1) => go(-L, L, t0, t1), close: (t0, t1) => go(L, -L, t0, t1) }
  }
  // Фигура видна только над передним краем щели.
  lip(man, t0, t1, { L = 47, H = 19, y = 84 } = {}) {
    const pts = [[-70, -260], [170, -260], [170, y]]
    for (let i = 16; i >= 0; i--) { const u = -L + 2 * L * i / 16; pts.push([50 + u, y + H * Math.max(0, Math.sin(Math.PI * i / 16)) ** .6]) }
    this.T.at(man.lift, 'clipPath', t0, poly([...pts, [-70, y]]))
    if (t1 !== null) this.T.at(man.lift, 'clipPath', t1, 'none')
  }
  sink(man, t0, t1) { this.lip(man, t0, null); this.T.to(man.body, 'translate', t0, t1, px(0, 104), HIT).at(man.root, 'opacity', t1, 0) }
  rise(man, t0, t1) { this.lip(man, t0, t1); this.T.at(man.body, 'translate', t0, px(0, 104)).to(man.body, 'translate', t0, t1, px(0, 0), OUT) }

  // Овальный проём с латунными зубцами по краю.
  oval(s, layer = this.trail) {
    const { T } = this, [x, y] = this.c(s), RX = 38, RY = 31, N = 26, on = (a, k = 1) => [RX * k * Math.cos(a), 10 + RY * k * Math.sin(a)]
    const box = this.put(layer, x, y, `<g>${shape(path(Array.from({ length: 36 }, (_, i) => on(TAU * i / 36))), 'fill="#0b1c30" stroke="#198BD8" stroke-width="6"')}${shape('M-22 6A24 16 0 0 1 10 -8M-14 18A28 20 0 0 1 24 2', 'fill="none" stroke="#2a628f" stroke-width="2.5"')}</g><g></g><g></g>`)
    const [hole, comb, run] = box.children, teeth = Array.from({ length: N }, (_, i) => {
      const a = TAU * i / N - Math.PI / 2, [u, v] = on(a, 1.02)
      return this.put(comb, u, v, '<rect x="-3" y="-7" width="6" height="9" rx="1.500" fill="#E7BD59" stroke="#4a3510" stroke-width="1.200"/>', a * 360 / TAU + 90)
    })
    run.innerHTML = '<path d="M-9 -8H8L11 0L8 8H-9Z" fill="#f3d27c" stroke="#4a3510" stroke-width="2"/><circle r="3" fill="#4a3510"/>'
    const trace = (t0, t1, back) => {
      const lap = (k, spin) => { const a = TAU * (back ? 1 - k : k) - Math.PI / 2, [u, v] = on(a); return { translate: px(u, v), rotate: `${n1(a * 360 / TAU + 90 + spin)}deg` } }
      T.run(run, t0, t1, k => lap(k, back ? 180 : 0), 16)
      teeth.forEach((el, i) => T.at(el, 'opacity', t0 + (t1 - t0) * (back ? 1 - i / N : i / N), back ? 0 : 1))
    }
    return {
      el: box,
      open: (t0, t1) => { for (const el of teeth) T.at(el, 'opacity', 0, 0); T.show(run, t0, t1 + 20, 0, 20); trace(t0, t1); T.at(hole, 'scale', 0, '0 0').to(hole, 'scale', t0, t1, '1 1', SOFT) },
      shut: (t0, t1) => { T.at(run, 'opacity', 0, 0).at(run, 'opacity', t0, 1); trace(t0, t1, true); T.to(hole, 'scale', t0, t1, '1 0', SOFT).at(run, 'opacity', t1, 0) }
    }
  }

  // ---------- кнопка, циферблат, ткань ----------
  button(x, y, k = 1, layer = this.air) {
    const box = this.put(layer, x, y, `<g transform="scale(${k})"><g><rect x="-13" y="-31" width="26" height="24" rx="5" fill="#FF89B3" stroke="#211B29" stroke-width="4"/><path d="M-7 -26H4" stroke="#fff" stroke-width="4" stroke-linecap="round"/></g><path d="M-26 -8H26L31 16H-31Z" fill="#211B29"/><path d="M-26 -8H26" stroke="#FF89B3" stroke-width="3.500"/><circle cy="5" r="4" fill="#fff"/></g>`)
    return { el: box, cap: box.firstChild.firstChild, press: (t0, t1) => this.T.to(box.firstChild.firstChild, 'translate', t0, t1, px(0, 17), HIT) }
  }
  // Полоса ткани с волнистыми краями: ширина w, высота hh, начало координат в середине левого края.
  cloth(w, hh, seed = 4, back = false) {
    const d = dice(seed), top = [], low = [], N = 14
    for (let i = 0; i <= N; i++) { top.push([w * i / N, -hh / 2 + Math.sin(i * 1.7 + seed) * 5 + d(-2, 2)]); low.unshift([w * i / N, hh / 2 + Math.sin(i * 1.4 + seed) * 5 + d(-2, 2)]) }
    const p = path([...top, ...low])
    let fold = ''
    for (let i = 1; i < N; i += 2) fold += path([top[i], [top[i][0] + w / N * .8, -hh / 2 + 8], [low[N - i][0] + w / N * .3, hh / 2 - 8], [low[N - i][0] - 4, hh / 2]])
    return shape(p, `fill="${back ? '#FF9EC1' : 'url(#vs-cloth)'}" stroke="#2c2347" stroke-width="4"`) + shape(fold, 'fill="#2c2347" opacity=".16"')
  }
  // Лоскуты с двух сторон смыкаются над клеткой (t0…t1) и раскрываются (t2…t3).
  lappets(s, t0, t1, t2, t3) {
    const [x, y] = this.c(s), { T } = this
    for (const side of [-1, 1]) {
      const p = path([[side * 56, 56], [side * 50, -30], [side * 30, -62], [side * -5, -48], [side * -3, 50], [side * 20, 60]])
      const el = this.put(this.air, x + side * 56, y, `<g transform="translate(${-side * 56} 0)">${shape(p, 'fill="url(#vs-cloth)" stroke="#2c2347" stroke-width="4"')}${shape(`M${side * -4} -46Q${side * 6} 0 ${side * -2} 48`, 'fill="none" stroke="#FF9EC1" stroke-width="7"')}${shape(`M${side * 30} -58Q${side * 16} 0 ${side * 24} 56`, 'fill="none" stroke="#2c2347" stroke-width="3" opacity=".5"')}</g>`)
      T.show(el, t0, t3)
      T.at(el, 'scale', 0, '0 1').to(el, 'scale', t0, t1, '1 1', OUT).to(el, 'scale', t2, t3, '0 1', HIT)
    }
  }
  // Две полные позиции рядом в половину размера на фоне back.
  beside(views, back, t0, t1) {
    const { T } = this
    T.show(this.put(this.air, 0, 0, back), t0, null)
    return views.map((html, i) => {
      const el = this.put(this.air, 0, 0, `<g>${html}</g>`)
      T.show(el, t0, null)
      T.at(el, 'scale', 0, '.94 .94').at(el, 'translate', 0, px(i ? 130 : -80, 24)).to(el, 'scale', t0, t1, '.485 .485', OUT).to(el, 'translate', t0, t1, px(i ? 406 : 6, 206), OUT)
      return el.firstChild
    })
  }
  // Снимок позиции одним рисунком, который можно повторять и резать.
  sheet(men = [...this.men.values()], extra = '') {
    const id = `vs-sheet${++sheets}`, defs = this.low.firstChild, g = document.createElementNS(NS, 'g')
    g.id = id
    g.innerHTML = checker('var(--light)', 'var(--dark)') + extra + men.map(m => { const [x, y] = this.c(m.sq); return `<g transform="translate(${x - 50} ${y - 50})">${art(m.ch)}</g>` }).join('')
    defs.append(g)
    return `<use href="#${id}"/>`
  }
}

// ---------- постановки ----------
// Каждая: (S — сцена доски A, p — пункт плана, t — начало, B — сцена второй доски или null) → конец.
const GOLD = '#FFD447', PLUM = '#48235F', TEAL = '#55E6DC', PINK = '#FF83A8', ROSE = '#FF89B3', COAL = '#211B29', COBALT = '#3769ED', MILK = '#F6F3E8', RED = '#D72849', AZURE = '#198BD8', BRASS = '#E7BD59', LIME = '#B7ED42', GRAPH = '#262333'
const angle = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0])
const deg = a => a * 360 / TAU
const disc = (r, x, y) => `circle(${n1(r)}px at ${n1(x)}px ${n1(y)}px) view-box`
const tail = (S, p, t, dur = 160) => (p.move ? S.move(p.move, t + 20, dur) : t)
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
// Сколько от точки до края доски в направлении (u, v).
const room = ([x, y], u, v) => Math.min(...[[x, u], [y, v]].map(([q, k]) => (Math.abs(k) < 1e-6 ? 800 : (k > 0 ? 800 - q : q) / Math.abs(k))))
// Частицы, которые замирают на время остановки и потом летят дальше.
function motes(S, x, y, n, t, stop, go, end, r = 170, seed = 31) {
  const d = dice(seed), { T } = S
  for (let i = 0; i < n; i++) {
    const a = d(0, TAU), q = d(.3, 1) * r, el = S.put(S.air, x + Math.cos(a) * q, y + Math.sin(a) * q, `<rect x="-3.500" y="-3.500" width="7" height="7" transform="rotate(45)" fill="${i % 3 ? GOLD : '#fff'}" stroke="${PLUM}" stroke-width="1.500"/>`)
    const vx = d(-30, 30), vy = d(-44, -14)
    T.show(el, t, end, 20, 70)
    T.to(el, 'translate', t, stop, px(vx, vy)).to(el, 'translate', go, end, px(vx * 2, vy * 2))
  }
}
const ban = '<circle r="13" fill="#17111f" stroke="#fff" stroke-width="3"/><path d="M-6 6L6 -6M-1 -6H6V1" fill="none" stroke="#fff" stroke-width="3"/><path d="M-9 -9L9 9" stroke="#FF83A8" stroke-width="4"/>'


// Пять коротких борозд поперёк пути.
function grooves(S, [x, y], an, t0, t1) {
  for (let i = 0; i < 5; i++) {
    const k = -52 + i * 26, el = S.put(S.trail, x, y, shape(path([[k - 12, -54], [k - 5, -54], [k + 12, 54], [k + 4, 54]]), `fill="${MILK}" stroke="${COBALT}" stroke-width="3.500"`), deg(an))
    S.T.show(el, t0 + i * 14, t1, 0, 60)
    S.T.at(el, 'scale', 0, '1 0').to(el, 'scale', t0 + i * 14, t0 + 60 + i * 14, '1 1', OUT)
  }
}
// Клетка сжимается гармошкой в черту и расправляется; в просвете видна изнанка.
function pleat(S, s, an, t0, t1, t2, t3, line = false) {
  const { T } = S, [x, y] = S.c(s), slope = Math.abs(Math.sin(2 * an)) > .5, len = slope ? 142 : 100, box = poly([[-50, -50], [50, -50], [50, 50], [-50, 50]])
  const light = ((x - 50) / 100 + (y - 50) / 100) % 2 === 0, N = 8, w = len / N
  let slats = ''
  for (let i = 0; i < N; i++) slats += `<rect x="${n1(-len / 2 + i * w)}" y="${-len / 2}" width="${n1(w + .6)}" height="${len}" style="fill:var(${light ? '--light' : '--dark'})"/>`
  let shade = ''
  for (let i = 0; i < N; i++) shade += `<rect x="${n1(-len / 2 + i * w)}" y="${-len / 2}" width="${n1(w)}" height="${len}" fill="${i % 2 ? '#17111f' : '#fff'}" opacity=".32"/>`
  const teeth = Array.from({ length: Math.round(len / 12) }, (_, i) => `l${i % 2 ? -9 : 9} 12`).join('')
  const el = S.put(S.ground, x, y, `<g style="clip-path:${box}"><g transform="rotate(${n1(deg(an))})"><rect x="-75" y="-75" width="150" height="150" fill="${COBALT}"/><path d="M${-len / 2 + 2} ${-len / 2}${teeth}M${len / 2 - 11} ${-len / 2}${teeth}" fill="none" stroke="${MILK}" stroke-width="5"/><g>${slats}<g>${shade}</g></g></g></g>`)
  const strip = el.firstChild.firstChild.lastChild
  T.show(el, t0, t3)
  T.to(strip, 'scale', t0, t1, line ? '0 1' : '.07 1', HIT).to(strip, 'scale', t2, t3, '1 1', OUT)
  T.at(strip.lastChild, 'opacity', 0, 0).to(strip.lastChild, 'opacity', t0, t1, 1).to(strip.lastChild, 'opacity', t2, t3, 0)
}
// Три черты над целью утолщаются по очереди и падают. heap — накладываются друг на друга.
function bars(S, x, y, t0, t1, drop, heap = false) {
  const { T } = S, step = (t1 - t0) / 4, y0 = Math.max(16, y - 92) // у верхнего края черты не выходят за доску
  for (let i = 0; i < 3; i++) {
    const el = S.put(S.air, x, y0 + i * 17, `<rect x="-36" y="-6" width="72" height="12" fill="${LIME}" stroke="${GRAPH}" stroke-width="4"/>`)
    T.show(el, t0 + i * step * .8, t1 + 75, 0, 35)
    T.at(el, 'scale', 0, '.7 .25').to(el, 'scale', t0 + i * step * .8, t0 + i * step * .8 + step, '1 1', OUT)
    T.to(el, 'translate', t1 - 10, t1 + 25, px(0, drop + (heap ? 34 - i * 17 : 0)), HIT)
  }
}
// Обод с тремя зажимами; open — размыкается.
function clamps(S, x, y, t0, t1, t2, open = false) {
  const { T } = S, ring = S.put(S.trail, x, y + 30, `<ellipse rx="42" ry="17" fill="none" stroke="${GRAPH}" stroke-width="10"/><ellipse rx="42" ry="17" fill="none" stroke="${LIME}" stroke-width="4"/>`)
  T.show(ring, t0, t2, 0, 50)
  for (const [u, v] of [[-42, 0], [42, 0], [0, 17]]) {
    const el = S.put(S.air, x + u, y + 30 + v, `<path d="M-9 -13H9V9H-9Z" fill="${LIME}" stroke="${GRAPH}" stroke-width="4"/><path d="M-4 -5H4" stroke="${GRAPH}" stroke-width="4"/>`), away = px(Math.sign(u) * 26, u ? -8 : 26)
    T.show(el, t0, t2, 0, open ? 90 : 50)
    if (open) T.to(el, 'translate', t0 + 20, t2, away, OUT)
    else T.at(el, 'translate', 0, away).to(el, 'translate', t0, t1, px(0, 0), HIT)
  }
}
const ruler = (S, x, y, t0, t1) => S.T.show(S.put(S.air, x + 26, y - 36, `<rect x="-24" y="-14" width="48" height="28" rx="4" fill="${GRAPH}" stroke="${LIME}" stroke-width="3"/>${text('≤2', 19, `y="-2" fill="${LIME}"`)}<path d="M-17 13V7M-8 13V9M0 13V7M8 13V9M17 13V7" stroke="${LIME}" stroke-width="2"/>`), t0, t1, 30, 40)
// Вторая доска складывается в узкую полосу и уходит за край.
function fold(B, t0, t1) {
  const { T } = B, use = B.sheet(), floor = B.put(B.air, 0, 0, '<rect width="800" height="800" style="fill:var(--bg, #131824)"/>')
  T.show(floor, t0, null)
  const el = B.put(B.air, 800, 0, `<g transform="translate(-800 0)">${use}</g>`), cover = B.put(B.air, 800, 0, `<g transform="translate(-820 400)">${B.cloth(840, 840)}</g>`)
  T.show(el, t0, null)
  T.show(cover, t0, t1, 120, 0)
  for (const q of [el, cover]) T.to(q, 'scale', t0, t0 + (t1 - t0) * .7, '.06 1', SOFT).to(q, 'translate', t0 + (t1 - t0) * .72, t1, px(90, 0), HIT)
}

// ---------- спокойный режим ----------
const TINT = { pause: GOLD, repair: TEAL, charge: ROSE, shift: COBALT, foresight: RED, gates: AZURE, gravity: LIME, parallel: '#B798EF' }
for (const [key,set] of Object.entries(EXTRA)) TINT[key]=set.color
const KIND = { mine: ROSE, freeze: RED, gates: AZURE }
// Цвет метки: свой у встроенных, у «<набор>.<имя>» — цвет набора.
const kindTint = kind => KIND[kind] ?? TINT[String(kind).split('.')[0]] ?? ROSE
const tintOf = p => (p.id === 'effectEnd' ? kindTint(p.kind) : TINT[p.id.slice(0, -1)] ?? (/^boom/.test(p.id) ? ROSE : /^for/.test(p.id) ? RED : p.id === 'gatePass' ? AZURE : '#B798EF'))
// Какие клетки обвести: [клетка, подпись] до и после. Чужая мина клеток не даёт.
function touched(p) {
  const out = []
  if (p.steps) p.steps.forEach((m, i) => out.push([m.from, i ? null : '•'], [m.exit ?? m.to, String(i + 1)]))
  else if (p.moves && p.id === 'foresight2') p.moves.forEach((m, i) => out.push([m.from, null], [m.to, i ? 'II' : 'I']))
  else if (p.id === 'forkAnswer') out.push([p.moves[0].from, null], [p.moves[0].to, null])
  else if (p.moves) return out
  else if (p.id === 'gift') p.men.forEach(m => out.push([m.sq, null]))
  else if (p.squares) p.squares.forEach(s => out.push([s, null]))
  else if (p.cells) p.cells.forEach(s => out.push([s, p.id === 'boom' ? '×' : null]))
  else if (p.undo) p.undo.forEach((u, i) => u.moved.forEach(m => out.push([m.to, '−' + (i + 1)])))
  else {
    if (p.from !== undefined) out.push([p.from, null])
    if (p.at !== undefined) out.push([p.at, '×'])
    if (p.donor) out.push([p.donor.sq, '×'])
    if (p.to !== undefined) out.push([p.to, p.back ? '−' + p.back : p.cap ? '×' : null])
    if (p.sq !== undefined) out.push([p.sq, null])
  }
  if (p.id === 'gatePass') out.push([p.move.to, 'I'], [p.move.exit, 'I'])
  return out
}
export const readMs = lines => Math.max(2500, 1000 + 70 * lines.join(' ').length)
// Табличка на доске A. men — фигуры после хода, turn — кто ходит дальше, list — сцены: их клетки тоже нужны игроку.
// Место ищем в верхней или нижней трети: перебираем две величины шрифта и все положения, цена — сколько фигур закрыто
// (фигуры следующего хода в десять раз дороже), клетки сцены, уменьшение и удаление от середины. Если фигуру закрыть
// всё же пришлось, подложка становится прозрачнее, чтобы фигура просвечивала.
export function note(board, lines, list, men, turn) {
  const root = h('div', { class: 'vfx-note', 'aria-hidden': 'true' }, lines.map(x => h('span', {}, x)))
  board.el.append(root)
  const size = board.el.clientWidth, need = Array(64).fill(0), cover = Array(64).fill(false)
  for (const m of men) { need[m.sq] += (m.ch < 'a' ? 'w' : 'b') === turn ? 40 : 4; cover[m.sq] = true }
  for (const p of list) for (const [s] of touched(p)) need[s] += 6
  let best = null
  // Четыре вида: два шрифта, широкая строка или узкий столбец в две-три строки (пролезает между фигурами).
  for (const [font, fine, cap] of [[15, 0, ''], [13, 1.2, ''], [15, .6, '52%'], [13, 1.8, '52%']]) {
    root.style.fontSize = font + 'px'
    root.style.maxWidth = cap
    root.style.width = ''
    // После переноса строк блок остаётся широким: ужимаем до самой длинной строки.
    const range = document.createRange(), wide = Math.max(...[...root.children].flatMap(x => { range.selectNodeContents(x); return [...range.getClientRects()].map(r => r.width) }))
    const width = Math.ceil(wide) + 27, w = width / size * 8, hh = root.offsetHeight / size * 8
    for (let y = .08; y + hh <= 7.93; y += .1) {
      const mid = y + hh / 2
      if (mid > 2.67 && mid < 5.33) continue
      for (let x = .08; x + w <= 7.93; x += .1) {
        let cost = fine + Math.abs(x + w / 2 - 4) * .3 + Math.min(mid, 8 - mid) * .1, hits = 0
        need.forEach((v, s) => {
          if (!v) return
          const [a, b] = board.xy(s), dx = Math.min(x + w, a + .86) - Math.max(x, a + .14), dy = Math.min(y + hh, b + .92) - Math.max(y, b + .1)
          if (dx > 0 && dy > 0) { cost += v * (.3 + dx * dy); if (cover[s]) hits++ }
        })
        if (!best || cost < best.cost) best = { cost, x, y, font, width, hits, cap }
      }
    }
  }
  if (best) {
    root.style.fontSize = best.font + 'px'
    root.style.maxWidth = best.cap
    root.style.width = best.width + 'px'
    root.style.left = n1(best.x * 125) / 10 + '%'
    root.style.top = n1(best.y * 125) / 10 + '%'
    root.classList.toggle('vfx-note-thin', best.hits > 0)
  }
  return root
}
// Спокойный кадр: рамки на затронутых клетках, а когда меняется вся доска — рамка вокруг неё. B — вторая доска.
export function outline(S, list, t0, t1, B = null) {
  for (const p of list) {
    const color = tintOf(p), on = p.id === 'forkAnswer' || p.id === 'gift' ? [S, B] : [S]
    for (const Q of on) for (const [s, label] of Q ? touched(p) : []) {
      const [x, y] = Q.c(s)
      const el = Q.put(Q.air, x, y, `<rect x="-46" y="-46" width="92" height="92" fill="none" stroke="#17111f" stroke-width="10"/><rect x="-46" y="-46" width="92" height="92" fill="none" stroke="${color}" stroke-width="6"/>` + (label ? `<rect x="14" y="-46" width="32" height="28" fill="#17111f"/>${text(label, 19, `x="30" y="-32" fill="${color}"`)}` : ''))
      Q.T.show(el, t0, t1)
    }
    const whole = p.id === 'parallel2' ? S : p.id === 'forkPick' ? (p.pick ? B : S) : p.id === 'sideClose' ? B : null
    if (whole) whole.T.show(whole.put(whole.air, 0, 0, `<rect x="9" y="9" width="782" height="782" fill="none" stroke="#17111f" stroke-width="18"/><rect x="9" y="9" width="782" height="782" fill="none" stroke="${color}" stroke-width="10"/>`), t0, t1)
  }
}
// Спокойный режим: значки ушедших фигур и снятых меток не остаются во втором кадре.
export function unmark(S, before, after, list, t) {
  before.at.forEach((id, s) => { if (id !== after.at[s]) S.mute(s, t) })
  for (const p of list) {
    if (p.id === 'effectEnd') for (const s of p.squares ?? [p.sq]) S.mute(s, t, p.kind)
    if (p.id === 'gatePass' || p.kind === 'gates') { S.untie(t); for (const s of p.squares ?? [p.move.to, p.move.exit]) S.mute(s, t) }
  }
}

// Общие приёмы: ими пользуются scenes/*.js и vfx-loud.js.
export { AZURE, BODY, BRASS, COAL, COBALT, GOLD, GRAPH, KIND, LIME, MILK, NS, PIECES, PINK, PLUM, RED, REST, ROSE, STRIPES, TAU, TEAL, TINT, angle, ban, bars, checker, circle, clamp, clamps, crack, deg, dice, disc, dot, fold, gear, grooves, inner, mid, motes, n1, path, pleat, polar, poly, px, rays, room, ruler, seams, shape, star, stars, tail, text, ticks, tintOf, kindTint, tone, touched }

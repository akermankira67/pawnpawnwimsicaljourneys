// Шкала времени, сцена поверх доски, общий набор приёмов и из него — постановка каждого умения.
// Всё движение — функция времени в мс от начала показа, поэтому работают пауза и покадровый шаг.
// Единица геометрии: 100 на клетку, поле 800×800.
import { h } from './dom.js'
import { pieceSvg } from './pieces.js'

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
const REST = { opacity: 1, translate: '0px 0px', scale: '1 1', rotate: '0deg', clipPath: 'none', strokeDashoffset: 0 }
export class Time {
  constructor() { this.tracks = new Map(); this.anims = []; this.end = 0 }
  keys(el, prop) {
    let own = this.tracks.get(el)
    if (!own) this.tracks.set(el, own = {})
    return own[prop] ??= []
  }
  // Мгновенная смена значения в момент t.
  at(el, prop, t, v) {
    const k = this.keys(el, prop), last = k.at(-1)
    if (t > 0 || last) { const from = Math.max(t, last?.t ?? 0); k.push({ t: from, v: last?.v ?? REST[prop] ?? v }, { t: from, v }) } else k.push({ t: 0, v })
    return this
  }
  // Плавный переход к v за время t0…t1.
  to(el, prop, t0, t1, v, ease = 'linear') {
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
  build(total) {
    this.end = total
    for (const [el, props] of this.tracks) {
      for (const [prop, keys] of Object.entries(props)) {
        const frames = keys.map(k => ({ offset: Math.min(1, k.t / total), [prop]: k.v, easing: k.ease ?? 'linear' }))
        if (frames[0].offset > 0) frames.unshift({ ...frames[0], offset: 0 })
        if (frames.at(-1).offset < 1) frames.push({ ...frames.at(-1), offset: 1 })
        const a = el.animate(frames, { duration: total, fill: 'both' })
        a.pause()
        this.anims.push(a)
      }
    }
  }
  seek(t) { for (const a of this.anims) { a.pause(); a.currentTime = Math.min(this.end, Math.max(0, t)) } }
  start(t = 0) { for (const a of this.anims) { a.currentTime = t; a.play() } } // начатые вместе идут в ногу
  stop() { for (const a of this.anims) a.cancel(); this.anims = []; this.tracks.clear() }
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
    const cell = this.board.badgeEl?.(s), el = kind ? cell?.querySelector(`[data-kind=${kind}]`) : cell
    if (el) this.T.at(el, 'opacity', t, 0)
  }
  // Пунктир между воротами, если пара на доске одна.
  untie(t) { const all = this.board.under.querySelectorAll('.gu, .go'); if (all.length === 2) for (const el of all) this.T.at(el, 'opacity', t, 0) }
  xy(s) { const [x, y] = this.c(s); return px(x - 50, y - 50) }
  slide(id, to, t0, t1, ease = SOFT) {
    const m = this.raise(id)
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
    this.T.show(el, t0, t1, 30, 40)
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
  move(m, t, dur = 150, ease = SOFT) {
    const { T } = this, man = this.man(m.id, m.ch, m.from), end = t + dur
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
// Причина словами: её же показывает спокойный режим.
const WHY = {
  check: ['Король на B под шахом', 'переноса нет'], over: ['На доске B', 'ходов больше нет'], unused: ['Перенос', 'не выбран'],
  result: ['Доска B закрыта:', 'партия окончена'], open: ['Открыта доска B', 'с прошлой позицией']
}
const plaque = (S, [a, b], y = 400) => S.put(S.air, 400, y, `${shape(path([[-290, -80], [280, -96], [296, 84], [-276, 94]]), `fill="${MILK}" stroke="#2c2347" stroke-width="9"`)}${text(a, a.length > 12 ? 33 : 44, 'y="-26" fill="#17111f"')}${text(b, b.length > 16 ? 33 : 44, 'y="32" fill="#17111f"')}`)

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

export const SCENES = {
  // ---------- набор раскрыт ----------
  reveal(S, p, t, B, card) { return card ? card.glint(t, t + 240, TINT[p.set]) : t },

  // ---------- пауза ----------
  pause0(S, p, t) {
    const { T } = S, [x, y] = S.c(p.from), by = y + 34, [X, Y] = S.c(p.to), end = t + 380
    const neg = S.world('#5d4478', '#FFDF83') // тона полей меняются местами
    T.at(neg, 'clipPath', 0, disc(0, x, by)).to(neg, 'clipPath', t, t + 110, disc(150, x, by), OUT).to(neg, 'clipPath', t + 260, end, disc(0, X, Y + 34), HIT)
    const ring = S.put(S.trail, x, by, circle(148, `fill="none" stroke="${PLUM}" stroke-width="11"`) + circle(148, `fill="none" stroke="${GOLD}" stroke-width="6"`) + shape(ticks(142, 40, 9), `stroke="${GOLD}" stroke-width="4" fill="none"`))
    T.show(ring, t, end)
    T.at(ring, 'scale', 0, '0 0').to(ring, 'scale', t, t + 110, '1 1', OUT).to(ring, 'scale', t + 260, end, '0 0', HIT).to(ring, 'translate', t + 260, end, px(X - x, Y - y), HIT)
    motes(S, x, by - 20, 9, t, t + 90, t + 260, end + 40, 120)
    const shade = S.put(S.trail, x, by, `<ellipse rx="31" ry="10" fill="${PLUM}" opacity=".85"/>`)
    T.show(shade, t, end)
    T.to(shade, 'translate', t + 260, end - 20, px(X - x, Y - y), HIT)
    T.show(S.ghost(p.ch, p.from, 'vs-gold'), t + 120, t + 260, 0, 60, .5)
    T.to(S.men.get(p.man).body, 'scale', t + 60, t + 118, '1.1 .88')
    S.slide(p.man, p.to, t + 120, t + 146, HIT)
    T.to(S.men.get(p.man).body, 'scale', t + 146, t + 180, '1 1', OUT)
    S.streak(p.from, p.to, t + 125, t + 250, GOLD, 20)
    return tail(S, p, end)
  },
  pause1(S, p, t) {
    const { T } = S, [a, b] = p.steps, [x, y] = S.c(a.from), far = 1130, end = t + 760
    const grey = S.world('#C4B9CF', '#77628C', shape(ticks(400, 120, 18), `transform="translate(400 400)" stroke="${PLUM}" stroke-width="3" opacity=".45"`) + [120, 240, 360, 480].map(r => circle(r, `fill="none" stroke="${PLUM}" stroke-width="2" opacity=".35"`, x, y)).join(''))
    T.at(grey, 'clipPath', 0, disc(0, x, y)).to(grey, 'clipPath', t, t + 180, disc(far, x, y), 'ease-in').to(grey, 'clipPath', t + 540, end, disc(0, x, y), 'ease-out')
    const ring = S.put(S.trail, x, y, circle(100, `fill="none" stroke="${GOLD}" stroke-width="9" vector-effect="non-scaling-stroke"`) + circle(108, 'fill="none" stroke="#fff" stroke-width="3" vector-effect="non-scaling-stroke"') + shape(ticks(96, 48, 6), `stroke="${GOLD}" stroke-width="2.500" fill="none"`))
    T.show(ring, t, end)
    T.at(ring, 'scale', 0, '0 0').to(ring, 'scale', t, t + 180, '11.3 11.3', 'ease-in').to(ring, 'scale', t + 540, end, '0 0', 'ease-out')
    motes(S, 400, 400, 16, t, t + 110, t + 560, end + 30, 380, 9)
    const go = (m, t0, n) => {
      S.streak(m.from, m.to, t0 + 60, end, GOLD, 24)
      T.show(S.ghost(m.ch, m.from, 'vs-gold'), t0 + 40, end, 0, 160, .55)
      T.to(S.man(m.id, m.ch, m.from).body, 'scale', t0, t0 + 60, '1.12 .86')
      const cap = m.cap && !m.hold
      const stop = S.move(cap ? { ...m, cap: null } : m, t0 + 60, 70, HIT)
      T.to(S.men.get(m.id).body, 'scale', t0 + 130, t0 + 160, '1 1', OUT)
      const [u, v] = S.c(m.to)
      S.tag(n, u + 32, v - 34, t0 + 110, end, GOLD, PLUM)
      if (cap) {
        // Осколки повисают до возвращения времени.
        S.off(m.cap.id, t0 + 120)
        S.ink(...S.c(m.cap.sq), t0 + 118, { r: 60, color: GOLD })
        const d = dice(17)
        for (const { el, dx, dy } of S.shards(m.cap.ch, m.cap.sq)) {
          const an = Math.atan2(dy, dx) + d(-.3, .3), q = d(38, 62), ux = Math.cos(an) * q, uy = Math.sin(an) * q - 8, r = d(-70, 70)
          T.show(el, t0 + 120, end + 30, 0, 90)
          T.to(el, 'translate', t0 + 120, t0 + 165, px(ux, uy), OUT).to(el, 'rotate', t0 + 120, t0 + 165, `${n1(r)}deg`, OUT)
          T.to(el, 'translate', t + 560, end + 30, px(ux * 1.2, uy + 90), 'ease-in').to(el, 'rotate', t + 560, end + 30, `${n1(r * 2)}deg`, 'ease-in')
        }
      }
      return stop
    }
    go(a, t + 180, 'I')
    if (b) go(b, t + 350, 'II')
    return end + 30
  },
  pause2(S, p, t) {
    const { T } = S, m0 = p.steps[0], [x, y] = S.c(m0.from), wide = t + 220 + 160 * p.steps.length, end = wide + 260
    S.panel(t + 30, t + 300, GOLD)
    // Два крупных обода у краёв доски разом останавливаются.
    for (const [cx, cy, r, sp] of [[-120, 170, 330, 60], [930, 640, 380, -48]]) {
      const g = S.put(S.ground, cx, cy, `<path fill-rule="evenodd" d="${gear(r, 34, 26)}" fill="${GOLD}" stroke="${PLUM}" stroke-width="6"/>` + shape(ticks(r - 80, 60, 15), `stroke="${PLUM}" stroke-width="6" fill="none"`) + circle(r - 112, `fill="none" stroke="${GOLD}" stroke-width="9"`))
      T.show(g, t, end, 50, 110)
      T.at(g, 'rotate', 0, `${-sp}deg`).to(g, 'rotate', t, t + 140, '0deg').to(g, 'rotate', wide + 130, end, `${sp * 1.4}deg`, 'ease-in')
    }
    const neg = S.world('#241533', '#6b4b86')
    T.show(neg, t + 145, t + 220)
    T.show(S.ghost(m0.ch, m0.from, 'vs-gold', S.air), t + 145, t + 220)
    const sil = S.put(S.trail, x, y, shape(rays(66, 190, 26, 3, 8), `fill="${GOLD}"`))
    T.show(sil, t + 145, t + 220)
    motes(S, x, y, 14, t, t + 140, wide + 200, end + 40, 260, 12)
    p.steps.forEach((m, i) => {
      const t0 = t + 220 + 160 * i, [u, v] = S.c(m.from), last = i === p.steps.length - 1, back = wide + 45 * i
      const g = S.ghost(m.ch, m.from, 'vs-gold')
      T.show(g, t0 + 40, back + 80, 0, 0, .72)
      T.to(g, 'translate', back, back + 80, px(...S.c(p.steps.at(-1).to).map((q, j) => q - [u, v][j])), HIT)
      const mark = S.put(S.air, u - 33, v - 33, circle(15, `fill="${PLUM}" stroke="${GOLD}" stroke-width="4"`) + text(i + 1, 19, `fill="${GOLD}"`))
      T.show(mark, t0 + 40, back + 60)
      T.to(S.men.get(m.id).body, 'scale', t0, t0 + 50, '1.14 .84')
      S.move(m, t0 + 50, 45, HIT)
      T.to(S.men.get(m.id).body, 'scale', t0 + 95, t0 + 120, '1 1', OUT)
      S.streak(m.from, m.to, t0 + 60, t0 + 250, GOLD, 26)
      if (last && m.cap) S.ink(...S.c(m.to), t0 + 85, { r: 74, color: GOLD })
    })
    const [u, v] = S.c(p.steps.at(-1).to), hit = wide + 45 * p.steps.length + 40
    S.ink(u, v, hit, { r: 88, color: GOLD, dur: 70, seed: 8 })
    T.to(S.men.get(m0.id).body, 'scale', hit, hit + 30, '1.12 1.12').to(S.men.get(m0.id).body, 'scale', hit + 30, end, '1 1', OUT)
    return end
  },

  // ---------- ремонт ----------
  repair0(S, p, t) {
    const { T } = S, a = S.c(p.from), b = S.c(p.to), end = t + 410
    const mould = S.ghost(p.ch, p.to, 'vs-wire')
    T.show(mould, t, end - 60, 30, 60)
    const veins = S.put(S.trail, ...b, mid(seams(p.ch)))
    T.show(veins, t, end, 60, 90)
    T.at(veins, 'clipPath', 0, 'polygon(-60px 60px,60px 60px,60px 60px,-60px 60px) view-box').to(veins, 'clipPath', t, t + 100, 'polygon(-60px 60px,60px 60px,60px -60px,-60px -60px) view-box')
    const seam = S.draw(S.line([a[0], a[1] + 30], [b[0], b[1] + 30], `stroke="${TEAL}" stroke-width="9"`), t + 100, t + 200)
    T.show(seam.el, t + 100, end, 0, 110)
    // Крупинки лака бегут к прежнему месту раньше пешки.
    const d = dice(6)
    for (let i = 0; i < 12; i++) {
      const el = S.put(S.trail, a[0] + d(-20, 20), a[1] + 30 + d(-12, 8), circle(d(3, 7), `fill="${i % 3 ? TEAL : PINK}" stroke="#17111f" stroke-width="1.500"`)), t0 = t + 105 + i * 7
      T.show(el, t0, end, 0, 90)
      T.to(el, 'translate', t0, t0 + 95, px(b[0] - a[0], b[1] - a[1]), SOFT)
    }
    const m = S.men.get(p.man)
    T.to(m.body, 'scale', t + 130, t + 205, '1.12 .84')
    T.show(S.ghost(p.ch, p.from, 'vs-teal'), t + 210, end, 0, 150, .5)
    S.slide(p.man, p.to, t + 210, t + 285, HIT)
    T.to(m.body, 'scale', t + 285, t + 330, '1 1', OUT)
    S.ink(b[0], b[1] + 10, t + 275, { r: 52, color: TEAL, lines: 14 })
    const done = tail(S, p, end)
    T.show(S.put(S.air, b[0] - 32, b[1] - 32, ban), t + 330, done)
    return done
  },
  repair1(S, p, t) {
    const { T } = S, [x, y] = S.c(p.sq), end = t + 600, m = S.man(p.man, p.ch, p.sq)
    const wire = S.ghost(p.ch, p.sq, 'vs-wire')
    T.at(wire, 'clipPath', 0, 'polygon(-60px 50px,60px 50px,60px 50px,-60px 50px) view-box').to(wire, 'clipPath', t, t + 140, 'polygon(-60px 50px,60px 50px,60px -60px,-60px -60px) view-box')
    T.show(wire, t, end - 60, 20, 60)
    const halo = S.put(S.trail, x, y + 34, `<ellipse rx="40" ry="14" fill="none" stroke="${TEAL}" stroke-width="5"/><ellipse rx="54" ry="20" fill="none" stroke="${PINK}" stroke-width="3" stroke-dasharray="16 12"/>`)
    T.show(halo, t, end, 60, 80)
    T.to(halo, 'rotate', t, end, '0deg')
    // Кусочки прилетают из лотка: сперва основание, последним навершие.
    const bits = S.shards(p.ch, p.sq)
    S.gather(bits, [x + (x > 400 ? -270 : 270), S.tray(p.c)], p.sq, t + 130, t + 470, 5, 60)
    for (const { el } of bits) T.at(el, 'opacity', t + 480, 0)
    S.on(p.man, t + 480)
    const cracks = S.put(S.air, x, y, mid(seams(p.ch)))
    T.show(cracks, t + 440, end)
    T.at(cracks, 'clipPath', 0, 'polygon(-60px -60px,60px -60px,60px 60px,-60px 60px) view-box').to(cracks, 'clipPath', t + 490, end, 'polygon(-60px -60px,60px -60px,60px -60px,-60px -60px) view-box')
    T.at(m.body, 'scale', t + 480, '1.12 .9').to(m.body, 'scale', t + 480, t + 540, '1 1', OUT)
    S.ink(x, y, t + 455, { r: 60, color: TEAL, lines: 16, dur: 70 })
    S.dust(x, y - 20, 10, t + 480, end, { color: TEAL, r: 66, size: 5 })
    return end
  },
  repair2(S, p, t) {
    const { T } = S, { donor } = p, a = S.c(donor.sq), b = S.c(p.sq), end = t + 940
    S.panel(t, t + 330, TEAL, -1)
    // Крупный план трещины на пешке в косой панели.
    const cx = a[0] < 400 ? 560 : 240, cy = a[1] < 400 ? 540 : 260
    const box = [[-190, -120], [170, -160], [190, 130], [-165, 165]]
    const zoom = S.put(S.air, cx, cy, shape(path(box), `fill="${TEAL}" stroke="#17111f" stroke-width="12"`) + `<g style="clip-path:${poly(box)}">${shape(rays(90, 300, 34, 14, 9), 'fill="#17111f"')}<g transform="translate(-150 -165) scale(3)">${art(donor.ch)}</g><g transform="translate(-150 -165) scale(3)">${seams(donor.ch)}</g></g>`)
    T.show(zoom, t + 20, t + 200, 30, 20)
    T.at(zoom, 'scale', 0, '.7 .7').to(zoom, 'scale', t + 20, t + 90, '1 1', OUT)
    S.off(donor.id, t + 180)
    // Пешка распадается на пластины, они летят к новому месту.
    const plates = S.shards(donor.ch, donor.sq), d = dice(8)
    plates.forEach(({ el }, i) => {
      const t0 = t + 180 + i * 6, up = [d(-60, 60), d(-70, 20)], t1 = t + 420 + i * 22
      T.show(el, t0, t1 + 120, 0, 30)
      T.to(el, 'translate', t0, t + 380, px(...up), OUT).to(el, 'rotate', t0, t + 380, `${n1(d(-90, 90))}deg`, OUT)
      T.to(el, 'translate', t1, t1 + 120, px(b[0] - a[0] + d(-14, 14), b[1] - a[1] + d(-10, 20)), HIT)
    })
    // Основание катится ребром.
    const base = S.put(S.trail, a[0], a[1] + 26, `${circle(17, `fill="${donor.ch < 'a' ? '#fbf6ea' : '#38415a'}" stroke="#17111f" stroke-width="4"`)}<path d="M-17 0H17M0 -17V17" stroke="${PINK}" stroke-width="4"/>`)
    T.show(base, t + 200, t + 470, 0, 30)
    T.to(base, 'translate', t + 220, t + 410, px(b[0] - a[0], b[1] - a[1]), SOFT).to(base, 'rotate', t + 220, t + 410, `${b[0] >= a[0] ? 540 : -540}deg`, SOFT)
    const seam = S.draw(S.line([a[0], a[1] + 43], [b[0], b[1] + 43], `stroke="${PINK}" stroke-width="5" opacity=".8"`), t + 220, t + 410)
    T.show(seam.el, t + 200, t + 560, 0, 120)
    const ring = S.put(S.trail, a[0], a[1] + 30, `<ellipse rx="36" ry="13" fill="none" stroke="${TEAL}" stroke-width="6"/>`)
    T.show(ring, t + 190, end, 0, 420)
    const wire = S.ghost(p.ch, p.sq, 'vs-wire')
    T.show(wire, t + 330, t + 780, 60, 40)
    const bits = S.shards(p.ch, p.sq), m = S.man(p.man, p.ch, p.sq)
    S.gather(bits, [b[0] + (b[0] > 400 ? -260 : 260), S.tray(p.c)], p.sq, t + 380, t + 770, 13, 80)
    for (const { el } of bits) T.at(el, 'opacity', t + 780, 0)
    S.on(p.man, t + 780)
    S.ink(b[0], b[1], t + 780, { r: 84, color: TEAL, dur: 80 })
    const inked = S.ghost(p.ch, p.sq, 'vs-ink', S.air)
    T.show(inked, t + 780, t + 860)
    T.at(m.body, 'scale', t + 780, '1.16 1.16').to(m.body, 'scale', t + 860, end, '1 1', OUT)
    S.dust(...b, 12, t + 855, end, { color: PINK, r: 80, size: 6, gems: true })
    return end
  },

  // ---------- заряд ----------
  charge0(S, p, t, B, card) {
    const { T } = S, end = t + 280
    // Чужому зрителю на доске ничего, только щелчок на карточке набора, один и тот же для любой клетки.
    if (!p.own) card?.click(t, end)
    if (p.own) {
      const [x, y] = S.c(p.sq), b = S.button(x, y - 56, 1)
      T.show(b.el, t, t + 200, 30, 40)
      b.press(t + 70, t + 110)
      for (const q of [0, 1]) {
        const r = S.put(S.air, x, y - 22, `<ellipse rx="22" ry="7" fill="none" stroke="${COAL}" stroke-width="7"/><ellipse rx="22" ry="7" fill="none" stroke="${ROSE}" stroke-width="4"/>`)
        T.show(r, t + 110 + q * 45, t + 235 + q * 20)
        T.at(r, 'scale', 0, '.5 .5').to(r, 'translate', t + 110 + q * 45, t + 235, px(0, 54)).to(r, 'scale', t + 110 + q * 45, t + 235, '1.4 1.4')
      }
      const seal = S.put(S.air, x, y + 14, circle(11, `fill="${ROSE}" stroke="${COAL}" stroke-width="4"`) + circle(3.500, `fill="#fff"`))
      T.show(seal, t + 225, end + (p.move ? 180 : 0), 20, 60)
    }
    return tail(S, p, end)
  },
  charge1(S, p, t) {
    const { T } = S, [a, b] = p.pair, A = S.c(a.sq), B = S.c(b.sq), M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], an = deg(angle(A, B)), end = t + 480
    const btn = S.button(M[0], M[1] + 6, .85)
    T.show(btn.el, t, t + 146, 20, 0)
    btn.press(t + 60, t + 130)
    // Две половины одного кольца поворачиваются и смыкаются между пешками.
    for (const [q, k] of [[A, 0], [B, 180]]) {
      const el = S.put(S.trail, ...q, `<path d="M0 -44A44 44 0 0 0 0 44" fill="none" stroke="${COAL}" stroke-width="17"/><path d="M0 -44A44 44 0 0 0 0 44" fill="none" stroke="${ROSE}" stroke-width="9"/><path d="M0 -44A44 44 0 0 0 0 44" fill="none" stroke="#fff" stroke-width="2.500"/>`, an + k)
      T.show(el, t, t + 147)
      T.at(el, 'rotate', 0, '-120deg').to(el, 'rotate', t, t + 100, '0deg', OUT).to(el, 'translate', t + 100, t + 146, px(Math.hypot(M[0] - A[0], M[1] - A[1]) * .55, 0), HIT)
    }
    for (const [m, i] of [[a, 1], [b, 2]]) {
      S.off(m.id, t + 145)
      // Вспышка занимает ровно клетку пешки и соседей не задевает.
      const back = S.put(S.trail, ...S.c(m.sq), `<g style="clip-path:${poly([[-50, -50], [50, -50], [50, 50], [-50, 50]])}"><rect x="-50" y="-50" width="100" height="100" fill="${ROSE}"/>${shape(tone(76, 13, 40), `fill="${COAL}"`)}${shape(star(56, 11, 33 + i, .78), `fill="#fff" stroke="${COAL}" stroke-width="5"`)}</g>`)
      T.show(back, t + 145, t + 222)
      const sil = S.ghost(m.ch, m.sq, 'vs-hollow', S.air), hatch = S.put(S.air, ...S.c(m.sq), mid(`<g transform="translate(2.4 2.4) scale(.952)" style="clip-path:path('${BODY[m.ch.toLowerCase()]}') view-box"><g transform="translate(50 58)">${shape(rays(5, 62, 16, 40 + i, 7), `fill="${COAL}"`)}</g></g>`))
      T.show(sil, t + 145, t + 222)
      T.show(hatch, t + 145, t + 222)
      const bits = S.shards(m.ch, m.sq, 'vs-ink')
      for (const { el } of bits) S.trail.append(el.parentNode) // пыль ложится под соседние фигуры
      S.scatter(bits, t + 222, end, 30, 50 + i)
      S.dust(...S.c(m.sq), 16, t + 222, end, { color: COAL, r: 44, size: 6, fall: 8, seed: 60 + i, layer: S.trail })
      S.dust(...S.c(m.sq), 6, t + 222, end - 60, { color: ROSE, r: 34, size: 4, fall: 6, seed: 70 + i, layer: S.trail })
    }
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]), smoke = S.put(S.trail, ...A, shape(`M0 20Q${n1(len / 2)} -58 ${n1(len)} 20`, `fill="none" stroke="#5a5062" stroke-width="9" stroke-linecap="round" opacity=".75"`), an)
    T.show(smoke, t + 250, end, 50, 130)
    T.to(smoke, 'translate', t + 250, end, px(0, -14))
    return end
  },
  charge2(S, p, t) {
    const { T } = S, last = p.undo[0].moved[0] ?? p.undo[1]?.moved[0], [ox, oy] = last ? S.c(last.to) : [400, 400], end = t + 820
    S.panel(t + 90, t + 330, ROSE)
    const btn = S.button(clamp(ox, 70, 730), clamp(oy, 90, 700), 1.9)
    T.show(btn.el, t, t + 180, 20, 30)
    btn.press(t + 60, t + 130)
    // Белый диск вырастает из последнего действия и становится циферблатом, стрелки идут назад.
    const R = 330, face = S.put(S.ground, ox, oy, circle(R, `fill="#fff" stroke="${ROSE}" stroke-width="20" opacity=".93"`) + circle(R - 26, `fill="none" stroke="${COAL}" stroke-width="4"`) + shape(ticks(R - 30, 60, 17), `fill="none" stroke="${COAL}" stroke-width="6"`) + shape(tone(R - 60, 26, 130), `fill="${ROSE}" opacity=".45"`))
    T.show(face, t + 100, end, 0, 60)
    T.at(face, 'scale', 0, '0 0').to(face, 'scale', t + 100, t + 200, '1 1', OUT).to(face, 'translate', t + 200, t + 420, px(400 - ox, 400 - oy), SOFT).to(face, 'scale', t + 700, end, '0 0', HIT)
    for (const [len, w, turn] of [[190, 17, -150], [275, 10, -900]]) {
      const hand = S.put(S.ground, 400, 400, shape(path([[-w, 26], [-w * .5, -len], [0, -len - 26], [w * .5, -len], [w, 26]]), `fill="${COAL}"`))
      T.show(hand, t + 190, t + 720, 50, 30)
      T.to(hand, 'rotate', t + 200, t + 650, `${turn}deg`, 'cubic-bezier(.3,0,.4,1)')
    }
    // Сначала ответ соперника, затем прежний ход владельца: в обратном порядке.
    const span = 470 / p.undo.length
    p.undo.forEach((u, i) => {
      const t0 = t + 180 + span * i, t1 = t0 + span * .82
      for (const m of u.moved) {
        S.man(m.id, m.ch, m.from)
        const path = S.line(S.c(m.to), S.c(m.from), `stroke="${COAL}" stroke-width="7" stroke-dasharray="3 14"`)
        T.show(path.el, t0, t1, 0, 40)
        S.slide(m.id, m.to, t0 + span * .2, t1, SOFT)
        T.show(S.ghost(m.ch, m.from, 'vs-rose'), t0 + span * .25, t1 + 60, 0, 90, .55)
        if (m.as !== m.ch) S.turn(m.id, m.as, t0 + span * .2)
      }
      for (const b of u.back) {
        const m = S.man(b.id, b.ch, b.sq), bits = S.shards(b.ch, b.sq), d = dice(90 + i)
        for (const { el, dx, dy } of bits) {
          const a = Math.atan2(dy, dx) + d(-.5, .5), q = d(50, 85)
          T.show(el, t0, t1, 30, 0)
          T.at(el, 'translate', 0, px(Math.cos(a) * q, Math.sin(a) * q + 14)).to(el, 'translate', t0, t1, px(0, 0), 'ease-in')
          T.at(el, 'rotate', 0, `${n1(d(-110, 110))}deg`).to(el, 'rotate', t0, t1, '0deg', 'ease-in')
        }
        S.on(b.id, t1)
        T.at(m.body, 'scale', t1, '1.1 .9').to(m.body, 'scale', t1, t1 + 40, '1 1', OUT)
      }
      for (const g of u.gone) S.off(g.id, t0 + span * .3)
    })
    // Два отброшенных кадра истории сгорают по краям.
    p.undo.slice(0, 2).forEach((u, i) => {
      const card = 130, x = 315 + i * 170, y = 400, d = dice(77 + i), edge = k => Array.from({ length: 22 }, (_, j) => { const a = TAU * j / 22, s = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))); return polar(card / 2 / s * k * d(.86, 1.04), a) })
      const face = S.put(S.air, x, y, `<g>${shape(path(edge(1.12)), `fill="${COAL}"`)}${shape(path(edge(1.05)), `fill="${ROSE}"`)}</g><g><g transform="translate(${-card / 2} ${-card / 2}) scale(${card / 800})">${S.sheet([], (u.moved[0] ? [u.moved[0].from, u.moved[0].to] : []).map(s => { const [q, w] = S.c(s); return `<rect x="${q - 50}" y="${w - 50}" width="100" height="100" fill="${ROSE}"/>` }).join(''))}</g></g>`)
      T.show(face, t + 640, end + 20, 20, 30)
      T.to(face, 'scale', t + 690, end + 20, '.5 .5', 'ease-in').to(face, 'rotate', t + 650, end + 20, `${i ? 14 : -14}deg`)
      T.at(face.children[1], 'clipPath', 0, poly(edge(1.3))).to(face.children[1], 'clipPath', t + 660, end, poly(edge(.05)), 'ease-in')
      S.dust(x, y, 10, t + 700, end + 60, { color: i ? ROSE : COAL, r: 90, r0: 50, size: 5, fall: -30, seed: 80 + i })
    })
    if (!p.move) return end
    const m = p.move
    S.streak(m.from, m.exit ?? m.to, end + 60, end + 230, ROSE, 20)
    return Math.max(S.move(m, end + 30, 110, HIT) + 40, t + 1050)
  },
  boom(S, p, t) {
    if (p.move) t = S.move(p.move, t, 150)
    const { T } = S, [A, V] = p.cells, a = S.c(A), v = S.c(V), split = A !== V, end = t + 460, by = S.men.get(p.by.id), vic = S.men.get(p.victim.id)
    const pos = split ? [[p.victim, v, t], [p.by, a, t + 90]] : [[p.victim, v, t], [p.by, a, t + 70]]
    if (split) {
      const jag = S.put(S.air, 0, 0, shape(`M${v.join(' ')}L${n1((v[0] * 2 + a[0]) / 3 + 12)} ${n1((v[1] * 2 + a[1]) / 3 + 12)}L${n1((v[0] + a[0] * 2) / 3 - 12)} ${n1((v[1] + a[1] * 2) / 3 - 10)}L${a.join(' ')}`, `fill="none" stroke="${COAL}" stroke-width="13" stroke-linejoin="round"`) + shape(`M${v.join(' ')}L${n1((v[0] * 2 + a[0]) / 3 + 12)} ${n1((v[1] * 2 + a[1]) / 3 + 12)}L${n1((v[0] + a[0] * 2) / 3 - 12)} ${n1((v[1] + a[1] * 2) / 3 - 10)}L${a.join(' ')}`, `fill="none" stroke="#fff" stroke-width="5"`))
      T.show(jag, t + 50, t + 200)
    }
    for (const s of p.cells) S.mute(s, t)
    // Чёрные силуэты с белыми трещинами изнутри; первой вспыхивает пешка.
    pos.forEach(([m, q, t0], i) => {
      const man = m.id === p.by.id ? by : vic, g = document.createElementNS(NS, 'g')
      g.innerHTML = art(m.ch, 'vs-ink') + seams(m.ch, '#fff', 'none')
      man.art.append(g)
      T.at(man.art.firstChild, 'opacity', t, 0).at(g, 'opacity', 0, 0).at(g, 'opacity', t, 1)
      T.to(man.body, 'scale', t0, t0 + 70, '1.12 1.12')
      const flash = S.put(S.trail, ...q, shape(star(split || !i ? 74 : 92, 14, 44 + i, .6), `fill="${i ? ROSE : '#fff'}" stroke="${COAL}" stroke-width="8"`) + shape(rays(84, 150, 20, 46 + i, 7), `fill="${COAL}"`))
      T.show(flash, t0 + 40, t0 + 115)
      S.off(m.id, t0 + 110)
      S.scatter(S.shards(m.ch, split ? m.sq : A, 'vs-ink'), t0 + 110, end - 60, 30, 45 + i)
      S.dust(...q, 12, t0 + 110, end, { color: i ? COAL : ROSE, r: 52, size: 6, seed: 48 + i })
    })
    // Контур взрыва складывается внутрь клетки, соседей не задевает.
    for (const q of split ? [v, a] : [a]) {
      const out = S.put(S.air, ...q, shape(star(56, 12, 52, .72), `fill="none" stroke="${COAL}" stroke-width="12"`) + shape(star(56, 12, 52, .72), `fill="none" stroke="${ROSE}" stroke-width="6"`))
      T.show(out, t + 180, end, 0, 40)
      T.to(out, 'scale', t + 210, end, '0 0', 'ease-in').to(out, 'rotate', t + 210, end, '70deg', 'ease-in')
    }
    return end
  },
  boomQuiet(S, p, t) {
    if (p.move) t = S.move(p.move, t, 150)
    // Мина погасла: обычное взятие и струйка дыма.
    const [x, y] = S.c(p.cells[1]), el = S.put(S.air, x + 28, y - 30, circle(12, `fill="${COAL}" stroke="${ROSE}" stroke-width="3.500"`) + '<path d="M-6 -6L6 6M6 -6L-6 6" stroke="#fff" stroke-width="3.500"/>')
    S.T.show(el, t, t + 220, 0, 80)
    S.dust(x + 28, y - 34, 6, t + 20, t + 220, { color: '#8d8494', r: 26, fall: -26, size: 7 })
    return t + 220
  },

  // ---------- сдвиг ----------
  shift0(S, p, t) {
    const { T } = S, a = S.c(p.from), b = S.c(p.to), o = S.c(p.over.sq), an = angle(a, b), end = t + 430
    grooves(S, o, an, t, t + 300)
    pleat(S, p.over.sq, an, t + 120, t + 165, t + 270, t + 400)
    const m = S.men.get(p.man)
    T.to(m.body, 'scale', t + 60, t + 135, '.9 1.08')
    S.streak(p.from, p.to, t + 150, t + 330, COBALT, 28)
    S.slide(p.man, p.to, t + 140, t + 235, 'cubic-bezier(.8,0,.2,1)')
    S.raise(p.over.id) // препятствие целое и остаётся поверх складки
    T.to(m.body, 'scale', t + 235, t + 280, '1 1', OUT)
    S.ink(...b, t + 225, { r: 56, color: MILK, lines: 14 })
    return end
  },
  shift1(S, p, t) {
    const { T } = S, a = S.c(p.from), b = S.c(p.to), an = angle(a, b), end = t + 390, m = S.men.get(p.man)
    grooves(S, b, an, t, t + 200)
    pleat(S, p.to, an, t + 20, t + 160, t + 200, t + 300, true)
    T.to(m.body, 'scale', t + 90, t + 165, '1.1 .88')
    S.streak(p.from, p.to, t + 170, t + 320, COBALT, 28)
    S.slide(p.man, p.to, t + 165, t + 215, HIT)
    T.to(m.body, 'scale', t + 215, t + 270, '1 1', OUT)
    const [x, y] = S.c(p.mate), pin = S.put(S.trail, (b[0] + x) / 2, (b[1] + y) / 2, shape('M0 -40V40', `stroke="${MILK}" stroke-width="12"`) + shape('M0 -40V40', `stroke="${COBALT}" stroke-width="6"`), deg(an))
    T.show(pin, t + 205, end, 0, 120)
    S.ink(...b, t + 205, { r: 54, color: MILK, lines: 14, dur: 65 })
    // За спиной растягивается новая клетка обычной ширины.
    pleat(S, p.from, an, t + 214, t + 215, t + 290, end)
    return tail(S, p, end)
  },
  shift2(S, p, t) {
    const { T } = S, a = S.c(p.from), b = S.c(p.to), an = angle(a, b), rot = deg(an), len = Math.hypot(b[0] - a[0], b[1] - a[1]), end = t + 740, m = S.men.get(p.man)
    S.panel(t, t + 420, COBALT, -1)
    // Штрихи собираются в гребёнку. У края доски она сжимается внутрь: ни один зубец не выходит за поле.
    const d = dice(23), ux = Math.cos(an), uy = Math.sin(an), out = (u, v) => [a[0] + u * ux - v * uy, a[1] + u * uy + v * ux]
    const up = Math.min(77, room(a, uy, -ux) - 5), low = Math.min(77, room(a, -uy, ux) - 5)
    for (let i = 0; i < 9; i++) {
      const y = 5 - up + (up + low - 10) * i / 8, at = out(0, y), ahead = room(at, ux, uy) - 6
      const x0 = -Math.min(42, room(at, -ux, -uy) - 6), x1 = Math.min(78, ahead), c = (x0 + x1) / 2
      const el = S.put(S.trail, ...out(c, y), shape(path([[x0 - c, -5], [x1 - c - 16, -2], [x1 - c, 0], [x1 - c - 16, 2], [x0 - c, 5]]), `fill="${i % 2 ? COBALT : MILK}" stroke="#17111f" stroke-width="2"`), rot)
      // Начальное место тоже внутри доски.
      const q = out(c + d(-200, -90), y + d(-90, 90)).map(v => clamp(v, 70, 730)), w = out(c, y), dx = q[0] - w[0], dy = q[1] - w[1]
      T.show(el, t, t + 260, 20, 50)
      T.at(el, 'translate', 0, px(dx * ux + dy * uy, dy * ux - dx * uy)).at(el, 'rotate', 0, `${n1(d(-24, 24))}deg`)
      T.to(el, 'translate', t, t + 180, px(0, 0), OUT).to(el, 'rotate', t, t + 180, '0deg', OUT).to(el, 'translate', t + 190, t + 250, px(Math.max(0, Math.min(len, ahead - x1)), 0), HIT)
    }
    // Взмах вырезает клин вдоль линии движения.
    const W = Math.min(58, up, low), far = Math.min(70, room(b, ux, uy) - 6), wedge = k => path([[-10, 0], [len * k * .5, -W * .55 * k], [(len + far - 8) * k, -W * k], [(len + far - 32) * k, 0], [(len + far) * k, W * k], [len * k * .5, W * .55 * k]])
    const cut = S.put(S.ground, ...a, shape(wedge(1), `fill="${COBALT}" stroke="${MILK}" stroke-width="6"`) + shape(Array.from({ length: 9 }, (_, i) => `M${n1(len * (.15 + i * .1))} ${n1(-W * .5 * (.15 + i * .1))}l-20 ${n1(W * (.2 + i * .1))}`).join(''), `fill="none" stroke="${MILK}" stroke-width="5" opacity=".8"`), rot)
    T.show(cut, t + 190, t + 700)
    T.at(cut, 'scale', 0, '0 .3').to(cut, 'scale', t + 190, t + 250, '1 1', HIT).to(cut, 'scale', t + 560, t + 690, '1 0', HIT)
    T.to(m.body, 'scale', t + 240, t + 360, '.86 1.12')
    S.streak(p.from, p.to, t + 375, t + 560, MILK, 30)
    // Атакующий упирается в жертву и занимает поле, когда она стёрта.
    const near = px(b[0] - 50 - Math.cos(an) * 40, b[1] - 50 - Math.sin(an) * 40)
    S.raise(p.man)
    S.mute(p.from, t + 360)
    T.to(m.root, 'translate', t + 360, t + 408, near, HIT)
    if (!p.hold) T.to(m.root, 'translate', t + 470, t + 540, S.xy(p.to), SOFT)
    m.sq = p.to
    S.raise(p.over.id)
    T.to(m.body, 'scale', t + 410, t + 470, '1 1', OUT)
    S.ink(...b, t + 400, { r: 84, color: MILK, dur: 80 })
    if (p.cap && !p.hold) {
      // Жертва стирается полосами от ближнего края к дальнему.
      S.off(p.cap.id, t + 400)
      for (let i = 0; i < 7; i++) {
        const q0 = -60 + i * 17.2, band = [[q0, -80], [q0 + 17.6, -80], [q0 + 17.6, 80], [q0, 80]].map(([u, v]) => [u * Math.cos(an) - v * Math.sin(an) + 50, u * Math.sin(an) + v * Math.cos(an) + 50])
        const el = S.put(S.air, ...b, `<g transform="translate(-50 -50)"><g style="clip-path:${poly(band)}">${art(p.cap.ch)}</g></g>`), off = t + 425 + i * 15
        T.show(el, t + 400, off + 50, 0, 20)
        T.to(el, 'translate', off, off + 50, px(Math.cos(an) * 34 + Math.sin(an) * (i % 2 ? 26 : -26), Math.sin(an) * 34 - Math.cos(an) * (i % 2 ? 26 : -26)), OUT)
      }
    }
    // Края клина хлопком сходятся.
    const seam = S.put(S.trail, ...a, shape(`M0 0H${n1(len + 50)}`, `stroke="${COBALT}" stroke-width="7"`) + shape(Array.from({ length: Math.round(len / 22) }, (_, i) => `M${10 + i * 22} -9l8 18`).join(''), `stroke="${MILK}" stroke-width="5" fill="none"`), rot)
    T.show(seam, t + 680, end, 0, 40)
    return end
  },

  // ---------- предвидение ----------
  foresight0(S, p, t) {
    const { T } = S, [x, y] = S.c(p.sq), end = t + 240, eye = [[-62, 0], [-34, -30], [0, -42], [34, -30], [62, 0], [34, 30], [0, 42], [-34, 30]], rhomb = [[-34, 0], [-17, -20], [0, -40], [17, -20], [34, 0], [17, 20], [0, 40], [-17, 20]]
    const box = S.put(S.air, x, y, `<g>${shape(path(eye), `fill="${RED}" stroke="#160E24" stroke-width="15" stroke-linejoin="round"`)}</g><g>${stars(-70, -60, 140, 120, 40, 3)}<g transform="translate(-50 -50)">${art(p.ch, 'vs-red')}</g><rect x="-70" y="-60" width="140" height="120" fill="url(#vs-hatch)" opacity=".6"/></g><path d="M0 -26V26" stroke="#fff" stroke-width="7"/>`)
    const [rim, view, slot] = box.children
    T.show(box, t, end + (p.move ? 190 : 0), 0, 30)
    T.at(box, 'scale', 0, '1 .05').to(box, 'scale', t, t + 90, '1 1', OUT).to(box, 'scale', t + 130, end, '.34 .34', HIT).to(box, 'translate', t + 130, end, px(33, -34), HIT)
    T.at(view, 'clipPath', 0, poly(eye)).to(view, 'clipPath', t + 130, end, poly(rhomb))
    T.at(rim.firstChild, 'd', 0, `path("${path(eye)}")`).to(rim.firstChild, 'd', t + 130, end, `path("${path(rhomb)}")`)
    T.show(slot, t + 200, null, 30)
    return tail(S, p, end)
  },
  forecastHit(S, p, t) {
    if (p.move) t = S.move(p.move, t, 150)
    const { T } = S, a = S.c(p.from), b = S.c(p.to), end = t + 320
    const spots = p.jump ? [0, 1] : [0, .5, 1]
    spots.forEach((k, i) => {
      const el = S.put(S.trail, a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, mid(art(p.ch, 'vs-red')))
      T.show(el, t + i * 65, end, 0, 60, .55 + .15 * i)
    })
    if (!p.jump) {
      const l = S.line(a, b, `stroke="${RED}" stroke-width="7"`), M = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      T.show(l.el, t + 60, end, 0, 40)
      const x = S.put(S.trail, ...M, shape('M-15 -15L15 15M15 -15L-15 15', 'stroke="#160E24" stroke-width="14"') + shape('M-15 -15L15 15M15 -15L-15 15', `stroke="${RED}" stroke-width="7"`))
      T.show(x, t + 190, end, 0, 40)
    }
    S.ink(b[0], b[1] + 20, t + 200, { r: 62, color: RED, lines: 18, dur: 80 })
    // Две скобы захлопываются вокруг основания.
    for (const side of [-1, 1]) {
      const el = S.put(S.air, b[0], b[1] + 28, shape(`M${side * 14} -20H${side * 42}V20H${side * 14}`, 'fill="none" stroke="#160E24" stroke-width="16"') + shape(`M${side * 14} -20H${side * 42}V20H${side * 14}`, `fill="none" stroke="${RED}" stroke-width="8"`))
      T.show(el, t + 130, end)
      T.at(el, 'translate', 0, px(side * 40, 0)).to(el, 'translate', t + 130, t + 200, px(0, 0), HIT)
    }
    return end
  },
  foresight1(S, p, t) {
    const { T } = S, [x, y] = S.c(p.at), a = S.c(p.by.from), end = t + 570
    // Клетки вокруг взятия расходятся, в щелях звёздная глубина.
    const X = x - 150, Y = y - 150, deep = S.put(S.ground, 0, 0, `<g style="clip-path:${poly([[X, Y], [X + 300, Y], [X + 300, Y + 300], [X, Y + 300]])}">${stars(X, Y, 300, 300, 90, 5)}</g>`)
    T.show(deep, t, end)
    for (let i = 0; i < 9; i++) {
      const u = x + (i % 3 - 1) * 100, v = y + (Math.floor(i / 3) - 1) * 100
      if (u < 0 || v < 0 || u > 800 || v > 800) continue
      const light = ((u - 50) / 100 + (v - 50) / 100) % 2 === 0
      const el = S.put(S.ground, u, v, `<rect x="-50" y="-50" width="100" height="100" style="fill:var(${light ? '--light' : '--dark'})"/><rect x="-50" y="-50" width="100" height="100" fill="none" stroke="${RED}" stroke-width="3" opacity=".8"/>`)
      T.to(el, 'scale', t, t + 130, '.8 .8', OUT).to(el, 'translate', t, t + 130, px((i % 3 - 1) * 4, (Math.floor(i / 3) - 1) * 4), OUT)
      T.to(el, 'scale', t + 400, end, '1 1', HIT).to(el, 'translate', t + 400, end, px(0, 0), HIT)
    }
    // Красная копия повторяет последнее движение атакующего.
    const l = S.line(a, [x, y], `stroke="${RED}" stroke-width="8" opacity=".8"`)
    S.draw(l, t + 140, t + 290)
    T.show(l.el, t + 140, t + 500, 0, 120)
    const near = [(x - a[0]) * .86, (y - a[1]) * .86], copy = S.put(S.air, ...a, mid(art(p.by.ch, 'vs-red')))
    T.show(copy, t + 130, end, 20, 90, .88)
    T.to(copy, 'translate', t + 150, t + 300, px(...near), 'ease-in')
    const hit = angle(a, [x, y]), past = [x - a[0] + Math.cos(hit) * 26, y - a[1] + Math.sin(hit) * 26]
    T.to(copy, 'translate', t + 335, t + 400, px(...past), HIT).to(copy, 'translate', t + 420, end - 30, px(x - a[0], y - a[1]), SOFT)
    // Вырезанная полоса кадра и резкая склейка.
    const strip = S.put(S.air, x, 400, `<g style="clip-path:${poly([[-46, -400], [-18, -400], [30, 400], [2, 400]].map(([u, v]) => [u + 22, v]))}">${stars(-60, -400, 120, 800, 110, 8)}</g>` + shape('M-24 -400L24 400M4 -400L52 400', `stroke="${RED}" stroke-width="5"`))
    T.show(strip, t + 290, t + 345)
    S.man(p.man, p.ch, p.to)
    S.on(p.man, t + 310)
    T.show(S.ghost(p.ch, p.to, 'vs-red', S.air), t + 310, t + 345)
    // Удар приходится в пустоту.
    const miss = S.put(S.air, x, y, shape(`M-46 20Q0 -52 46 -20Q4 -26 -46 20Z`, `fill="${RED}" stroke="#160E24" stroke-width="3"`), deg(hit))
    T.show(miss, t + 385, t + 500, 0, 70)
    const done = tail(S, p, end), [u, v] = S.c(p.to)
    T.show(S.put(S.air, u - 32, v - 32, ban), t + 400, done)
    return done
  },
  foresight2(S, p, t) {
    const { T } = S, end = t + 720
    S.panel(t, t + 330, RED)
    // Два черновика будущего: пути, копии и узкие полосы над доской.
    p.moves.forEach((m, i) => {
      const a = S.c(m.from), b = S.c(m.to), t0 = t + i * 70, n = i ? 'II' : 'I'
      const l = S.draw(S.line(a, b, `stroke="${RED}" stroke-width="9"`), t0, t0 + 130)
      T.show(l.el, t0, t + 430, 0, 60)
      T.show(S.ghost(m.ch, m.to, 'vs-red', S.air), t0 + 100, t + 330, 0, 0, .8)
      const X = i ? 560 : 240, box = [[-150, -44], [140, -56], [150, 46], [-138, 54]]
      const frag = S.put(S.air, X, 72, shape(path(box), `fill="#160E24" stroke="${RED}" stroke-width="7"`) + `<g style="clip-path:${poly(box)}">${stars(-150, -60, 300, 120, 50, 3 + i)}<g transform="translate(-30 -52)">${art(m.ch)}</g></g>` + text(n, 40, 'x="-96" fill="#fff"'))
      T.show(frag, t0 + 40, t + 330)
      T.at(frag, 'scale', 0, '1 0').to(frag, 'scale', t0 + 40, t0 + 130, '1 1', OUT)
    })
    // Доска разрезана по косой линии, в щели глубина.
    const cut = k => [[430 - 44 * k, 0], [430 + 44 * k, 0], [370 + 44 * k, 800], [370 - 44 * k, 800]]
    const gap = S.put(S.air, 0, 0, stars(320, 0, 160, 800, 130, 4))
    T.show(gap, t + 300, t + 440)
    T.at(gap, 'clipPath', 0, poly(cut(0))).to(gap, 'clipPath', t + 300, t + 420, poly(cut(1)), OUT)
    // Панели раздвигаются в две полные позиции; обведены только изменившиеся фигуры.
    const views = p.moves.map(m => {
      const men = [...S.men.values()].filter(x => x.id !== m.cap?.id).map(x => (x.id === m.id ? { ...x, sq: m.to } : x)), [x, y] = S.c(m.to)
      return `${S.sheet(men)}<rect x="${x - 46}" y="${y - 46}" width="92" height="92" fill="none" stroke="#160E24" stroke-width="20"/><rect x="${x - 46}" y="${y - 46}" width="92" height="92" fill="none" stroke="${RED}" stroke-width="12"/><rect width="800" height="800" fill="none" stroke="${RED}" stroke-width="14"/>`
    })
    S.beside(views, stars(0, 0, 800, 800, 240, 4), t + 430, t + 600)
    ;['I', 'II'].forEach((n, i) => {
      const el = S.put(S.air, 200 + i * 400, 160, shape(path([[-46, -32], [44, -38], [48, 32], [-42, 38]]), `fill="#160E24" stroke="${RED}" stroke-width="6"`) + text(n, 42, 'fill="#fff"'))
      T.show(el, t + 520, end)
    })
    const word = S.put(S.air, 400, 662, text('Один ответ для обеих позиций', 31, 'fill="#fff"'))
    T.show(word, t + 540, end, 40, 0)
    return end
  },
  forkAnswer(S, p, t, B) {
    // Один ответ идёт на обеих досках одновременно.
    const end = t + 220
    ;[S, B].forEach((X, i) => {
      if (!X) return
      const m = p.moves[i], [x, y] = X.c(m.to), { T } = X
      const l = X.draw(X.line(X.c(m.from), [x, y], `stroke="${RED}" stroke-width="8"`), t, t + 90)
      T.show(l.el, t, end + 30, 0, 60)
      T.show(X.ghost(m.ch, m.to, 'vs-red'), t, t + 120, 30, 0, .6)
      X.move(m, t + 60, 90, HIT)
      // Половинки одной печати на разделителе.
      const seal = X.put(X.air, i ? 0 : 800, 400, circle(74, `fill="${RED}" stroke="#160E24" stroke-width="9"`) + circle(56, 'fill="none" stroke="#fff" stroke-width="4"') + shape('M-24 -12H24M-24 12H24', 'stroke="#fff" stroke-width="11"'))
      T.show(seal, t + 140, end + 30)
      T.at(seal, 'scale', 0, '1.6 1.6').to(seal, 'scale', t + 140, t + 185, '1 1', HIT)
    })
    return end + 30
  },
  forkPick(S, p, t, B) {
    const end = t + 480, sides = [S, B], keep = sides[p.pick], lose = sides[1 - p.pick]
    if (lose) {
      // Отброшенная позиция раскалывается на тонкие пластины, их поглощает глубина.
      const { T } = lose, use = lose.sheet()
      lose.put(lose.ground, 0, 0, stars(0, 0, 800, 800, 260, 6))
      for (const m of lose.men.keys()) lose.off(m, 0)
      const N = 9, d = dice(41)
      for (let i = 0; i < N; i++) {
        const x0 = -60 + 920 / N * i, x1 = x0 + 920 / N, box = [[x0 + 60, 0], [x1 + 60, 0], [x1 - 60, 800], [x0 - 60, 800]], cx = (x0 + x1) / 2
        const el = lose.put(lose.air, cx, 400, `<g transform="translate(${n1(-cx)} -400)"><g style="clip-path:${poly(box)}">${use}<g class="vs-r">${shape(path(box), `fill="${RED}"`)}</g>${shape(`M${n1(x0 + 60)} 0L${n1(x0 - 60)} 800M${n1(x1 + 60)} 0L${n1(x1 - 60)} 800`, `stroke="${RED}" stroke-width="9"`)}</g></g>`)
        const red = el.querySelector('.vs-r'), t0 = t + 60 + Math.abs(i - 4) * 18
        T.at(red, 'opacity', 0, 0).to(red, 'opacity', t, t0 + 140, .75)
        T.to(el, 'scale', t0, t0 + 260, '.02 .9', 'ease-in').to(el, 'translate', t0, t0 + 260, px(d(-26, 26), d(-50, 50)), 'ease-in')
        T.at(el, 'opacity', t0 + 260, 0)
      }
    }
    if (keep) {
      const { T } = keep, w = 26, el = keep.put(keep.air, 400, 400, `<rect x="${-400 + w / 2}" y="${-400 + w / 2}" width="${800 - w}" height="${800 - w}" fill="none" stroke="#160E24" stroke-width="${w}"/><rect x="${-400 + w / 2}" y="${-400 + w / 2}" width="${800 - w}" height="${800 - w}" fill="none" stroke="${RED}" stroke-width="${w * .55}"/>`)
      T.show(el, t, end, 60, 80)
      T.at(el, 'scale', 0, '.6 .6').to(el, 'scale', t + 60, t + 300, '1 1', OUT)
      const [x, y] = keep.c(p.moves[p.pick].to), l = keep.put(keep.trail, x, y, shape(rays(70, 170, 20, 5, 7), `fill="${RED}"`))
      T.show(l, t + 60, t + 140)
    }
    return end
  },

  // ---------- порталы ----------
  gates0(S, p, t) {
    const { T } = S, a = S.c(p.from), b = S.c(p.to), end = t + 520, m = S.men.get(p.man)
    // Сквозь щель видно другое поле.
    const peek = '<path d="M-50 -20H0V20H-50Z" style="fill:var(--light)" opacity=".5"/><path d="M0 -20H50V20H0Z" style="fill:var(--dark)" opacity=".5"/><path d="M-50 -8H50" stroke="#198BD8" stroke-width="14" opacity=".55"/>'
    const A = S.zip(a[0], a[1] + 34, { lining: peek }), B = S.zip(b[0], b[1] + 34, { lining: peek })
    T.show(A.el, t, end, 0, 25)
    T.show(B.el, t + 20, end, 0, 25)
    A.open(t, t + 160)
    B.open(t + 60, t + 190)
    S.raise(p.man)
    S.sink(m, t + 170, t + 320)
    // Верхушка на выходе показывается, пока основание ещё уходит на входе.
    const twin = S.enlist({ id: 'twin', ch: p.ch, sq: p.to })
    T.at(twin.root, 'opacity', 0, 0).at(twin.root, 'opacity', t + 200, 1)
    S.rise(twin, t + 200, t + 360)
    T.to(twin.body, 'scale', t + 360, t + 385, '1.1 .9').to(twin.body, 'scale', t + 385, t + 430, '1 1', OUT)
    S.ink(b[0], b[1] + 34, t + 355, { r: 48, color: AZURE, lines: 14, dur: 70 })
    A.close(t + 345, t + 490)
    B.close(t + 380, t + 495)
    return end
  },
  gates1(S, p, t) {
    const { T } = S, end = t + 360
    p.pair.forEach((s, i) => {
      const o = S.oval(s), [x, y] = S.c(s)
      o.open(t + i * 60, t + 280 + i * 30)
      T.show(o.el, t, end + (p.move ? 180 : 0), 0, 40)
      const glint = S.put(S.air, x, y + 10, shape('M0 -30L6 -6L30 0L6 6L0 30L-6 6L-30 0L-6 -6Z', `fill="#fff" stroke="${AZURE}" stroke-width="3"`))
      T.show(glint, t + 290 + i * 25, end, 0, 30)
    })
    return tail(S, p, end)
  },
  gatePass(S, p, t) {
    const { T } = S, m = p.move, man = S.man(m.id, m.ch, m.from)
    const A = S.oval(m.to), B = S.oval(m.exit)
    T.show(A.el, t, null)
    T.show(B.el, t, null)
    for (const s of [m.to, m.exit]) S.mute(s, t)
    S.untie(t)
    S.slide(m.id, m.to, t, t + 150)
    t += 150
    const end = t + 400, lip = { L: 38, H: 31, y: 60 }
    // Край проёма подворачивается, фигура проваливается за подкладку.
    const [x, y] = S.c(m.to), curl = S.put(S.trail, x, y + 10, shape('M-40 6Q0 46 40 6Q30 40 0 42Q-30 40 -40 6Z', `fill="${BRASS}" stroke="#4a3510" stroke-width="3"`))
    T.show(curl, t, t + 230, 40, 40)
    S.lip(man, t + 40, null, lip)
    T.to(man.body, 'scale', t, t + 40, '1.08 .9').to(man.body, 'translate', t + 40, t + 180, px(0, 116), HIT).at(man.root, 'opacity', t + 180, 0)
    const twin = S.enlist({ id: 'twin' + m.id, ch: m.ch, sq: m.exit })
    T.at(twin.root, 'opacity', 0, 0).at(twin.root, 'opacity', t + 130, 1)
    S.lip(twin, t + 130, t + 290, lip)
    T.at(twin.body, 'translate', 0, px(0, 116)).to(twin.body, 'translate', t + 130, t + 280, px(0, 0), OUT)
    S.ink(...S.c(m.exit), t + 270, { r: 56, color: AZURE, lines: 16, dur: 70 })
    A.shut(t + 250, end - 10)
    B.shut(t + 250, end - 10)
    T.at(A.el, 'opacity', end, 0).at(B.el, 'opacity', end, 0)
    return end
  },
  gates2(S, p, t) {
    const { T } = S, [a, b] = p.pair, A = S.c(a.sq), B = S.c(b.sq), end = t + 800, M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]
    S.panel(t, t + 300, AZURE)
    for (const m of [a, b]) {
      const [x, y] = S.c(m.sq), flap = S.put(S.trail, x, y, `<rect x="-47" y="-47" width="94" height="94" fill="#0b1c30" stroke="${AZURE}" stroke-width="5"/><path d="M-47 -47L47 47M47 -47L-47 47" stroke="#1c4a70" stroke-width="3"/>`)
      T.show(flap, t + 40, end - 10, 40, 60)
      T.at(flap, 'scale', 0, '1 0').to(flap, 'scale', t + 40, t + 200, '1 1', OUT).to(flap, 'scale', t + 660, t + 780, '1 0', HIT)
      const z = S.zip(x, y + 36, { L: 48, H: 14 })
      T.show(z.el, t, end, 0, 20)
      z.open(t, t + 190)
      z.close(t + 690, t + 785)
    }
    // Изнанка: два перекрещённых шва с разным ходом зубцов.
    for (const [q, side] of [[1, 1], [-1, -1]]) {
      const an = angle(A, B), len = Math.hypot(B[0] - A[0], B[1] - A[1]), bend = 60 * side, el = S.put(S.trail, ...M, '', deg(an))
      const d = `M${n1(-len / 2)} 20Q0 ${bend * 1.9} ${n1(len / 2)} 20`
      el.innerHTML = shape(d, 'fill="none" stroke="#0b1c30" stroke-width="19" stroke-linecap="round"') + shape(d, `fill="none" stroke="${AZURE}" stroke-width="13"`) + shape(d, `fill="none" stroke="${BRASS}" stroke-width="10" stroke-dasharray="5 6"`)
      T.show(el, t + 210, t + 480, 60, 80)
      for (const c of [el.children[2]]) T.to(c, 'strokeDashoffset', t + 210, t + 480, -90 * q)
    }
    const back = S.put(S.ground, 0, 0, '<rect width="800" height="800" fill="#0d2238" opacity=".5"/>')
    T.show(back, t + 200, t + 500, 60, 80)
    for (const [m, to] of [[a, b.sq], [b, a.sq]]) {
      const man = S.raise(m.id)
      S.sink(man, t + 200, t + 370)
      const twin = S.enlist({ id: 'twin' + m.id, ch: m.ch, sq: to })
      T.at(twin.root, 'opacity', 0, 0).at(twin.root, 'opacity', t + 440, 1)
      S.rise(twin, t + 440, t + 640)
      T.to(twin.body, 'scale', t + 640, t + 665, '1.1 .9').to(twin.body, 'scale', t + 665, t + 710, '1 1', OUT)
      S.ink(...S.c(to), t + 635, { r: 52, color: AZURE, lines: 14, dur: 65 })
    }
    return end
  },

  // ---------- тяжесть ----------
  gravity0(S, p, t) {
    const { T } = S, [x, y] = S.c(p.sq), end = t + 310, id = [...S.men.values()].find(m => m.sq === p.sq)?.id
    bars(S, x, y, t, t + 120, 44)
    const dent = S.put(S.trail, x, y + 32, '<ellipse rx="58" ry="26" fill="url(#vs-press)"/>')
    T.show(dent, t + 135, end, 0, 60)
    if (id) T.to(S.men.get(id).body, 'scale', t + 125, t + 155, '1.16 .74', HIT).to(S.men.get(id).body, 'scale', t + 200, end, '1 1', OUT)
    for (let i = 0; i < 3; i++) {
      const el = S.put(S.trail, x, y + 32, `<ellipse rx="${24 + i * 13}" ry="${9 + i * 6}" fill="none" stroke="${GRAPH}" stroke-width="7"/><ellipse rx="${24 + i * 13}" ry="${9 + i * 6}" fill="none" stroke="${LIME}" stroke-width="3.500"/>`)
      T.show(el, t + 140 + i * 25, end + (p.move ? 160 : 0), 0, 60)
      T.at(el, 'scale', 0, '.5 .5').to(el, 'scale', t + 140 + i * 25, t + 220 + i * 25, '1 1', OUT)
    }
    S.ink(x, y + 26, t + 138, { r: 52, color: LIME, lines: 16, dur: 70 })
    ruler(S, x, y, t + 200, end + (p.move ? 160 : 0))
    return tail(S, p, end)
  },
  gravity1(S, p, t) {
    const { T } = S, [x, y] = S.c(p.sq), end = t + 400, id = [...S.men.values()].find(m => m.sq === p.sq)?.id, stay = end + (p.move ? 170 : 0)
    bars(S, x, y, t, t + 130, 22, true)
    if (id) T.to(S.men.get(id).body, 'scale', t + 140, t + 170, '1.2 .7', HIT).to(S.men.get(id).body, 'scale', t + 240, t + 330, '1 1', OUT)
    S.ink(x, y + 20, t + 165, { r: 66, color: LIME, lines: 22, dur: 75 })
    const cracks = S.put(S.trail, x, y + 30, shape([[-47, 17], [47, 17], [47, -77]].map(([u, v]) => `M0 0L${n1(u * .3 + 3)} ${n1(v * .3 - 6)}L${n1(u * .55 - 3)} ${n1(v * .5 + 5)}L${n1(u * .78 + 4)} ${n1(v * .8 - 4)}L${u} ${v}M${n1(u * .55 - 3)} ${n1(v * .5 + 5)}l${n1(u * .22)} ${v < 0 ? 9 : -13}`).join(''), `fill="none" stroke="${GRAPH}" stroke-width="4.500" stroke-linejoin="round"`))
    T.show(cracks, t + 180, stay, 0, 80)
    T.at(cracks, 'scale', 0, '.1 .1').to(cracks, 'scale', t + 180, t + 230, '1 1', OUT)
    S.dust(x, y + 34, 14, t + 185, end, { color: '#8f8a99', r: 62, flat: .45, size: 6, fall: 4 })
    clamps(S, x, y, t + 200, t + 270, stay)
    return tail(S, p, end)
  },
  gravity2(S, p, t) {
    const { T } = S, c = p.squares.map(s => S.c(s)), x = c.reduce((a, q) => a + q[0], 0) / 4, y = c.reduce((a, q) => a + q[1], 0) / 4, end = t + 600, stay = end + (p.move ? 170 : 0)
    S.panel(t, t + 300, LIME, -1)
    const slab = S.put(S.air, x, y, `<rect x="-98" y="-98" width="196" height="196" rx="5" fill="${LIME}" stroke="${GRAPH}" stroke-width="10"/><rect x="-92" y="-92" width="184" height="184" fill="url(#vs-lime)" opacity=".5"/>` + [-50, 0, 50].map(v => `<rect x="-62" y="${v - 9}" width="124" height="18" fill="${GRAPH}"/>`).join(''))
    T.show(slab, t, t + 520, 30, 160)
    T.at(slab, 'scale', 0, '1.9 1.9').at(slab, 'translate', 0, px(0, -120)).to(slab, 'scale', t, t + 180, '1.55 1.55').to(slab, 'translate', t, t + 180, px(0, -70)).to(slab, 'scale', t + 180, t + 225, '1 1', HIT).to(slab, 'translate', t + 180, t + 225, px(0, 0), HIT)
    const shade = S.put(S.trail, x, y, '<rect x="-100" y="-100" width="200" height="200" fill="#262333"/>')
    T.show(shade, t, t + 225, 60, 0, .4)
    T.at(shade, 'scale', 0, '.5 .5').to(shade, 'scale', t, t + 220, '1 1')
    const dent = S.put(S.ground, x, y, `<rect x="-100" y="-100" width="200" height="200" fill="${GRAPH}" opacity=".45"/>`)
    T.show(dent, t + 220, end, 0, 200)
    const lines = S.put(S.trail, x, y, shape(rays(150, 330, 30, 16, 10), `fill="${GRAPH}"`))
    T.show(lines, t + 220, t + 300)
    // Пыль вырывается только по периметру.
    const d = dice(19)
    for (let i = 0; i < 28; i++) {
      const side = i % 4, q = d(-100, 100), [u, v, a, b] = [[q, -100, 0, -1], [q, 100, 0, 1], [-100, q, -1, 0], [100, q, 1, 0]][side], el = S.put(S.air, x + u, y + v, circle(d(4, 9), 'fill="#8f8a99"'))
      T.show(el, t + 222, t + 420, 0, 120)
      T.to(el, 'translate', t + 222, t + 420, px(a * d(24, 58) + d(-8, 8), b * d(24, 58) + d(-8, 8)), OUT)
    }
    for (const m of S.men.values()) if (p.squares.includes(m.sq)) T.to(m.body, 'scale', t + 205, t + 225, '1.14 .74', HIT).to(m.body, 'scale', t + 360, t + 460, '1 1', OUT)
    const mark = S.put(S.trail, x, y, `<rect x="-97" y="-97" width="194" height="194" fill="none" stroke="${GRAPH}" stroke-width="9"/><rect x="-97" y="-97" width="194" height="194" fill="none" stroke="${LIME}" stroke-width="4"/>` + shape(Array.from({ length: 9 }, (_, i) => { const k = -160 + i * 40; return `M${Math.max(-97, k - 97)} ${Math.min(97, k + 97)}L${Math.min(97, k + 97)} ${Math.max(-97, k - 97)}` }).join(''), `stroke="${GRAPH}" stroke-width="4" opacity=".45"`))
    T.show(mark, t + 360, stay)
    const no = S.put(S.air, x, y, circle(26, `fill="${GRAPH}" stroke="${LIME}" stroke-width="5"`) + shape('M-11 -11L11 11M11 -11L-11 11', 'stroke="#fff" stroke-width="6"') + shape('M-20 20L20 -20', `stroke="${LIME}" stroke-width="6"`))
    T.show(no, t + 440, stay, 60, 0)
    return tail(S, p, end)
  },

  // ---------- параллель ----------
  parallel0(S, p, t) {
    const { T } = S, a = S.c(p.from), b = S.c(p.to), end = t + 500
    const page = (html = '') => `<rect x="-50" y="-50" width="100" height="100" fill="url(#vs-cloth)" stroke="#2c2347" stroke-width="4"/><rect x="-38" y="-38" width="76" height="76" fill="${MILK}" stroke="#2c2347" stroke-width="3"/><rect x="-38" y="-38" width="76" height="76" fill="url(#vs-dots)" opacity=".4"/>${html}`
    // Страница прежней позиции наклоняется и накрывает фигуру.
    const lid = S.put(S.air, a[0] - 50, a[1], `<g transform="translate(50 0)">${page(mid(art(p.ch, 'vs-lilac')))}</g>`)
    T.show(lid, t, t + 340)
    T.at(lid, 'scale', 0, '-.55 1.1').to(lid, 'scale', t, t + 150, '.12 1.18', 'ease-in').to(lid, 'scale', t + 150, t + 200, '1 1', HIT)
    T.to(lid, 'scale', t + 250, t + 330, '1 0', HIT)
    S.tag('−' + p.back, a[0] + 34, a[1] - 40, t, t + 200, '#B798EF', '#17111f', 40)
    const shade = S.put(S.trail, a[0], a[1] + 36, '<ellipse rx="33" ry="10" fill="#2c2347"/>')
    T.show(shade, t, t + 320, 0, 60)
    S.off(p.man, t + 200)
    S.ink(...a, t + 198, { r: 60, color: '#FF9EC1', lines: 14, dur: 65 })
    // Та же фигура остаётся под страницей на старом поле.
    const sheet = S.put(S.air, b[0] + 50, b[1], `<g transform="translate(-50 0)">${page(mid(art(p.ch, 'vs-lilac')))}</g>`), under = S.put(S.air, b[0] + 50, b[1], '<rect x="-100" y="-50" width="100" height="100" fill="#FF9EC1" stroke="#2c2347" stroke-width="4"/>')
    T.show(sheet, t + 270, t + 400, 30, 0)
    T.to(sheet, 'scale', t + 330, t + 400, '0 1.06', 'ease-in')
    T.show(under, t + 400, t + 490)
    T.at(under, 'scale', 0, '0 1.06').to(under, 'scale', t + 400, t + 450, '-.5 1.06', 'ease-out').to(under, 'scale', t + 450, t + 490, '0 1.06', 'ease-in')
    S.jump(p.man, p.to, t + 300)
    S.on(p.man, t + 330)
    const l = S.line(a, b, 'stroke="#2c2347" stroke-width="5" stroke-dasharray="2 13"')
    T.show(l.el, t + 60, t + 460, 40, 80)
    return end
  },
  parallel1(S, p, t) {
    const { T } = S, [x, y] = S.c(p.sq), end = t + 420, id = [...S.men.values()].find(m => m.sq === p.sq).id
    S.lappets(p.sq, t, t + 170, t + 195, t + 330)
    S.ink(x, y, t + 172, { r: 66, color: '#FF9EC1', lines: 16, dur: 70 })
    // За пешкой встаёт узнаваемая тень взятой фигуры.
    const twin = S.put(S.trail, x, y, `<g transform="translate(16 -10) scale(1.16)">${mid(art(p.as, 'vs-lilac'))}</g>`)
    T.show(twin, t + 180, end + 40, 0, 50, .92)
    T.at(twin, 'scale', 0, '.4 1').to(twin, 'scale', t + 190, t + 320, '1 1', OUT)
    T.at(S.men.get(id).body, 'scale', t + 185, '.6 1.1').to(S.men.get(id).body, 'scale', t + 200, t + 320, '1 1', OUT)
    const mark = S.put(S.air, x, y + 34, `<rect x="-19" y="-15" width="38" height="30" rx="5" fill="#8CE8DC" stroke="#2c2347" stroke-width="3"/><g transform="scale(.28)">${mid(art(p.as, 'vs-ink'))}</g>`)
    T.show(mark, t + 330, end + 40, 40, 0)
    return end + 40
  },
  doubleMove(S, p, t) {
    const { T } = S, m = p.move, a = S.c(m.from), b = S.c(m.to), twin = S.put(S.trail, ...a, `<g transform="translate(12 -8) scale(1.12)">${mid(art(p.as, 'vs-lilac'))}</g>`)
    // Тень опережает пешку на 60 мс; конь прыгает углом.
    const knee = p.as.toLowerCase() === 'n' ? (Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? [b[0] - a[0], 0] : [0, b[1] - a[1]]) : [(b[0] - a[0]) / 2, (b[1] - a[1]) / 2]
    const D = [b[0] - a[0], b[1] - a[1]], man = S.man(m.id, m.ch, m.from), way = S.line(a, [a[0] + knee[0], a[1] + knee[1]], 'stroke="#B798EF" stroke-width="9"'), way2 = S.line([a[0] + knee[0], a[1] + knee[1]], b, 'stroke="#8CE8DC" stroke-width="9"')
    T.show(twin, t, t + 290, 40, 60, .9)
    T.to(twin, 'translate', t + 40, t + 110, px(...knee), 'ease-in').to(twin, 'translate', t + 110, t + 180, px(...D), 'ease-out')
    S.draw(way, t + 40, t + 110)
    S.draw(way2, t + 110, t + 180)
    for (const l of [way, way2]) T.show(l.el, t + 40, t + 290, 0, 90)
    S.raise(m.id)
    S.mute(m.from, t)
    if (m.hold) return S.move(m, t + 100, 140)
    T.to(man.root, 'translate', t + 100, t + 170, px(a[0] - 50 + knee[0], a[1] - 50 + knee[1]), 'ease-in')
    man.sq = -1
    return Math.max(t + 290, S.move(m, t + 170, 70, 'ease-out'))
  },
  parallel2(S, p, t, B) {
    const end = t + 890
    const story = (X, layer, t0) => {
      // На прошлой доске прежний ход зачёркнут и уходит, новый остаётся тонкой линией.
      const { T } = X, m = p.moveB, a = X.c(m.from), b = X.c(m.to)
      if (p.old) {
        const u = X.c(p.old.from), v = X.c(p.old.to), M = [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2], l = X.line(u, v, 'stroke="#5b4a86" stroke-width="13" opacity=".8"', layer), x = X.put(layer, ...M, shape('M-26 -26L26 26M26 -26L-26 26', 'stroke="#FF9EC1" stroke-width="13" stroke-linecap="round"'))
        T.show(l.el, t0 - 60, t0 + 150, 0, 60)
        T.show(x, t0 - 20, t0 + 150, 0, 60)
      }
      const n = X.draw(X.line(a, b, 'stroke="#17111f" stroke-width="16"', layer), t0 + 70, t0 + 170), n2 = X.draw(X.line(a, b, 'stroke="#8CE8DC" stroke-width="9"', layer), t0 + 70, t0 + 170)
      for (const l of [n, n2]) T.show(l.el, t0 + 70, null)
      const man = X.put(layer, ...a, mid(art(m.ch)))
      T.to(man, 'translate', t0 + 90, t0 + 190, px(b[0] - a[0], b[1] - a[1]), SOFT)
      T.show(man, 0, null)
    }
    const rest = p.men.filter(m => m.id !== p.moveB.id && m.id !== p.moveB.cap?.id)
    const plate = (X, layer, s, x, y, bg, t0, k = 1) => X.T.show(X.put(layer, x, y, `<g transform="scale(${k})"><rect x="-150" y="-26" width="300" height="52" fill="${bg}" stroke="#2c2347" stroke-width="5"/>${text(s, 30, 'fill="#17111f"')}</g>`), t0, null)
    if (B) {
      const { T } = B, box = B.put(B.air, 0, 0, B.sheet(rest, '<rect width="800" height="800" fill="url(#vs-dots)" opacity=".22"/>'))
      T.show(box, t + 250, null)
      story(B, box, t + 650)
      const veil = B.put(B.air, 400, 0, `<g transform="translate(-420 400)">${B.cloth(840, 840)}</g>`)
      T.show(veil, t, t + 650)
      T.at(veil, 'scale', 0, '1 0').to(veil, 'scale', t, t + 240, '1 1', OUT).to(veil, 'translate', t + 330, t + 640, px(860, 0), HIT)
      return end
    }
    const { T } = S, A = S.sheet(), past = S.sheet(rest, '<rect width="800" height="800" fill="url(#vs-dots)" opacity=".22"/>')
    const X = k => [[800 - 480 * k, 0], [800 - 340 * k, 800]]
    // Полосатое полотно идёт от края: за сгибом открывается прошлая позиция.
    const full = S.put(S.air, 0, 0, past)
    T.show(full, t, t + 400)
    T.at(full, 'clipPath', 0, poly([[801, 0], [802, 0], [802, 800], [801, 800]]))
    T.run(full, t + 60, t + 380, k => { const e = k * k * (3 - 2 * k), [u, v] = X(e); return { clipPath: poly([u, [801, 0], [801, 800], v]) } })
    const roll = S.put(S.air, 0, 0, `<g transform="translate(800 400) rotate(-10)"><g transform="translate(-34 0) rotate(90) translate(-430 -30)">${S.cloth(860, 74, 6)}</g><g transform="translate(14 0) rotate(90) translate(-430 0)">${S.cloth(860, 26, 9, true)}</g></g>`)
    T.show(roll, t, t + 400)
    T.at(roll, 'translate', 0, px(130, 0)).to(roll, 'translate', t, t + 60, px(20, 0)).run(roll, t + 60, t + 380, k => { const e = k * k * (3 - 2 * k); return { translate: px(20 - 420 * e, 0) } })
    // Затем обе доски ложатся рядом.
    const [, right] = S.beside([A + '<rect width="800" height="800" fill="none" stroke="#17111f" stroke-width="12"/>', past + '<rect width="800" height="800" fill="none" stroke="#8CE8DC" stroke-width="14"/>'],
      '<rect width="800" height="800" fill="url(#vs-cloth)"/><rect width="800" height="800" fill="#2c2347" opacity=".6"/>', t + 390, t + 600)
    story(S, right, t + 650)
    plate(S, S.air, 'A · Настоящее', 200, 170, MILK, t + 560, .9)
    plate(S, S.air, 'B · Прошлое', 600, 170, '#8CE8DC', t + 560, .9)
    return end
  },
  gift(S, p, t, B) {
    const { T } = S, [x, y] = S.c(p.sq), end = t + 740
    // Одноимённое поле отмечено двойным стежком.
    const stitch = S.put(S.trail, x, y, [44, 34].map((r, i) => `<rect x="${-r}" y="${-r}" width="${2 * r}" height="${2 * r}" fill="none" stroke="#2c2347" stroke-width="8"/><rect x="${-r}" y="${-r}" width="${2 * r}" height="${2 * r}" fill="none" stroke="${i ? '#B798EF' : '#8CE8DC'}" stroke-width="5" stroke-dasharray="11 8"/>`).join(''))
    T.show(stitch, t, end, 50, 120)
    S.lappets(p.sq, t + 160, t + 300, t + 340, t + 480)
    S.man(p.man, p.ch, p.sq)
    S.on(p.man, t + 320)
    S.ink(x, y, t + 330, { r: 74, color: '#FF9EC1', dur: 80 })
    T.at(S.men.get(p.man).body, 'scale', t + 320, '.6 1.1').to(S.men.get(p.man).body, 'scale', t + 340, t + 480, '1 1', OUT)
    if (B) {
      B.lappets(p.sq, t + 40, t + 200, t + 230, t + 340)
      B.off(p.man, t + 210)
      fold(B, t + 420, end)
    }
    return end
  },
  sideClose(S, p, t, B) {
    if (p.move) S.move(p.move, t, 140)
    if (!B) return t + (p.move ? 160 : 0)
    if (p.moveB) { B.move(p.moveB, t, 130, SOFT) }
    // Партия решена на доске A: вторую убираем без паузы.
    if (p.why === 'result') return t + 170
    const { T } = B, t0 = t + (p.moveB || p.move ? 170 : 0), end = t0 + 280
    const veil = B.put(B.air, 400, -10, `<g transform="translate(-425 415)">${B.cloth(850, 850)}</g>`)
    T.show(veil, t0, end)
    T.at(veil, 'scale', 0, '1 0').to(veil, 'scale', t0, t0 + 150, '1 1', OUT)
    const note = plaque(B, WHY[p.why])
    T.show(note, t0 + 110, end)
    return end
  },

  // ---------- метка исчезает ----------
  effectEnd(S, p, t) {
    if (p.move) t = S.move(p.move, t, 150)
    const { T } = S
    if (p.kind === 'gates') {
      S.untie(t)
      for (const s of p.squares) { S.mute(s, t); const o = S.oval(s); T.show(o.el, t, t + 180); o.shut(t, t + 175) }
      return t + 180
    }
    if (p.kind === 'field') {
      const c = p.squares.map(s => S.c(s)), x = c.reduce((a, q) => a + q[0], 0) / 4, y = c.reduce((a, q) => a + q[1], 0) / 4
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const l = S.line([x + u * 98, y + v * 98], [x + u * 6, y + v * 6], `stroke="${GRAPH}" stroke-width="8"`), l2 = S.line([x + u * 98, y + v * 98], [x + u * 6, y + v * 6], `stroke="${LIME}" stroke-width="4"`)
        for (const q of [l, l2]) { T.show(q.el, t, t + 240); T.at(q.ink, 'strokeDashoffset', 0, 0).to(q.ink, 'strokeDashoffset', t, t + 230, -q.len - 10, 'ease-in') }
      }
      const rim = S.put(S.trail, x, y, `<rect x="-96" y="-96" width="192" height="192" fill="none" stroke="${LIME}" stroke-width="8"/>`)
      T.show(rim, t, t + 240)
      T.to(rim, 'scale', t + 40, t + 240, '0 0', 'ease-in')
      return t + 240
    }
    const [x, y] = S.c(p.sq)
    S.mute(p.sq, t, p.kind)
    if (p.kind === 'weight') {
      // Кольца расходятся наружу и отпускают фигуру.
      for (let i = 0; i < 3; i++) {
        const el = S.put(S.trail, x, y + 32, `<ellipse rx="${22 + i * 12}" ry="${9 + i * 5}" fill="none" stroke="${GRAPH}" stroke-width="7"/><ellipse rx="${22 + i * 12}" ry="${9 + i * 5}" fill="none" stroke="${LIME}" stroke-width="3.500"/>`)
        T.show(el, t, t + 160, 0, 90)
        T.to(el, 'scale', t, t + 160, '1.5 1.5', OUT)
      }
      return t + 160
    }
    if (p.kind === 'anchor') { clamps(S, x, y, t, t, t + 180, true); return t + 180 }
    if (p.kind === 'freeze') {
      for (const side of [-1, 1]) {
        const el = S.put(S.air, x, y + 28, shape(`M${side * 14} -20H${side * 42}V20H${side * 14}`, 'fill="none" stroke="#160E24" stroke-width="15"') + shape(`M${side * 14} -20H${side * 42}V20H${side * 14}`, `fill="none" stroke="${RED}" stroke-width="7"`))
        T.show(el, t, t + 180, 0, 80)
        T.to(el, 'translate', t + 30, t + 180, px(side * 34, 0), OUT)
      }
      return t + 180
    }
    if (p.kind === 'forecast') {
      const el = S.put(S.air, x + 33, y - 34, shape('M-13 0L0 -16L13 0L0 16Z', `fill="${RED}" stroke="#160E24" stroke-width="5"`) + shape('M0 -9V9', 'stroke="#fff" stroke-width="3.500"'))
      T.show(el, t, t + 180)
      T.at(el, 'scale', 0, '1.5 1.5').to(el, 'scale', t + 20, t + 180, '1.5 0', 'ease-in')
      return t + 180
    }
    if (p.kind === 'double') {
      const el = S.put(S.trail, x, y, `<g transform="translate(16 -10) scale(1.16)">${mid(art(p.as, 'vs-lilac'))}</g>`)
      T.show(el, t, t + 200, 0, 0, .9)
      T.to(el, 'scale', t + 30, t + 200, '0 1', 'ease-in')
      const fold = S.put(S.trail, x + 8, y, shape('M0 -56Q7 0 0 54', 'fill="none" stroke="#FF9EC1" stroke-width="8"'))
      T.show(fold, t + 40, t + 200, 40, 30)
      return t + 200
    }
    // Пломба тускнеет только у владельца.
    const el = S.put(S.air, x, y + 14, circle(11, `fill="${ROSE}" stroke="${COAL}" stroke-width="4"`) + circle(3.500, 'fill="#fff"'))
    T.show(el, t, t + 200, 0, 170)
    T.to(el, 'scale', t + 30, t + 200, '.5 .5')
    return t + 200
  }
}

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
const KIND = { mine: ROSE, forecast: RED, freeze: RED, weight: LIME, anchor: LIME, field: LIME, gates: AZURE, double: '#B798EF' }
const tintOf = p => (p.id === 'effectEnd' ? KIND[p.kind] : TINT[p.id.slice(0, -1)] ?? (/^boom/.test(p.id) ? ROSE : /^for/.test(p.id) ? RED : p.id === 'gatePass' ? AZURE : '#B798EF'))
// Какие клетки обвести: [клетка, подпись] до и после. Чужая мина клеток не даёт.
function touched(p) {
  const out = []
  if (p.steps) p.steps.forEach((m, i) => out.push([m.from, i ? null : '•'], [m.exit ?? m.to, String(i + 1)]))
  else if (p.moves && p.id === 'foresight2') p.moves.forEach((m, i) => out.push([m.from, null], [m.to, i ? 'II' : 'I']))
  else if (p.id === 'forkAnswer') out.push([p.moves[0].from, null], [p.moves[0].to, null])
  else if (p.moves) return out
  else if (p.pair) p.pair.forEach(x => out.push([x.sq ?? x, p.id === 'gates1' ? 'I' : p.id === 'charge1' ? '×' : null]))
  else if (p.squares) p.squares.forEach(s => out.push([s, null]))
  else if (p.cells) p.cells.forEach(s => out.push([s, p.id === 'boom' ? '×' : null]))
  else if (p.undo) p.undo.forEach((u, i) => u.moved.forEach(m => out.push([m.to, '−' + (i + 1)])))
  else {
    if (p.from !== undefined) out.push([p.from, null])
    if (p.at !== undefined) out.push([p.at, '×'])
    if (p.donor) out.push([p.donor.sq, '×'])
    if (p.to !== undefined) out.push([p.to, p.back ? '−' + p.back : p.cap ? '×' : null])
    if (p.sq !== undefined) out.push([p.sq, p.id === 'gravity0' ? '≤2' : null])
  }
  if (p.id === 'gatePass') out.push([p.move.to, 'I'], [p.move.exit, 'I'])
  return out
}
// Причина словами для спокойного режима: неподвижная табличка поверх доски, живёт дольше самой сцены. null — слова не нужны.
export function note(board, list) {
  const said = list.filter(p => ['parallel2', 'sideClose'].includes(p.id))
  if (!said.length) return null
  const root = h('div', { class: 'vfx-note', 'aria-hidden': 'true' }), air = document.createElementNS(NS, 'svg')
  air.setAttribute('viewBox', '0 0 800 800')
  root.append(air)
  said.forEach((p, i) => plaque({ air, put: Stage.prototype.put }, WHY[p.why ?? 'open'], 400 + (i - (said.length - 1) / 2) * 220))
  board.el.append(root)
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

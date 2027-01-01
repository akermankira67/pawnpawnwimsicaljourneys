// Гибель фигур от умений по смыслу умения: вместо града ударов — своя постановка у каждого стиля.
// Стиль и данные полёта даёт план (vfx-plan.js: DEATH, doomOf) только по открытым данным; случайность здесь — dice от id
// фигуры, поэтому у обоих зрителей картина одна и та же. Каркас (Stage.smash) вставляет на шкалу len мс в момент гибели
// и зовёт doom внутри T.abs: всё время ниже — по шкале. Правила яркости те же: крупное появляется и гаснет не быстрее
// 200 мс, резкие только знаки меньше полутора клеток; тряска — только слоёв рисунка (deco) до 0,04 клетки, без вспышек
// и чёрно-белого стоп-кадра, которые остаются у града ударов.
import { dice, n1, px, poly, path, TAU, circle, shape, tone, star, rays, crack, seams, art, mid, TINT, NS, HIT, OUT, BODY } from '../vfx-scenes.js'

const INK = '#17111f', FIRE = '#FF7A1A', FLARE = '#FFD447', ASH = '#4a4458'

// v: { man, style, from?, dir?, run?, stop? }; t0 и len — по шкале.
export function doom(S, victims, t0, len, { mode = 'loud', set = 'pause' } = {}) {
  S.T.abs(() => {
    const o = { loud: mode === 'loud', tint: TINT[set] ?? '#fff' }
    // Жертвы — поверх остальных фигур: боец, что пришёл их снять, ждёт рядом.
    for (const v of victims) S.raise(v.man.id)
    victims.forEach((v, i) => {
      const fn = STYLES[v.style] ?? STYLES.strike
      // Несколько жертв одной постановки — с небольшим сдвигом, кроме одновременных толчков и взрыва.
      const lag = ['crash', 'blast', 'crush', 'burn'].includes(v.style) ? 0 : Math.min(i, 3) * len * .04
      fn(S, v, t0 + lag, len - lag, { ...o, d: dice(131 + v.man.id * 7) })
    })
  })
}

// ---------- общие приёмы ----------
// Экранные оси: куда на поле 800×800 идут вертикали и горизонтали (доска может быть перевёрнута).
const axes = S => { const [x0, y0] = S.c(0), [x1] = S.c(1), [, y8] = S.c(8); return [Math.sign(x1 - x0) || 1, Math.sign(y8 - y0) || -1] }
// Направление удара на экране (единичный вектор): по dir плана, иначе от клетки источника к жертве.
function aim(S, v) {
  let u = 0, w = -1
  if (v.dir) { const [sx, sy] = axes(S); u = v.dir[0] * sx; w = v.dir[1] * sy }
  else if (v.from !== undefined && v.from !== null && v.from !== v.man.sq) { const [a, b] = S.c(v.from), [x, y] = S.c(v.man.sq); u = x - a; w = y - b }
  const l = Math.hypot(u, w) || 1
  return [u / l, w / l]
}
function hide(S, man, t) { S.T.at(man.root, 'opacity', t, 0); S.mute(man.sq, t) }
// Трещины поверх фигуры: вздрагивают вместе с ней.
function cracks(S, man, t, color = '#fff') {
  const g = document.createElementNS(NS, 'g')
  g.innerHTML = seams(man.ch, color, INK)
  man.art.append(g)
  S.T.at(g, 'opacity', 0, 0).at(g, 'opacity', t, 1)
}
// Копия рисунка фигуры поверх неё (обугливание, тушь, бледность): проявляется за t0…t1.
function overlay(S, man, cls, t0, t1, max = 1) {
  const g = document.createElementNS(NS, 'g')
  g.innerHTML = art(man.ch, cls)
  man.art.append(g)
  S.T.at(g, 'opacity', 0, 0).to(g, 'opacity', t0, t1, max)
  return g
}
// Пятна внутри контура фигуры.
function spots(S, man, t0, t1, color, d) {
  const g = document.createElementNS(NS, 'g')
  let dots = ''
  for (let i = 0; i < 9; i++) dots += circle(d(4, 10), `fill="${i % 3 ? color : INK}" opacity=".9"`, d(22, 78), d(20, 90))
  g.innerHTML = `<g transform="translate(2.4 2.4) scale(.952)" style="clip-path:path('${BODY[man.ch.toLowerCase()]}') view-box">${dots}</g>`
  man.art.append(g)
  S.T.at(g, 'opacity', 0, 0).to(g, 'opacity', t0, t1, 1)
}
// Осколки рисунка фигуры с серединой в (x, y): сетка общих кусков, как у shards, но в любой точке поля.
const GRID = (() => {
  const d = dice(17), X = [0, 50, 100], Y = [0, 30, 58, 100]
  const at = Y.map((y, j) => X.map((x, i) => [i % 2 ? x + d(-10, 10) : x, j % 3 ? y + d(-8, 8) : y]))
  return Y.slice(1).flatMap((_, j) => X.slice(1).map((_, i) => [at[j][i], at[j][i + 1], at[j + 1][i + 1], at[j + 1][i]]))
})()
function bits(S, ch, x, y, cls = '') {
  return GRID.map(p => {
    const cx = p.reduce((a, q) => a + q[0], 0) / 4, cy = p.reduce((a, q) => a + q[1], 0) / 4
    const el = S.put(S.air, x - 50 + cx, y - 50 + cy, `<g transform="translate(${n1(-cx)} ${n1(-cy)})"><g style="clip-path:${poly(p)}">${art(ch, cls)}</g></g>`)
    return { el, dx: cx - 50, dy: cy - 50 }
  })
}
// Осколки летят по направлению a (радианы) с разбросом и падают; гаснут к t1.
function fling(S, list, t0, t1, a, d, { speed = [90, 200], spread = .9, fall = 150, spin = 260, radial = .5 } = {}) {
  const { T } = S
  for (const { el, dx, dy } of list) {
    const off = Math.atan2(dy, dx) - a, wrap = Math.atan2(Math.sin(off), Math.cos(off))
    const b = a + wrap * radial + d(-spread, spread) * .5, q = d(...speed), turn = d(-spin, spin)
    const u = Math.cos(b) * q, w = Math.sin(b) * q
    T.show(el, t0, t1, 0, (t1 - t0) * .45)
    T.run(el, t0, t1, k => { const e = 1 - (1 - k) ** 2; return { translate: px(u * e, w * e + fall * k * k), rotate: `${n1(turn * e)}deg` } }, 7)
  }
}
const quake = (S, t, o, dur = 200) => S.T.event(t, 'quake', { stage: S, on: 'deco', amp: o.loud ? .04 : .025, dur })
// Мелкий знак удара тушью: меньше полутора клеток, держится ~90 мс.
function mark(S, x, y, t, o, r = 40, seed = 3) {
  const el = S.put(S.air, x, y, shape(star(r, 11, seed, .5), `fill="${INK}"`) + shape(star(r * .68, 11, seed, .5), `fill="${o.tint}"`) + shape(star(r * .3, 7, seed + 1, .4), 'fill="#fff"'))
  S.T.show(el, t, t + 95, 0, 40)
  S.T.at(el, 'scale', 0, '.4 .4').to(el, 'scale', t, t + 50, '1.1 1.1', OUT)
}
// Клин следа: от (x0, y0) к (x1, y1).
function wake(S, x0, y0, x1, y1, t0, t1, color, w = 22) {
  const len = Math.hypot(x1 - x0, y1 - y0)
  if (len < 16) return
  const el = S.put(S.trail, x0, y0, shape(path([[0, 0], [len * .85, -w], [len, 0], [len * .85, w]]), `fill="${color}" opacity=".55"`) + [-.5, 0, .5].map(k => shape(path([[len * .2, k * w * .5], [len, k * w - 1.6], [len, k * w + 1.6]]), `fill="${INK}"`)).join(''), Math.atan2(y1 - y0, x1 - x0) * 360 / TAU)
  S.T.show(el, t0, t1, 0, (t1 - t0) * .5)
  S.T.at(el, 'scale', 0, '0 1').to(el, 'scale', t0, t0 + (t1 - t0) * .4, '1 1', OUT)
}
// Полуплоскость для clip-path в координатах рисунка фигуры (0…100): оставить сторону, куда смотрит n, за чертой s.
// Всегда четыре точки — переходы между ключами плавные.
function half([nx, ny], s, c = [50, 55]) {
  const tx = -ny, ty = nx, F = 260, bx = c[0] + nx * s, by = c[1] + ny * s
  return poly([[bx + tx * F, by + ty * F], [bx - tx * F, by - ty * F], [bx - tx * F + nx * F, by - ty * F + ny * F], [bx + tx * F + nx * F, by + ty * F + ny * F]])
}

// ---------- стили ----------
const STYLES = {
  // Отлетает по лучу, врезается и раскалывается; осколки отскакивают назад.
  crash(S, v, t0, L, o) {
    const { T } = S, { man } = v, d = o.d
    if (!v.dir) return STYLES.strike(S, v, t0, L, o)
    const [x, y] = S.c(man.sq), [sx, sy] = axes(S), su = v.dir[0] * sx, sw = v.dir[1] * sy, run = v.run ?? 0
    const ix = x + su * (100 * run + 50), iy = y + sw * (100 * run + 50), l = Math.hypot(su, sw) || 1
    const fx = ix - su / l * 34, fy = iy - sw / l * 34, tW = t0 + L * .1, tI = t0 + L * .36, tB = tI + Math.min(70, L * .07), t1 = t0 + L * .96
    // Замах назад и полёт с разгоном.
    T.to(man.body, 'scale', t0, tW, sw ? '1.14 .84' : '.84 1.1', 'ease-in').to(man.body, 'scale', tW, tW + 50, '1 1', OUT)
    S.raise(man.id)
    T.to(man.root, 'translate', tW, tI, px(fx - 50, fy - 50), 'cubic-bezier(.45,0,.9,.55)')
    T.to(man.body, 'rotate', tW, tI, `${n1((su || 1) * 16)}deg`)
    wake(S, x, y, fx, fy, tW + 20, tI + 160, o.tint)
    T.event(tW, 'sound', { kind: 'whoosh', dur: tI - tW })
    // Удар: фигура сминается о препятствие, по ней бегут трещины.
    T.to(man.body, 'scale', tI - 25, tI, Math.abs(su) > Math.abs(sw) ? '.7 1.12' : '1.14 .72', HIT)
    cracks(S, man, tI - 10)
    mark(S, ix, iy, tI, o, 42, 5 + man.id)
    T.event(tI, 'sound', { kind: 'slam' }).event(tB, 'sound', { kind: 'shatter' })
    quake(S, tI, o)
    if (typeof v.stop === 'number' && S.men.has(v.stop)) {
      // Препятствие-фигура вздрагивает от удара и остаётся.
      const ob = S.men.get(v.stop)
      T.to(ob.body, 'translate', tI, tI + 45, px(su / l * 9, sw / l * 6), HIT).to(ob.body, 'translate', tI + 45, tI + 220, '0px 0px', OUT)
      T.to(ob.body, 'scale', tI, tI + 45, '1.06 .94').to(ob.body, 'scale', tI + 45, tI + 220, '1 1', OUT)
    } else {
      // Край доски или стена: по месту удара расходится трещина.
      const el = S.put(S.trail, ix, iy, shape(crack(54, 7, 40 + man.id, 4), `fill="none" stroke="${INK}" stroke-width="7" stroke-linejoin="round"`) + shape(crack(54, 7, 40 + man.id, 4), `fill="none" stroke="${v.stop === 'wall' ? FIRE : '#fff'}" stroke-width="3" stroke-linejoin="round"`))
      T.show(el, tI, t1, 0, 260)
      T.at(el, 'scale', 0, '.3 .3').to(el, 'scale', tI, tI + 70, '1 1', OUT)
    }
    // Раскол: куски отскакивают от препятствия и падают.
    hide(S, man, tB)
    fling(S, bits(S, man.ch, fx, fy), tB, t1, Math.atan2(-sw, -su), d, { speed: [60, 170], spread: 2.2, fall: 120, radial: .35 })
    S.dust(ix, iy, 12, tI, tI + 320, { color: o.tint, r: 90, size: 6, gems: true, seed: 3 + man.id })
  },

  // Плита давит сверху: фигура сплющивается в лепёшку, пол трескается.
  crush(S, v, t0, L, o) {
    const { T } = S, { man } = v, [x, y] = S.c(man.sq), tC = t0 + L * .26, tS = t0 + L * .4, t1 = t0 + L * .95
    const shadow = S.put(S.trail, x, y + 38, `<ellipse rx="40" ry="11" fill="${INK}" opacity=".55"/>`)
    T.show(shadow, t0, tS + 120, 60, 100)
    T.at(shadow, 'scale', 0, '.3 .3').to(shadow, 'scale', t0, tC, '1.1 1.1', 'ease-in')
    const top = Math.max(-80, y - 230)
    // Гиря: трапеция с ручкой, нижний край — в начале координат.
    const slab = S.put(S.air, x, 0, `<g>${circle(13, `fill="none" stroke="${INK}" stroke-width="11"`, 0, -58)}${circle(13, `fill="none" stroke="${o.tint}" stroke-width="5"`, 0, -58)}` +
      shape('M-50 0L-36 -48H36L50 0Z', `fill="${o.tint}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"`) + shape(tone(30, 8), `fill="${INK}" opacity=".3" transform="translate(4 -22) scale(1.4 .6)"`) +
      '<path d="M-30 -40H24" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".75"/></g>')
    T.show(slab, t0, t1, 120, 220)
    T.at(slab, 'translate', 0, px(0, top)).to(slab, 'translate', t0, tC, px(0, y - 36), 'cubic-bezier(.5,0,1,.6)').to(slab, 'translate', tC, tS, px(0, y + 30), HIT)
    T.to(slab, 'translate', tS + L * .2, t1, px(0, y - 70), 'ease-in')
    T.event(t0, 'sound', { kind: 'whoosh', dur: tC - t0 }).event(tC, 'sound', { kind: 'dieCrunch' }).event(tS, 'sound', { kind: 'slam' })
    cracks(S, man, tC)
    T.to(man.body, 'scale', tC, tS, '1.5 .14', HIT)
    quake(S, tS, o, 240)
    // Трещины по полу и пыль по кругу, плоско.
    const floor = S.put(S.trail, x, y + 36, `<g transform="scale(1 .42)">${shape(crack(84, 8, 60 + man.id, 10), `fill="none" stroke="${INK}" stroke-width="9" stroke-linejoin="round"`)}${shape(crack(84, 8, 60 + man.id, 10), `fill="none" stroke="${o.tint}" stroke-width="4" stroke-linejoin="round"`)}</g>`)
    T.show(floor, tS, t1, 0, 300)
    T.at(floor, 'scale', 0, '.4 .4').to(floor, 'scale', tS, tS + 90, '1 1', OUT)
    S.dust(x, y + 36, 14, tS, tS + 380, { color: o.tint, r: 95, r0: 26, size: 7, flat: .3, fall: -4, seed: 7 + man.id, gems: true })
    T.to(man.root, 'opacity', t0 + L * .7, t1, 0)
    S.mute(man.sq, tS)
  },

  // Вспышка и разлёт осколков от центра взрыва.
  blast(S, v, t0, L, o) {
    const { T } = S, { man } = v, d = o.d, [x, y] = S.c(man.sq), c = v.from !== undefined ? S.c(v.from) : [x, y]
    const tB = t0 + L * .22, t1 = t0 + L * .92
    T.run(man.body, t0, tB, k => ({ scale: `${n1(100 + 18 * k) / 100} ${n1(100 + 18 * k) / 100}`, translate: px(Math.sin(k * 40 + man.id) * 2.5 * k, 0) }), 8)
    const glow = S.put(S.trail, x, y, circle(30, `fill="${o.tint}" opacity=".6"`) + circle(18, 'fill="#fff" opacity=".8"'))
    T.show(glow, t0, tB + 60, 80, 60)
    T.at(glow, 'scale', 0, '.3 .3').to(glow, 'scale', t0, tB, '1.4 1.4', 'ease-in')
    T.event(t0, 'sound', { kind: 'rise', dur: tB - t0, low: true }).event(tB, 'sound', { kind: 'blast' })
    const burst = S.put(S.air, x, y, shape(star(62, 12, 9 + man.id, .5), `fill="${INK}"`) + shape(star(46, 12, 9 + man.id, .5), `fill="${o.tint}"`) + shape(star(24, 9, 10 + man.id, .45), 'fill="#fff"'))
    T.show(burst, tB, tB + 150, 0, 80)
    T.at(burst, 'scale', 0, '.3 .3').to(burst, 'scale', tB, tB + 60, '1.1 1.1', OUT)
    const ring = S.put(S.trail, x, y, circle(40, `fill="none" stroke="${INK}" stroke-width="9"`) + circle(40, `fill="none" stroke="${o.tint}" stroke-width="4"`))
    T.show(ring, tB, tB + 380, 0, 260)
    T.at(ring, 'scale', 0, '.4 .4').to(ring, 'scale', tB, tB + 380, '2.4 2.4', OUT)
    quake(S, tB, o, 260)
    hide(S, man, tB)
    const a = c[0] === x && c[1] === y ? -Math.PI / 2 : Math.atan2(y - c[1], x - c[0])
    fling(S, bits(S, man.ch, x, y, 'vs-ink'), tB, t1, a, d, { speed: [120, 250], spread: 2.6, fall: 90, radial: .7, spin: 520 })
    // Дым поднимается и расплывается, на полу остаётся копоть.
    for (let i = 0; i < 5; i++) {
      const el = S.put(S.air, x + d(-22, 22), y + d(-10, 14), circle(d(12, 20), `fill="${ASH}" opacity=".75"`))
      T.show(el, tB + i * 20, t1, 60, 260)
      T.to(el, 'translate', tB + i * 20, t1, px(d(-30, 30), d(-90, -50)), OUT).at(el, 'scale', 0, '.5 .5').to(el, 'scale', tB, t1, '1.8 1.8', OUT)
    }
    const soot = S.put(S.trail, x, y + 10, shape(tone(46, 9), `fill="${INK}" opacity=".55"`))
    T.show(soot, tB, t1, 80, 260)
  },

  // Срез пустотой: дуга проходит сквозь фигуру и уносит её, пустая полоса затягивается. Без ударов.
  erase(S, v, t0, L, o) {
    const { T } = S, { man } = v, [x, y] = S.c(man.sq), [u, w] = v.from !== undefined ? aim(S, v) : [0, -1]
    const n = [-w, u], tA = t0 + L * .14, tB = t0 + L * .5, t1 = t0 + L * .9, an = Math.atan2(n[1], n[0]) * 360 / TAU
    // Рука-дуга: широкий серп идёт поперёк по нормали.
    const blade = S.put(S.air, x, y, `<g transform="rotate(${n1(an)})"><g>${shape('M-30 -82Q44 0 -30 82Q8 0 -30 -82Z', `fill="${INK}"`)}${shape('M-24 -70Q34 0 -24 70Q6 0 -24 -70Z', `fill="${o.tint}"`)}${shape('M-12 -46Q12 0 -12 46', 'fill="none" stroke="#fff" stroke-width="4"')}</g></g>`)
    const arm = blade.firstChild.firstChild
    T.show(blade, tA - 40, tB + 60, 40, 80)
    T.at(arm, 'translate', 0, px(-90, 0)).to(arm, 'translate', tA - 40, tB, px(92, 0), 'cubic-bezier(.3,0,.5,1)')
    // Фигура исчезает за серпом.
    T.run(man.lift, tA, tB, k => ({ clipPath: half(n, -75 + 150 * k) }), 10)
    T.at(man.root, 'opacity', tB, 0)
    S.mute(man.sq, tB)
    // Пустая полоса на месте среза — затягивается.
    const gap = S.put(S.trail, x, y, `<g transform="rotate(${n1(an + 90)})"><g><rect x="-70" y="-8" width="140" height="16" rx="8" fill="${INK}"/><rect x="-70" y="-8" width="140" height="16" rx="8" fill="none" stroke="${o.tint}" stroke-width="3"/>${shape(tone(14, 5), 'fill="#fff" opacity=".4" transform="scale(4.5 .5)"')}</g></g>`)
    const band = gap.firstChild.firstChild
    T.show(gap, tA, t1, 60, 200)
    T.at(band, 'scale', 0, '.1 1').to(band, 'scale', tA, tB, '1 1', OUT).to(band, 'scale', tB + 60, t1, '1 0', 'ease-in')
    T.event(tA - 40, 'sound', { kind: 'whoosh', dur: tB - tA + 40 }).event(tB + 60, 'sound', { kind: 'dieSuck' })
    // Пылинки цвета набора втягиваются в полосу.
    const d = o.d
    for (let i = 0; i < 8; i++) {
      const q = d(36, 70) * (i % 2 ? 1 : -1), el = S.put(S.air, x + w * q + d(-30, 30) * u, y - u * q + d(-30, 30) * w, `<rect x="-4" y="-4" width="8" height="8" transform="rotate(45)" fill="${i % 3 ? o.tint : '#fff'}" stroke="${INK}" stroke-width="1.500"/>`)
      T.show(el, tB, t1, 40, 80)
      T.to(el, 'translate', tB, t1 - 40, px(-w * q * .9, u * q * .9), 'ease-in')
    }
  },

  // Воронка: фигура закручивается и уходит в точку.
  vortex(S, v, t0, L, o) {
    const { T } = S, { man } = v, d = o.d, [x, y] = S.c(man.sq), tA = t0 + L * .14, tE = t0 + L * .72, t1 = t0 + L * .94
    const arms = Array.from({ length: 4 }, (_, i) => `<path d="M0 0Q30 -16 46 ${-4 + i}Q34 26 6 40" transform="rotate(${i * 90})" fill="none" stroke="${i % 2 ? '#fff' : o.tint}" stroke-width="${i % 2 ? 3 : 6}"/>`).join('')
    const hole = S.put(S.trail, x, y + 8, `<g transform="scale(1 .55)">${circle(50, `fill="${INK}" opacity=".85"`)}${shape(tone(52, 9, 14), `fill="${o.tint}" opacity=".6"`)}<g>${arms}</g></g>`)
    const spin = hole.firstChild.lastChild
    T.show(hole, t0, t1, 160, 220)
    T.at(hole, 'scale', 0, '.2 .2').to(hole, 'scale', t0, tA + 60, '1 1', OUT).to(hole, 'scale', tE, t1, '.1 .1', 'ease-in')
    T.to(spin, 'rotate', t0, t1, '-900deg')
    T.event(tA, 'sound', { kind: 'whoosh', dur: tE - tA }).event(tE, 'sound', { kind: 'dieSuck' })
    T.to(man.body, 'rotate', tA, tE, '720deg', 'ease-in').to(man.body, 'scale', tA, tE, '.04 .04', 'ease-in')
    T.to(man.body, 'translate', tA, tE, px(0, -30), 'ease-in')
    hide(S, man, tE)
    // Частицы стягиваются по спирали.
    for (let i = 0; i < 10; i++) {
      const a = TAU * i / 10, r = d(70, 120), el = S.put(S.air, x, y + 8, `<rect x="-4" y="-4" width="8" height="8" transform="rotate(45)" fill="${i % 3 ? o.tint : '#fff'}" stroke="${INK}" stroke-width="1.500"/>`)
      const s0 = t0 + d(0, L * .2)
      T.show(el, s0, tE, 60, 40)
      T.run(el, s0, tE, k => { const q = r * (1 - k), b = a + k * 4; return { translate: px(Math.cos(b) * q, Math.sin(b) * q * .55) } }, 8)
    }
    const pop = S.put(S.air, x, y + 8, circle(16, `fill="none" stroke="${o.tint}" stroke-width="4"`))
    T.show(pop, tE, tE + 160, 0, 120)
    T.at(pop, 'scale', 0, '1.6 1.6').to(pop, 'scale', tE, tE + 160, '.1 .1', 'ease-in')
  },

  // Пламя у подножия, фигура чернеет и осыпается пеплом сверху вниз.
  burn(S, v, t0, L, o) {
    const { T } = S, { man } = v, d = o.d, [x, y] = S.c(man.sq), tF = t0 + L * .08, tC = t0 + L * .5, tE = t0 + L * .86, t1 = t0 + L * .96
    for (let i = 0; i < 6; i++) {
      // Высокие языки — за фигурой, низкие — у подножия перед ней: силуэт виден на фоне огня.
      const k = (i - 2.5) / 2.5, back = i % 2 === 0, h = back ? 1.5 - Math.abs(k) * .5 : .62, el = S.put(back ? S.trail : S.air, x + k * (back ? 26 : 36), y + (back ? 30 : 46), `<g transform="scale(${n1(h * 100) / 100})">${shape('M0 0Q-22 -18 -4 -58Q-2 -38 10 -44Q24 -16 0 0Z', `fill="${FIRE}" stroke="${INK}" stroke-width="4"`)}${shape('M0 -4Q-10 -14 -2 -34Q2 -22 7 -26Q12 -12 0 -4Z', `fill="${FLARE}"`)}</g>`)
      const s0 = tF + i * L * .02
      T.show(el, s0, t1, 80, 160)
      T.at(el, 'scale', 0, '.2 .1').to(el, 'scale', s0, s0 + L * .14, '1 1', OUT)
      T.run(el, s0 + L * .14, tE, q => ({ scale: `${n1(100 + 12 * Math.sin(q * 14 + i)) / 100} ${n1(100 + 24 * Math.sin(q * 17 + i * 2)) / 100}` }), 10)
      T.to(el, 'scale', tE, t1, '.3 .1', 'ease-in')
    }
    const glow = S.put(S.trail, x, y + 10, circle(46, `fill="${FIRE}" opacity=".35"`) + circle(28, `fill="${FLARE}" opacity=".4"`))
    T.show(glow, tF, t1, 160, 220)
    T.run(glow, tF, t1, q => ({ scale: `${n1(100 + 10 * Math.sin(q * 20)) / 100} ${n1(100 + 10 * Math.sin(q * 20)) / 100}` }), 10)
    T.event(tF, 'sound', { kind: 'dieBurn', dur: tE - tF })
    overlay(S, man, 'vs-ink', t0 + L * .14, tC, .92)
    cracks(S, man, tC - L * .06, FIRE)
    // Осыпается сверху вниз, пепел падает, искры поднимаются.
    T.run(man.lift, tC, tE, k => ({ clipPath: half([0, 1], -60 + 105 * k) }), 8)
    hide(S, man, tE)
    for (let i = 0; i < 12; i++) {
      const ember = i % 2, el = S.put(S.air, x + d(-28, 28), y + d(-30, 20), ember ? `<rect x="-3" y="-3" width="6" height="6" transform="rotate(45)" fill="${FLARE}" stroke="${FIRE}" stroke-width="1.500"/>` : circle(d(3, 5), `fill="${ASH}"`))
      const s0 = tC + d(0, L * .3)
      T.show(el, s0, t1, 40, 160)
      T.to(el, 'translate', s0, t1, px(d(-26, 26), ember ? d(-110, -60) : d(30, 50)), ember ? OUT : 'ease-in')
    }
    const heap = S.put(S.trail, x, y + 38, `<ellipse rx="26" ry="7" fill="${ASH}"/>` + shape(tone(22, 6), `fill="${INK}" opacity=".6" transform="scale(1.2 .3)"`))
    T.show(heap, tC + L * .1, t1 + 1, 120, 200)
  },

  // Вирус: пятна, фигура оплывает в лужу, пузыри лопаются.
  dissolve(S, v, t0, L, o) {
    const { T } = S, { man } = v, d = o.d, [x, y] = S.c(man.sq), tM = t0 + L * .3, tE = t0 + L * .82, t1 = t0 + L * .95
    spots(S, man, t0, tM, o.tint, d)
    T.run(man.body, t0, tM, k => ({ translate: px(Math.sin(k * 30) * 2, 0) }), 8)
    T.to(man.body, 'scale', tM, tE, '1.25 .1', 'ease-in')
    T.to(man.root, 'opacity', tE - L * .1, tE, 0)
    S.mute(man.sq, tE)
    const pool = S.put(S.trail, x, y + 40, `<ellipse rx="44" ry="12" fill="${o.tint}" stroke="${INK}" stroke-width="4"/>` + shape(tone(30, 7), `fill="${INK}" opacity=".35" transform="scale(1.4 .34)"`))
    T.show(pool, tM, t1, 80, 220)
    T.at(pool, 'scale', 0, '.2 .2').to(pool, 'scale', tM, tE, '1 1', OUT)
    for (let i = 0; i < 4; i++) {
      const el = S.put(S.air, x + (i - 1.5) * 14, y - 10, `<ellipse rx="4" ry="7" fill="${o.tint}" stroke="${INK}" stroke-width="2"/>`)
      const s0 = tM + i * L * .05
      T.show(el, s0, s0 + L * .25, 40, 60)
      T.to(el, 'translate', s0, s0 + L * .25, px(0, d(38, 50)), 'ease-in')
    }
    for (let i = 0; i < 6; i++) {
      const el = S.put(S.air, x + d(-36, 36), y + 36, circle(d(4, 8), `fill="none" stroke="${i % 2 ? '#fff' : o.tint}" stroke-width="2.500"`))
      const s0 = tM + d(0, L * .45), s1 = s0 + L * .2
      T.show(el, s0, s1, 40, 30)
      T.to(el, 'translate', s0, s1, px(d(-8, 8), d(-36, -18))).at(el, 'scale', 0, '.4 .4').to(el, 'scale', s0, s1, '1.3 1.3')
      T.event(s1, 'sound', { kind: 'diePop', soft: true })
    }
    T.event(tM, 'sound', { kind: 'dieDrip', dur: tE - tM })
  },

  // Нити обвивают фигуру, стягиваются, и она лопается.
  strangle(S, v, t0, L, o) {
    const { T } = S, { man } = v, d = o.d, [x, y] = S.c(man.sq), tW = t0 + L * .32, tS = t0 + L * .64, t1 = t0 + L * .94
    if (v.from !== undefined) {
      const l = S.line(S.c(v.from), [x, y], `stroke="${o.tint}" stroke-width="5"`)
      S.draw(l, t0, t0 + L * .14, OUT)
      T.show(l.el, t0, tS + 80, 0, 80)
    }
    const loops = [-22, 0, 22].map((dy, i) => {
      const el = S.put(S.air, x, y + dy + 4, `<g><ellipse rx="34" ry="9" fill="none" stroke="${INK}" stroke-width="9" transform="rotate(${-8 + i * 8})"/><ellipse rx="34" ry="9" fill="none" stroke="${o.tint}" stroke-width="4" transform="rotate(${-8 + i * 8})"/></g>`)
      const s0 = t0 + L * (.08 + i * .07)
      T.show(el, s0, t1, 30, 160)
      T.at(el, 'scale', 0, '1.8 1.8').to(el, 'scale', s0, s0 + L * .1, '1 1', OUT).to(el, 'scale', tW, tS, '.7 1', 'ease-in')
      return el
    })
    T.event(t0, 'sound', { kind: 'swish', dur: L * .2 }).event(tW, 'sound', { kind: 'rise', dur: tS - tW, low: true })
    T.run(man.body, tW, tS, k => ({ scale: `${n1(100 - 26 * k) / 100} ${n1(100 + 6 * k) / 100}`, translate: px(Math.sin(k * 50) * 2.2 * k, 0) }), 10)
    cracks(S, man, tW + (tS - tW) * .5)
    T.event(tS, 'sound', { kind: 'dieSnap' })
    hide(S, man, tS)
    fling(S, bits(S, man.ch, x, y), tS, t1, -Math.PI / 2, d, { speed: [30, 90], spread: 3, fall: 130, radial: .8, spin: 160 })
    for (const [i, el] of loops.entries()) T.to(el, 'translate', tS, t1, px((i - 1) * 26, 20 + i * 8), OUT).to(el, 'rotate', tS, t1, `${(i - 1) * 40 + 15}deg`)
  },

  // Один разрез: половины съезжают по черте и падают.
  slice(S, v, t0, L, o) {
    const { T } = S, { man } = v, d = o.d, [x, y] = S.c(man.sq), [u, w] = v.from !== undefined ? aim(S, v) : [Math.cos(-.5), Math.sin(-.5)]
    // Черта разреза — поперёк удара.
    const cut = [-w, u], an = Math.atan2(cut[1], cut[0]) * 360 / TAU, tC = t0 + L * .1, tS = t0 + L * .3, t1 = t0 + L * .92
    const slash = S.put(S.air, x, y, `<g transform="rotate(${n1(an)})"><g>${shape('M-82 0Q0 -9 82 0Q0 9 -82 0Z', `fill="${INK}"`)}${shape('M-76 0Q0 -5 76 0Q0 5 -76 0Z', 'fill="#fff"')}</g></g>`)
    const line = slash.firstChild.firstChild
    T.show(slash, tC, tS + 120, 0, 120)
    T.at(line, 'scale', 0, '0 1').to(line, 'scale', tC, tC + L * .07, '1 1', OUT)
    T.event(tC, 'sound', { kind: 'dieSlash' })
    T.at(man.body, 'scale', tC, '1 1').to(man.body, 'scale', tC, tC + 40, '1.05 .95').to(man.body, 'scale', tC + 40, tS, '1 1')
    hide(S, man, tS)
    // Две половины по одной черте через середину фигуры.
    const n = [u, w]
    for (const side of [1, -1]) {
      const el = S.put(S.air, x, y, mid(`<g style="clip-path:${half([n[0] * side, n[1] * side], 0)}">${art(man.ch)}</g>`))
      const sl = side * 34, drop = side > 0 ? 80 : 50
      T.show(el, tS, t1, 0, (t1 - tS) * .4)
      T.run(el, tS, t1, k => ({ translate: px(cut[0] * sl * k + n[0] * side * 18 * k, cut[1] * sl * k + n[1] * side * 18 * k + drop * k * k), rotate: `${n1(side * 50 * k * k)}deg` }), 8)
    }
    S.dust(x, y, 8, tS, tS + 260, { color: '#fff', r: 60, size: 4, seed: 9 + man.id, gems: true })
    quake(S, tS, o, 140)
    void d
  },

  // Челюсти смыкаются, фигуру рвёт на куски.
  bite(S, v, t0, L, o) {
    const { T } = S, { man } = v, d = o.d, [x, y] = S.c(man.sq), tS = t0 + L * .24, tY = t0 + L * .44, t1 = t0 + L * .94
    const [u, w] = v.from !== undefined ? aim(S, v) : [0, 1]
    // Челюсть: дуга десны и пять клыков к середине; сомкнутые клыки впиваются в фигуру, не закрывая её.
    const teeth = dir => Array.from({ length: 5 }, (_, i) => { const a = -40 + i * 16, h = i % 4 ? 22 : 15; return `M${a} 0L${a + 8} ${dir * h}L${a + 16} 0Z` }).join('')
    const jaws = [-1, 1].map(side => {
      const el = S.put(S.air, x, y + 4, `<g>${shape(`M-50 ${side * -16}Q0 ${side * -30} 50 ${side * -16}V${side * -2}Q0 ${side * -12} -50 ${side * -2}Z`, `fill="${o.tint}" stroke="${INK}" stroke-width="5"`)}<g transform="translate(0 ${side * -4})">${shape(teeth(side), `fill="#fff" stroke="${INK}" stroke-width="3" stroke-linejoin="round"`)}</g></g>`)
      T.show(el, t0, tY + L * .2, 60, 120)
      T.at(el, 'translate', 0, px(0, side * -66)).to(el, 'translate', t0, tS - L * .08, px(0, side * -78), OUT).to(el, 'translate', tS - L * .08, tS, px(0, side * -34), HIT)
      T.to(el, 'translate', tY, tY + L * .2, px(-u * 60, side * -34 - w * 60), 'ease-in')
      return el
    })
    T.event(tS, 'sound', { kind: 'dieSnap' }).event(tS, 'sound', { kind: 'punch' })
    quake(S, tS, o, 160)
    T.to(man.body, 'scale', tS, tS + 40, '1.1 .8', HIT)
    T.run(man.body, tS + 40, tY, k => ({ translate: px(Math.sin(k * 40) * 4, 0) }), 8)
    cracks(S, man, tS + 20)
    T.event(tY, 'sound', { kind: 'shatter' })
    hide(S, man, tY)
    fling(S, bits(S, man.ch, x, y), tY, t1, Math.atan2(-w, -u), d, { speed: [60, 160], spread: 2.4, fall: 120, radial: .4 })
    // Следы когтей на полу.
    const marks = S.put(S.trail, x, y + 6, [-14, 0, 14].map(k => shape(`M${k - 16} -26L${k + 14} 26`, `stroke="${INK}" stroke-width="7" stroke-linecap="round"`) + shape(`M${k - 16} -26L${k + 14} 26`, `stroke="${o.tint}" stroke-width="3" stroke-linecap="round"`)).join(''))
    T.show(marks, tY, t1, 0, 260)
    void jaws
  },

  // Один тяжёлый удар: фигура отлетает, кувыркаясь, и разбивается.
  strike(S, v, t0, L, o) {
    const { T } = S, { man } = v, d = o.d, [x, y] = S.c(man.sq), [u, w] = aim(S, v), tI = t0 + L * .1, tB = t0 + L * .36, t1 = t0 + L * .92
    mark(S, x - u * 28, y - w * 28 - 8, tI, o, 50, 11 + man.id)
    T.event(tI, 'sound', { kind: 'punch', fin: true })
    quake(S, tI, o, 180)
    cracks(S, man, tI)
    S.raise(man.id)
    T.to(man.body, 'scale', tI, tI + 35, '1.18 .82', HIT).to(man.body, 'scale', tI + 35, tI + 90, '1 1', OUT)
    T.to(man.root, 'translate', tI, tB, px(x - 50 + u * 72, y - 50 + w * 72 - 14), OUT).to(man.body, 'rotate', tI, tB, `${n1((u >= 0 ? 1 : -1) * 70)}deg`, OUT)
    const lines = S.put(S.trail, x, y, shape(rays(30, 110, 10, 5 + man.id, 5, Math.atan2(w, u) - .5, Math.atan2(w, u) + .5), `fill="${INK}" opacity=".7"`))
    T.show(lines, tI, tI + 200, 0, 120)
    T.event(tB, 'sound', { kind: 'shatter' })
    hide(S, man, tB)
    fling(S, bits(S, man.ch, x + u * 72, y + w * 72 - 14), tB, t1, Math.atan2(w, u), d, { speed: [70, 170], spread: 1.6, fall: 140, radial: .3 })
  },

  // Вычеркнуть: два штриха тушью крест-накрест, фигура расплывается кляксой.
  cross(S, v, t0, L, o) {
    const { T } = S, { man } = v, d = o.d, [x, y] = S.c(man.sq), tA = t0 + L * .08, tB = t0 + L * .26, tC = t0 + L * .5, t1 = t0 + L * .94
    const strokes = [[[-42, -44], [42, 40]], [[40, -44], [-44, 40]]].map(([a, b], i) => {
      const s0 = i ? tB : tA, back = S.line([x + a[0], y + a[1]], [x + b[0], y + b[1]], `stroke="${INK}" stroke-width="15"`, S.air), top = S.line([x + a[0], y + a[1]], [x + b[0], y + b[1]], `stroke="${o.tint}" stroke-width="6"`, S.air)
      for (const l of [back, top]) { S.draw(l, s0, s0 + L * .1, OUT); T.show(l.el, s0, t1, 0, 240) }
      T.event(s0, 'sound', { kind: 'swish', dur: L * .1 })
      return back
    })
    overlay(S, man, 'vs-ink', tA + L * .05, tC, .9)
    T.to(man.body, 'scale', tC, t1 - L * .1, '1.35 .5', 'ease-in')
    T.to(man.root, 'opacity', tC, t1 - L * .1, 0)
    S.mute(man.sq, tC)
    for (let i = 0; i < 7; i++) {
      const el = S.put(S.trail, x + d(-36, 36), y + d(-10, 40), circle(d(5, 11), `fill="${INK}"`))
      const s0 = tC + d(0, L * .12)
      T.show(el, s0, t1, 0, 220)
      T.at(el, 'scale', 0, '.2 .2').to(el, 'scale', s0, s0 + 60, '1 1', OUT).to(el, 'translate', s0, t1, px(0, d(4, 18)), 'ease-in')
    }
    T.event(tC, 'sound', { kind: 'stamp' })
    void strokes
  },

  // Молния сверху: фигура чернеет, трескается и осыпается.
  bolt(S, v, t0, L, o) {
    const { T } = S, { man } = v, d = o.d, [x, y] = S.c(man.sq), tB = t0 + L * .18, tC = t0 + L * .5, t1 = t0 + L * .94
    const pts = [[0, -y - 10]], steps = 7
    for (let i = 1; i < steps; i++) pts.push([d(-22, 22), -y - 10 + (y - 28) * i / steps])
    pts.push([0, -28])
    const zig = 'M' + pts.map(p => p.map(n1).join(' ')).join('L')
    const el = S.put(S.air, x, y, shape(zig, `fill="none" stroke="${INK}" stroke-width="13" stroke-linejoin="bevel"`) + shape(zig, `fill="none" stroke="${o.tint}" stroke-width="7" stroke-linejoin="bevel"`) + shape(zig, 'fill="none" stroke="#fff" stroke-width="2.500" stroke-linejoin="bevel"'))
    T.show(el, tB, tB + 170, 0, 110)
    T.event(tB - 60, 'sound', { kind: 'rise', dur: 60 }).event(tB, 'sound', { kind: 'dieZap' }).event(tB, 'sound', { kind: 'calamityThunder' })
    mark(S, x, y - 30, tB, o, 44, 21 + man.id)
    quake(S, tB, o, 220)
    overlay(S, man, 'vs-ink', tB, tB + 60, .95)
    cracks(S, man, tB + 40, o.tint)
    T.run(man.body, tB, tC, k => ({ translate: px(Math.sin(k * 44) * 3 * (1 - k), 0) }), 8)
    T.event(tC, 'sound', { kind: 'shatter' })
    hide(S, man, tC)
    fling(S, bits(S, man.ch, x, y, 'vs-ink'), tC, t1, Math.PI / 2, d, { speed: [10, 50], spread: 3, fall: 70, radial: .8, spin: 90 })
    S.dust(x, y + 30, 10, tC, t1, { color: ASH, r: 60, size: 6, flat: .4, fall: -10, seed: 5 + man.id })
  },

  // Тихое угасание: фигура бледнеет и поднимается дымкой.
  fade(S, v, t0, L, o) {
    const { T } = S, { man } = v, d = o.d, [x, y] = S.c(man.sq), tA = t0 + L * .3, t1 = t0 + L * .9
    overlay(S, man, 'vs-hollow', t0, tA, .85)
    T.to(man.body, 'translate', tA, t1, px(0, -24), 'ease-in').to(man.body, 'scale', tA, t1, '.8 .8')
    T.to(man.root, 'opacity', tA, t1, 0)
    S.mute(man.sq, tA)
    T.event(t0, 'sound', { kind: 'dieFade' })
    for (let i = 0; i < 8; i++) {
      const el = S.put(S.air, x + d(-30, 30), y + d(-20, 30), `<rect x="-4" y="-4" width="8" height="8" transform="rotate(45)" fill="${i % 2 ? o.tint : '#fff'}" stroke="${INK}" stroke-width="1.500"/>`)
      const s0 = tA + d(0, L * .2)
      T.show(el, s0, t1, 80, 160)
      T.to(el, 'translate', s0, t1, px(d(-14, 14), d(-80, -40)), OUT)
    }
  },

  // Доска расстёгивается под фигурой, она проваливается, проём закрывается.
  sink(S, v, t0, L, o) {
    const { T } = S, { man } = v, [x, y] = S.c(man.sq), tO = t0 + L * .2, tD = t0 + L * .56, t1 = t0 + L * .9
    const hole = S.oval(man.sq)
    T.show(hole.el, t0, t1)
    hole.open(t0, tO)
    T.event(t0, 'sound', { kind: 'gateZip', dur: tO - t0 })
    S.lip(man, tO, null, { L: 38, H: 31, y: 60 })
    T.to(man.body, 'scale', tO, tO + 50, '1.1 .88').to(man.body, 'translate', tO + 50, tD, px(0, 116), HIT)
    T.event(tO + 50, 'sound', { kind: 'gateGulp' })
    hide(S, man, tD)
    hole.shut(tD + 30, t1 - 20)
    T.event(tD + 30, 'sound', { kind: 'gateZip', dur: t1 - tD - 50 })
    S.dust(x, y + 30, 10, tD - 60, tD + 240, { color: o.tint, r: 80, size: 6, fall: -24, flat: .6, seed: 4 + man.id, gems: true })
  },

  // Пузырь накрывает фигуру, поднимает и лопается вместе с ней.
  bubble(S, v, t0, L, o) {
    const { T } = S, { man } = v, d = o.d, [x, y] = S.c(man.sq), from = v.from !== undefined ? S.c(v.from) : [x, y + 40], tE = t0 + L * .22, tP = t0 + L * .6, t1 = t0 + L * .92
    // Пузырь поднимает фигуру, у верхнего края — меньше, чтобы не уйти за доску.
    const up = y < 150 ? 8 : 30
    const ball = S.put(S.air, from[0], from[1], `<g>${circle(48, `fill="${o.tint}" fill-opacity=".22" stroke="${INK}" stroke-width="6"`)}${circle(48, `fill="none" stroke="${o.tint}" stroke-width="3"`)}${shape('M-30 -18Q-26 -34 -10 -38', 'fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"')}</g>`)
    const inner = ball.firstChild
    T.show(ball, t0, tP + 1)
    T.at(inner, 'scale', 0, '.25 .25').to(inner, 'scale', t0, tE, '1 1', OUT)
    T.at(ball, 'translate', 0, px(0, 0)).to(ball, 'translate', t0, tE, px(x - from[0], y - from[1]), OUT).to(ball, 'translate', tE, tP, px(x - from[0], y - from[1] - up), 'ease-in-out')
    T.run(inner, tE, tP, k => ({ scale: `${n1(100 + 6 * Math.sin(k * 18)) / 100} ${n1(100 - 6 * Math.sin(k * 18)) / 100}` }), 8)
    T.event(t0, 'sound', { kind: 'swish', dur: tE - t0 }).event(tP, 'sound', { kind: 'diePop' })
    S.raise(man.id)
    T.to(man.body, 'scale', tE, tP, '.78 .78').to(man.root, 'translate', tE, tP, px(x - 50, y - 50 - up), 'ease-in-out')
    T.run(man.body, tE, tP, k => ({ rotate: `${n1(Math.sin(k * 9) * 10)}deg` }), 8)
    hide(S, man, tP)
    S.mute(man.sq, tE)
    S.dust(x, y - up, 14, tP, t1, { color: o.tint, r: 70, r0: 40, size: 5, fall: 20, seed: 2 + man.id })
    S.dust(x, y - up, 8, tP, t1, { color: '#fff', r: 60, r0: 36, size: 4, fall: 10, seed: 6 + man.id })
    void d
  },
  // Двойник из соседнего мира: на соседней клетке проявляется полосатая копия жертвы, они сходятся, касаются
  // и взаимно исчезают — без ударов. Своя фигура на клетке двойника (вариант 'y') встаёт потом, в общей сцене.
  double(S, v, t0, L, o) {
    const { T } = S, { man } = v, d = o.d, [x, y] = S.c(man.sq), [a, b] = v.twin !== undefined ? S.c(v.twin) : [x + 100, y]
    const tA = t0 + L * .22, tM = t0 + L * .5, t1 = t0 + L * .9, mx = (x + a) / 2, my = (y + b) / 2
    // Копия: тот же рисунок в цвете набора, полупрозрачная; проявляется из шва между мирами.
    const twin = S.put(S.air, a, b, mid(`<g opacity=".78">${art(man.ch, 'vs-lilac')}</g>`))
    T.show(twin, t0, tM + 60, 160, 60)
    T.at(twin, 'scale', 0, '0 1').to(twin, 'scale', t0, tA, '1 1', OUT)
    const seam = S.put(S.trail, a, b, shape('M0 -48V48', `stroke="${INK}" stroke-width="10" stroke-linecap="round"`) + shape('M0 -48V48', `stroke="${o.tint}" stroke-width="5" stroke-linecap="round"`))
    T.show(seam, t0, tA + 80, 0, 120)
    T.at(seam, 'scale', 0, '1 .2').to(seam, 'scale', t0, t0 + L * .1, '1 1', OUT)
    T.event(t0, 'sound', { kind: 'whoosh', dur: tA - t0 })
    // Обе тянутся друг к другу и встречаются на границе клеток.
    T.to(twin, 'translate', tA, tM, px(mx - a + (a - x) * .18, my - b + (b - y) * .18), 'ease-in')
    T.to(man.root, 'translate', tA, tM, px(mx - 50 + (x - a) * .18, my - 50 + (y - b) * .18), 'ease-in')
    T.event(tM, 'sound', { kind: 'dieSuck' }).event(tM, 'sound', { kind: 'diePop' })
    // Касание: кольцо стягивается в точку, обе фигуры сжимаются в неё и гаснут.
    for (const el of [twin]) T.to(el, 'scale', tM, tM + L * .18, '.05 .05', 'ease-in')
    T.to(man.body, 'scale', tM, tM + L * .18, '.05 .05', 'ease-in')
    hide(S, man, tM + L * .18)
    const ring = S.put(S.air, mx, my, circle(40, `fill="none" stroke="${INK}" stroke-width="8"`) + circle(40, `fill="none" stroke="${o.tint}" stroke-width="4"`) + circle(40, 'fill="none" stroke="#fff" stroke-width="1.500"'))
    T.show(ring, tM, tM + L * .3, 0, 120)
    T.at(ring, 'scale', 0, '1.3 1.3').to(ring, 'scale', tM, tM + L * .3, '.05 .05', 'ease-in')
    S.dust(mx, my, 12, tM + L * .18, t1, { color: o.tint, r: 70, size: 5, fall: -10, seed: 8 + man.id, gems: true })
    void d
  }
}
export const STYLE_NAMES = Object.keys(STYLES)

// ---------- голоса ----------
// Подключаются через extra.js (sounds): громкость и выключение — общие.
export const sounds = {
  dieCrunch(out, at, e, { tone, hiss }) { hiss(out, at, { len: .18, peak: .3, type: 'lowpass', f0: 900, f1: 200, q: 2 }); tone(out, at, { f0: 120, f1: 50, len: .16, peak: .35 }) },
  dieBurn(out, at, e, { hiss }) {
    const len = Math.max(.3, (e.dur ?? 600) / 1000)
    hiss(out, at, { len, peak: .16, type: 'lowpass', f0: 700, f1: 400, q: .7, a: .08 })
    for (let i = 0; i < 9; i++) hiss(out, at + i * len / 9 + (i * 37 % 11) / 200, { len: .02, peak: .14, type: 'bandpass', f0: 2600 + (i * 530) % 1800, q: 4 })
  },
  dieSnap(out, at, e, { tone, hiss }) { tone(out, at, { f0: 1500, f1: 300, len: .05, peak: .3, type: 'triangle' }); hiss(out, at, { len: .05, peak: .2, f0: 3000, q: 3 }) },
  diePop(out, at, e, { tone }) { tone(out, at, { f0: e.soft ? 900 : 600, f1: e.soft ? 1600 : 1400, len: .05, peak: e.soft ? .08 : .25 }) },
  dieSlash(out, at, e, { hiss, tone }) { hiss(out, at, { len: .16, peak: .3, f0: 6000, f1: 1800, q: 1.4, a: .01 }); tone(out, at + .02, { f0: 2400, f1: 1800, len: .25, peak: .06, type: 'triangle' }) },
  dieDrip(out, at, e, { tone }) { const len = Math.max(.3, (e.dur ?? 500) / 1000); for (let i = 0; i < 4; i++) tone(out, at + i * len / 4, { f0: 500 + i * 90, f1: 1300 + i * 120, len: .06, peak: .12 }) },
  dieZap(out, at, e, { hiss, tone }) { hiss(out, at, { len: .2, peak: .3, f0: 4000, f1: 800, q: .8 }); tone(out, at, { f0: 90, f1: 40, len: .3, peak: .3, type: 'sawtooth' }) },
  dieSuck(out, at, e, { tone, hiss }) { tone(out, at, { f0: 700, f1: 90, len: .22, peak: .2 }); hiss(out, at, { len: .2, peak: .12, f0: 2500, f1: 300, q: 1 }) },
  dieFade(out, at, e, { bell }) { bell(out, at, 660, .6, .1); bell(out, at + .12, 495, .7, .08) }
}

import { EXTRA } from '../core/extra.js'
// Громкий слой сцен: замах перед умением, хвост после него и град ударов, когда умение снимает фигуру с доски.
// Всё — функция времени шкалы, как и остальные сцены: пауза, покадровый шаг и пропуск работают так же.
// Правило яркости: всё, что меняет большую часть доски, появляется и уходит плавно (не быстрее 200 мс);
// резкие смены бывают только у мелких знаков удара — меньше полутора клеток.
import { dice, n1, px, path, polar, TAU, mid, circle, shape, text, tone, star, rays, crack, seams, TINT, NS, art, HIT, OUT, BODY } from './vfx-scenes.js'
import { setIcon } from './power-icons.js'

const INK = '#17111f'
const SETS = [...Object.keys(EXTRA), 'pause', 'repair', 'charge', 'shift', 'foresight', 'gates', 'gravity', 'parallel']
const CLASS = { pause: 'vs-gold', repair: 'vs-teal', charge: 'vs-rose', shift: 'vs-cobalt', foresight: 'vs-red', gates: 'vs-azure', gravity: 'vs-lime', parallel: 'vs-lilac' }
const FOLLOW = { boom: 'charge', boomQuiet: 'charge', forkAnswer: 'foresight', forkPick: 'foresight', gatePass: 'gates', gift: 'parallel', sideClose: 'parallel' }
const KIND = { mine: 'charge', freeze: 'foresight', wall: 'flame', gates: 'gates' }
// Метка «<набор>.<имя>» относится к своему набору.
const kindSet = kind => KIND[kind] ?? (SETS.includes(String(kind).split('.')[0]) ? String(kind).split('.')[0] : undefined)
export const setOf = p => (p.id === 'effectEnd' ? kindSet(p.kind) : SETS.find(k => p.id.startsWith(k)) ?? FOLLOW[p.id]) ?? 'pause'
export const tintOf = p => TINT[setOf(p)]

// Клетка, вокруг которой строится сцена. У чужой мины клетки нет: её сцена на доске ничего не рисует.
export function focusOf(S, p) {
  if (p.id === 'charge0' && !p.own) return null
  if (p.squares?.length) { const c = p.squares.map(s => S.c(s)); return [c.reduce((a, q) => a + q[0], 0) / c.length, c.reduce((a, q) => a + q[1], 0) / c.length] }
  const s = p.steps?.at(-1)?.to ?? p.to ?? p.sq ?? p.at ?? p.cells?.[0] ?? p.pair?.[0]?.sq ?? p.pair?.[0] ?? p.moves?.[0]?.to ?? p.donor?.sq ?? p.move?.exit ?? p.move?.to ?? p.moveB?.to
  return s === undefined || s === null ? [400, 400] : S.c(s)
}
const inside = ([x, y], m = 60) => [Math.min(800 - m, Math.max(m, x)), Math.min(800 - m, Math.max(m, y))]

// Плавное затемнение краёв доски к точке действия. Лежит под фигурами.
function veil(S, [x, y], dark, id) {
  const g = `vs-veil${id}`
  return S.put(S.ground, 0, 0, `<defs><radialGradient id="${g}" gradientUnits="userSpaceOnUse" cx="${n1(x)}" cy="${n1(y)}" r="620"><stop offset=".12" stop-color="${INK}" stop-opacity="0"/><stop offset="1" stop-color="${INK}" stop-opacity="${dark}"/></radialGradient></defs><rect width="800" height="800" fill="url(#${g})"/>`)
}
let ids = 0

// ---------- замах ----------
export function windup(S, p, t0, t1, { mode, card, star: big }) {
  const { T } = S, tint = tintOf(p), f = focusOf(S, p), d = dice(ids + 3), len = t1 - t0, loud = mode === 'loud', set = setOf(p)
  T.event(t0, 'sound', { kind: 'rise', dur: len, set })
  T.event(t1 - Math.min(160, len * .3), 'sound', { kind: 'whoosh', dur: 220 })
  T.event(t1, 'sound', { kind: 'chime', set, big: !!big })
  // У чужой мины замах только на карточке: щелчки взвода, одинаковые для любой клетки.
  if (!f) { for (let i = 1; i <= 3; i++) T.event(t0 + len * i / 3, 'sound', { kind: 'click', soft: true }); card?.charge?.(t0, t1); return {} }
  const out = {}
  out.veil = veil(S, f, loud ? .62 : .42, ++ids)
  T.show(out.veil, t0, null, Math.max(220, len * .5))
  // Линии скорости сходятся к клетке.
  const lines = S.put(S.trail, ...f, shape(rays(110, 760, loud ? 40 : 24, 7 + ids, 9), `fill="${INK}" opacity=".5"`) + shape(rays(130, 700, loud ? 18 : 10, 11 + ids, 4), `fill="${tint}" opacity=".8"`))
  T.show(lines, t0 + len * .2, t1 + 120, 160, 120)
  T.at(lines, 'scale', 0, '1.7 1.7').to(lines, 'scale', t0 + len * .2, t1, '1 1', 'ease-in').at(lines, 'rotate', 0, '-6deg').to(lines, 'rotate', t0, t1 + 120, '4deg')
  // Кольцо стягивается к фигуре и вращается.
  const ring = S.put(S.trail, ...f, circle(190, `fill="none" stroke="${INK}" stroke-width="13"`) + circle(190, `fill="none" stroke="${tint}" stroke-width="7"`) + shape(Array.from({ length: 24 }, (_, i) => { const a = TAU * i / 24; return `M${polar(176, a).map(n1).join(' ')}L${polar(i % 6 ? 166 : 150, a).map(n1).join(' ')}` }).join(''), `stroke="${tint}" stroke-width="5"`))
  T.show(ring, t0, t1 + 40, 120, 60)
  T.at(ring, 'scale', 0, '1.5 1.5').to(ring, 'scale', t0, t1, '.3 .3', 'cubic-bezier(.5,0,.9,.6)').to(ring, 'rotate', t0, t1, '120deg')
  // Частицы втягиваются в точку действия.
  for (let i = 0; i < (loud ? 18 : 9); i++) {
    const a = TAU * i / (loud ? 18 : 9) + d(-.2, .2), r = d(240, 360), s0 = t0 + d(0, len * .35), el = S.put(S.air, ...f, `<rect x="-5" y="-5" width="10" height="10" transform="rotate(45)" fill="${i % 3 ? tint : '#fff'}" stroke="${INK}" stroke-width="2"/>`)
    T.show(el, s0, t1, 80, 40)
    T.at(el, 'translate', 0, px(...polar(r, a))).to(el, 'translate', s0, t1, px(...polar(14, a)), 'ease-in').at(el, 'scale', 0, '1.4 1.4').to(el, 'scale', s0, t1, '.4 .4')
  }
  // Звёздное умение: чёрные полосы кадра сверху и снизу.
  if (big) {
    out.bars = [0, 1].map(i => {
      const el = S.put(S.air, 0, i ? 800 : 0, `<rect x="0" y="${i ? -30 : 0}" width="800" height="30" fill="${INK}"/><rect x="0" y="${i ? -34 : 28}" width="800" height="6" fill="${tint}"/>`)
      T.show(el, t0, null)
      T.at(el, 'translate', 0, px(0, i ? 40 : -40)).to(el, 'translate', t0, t0 + Math.min(300, len * .4), px(0, 0), OUT)
      return el
    })
  }
  // Фигура в точке действия приседает перед рывком.
  const man = [...S.men.values()].find(m => { const [x, y] = S.c(m.sq); return Math.abs(x - f[0]) < 1 && Math.abs(y - f[1]) < 1 }) ?? (p.from !== undefined ? [...S.men.values()].find(m => m.sq === p.from) : null)
  if (man) T.to(man.body, 'scale', t0 + len * .3, t1 - 30, '1.08 .9', 'ease-in').to(man.body, 'scale', t1 - 30, t1, '1 1', HIT)
  return out
}

// ---------- хвост ----------
export function afterglow(S, p, t0, t1, { mode, held = {} }) {
  const { T } = S, tint = tintOf(p), f = focusOf(S, p), len = Math.max(0, t1 - t0), d = dice(ids + 41), loud = mode === 'loud', set = setOf(p)
  if (len < 40) { for (const el of [held.veil, ...(held.bars ?? [])]) if (el) T.at(el, 'opacity', t1, 0); return }
  T.event(t0, 'sound', { kind: 'tail', dur: Math.min(len, 1400), set })
  const fade = Math.min(450, len * .6)
  if (held.veil) T.to(held.veil, 'opacity', t0, t0 + fade, 0)
  for (const [i, el] of (held.bars ?? []).entries()) T.to(el, 'translate', t1 - fade, t1, px(0, i ? 40 : -40), 'ease-in').at(el, 'opacity', t1, 0)
  if (!f) return
  const at = inside(f, 40)
  // Ударные волны расходятся и гаснут.
  for (let i = 0; i < (loud ? 3 : 2); i++) {
    const s0 = t0 + i * Math.min(140, len * .12), s1 = Math.min(t1, s0 + Math.min(900, len * .7))
    const el = S.put(S.trail, ...at, circle(80, `fill="none" stroke="${INK}" stroke-width="${12 - i * 3}"`) + circle(80, `fill="none" stroke="${i % 2 ? '#fff' : tint}" stroke-width="${7 - i * 2}"`))
    T.show(el, s0, s1, 0, (s1 - s0) * .7)
    T.at(el, 'scale', 0, '.3 .3').to(el, 'scale', s0, s1, `${2.6 + i * .5} ${2.6 + i * .5}`, OUT)
  }
  // Искры разлетаются медленно.
  S.dust(...at, loud ? 20 : 10, t0, Math.min(t1, t0 + Math.min(1100, len * .8)), { color: tint, r: 150, r0: 20, size: 7, fall: 30, seed: 5 + ids, gems: true })
  // Пылинки поднимаются и покачиваются до самого конца: хвост не стоит на месте.
  for (let i = 0; i < (loud ? 14 : 7); i++) {
    const x = at[0] + d(-150, 150), y = at[1] + d(-60, 90), s0 = t0 + d(0, len * .25), el = S.put(S.air, x, y, `<rect x="-4" y="-4" width="8" height="8" transform="rotate(45)" fill="${i % 2 ? tint : '#fff'}" stroke="${INK}" stroke-width="1.5"/>`)
    T.show(el, s0, t1, 120, Math.min(260, len * .3), .9)
    T.run(el, s0, t1, k => ({ translate: px(Math.sin(k * 5 + i) * 14, -k * d(60, 140)), rotate: `${n1(k * d(-200, 200))}deg` }), 6)
  }
  // Ореол дышит дважды, полутоновое кольцо медленно вращается.
  const glow = S.put(S.trail, ...at, circle(64, `fill="${tint}" opacity=".32"`) + circle(46, `fill="#fff" opacity=".22"`))
  T.show(glow, t0, t1, 120, Math.min(300, len * .4))
  T.run(glow, t0, t1, k => ({ scale: `${n1((1 + .14 * Math.sin(k * TAU * 2)) * 100) / 100} ${n1((1 + .14 * Math.sin(k * TAU * 2)) * 100) / 100}` }), 8)
  const dots = S.put(S.trail, ...at, shape(tone(150, 15, 96), `fill="${tint}" opacity=".5"`))
  T.show(dots, t0, t1, 200, Math.min(300, len * .4))
  T.to(dots, 'rotate', t0, t1, `${loud ? 70 : 40}deg`).at(dots, 'scale', 0, '.7 .7').to(dots, 'scale', t0, t0 + Math.min(500, len * .4), '1 1', OUT)
  // Печать набора отпечатывается рядом с клеткой.
  if (len > 500) {
    const [sx, sy] = inside([at[0] + (at[0] > 560 ? -86 : 86), at[1] + (at[1] < 200 ? 80 : -80)], 50)
    const seal = S.put(S.air, sx, sy, circle(34, `fill="${INK}" stroke="${tint}" stroke-width="5"`) + `<g transform="translate(-21 -21)" style="color:${tint}"><svg width="42" height="42" viewBox="0 0 24 24" overflow="visible" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${setIcon(set).replace(/^<svg[^>]*>|<\/svg>$/g, '')}</svg></g>`)
    const s0 = t0 + Math.min(200, len * .15)
    T.show(seal, s0, t1, 0, Math.min(260, len * .3))
    T.at(seal, 'scale', 0, '2.2 2.2').to(seal, 'scale', s0, s0 + 110, '1 1', HIT).at(seal, 'rotate', 0, '-14deg').to(seal, 'rotate', s0, t1, '6deg')
    T.event(s0 + 110, 'sound', { kind: 'stamp' })
  }
}

// ---------- град ударов ----------
// Начинается в A по шкале и занимает len мс. by — откуда бьёт атакующий; без него (wave) удары идут от взрыва.
// Жертва без волны исчезает в конце, взрыв доигрывает сама сцена.
export function barrage(S, victims, A, len, { by = null, wave = false, mode = 'loud', set = 'pause' } = {}) {
  const { T } = S
  if (!victims.length || len <= 0) return
  T.abs(() => {
    const loud = mode === 'loud', tint = TINT[set], d = dice(97 + ids++), short = len < 800
    const wind = Math.round(len * (short ? .1 : .14)), stop = short ? 70 : loud ? 150 : 100, out = short ? 120 : loud ? 300 : 200
    const F = A + len - stop - out, N = Math.max(5, Math.round(len * (loud ? .017 : .014)))
    const spots = victims.map(m => S.c(m.sq)), mid0 = spots.reduce((a, q) => [a[0] + q[0] / spots.length, a[1] + q[1] / spots.length], [0, 0])
    const hits = Array.from({ length: N }, (_, i) => Math.round(A + wind + (F - A - wind) * ((i + 1) / N) ** .62))
    hits[N - 1] = F
    const amp = loud ? .15 : .05
    // Доска темнеет, линии скорости сходятся к жертве.
    const dark = veil(S, mid0, loud ? .7 : .5, ++ids)
    T.show(dark, A, A + len, Math.max(200, wind), Math.min(out, 260))
    const lines = S.put(S.trail, ...mid0, shape(rays(90, 780, loud ? 44 : 26, 31 + ids, 10), `fill="${INK}" opacity=".6"`) + shape(rays(100, 720, 16, 37 + ids, 4), `fill="${tint}"`))
    T.show(lines, A + wind * .3, F, 120, 0)
    T.at(lines, 'scale', 0, '1.8 1.8').to(lines, 'scale', A, A + wind, '1 1', 'ease-in').to(lines, 'rotate', A, F, '18deg')
    T.event(A, 'sound', { kind: 'rise', dur: wind + 80, set, low: true })
    // Удары: копии атакующего налетают веером, у взрыва — ударные волны.
    const base = by ? Math.atan2(mid0[1] - S.c(by.sq)[1], mid0[0] - S.c(by.sq)[0]) : d(0, TAU)
    const pool = Array.from({ length: 6 }, (_, j) => {
      const el = wave
        ? S.put(S.air, 0, 0, circle(60, `fill="none" stroke="${INK}" stroke-width="14"`) + circle(60, `fill="none" stroke="${j % 2 ? '#fff' : tint}" stroke-width="7"`) + shape(tone(58, 12, 40), `fill="${INK}" opacity=".35"`))
        : S.put(S.air, 0, 0, shape(path([[-26, -26], [-150, -8], [-170, 0], [-150, 8], [-26, 26]]), `fill="${tint}" opacity=".55"`) + shape(path([[-30, -6], [-120, -1], [-120, 1], [-30, 6]]), `fill="${INK}"`) + `<g transform="scale(.86)">${mid(art(by?.ch ?? 'p', CLASS[set] ?? 'vs-gold'))}</g>`)
      T.at(el, 'opacity', 0, 0)
      return el
    })
    const marks = Array.from({ length: 6 }, (_, j) => {
      const r = 30 + (j % 3) * 6
      const el = S.put(S.air, 0, 0, j % 3 === 1 ? shape(tone(r * 1.2, 9, 0), `fill="${INK}"`) + shape(star(r * .8, 9, 60 + j, .45), 'fill="#fff"') : shape(star(r, 11, 50 + j, .5), `fill="${INK}"`) + shape(star(r * .7, 11, 50 + j, .5), `fill="${j % 3 ? tint : '#fff'}"`))
      T.at(el, 'opacity', 0, 0)
      return el
    })
    // Трещины на жертвах нарастают в три приёма; они внутри фигуры и вздрагивают вместе с ней.
    for (const m of victims) {
      ;[.3, .6, .85].forEach((k, j) => {
        const g = document.createElementNS(NS, 'g')
        g.innerHTML = j < 2 ? `<g transform="translate(2.4 2.4) scale(.952)" style="clip-path:path('${BODY[m.ch.toLowerCase()]}') view-box"><path d="${crack(34 + j * 14, 4 + j * 3, 70 + j + m.id)}" transform="translate(50 60)" fill="none" stroke="${INK}" stroke-width="${7 - j}" stroke-linejoin="round"/><path d="${crack(34 + j * 14, 4 + j * 3, 70 + j + m.id)}" transform="translate(50 60)" fill="none" stroke="#fff" stroke-width="${3.5 - j}" stroke-linejoin="round"/></g>` : seams(m.ch, '#fff', INK)
        m.art.append(g)
        T.at(g, 'opacity', 0, 0).at(g, 'opacity', hits[Math.floor(N * k)], 1)
      })
    }
    // Счётчик ударов растёт рядом с жертвой.
    const [cx, cy] = [Math.min(740, Math.max(60, mid0[0] + (mid0[0] > 600 ? -70 : 70))), Math.min(760, Math.max(48, mid0[1] - 62))]
    hits.forEach((h, i) => {
      const size = 22 + Math.round(20 * i / N), el = S.put(S.air, cx, cy, text(i + 1, size, `fill="#fff" stroke="${INK}" stroke-width="${size / 5}" paint-order="stroke" font-weight="700"`))
      T.show(el, h, i === N - 1 ? A + len - out : hits[i + 1], 0, 0)
      if (i === N - 1) T.at(el, 'scale', 0, '1.5 1.5').to(el, 'scale', h, h + 80, '1 1', HIT)
    })
    let last = -Infinity
    hits.forEach((h, i) => {
      const gap = Math.max(26, h - last), q = i / (N - 1), m = victims[i % victims.length], [vx, vy] = S.c(m.sq), fin = i === N - 1
      last = h
      const a = wave ? d(0, TAU) : base + d(-1.3, 1.3), u = Math.cos(a), v = Math.sin(a)
      if (wave) {
        const el = pool[i % 6], fly = Math.min(90, gap * 1.8)
        T.at(el, 'translate', h - fly, px(vx + d(-16, 16), vy + d(-16, 16))).at(el, 'opacity', h - fly, 1).at(el, 'scale', h - fly, '.25 .25').to(el, 'scale', h - fly, h + 30, fin ? '2.2 2.2' : '1.3 1.3', OUT).to(el, 'opacity', h, h + 40, 0)
      } else {
        const el = pool[i % 6], fly = Math.min(85, gap * 1.6), far = 200 + d(0, 60), hit = 30
        T.at(el, 'rotate', h - fly, `${n1(a * 360 / TAU)}deg`).at(el, 'translate', h - fly, px(vx - u * far, vy - v * far)).at(el, 'opacity', h - fly, .92)
        T.to(el, 'translate', h - fly, h, px(vx - u * hit, vy - v * hit), 'ease-in').to(el, 'translate', h, h + 40, px(vx - u * (hit + 30), vy - v * (hit + 30)), OUT).to(el, 'opacity', h, h + 40, 0)
      }
      // Знак удара — мелкий и короткий.
      const mk = marks[i % 6], [jx, jy] = [vx - u * 18 + d(-14, 14), vy - v * 18 + d(-14, 14) - 10]
      T.at(mk, 'translate', h, px(jx, jy)).at(mk, 'opacity', h, 1).at(mk, 'scale', h, '.5 .5').to(mk, 'scale', h, h + 40, fin ? '1.9 1.9' : '1.1 1.1', OUT).at(mk, 'opacity', h + (fin ? stop : 55), 0)
      // Жертва вздрагивает от удара и возвращается.
      const push = (fin ? 12 : 4 + 4 * q)
      T.at(m.body, 'translate', h, px(u * push, v * push * .6)).to(m.body, 'translate', h, h + Math.min(40, gap * .8), px(0, 0), OUT)
      T.event(h, 'sound', { kind: wave ? 'blast' : 'punch', i, n: N, fin })
      T.event(h, 'quake', { stage: S, on: 'board', amp: amp * (fin ? 1 : .18 + .7 * q ** 1.4), dur: fin ? stop + out : Math.min(120, gap * 2) })
    })
    // Финал: стоп-кадр в чёрно-белом с полутоном, затем жертва разлетается и улетает за край.
    T.event(F, 'flash')
    T.at(S.root, 'filter', F, 'grayscale(1) contrast(1.45)').at(S.root, 'filter', F + stop, 'none')
    const ht = S.put(S.air, 0, 0, `<rect width="800" height="800" fill="url(#vs-dots)" opacity=".28"/>`)
    T.show(ht, F, F + stop)
    for (const el of pool) T.at(el, 'opacity', F + 10, 0)
    T.at(lines, 'opacity', F, 0)
    T.event(F, 'sound', { kind: 'slam' })
    if (!wave) for (const m of victims) {
      S.mute(m.sq, F + stop)
      T.at(m.root, 'opacity', F + stop, 0)
      const bits = S.shards(m.ch, m.sq, 'vs-ink'), [vx, vy] = S.c(m.sq)
      bits.forEach(({ el, dx, dy }, j) => {
        const k = Math.atan2(dy, dx) * .35 + base, far = 900 + d(0, 300), off = [Math.cos(k) * far, Math.sin(k) * far]
        T.at(el, 'opacity', 0, 0).at(el, 'opacity', F + stop, 1).to(el, 'translate', F + stop, A + len - 10, px(...off), 'cubic-bezier(.2,.6,.4,1)').to(el, 'rotate', F + stop, A + len - 10, `${n1(d(-720, 720))}deg`).at(el, 'opacity', A + len - 10, 0)
      })
      S.dust(vx, vy, 16, F + stop, A + len, { color: tint, r: 180, size: 8, gems: true, seed: 19 + j0() })
      T.event(F + stop, 'sound', { kind: 'shatter' })
    }
  })
}
let j = 0
const j0 = () => ++j

import { EXTRA } from '../core/extra.js'
// Иконки наборов, умений и эффектов. Простая геометрия на поле 24×24, цвет берётся из currentColor.
const svg = body => `<svg class="pi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
const line = d => `<path d="${d}"/>`
const dashed = d => `<path stroke-dasharray="1.6 2.6" d="${d}"/>`
const disc = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor"/>`
const ring = (x, y, r, extra = '') => `<circle cx="${x}" cy="${y}" r="${r}"${extra}/>`
// Пешка шириной 7 и высотой 12: x — середина, y — верх.
const pawnPath = (x, y) => `M${x - 1.3} ${y + 4.6}L${x - 3.5} ${y + 12}H${x + 3.5}L${x + 1.3} ${y + 4.6}`
const pawn = (x, y) => ring(x, y + 2.4, 2.4) + line(pawnPath(x, y))
const ghost = (x, y) => ring(x, y + 2.4, 2.4, ' stroke-dasharray="1.6 2.4"') + dashed(pawnPath(x, y))
const right = (x, y, s = 3.5) => `M${x - s} ${y - s}L${x} ${y}L${x - s} ${y + s}`
const left = (x, y, s = 3.5) => `M${x + s} ${y - s}L${x} ${y}L${x + s} ${y + s}`

const SET = {
  pause: ring(12, 12, 9) + line('M9.5 8.5v7M14.5 8.5v7'),
  repair: line('M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.3-3.3a5.6 5.6 0 0 1-7.5 7.5L7 20a2.12 2.12 0 0 1-3-3l6.5-6.5a5.6 5.6 0 0 1 7.5-7.5z'),
  charge: line('M13.5 2.5L5 13.5h6l-1.5 8L19 10h-6.5z'),
  shift: line('M3 5h12v7H3zM9 12h12v7H9z'),
  foresight: line('M2.5 12C6.5 5.5 17.5 5.5 21.5 12C17.5 18.5 6.5 18.5 2.5 12z') + ring(12, 12, 3),
  gates: line('M2.5 20v-9.5a4 4 0 0 1 8 0V20zM13.5 20v-9.5a4 4 0 0 1 8 0V20z'),
  gravity: line('M3.5 20.5h17M12 3v13M8 12.5l4 4l4-4M5 5v5M19 5v5'),
  parallel: line('M3.5 8.5h12v12h-12zM8.5 8.5v-5h12v12h-5M3.5 14.5h12M9.5 8.5v12')
}
const mine = ring(12, 13, 5) + line('M12 8V4M8.5 9.5L6 7M15.5 9.5L18 7M7 13H3.5M17 13h3.5M8.5 16.5L6 19M15.5 16.5L18 19') + disc(12, 13, 1)
const target = ring(12, 12, 6.5) + line('M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5') + disc(12, 12, 1)
const weight = line('M7.5 10h9l3.5 10.5H4z') + ring(12, 6.6, 3.4)
const anchor = ring(12, 5.2, 2.4) + line('M12 7.6V21M8 11h8M4 13.5c.3 4.5 3.5 7.5 8 7.5s7.7-3 8-7.5M4 13.5l-1.5 2M4 13.5l2 1.5M20 13.5l1.5 2M20 13.5l-2 1.5')
const field = line('M3.5 3.5h17v17h-17zM12 3.5v17M3.5 12h17M6 9.5L9.5 6M14.5 9.5L18 6M6 18l3.5-3.5M14.5 18l3.5-3.5')
const portals = '<ellipse cx="5.5" cy="12" rx="3" ry="8"/><ellipse cx="18.5" cy="12" rx="3" ry="8"/>' + line('M10.5 12h3')
const double = pawn(7.5, 6) + ghost(16.7, 6)

const POWER = {
  precision: [
    pawn(7, 6) + line('M13 12h9m-4-4 4 4-4 4'),
    line('M2 19 14 7m-4-2 5 1 1 5M19 2v6m-3-3h6M3 13l4-4'),
    line('M2 17 8 5m0 14L14 7m0 14 6-12M17 3l5 2-1 5')],
  blade: [
    line('M3 21 17 7l4-4-2 7L8 19M4 13l7 7'),
    line('M12 2 21 6v5q0 7-9 11Q3 18 3 11V6zM7 15l10-6M13 8l4 1-1 4'),
    line('M4 4l6 2-2 6 3 1-3 7-5-5zM20 4l-6 2 2 6-3 1 3 7 5-5z')],
  flame: [
    line('M13 2q2 6-2 9l-3-4Q0 21 12 22q12-1 5-14l-2 4z'),
    line('M9 2h6v7h7v6h-7v7H9v-7H2V9h7zM12 10v4'),
    line('M2 20h20M4 16q-3-4 3-10l1 9 5-12 1 12 5-8 1 9z')],
  web: [
    ring(5, 6, 3) + ring(19, 18, 3) + line('M8 6q12 0 4 6t4 6'),
    line('M3 5l18 3M5 6v10l4 4M19 8v8l-4 4M12 7v5') + ring(12, 15, 3),
    line('M12 5 18 12 12 19 6 12zM3 3l3 3m12 0 3-3M3 21l3-3m12 0 3 3')],
  void: [
    pawn(12, 8) + line('M2 16V9Q12-4 22 9v7'),
    line('M12 2v12m-5-5 5 5 5-5M6 14q-10 5 6 7 16-2 6-7'),
    ring(12, 12, 4) + line('M2 2l6 6H3m19-6-6 6V3M2 22l6-6v5m14 1-6-6h5')],
  script: [
    line('M3 9h4l6-5v16l-6-5H3zM16 9l6 6m0-6-6 6'),
    line('M5 4h14M5 9h10M5 16h10M5 21h14M2 18 22 6'),
    line('M5 22V3h14l-3 5 3 5H5M10 17h11m-3-3 3 3-3 3')],
  bloom: [
    line('M12 21v-8Q3 13 3 5q9 0 9 8 0-10 9-10-1 9-9 10M6 21h12'),
    line('M10 22V9L4 3M10 14 20 4M6 15h8v4H6zM14 10q8 4 7-5'),
    ring(12, 12, 3) + line('M8 8C4 0 20 0 16 8 24 4 24 20 16 16 20 24 4 24 8 16 0 20 0 4 8 8Z')],
  haze: [
    ring(12, 12, 6) + disc(10, 11, 1) + line('M12 2v4m0 12v4M2 12h4m12 0h4M5 5l3 3m8 8 3 3'),
    line('M6 18a4 4 0 0 1-1-8 7 7 0 0 1 14 1 4 4 0 0 1-1 7z'),
    line('M3 14l5-5 1 4 4 1-5 6a4 4 0 0 1-5-6ZM13 7l4 1 1 4 3-4a4 4 0 0 0-6-4zM5 4l3 1m10 12 2 3')],
  zero: [
    line('M4 18 2 16 14 4l8 8-8 8H6zM8 10l8 8M13 20h9'),
    line('M3 4v6h6M3 10a9 9 0 1 1 2 8') + ring(13, 12, 3),
    ring(12, 12, 9) + line('M6 18 18 6')],
  thread: [
    line('M5 3v11a6 6 0 0 0 12 0v-4l-4 4M2 7h6M17 2v4'),
    line('M5 3h14M5 21h14M7 3v18m10 0V3M7 9l10-3M7 14l10-3M7 19l10-3'),
    dashed('M12 2v20') + line('M5 4l14 5M5 10l14 5M5 16l14 5')],
  disc: [
    ring(12, 8, 6) + ring(12, 8, 2) + line('M3 15v6h18v-6'),
    ring(9, 14, 7) + ring(9, 14, 2) + line('M8 7a7 7 0 1 1 8 9'),
    ring(5, 7, 3) + ring(19, 17, 3) + line('M10 7h11l-4-4M14 17H3l4 4')],
  repel: [
    line('M3 4v16M7 12h14m-7-7 7 7-7 7'),
    line('M2 17Q7 2 16 5q6 2 4 8-3-6-7-2t8 8H3'),
    line('M2 5l5 7-5 7m20-14-5 7 5 7M7 12h10M12 3v18')],
  speed: [
    line('M2 6h7l6 6-6 6H2m13-12 6 6-6 6M2 12h6'),
    line('M3 6h16v12H3zM22 10v4M7 10v4m4-4v4m4-4v4'),
    line('M2 9h7l4-6h8l-7 9h6L7 22l3-8H2')],
  spin: [
    pawn(12, 4) + line('M2 20h20M5 17l-3 3 3 2m14-5 3 3-3 2'),
    line('M4 3h16l-8 19zM6 9l12-2M9 14l7-2'),
    line('M12 12C3-3-3 25 8 17l8-10c11-8 5 20-4 5Z')],
  shelter: [
    line('M3 21V4h5v4h8V4h5v17zM9 21v-7h6v7'),
    line('M12 2 20 5v8q-1 5-8 9-7-4-8-9V5zM8 12l3 3 5-6'),
    line('M3 19h4q5 0 5-6V6m-4 4 4-4 4 4M12 15q1 4 9 4m-3-3 3 3-3 3')],
  pack: [
    line('M3 20Q3 8 10 3L6 18M10 20Q10 8 17 3l-4 15M17 20l5-12'),
    ring(12, 14, 6) + disc(5, 7, 1.5) + disc(12, 4, 1.5) + disc(19, 7, 1.5),
    pawn(12, 9) + pawn(5, 3) + pawn(19, 3)],
  bubble: [
    ring(15, 9, 6) + line('M2 21 22 14M3 15l4-2M4 9l2-1'),
    ring(12, 11, 9) + line('M12 22V7m-4 4 4-4 4 4'),
    ring(12, 12, 7) + line('M2 22 22 2h-7m7 0v7')],
  calamity: [
    line('M12 2 22 21H2zM12 9v5') + disc(12, 17.5, .6),
    line('M2 11Q12 1 22 11 12 21 2 11ZM5 19l4 2m10-2-4 2') + disc(12, 11, 2.5),
    line('M3 4h18M12 4v8M6 4l-4 9h8zM18 4l-4 9h8zM14 10l-6 7h5l-2 5 6-8h-5')],
  magnet: [
    line('M3 6h10a6 6 0 0 1 0 12H3v-4h10a2 2 0 0 0 0-4H3zM7 6v4m0 4v4'),
    disc(12, 12, 2) + '<ellipse cx="12" cy="12" rx="11" ry="5" transform="rotate(-40 12 12)"/>' + disc(5, 8, 1.5),
    line('M3 3l6 6V4M9 9H4m17-6-6 6V4M15 9h5M3 21l6-6H4m5 0v5m12 1-6-6h5m-5 0v5')],
  pause: [
    ring(5.7, 12, 3, ' stroke-dasharray="1.8 2.4"') + line('M10.5 12h2.5') + disc(18, 12, 3),
    line('M4 5.5l7.5 6.5L4 18.5zM12.5 5.5L20 12l-7.5 6.5z'),
    line('M2.5 20.5H8v-5h5.500v-5H19V3.5M15.5 7L19 3.5L22.5 7')],
  repair: [
    pawn(7.5, 6) + line('M17.5 5v13M14 14.5l3.5 3.5l3.5-3.5'),
    pawn(7.5, 6) + line('M17.5 8v8M13.5 12h8'),
    pawn(5, 7) + line('M10.3 9l2 2l-2 2M14.5 5.5v4l1.5 1.5l-1.5 8h7l-1.5-8l1.5-1.500v-4M18 5.5V8')],
  charge: [
    mine,
    ring(12,12,9) + line('M6 12a6 6 0 0 1 6-6M13 18a6 6 0 0 0 5-5') + disc(9,9,1),
    line('M4 4.5v5h5M4.4 9.5a8.3 8.3 0 1 1-.7 4M12 8v4.5l3 2')],
  shift: [
    line('M9 13.5h6v7H9zM3.5 17C4 2.5 20 2.5 20.5 16.500M17.5 13.500l3 3l2.5-3.5'),
    line('M5 4v8.5a7 7 0 0 0 14 0V4h-4.5v8.5a2.5 2.5 0 0 1-5 0V4zM5 8.5h4.5M14.5 8.5H19'),
    line('M7.5 13.5h5v7h-5zM2.5 16C3 3 16.5 2.5 18 11.5M15 9l3 3l2.7-3.3M16 15.5l5 5M21 15.5l-5 5')],
  foresight: [
    target,
    ring(6, 6, 3) + ring(6, 18, 3) + line('M20.5 4L8.2 16M14.5 14.3L20.5 20M8.2 8L12 11.8'),
    line('M11 2a10 10 0 0 0-9 10M13 22a10 10 0 0 0 9-10M12 6v6l4 2M2 19L22 5M3 22L23 8')],
  gates: [
    line('M4 20.5V11a8 8 0 0 1 16 0v9.5zM12 20.500v-9M8.5 14.5l3.5-3.5l3.5 3.5'),
    portals,
    line('M4 8h15.5' + right(20, 8) + 'M20 16H4.5' + left(4, 16))],
  gravity: [weight, anchor, field],
  parallel: [
    disc(17.5, 12, 3) + line('M12 6.5a8 8 0 0 0 0 11M7 4a12.5 12.5 0 0 0 0 16'),
    double,
    line('M2.5 18.5h19M6 18.5V11a4 4 0 0 1 4-4h9' + right(19.5, 7)) + disc(6, 18.5, 1.3)]
}
const EFFECT = {
  mine, weight, anchor, field, double,
  forecast: target,
  gates: portals,
  freeze: line('M12 2.5v19M3.8 7.2l16.4 9.6M20.2 7.2L3.8 16.8M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5'),
  gift: line('M4.5 11.5h15v9h-15zM3 7.5h18v4H3zM12 7.5v13M12 7.5C7 7.5 6.5 3 9 3s3 4.5 3 4.5s.5-4.5 3-4.5s2 4.5-3 4.5')
}
for (const [key, set] of Object.entries(EXTRA)) SET[key] = line(set.glyph)
EFFECT['charge.bubble'] = POWER.charge[1]
EFFECT['charge.dust'] = POWER.charge[2]
EFFECT['foresight.mark'] = POWER.foresight[0]
EFFECT['calamity.warn'] = POWER.calamity[0]
EFFECT['calamity.chase'] = POWER.calamity[1]
for (const [set,kinds] of Object.entries({
  blade:['armor'],pack:['beast'],disc:['straight','mimic'],bubble:['vertical','glide'],
  script:['silence','order','border'],calamity:['warning','pursuit'],shelter:['insurance','claim'],
  bloom:['reverse'],void:['shelter'],web:['web'],haze:['spore','cloud','quarantine'],flame:['fire','wall']
})) for (const kind of kinds) EFFECT[kind]=SET[set]
const unknown = ring(12, 12, 8) + line('M9.5 9.5a2.5 2.5 0 1 1 2.5 3v1.5M12 17v.01')

// Конверт: набор соперника ещё не раскрыт.
export const hiddenIcon = () => svg(line('M3 5.5h18v13H3zM3.5 6L12 13l8.5-7'))
export const setIcon = key => svg(SET[key] ?? unknown)
export const powerIcon = (key, i) => svg(POWER[key]?.[i] ?? unknown)
// Метка набора «<набор>.<имя>» без своего рисунка — значок набора.
export const effectIcon = kind => svg(EFFECT[kind] ?? SET[String(kind).split('.')[0]] ?? unknown)

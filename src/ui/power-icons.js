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
    line('M12 2.5l2 5.2l5-2.2l-2.3 4.8l5 1.7l-5 1.7l2.3 4.8l-5-2.2l-2 5.2l-2-5.2l-5 2.2l2.3-4.8l-5-1.7l5-1.7L5 5.5l5 2.2z'),
    line('M4 4.5v5h5M4.4 9.5a8.3 8.3 0 1 1-.7 4M12 8v4.5l3 2')],
  shift: [
    line('M9 13.5h6v7H9zM3.5 17C4 2.5 20 2.5 20.5 16.500M17.5 13.500l3 3l2.5-3.5'),
    line('M5 4v8.5a7 7 0 0 0 14 0V4h-4.5v8.5a2.5 2.5 0 0 1-5 0V4zM5 8.5h4.5M14.5 8.5H19'),
    line('M7.5 13.5h5v7h-5zM2.5 16C3 3 16.5 2.5 18 11.5M15 9l3 3l2.7-3.3M16 15.5l5 5M21 15.5l-5 5')],
  foresight: [
    target,
    ring(6, 6, 3) + ring(6, 18, 3) + line('M20.5 4L8.2 16M14.5 14.3L20.5 20M8.2 8L12 11.8'),
    line('M12 21.5V16M12 16C12 10.5 5.5 11 5.5 4M12 16c0-5.5 6.5-5 6.5-12M2.5 6.5l3-3l3 3M15.5 6.5l3-3l3 3')],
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
for (const [key,set] of Object.entries(EXTRA)) {
  SET[key]=line(set.glyph)
  POWER[key]=set.powers.map((p,i)=>'<g transform="translate(3 0) scale(.75)">'+SET[key]+'</g>'+
    Array.from({length:i+1},(_,j)=>disc(12+5*j-2.5*i,21,1.3)).join(''))
}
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

// Сцены: общие сцены вне наборов: блик раскрытого набора и угасание метки любого набора (мина, прогноз, груз, ворота…).
// Каждая сцена: (S — сцена доски A, p — пункт плана, t — начало в мс, B — вторая доска или null, card — карточка соперника) → конец.
// Время — в мс сцены: каркас растягивает его в k раз и вставляет град ударов (S.smash), см. «API для авторов сцен» в docs/vfx-contract.md.
import { COAL, GRAPH, LIME, OUT, HIT, RED, ROSE, TINT, KIND, art, circle, clamps, fold, mid, px, shape, star, tone, rays, n1 } from '../vfx-scenes.js'
import { setOf } from '../vfx-loud.js'
import { setIcon } from '../power-icons.js'

const INK = '#17111f'
// Метка отпускает клетку: знак удара тушью, полутоновое кольцо, короткие линии скорости наружу и искры.
// Всё крупное гаснет плавно (не быстрее 200 мс), резко — только знак меньше полутора клеток. Заканчивается к t + 280.
function release(S, [x, y], color, t, seed, kind) {
  const { T } = S
  const burst = S.put(S.air, x, y - 6, shape(star(44, 10, seed, .5), `fill="${INK}"`) + shape(star(30, 10, seed, .5), `fill="${color}"`) + shape(star(14, 8, seed + 1, .4), 'fill="#fff"'))
  T.show(burst, t, t + 150, 0, 60)
  T.at(burst, 'scale', 0, '.3 .3').to(burst, 'scale', t, t + 60, '1.15 1.15', HIT).to(burst, 'rotate', t, t + 150, '20deg')
  const ring = S.put(S.trail, x, y, shape(tone(70, 12, 40), `fill="${color}"`) + circle(70, `fill="none" stroke="${INK}" stroke-width="6"`))
  T.show(ring, t + 20, t + 280, 0, 220, .8)
  T.at(ring, 'scale', 0, '.4 .4').to(ring, 'scale', t + 20, t + 280, '1.9 1.9', OUT)
  const lines = S.put(S.trail, x, y, shape(rays(46, 130, 14, seed + 3, 5), `fill="${INK}"`) + shape(rays(50, 120, 8, seed + 5, 3), `fill="${color}"`))
  T.show(lines, t + 10, t + 260, 0, 200)
  T.at(lines, 'scale', 0, '.6 .6').to(lines, 'scale', t + 10, t + 260, '1.5 1.5', OUT)
  S.dust(x, y, 12, t + 20, t + 280, { color, r: 130, r0: 20, size: 7, fall: 20, seed: seed + 7, gems: true })
  T.event(t, 'sound', { kind: 'click' }).event(t + 30, 'sound', { kind: 'tail', dur: 400, set: setOf({ id: 'effectEnd', kind }) })
}

// Длительности, мс: полная длина сцены с хвостом, без замаха и града. loud — по нему считается sceneTime,
// режим «пауза» останавливает часы у обеих программ. После выпуска изменение требует поднять PROTOCOL.
export const dur = {
  loud: { reveal: 800, effectEnd: 800 },
  full: { reveal: 600, effectEnd: 500 }
}

export const scenes = {
  // ---------- набор раскрыт ----------
  reveal(S, p, t, B, card) {
    if (!card) return t
    // Два прохода блика, три кольца наружу и знак набора, который выпрыгивает справа от карточки (сверху его срезал бы край окна) и отпечатывается.
    const color = TINT[p.set], { T, w, h: hh } = card
    card.glint(t, t + 200, color)
    card.glint(t + 230, t + 470, color)
    for (let i = 0; i < 3; i++) {
      const el = card.put(card.ring(2, color)), s = t + 40 + i * 70, g = 12 + i * 6
      T.show(el, s, s + 260, 0, 200)
      T.to(el, 'scale', s, s + 260, `${n1((1 + 2 * g / w) * 100) / 100} ${n1((1 + 2 * g / hh) * 100) / 100}`, OUT)
    }
    const r = Math.max(14, hh * .62), mark = card.put(`<g transform="translate(${n1(w / 2 + r + 6)} 0)">${circle(r, `fill="${INK}" stroke="${color}" stroke-width="3"`)}<g transform="translate(${n1(-r * .62)} ${n1(-r * .62)})" style="color:${color}"><svg width="${n1(r * 1.24)}" height="${n1(r * 1.24)}" viewBox="0 0 24 24" overflow="visible" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${setIcon(p.set).replace(/^<svg[^>]*>|<\/svg>$/g, '')}</svg></g></g>`)
    T.show(mark, t + 60, t + 480, 0, 160)
    T.at(mark, 'scale', 0, '2 2').to(mark, 'scale', t + 60, t + 140, '1 1', HIT).at(mark, 'rotate', 0, '-12deg').to(mark, 'rotate', t + 60, t + 480, '4deg')
    T.event(t, 'sound', { kind: 'swish', dur: 160 }).event(t + 140, 'sound', { kind: 'stamp' }).event(t + 150, 'sound', { kind: 'chime', set: p.set })
    return t + 480
  },

  // ---------- метка исчезает ----------
  effectEnd(S, p, t) {
    if (p.move) t = S.move(p.move, t, 150)
    const { T } = S, color = KIND[p.kind] ?? ROSE
    // Общий «щелчок» снятия — поверх особого рисунка каждого вида метки.
    for (const at of p.squares ? (p.kind === 'field' ? [p.squares.map(s => S.c(s)).reduce((a, q) => [a[0] + q[0] / 4, a[1] + q[1] / 4], [0, 0])] : p.squares.map(s => S.c(s))) : [S.c(p.sq)]) release(S, at, color, t, 60 + Math.round(at[0] + at[1]) % 17, p.kind)
    if (p.squares && !['field','gates'].includes(p.kind)) return t+280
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
  },
}

export const words = {}

export default { scenes, dur, words }

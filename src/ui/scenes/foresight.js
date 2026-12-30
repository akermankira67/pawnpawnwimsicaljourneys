// Сцены: набор «Предвидение» и следствия: сбывшийся прогноз, ответ и выбор в развилке.
// Каждая сцена: (S — сцена доски A, p — пункт плана, t — начало в мс, B — вторая доска или null, card — карточка соперника) → конец.
// Время — в мс сцены: каркас растягивает его в k раз и вставляет град ударов (S.smash), см. «API для авторов сцен» в docs/vfx-contract.md.
// Язык набора: под доской — звёздная глубина будущего. Глаз-ромб, красные черновики ходов, прицел из уголков,
// вырезанная полоса кадра и склейка. Всё, что «предсказано», рисуется красным поверх звёзд.
import { HIT, OUT, RED, SOFT, TAU, angle, art, ban, circle, crack, deg, dice, dot, mid, n1, path, polar, poly, px, rays, shape, star, stars, tail, text, tone } from '../vfx-scenes.js'

// Длительности, мс: полная длина сцены с хвостом, без замаха и града. loud — по нему считается sceneTime,
// режим «пауза» останавливает часы у обеих программ. После выпуска изменение требует поднять PROTOCOL.
// Постановка в мс сцены: умения ~950, развилка ~1400, прогноз сбылся и ответ ~980, выбор ~1300; в loud это ×1,6 плюс замах.
export const dur = {
  loud: { foresight0: 2300, forecastHit: 1800, foresight1: 2300, foresight2: 3400, forkAnswer: 1800, forkPick: 2300 },
  full: { foresight0: 1500, forecastHit: 1300, foresight1: 1500, foresight2: 2200, forkAnswer: 1300, forkPick: 1650 }
}

const INK = '#160E24', PALE = '#ff7d93'

// Свои голоса: звёздный перелив, лязг замка прогноза и осыпающееся стекло отброшенной позиции.
export const sounds = {
  foreGlass(out, at, e, { bell }) {
    const n = e.n ?? 5
    for (let i = 0; i < n; i++) bell(out, at + i * .05, 1320 + ((i * 7) % 5) * 196, .55, .05)
  },
  foreLock(out, at, e, { tone: tn, hiss, bell }) {
    tn(out, at, { f0: 420, f1: 110, len: .16, peak: .38, type: 'square' })
    hiss(out, at, { len: .08, peak: .3, f0: 3200, f1: 900, q: 3 })
    bell(out, at + .02, 988, .7, .08)
  },
  foreShatter(out, at, e, { tone: tn, hiss }) {
    for (let i = 0; i < 14; i++) hiss(out, at + i * .032, { len: .07, peak: .15, f0: 2000 + (i * 530) % 4200, f1: 900, q: 7 })
    tn(out, at, { f0: 150, f1: 40, len: .55, peak: .42 })
  }
}

// ---------- общие приёмы набора ----------
// Круг звёздной глубины радиуса r: тёмное небо и звёзды трёх размеров только внутри круга.
function sky(r, n, seed) {
  const d = dice(seed)
  let out = ''
  for (let i = 0; i < n; i++) { const [x, y] = polar(r * Math.sqrt(d()) * .95, d(0, TAU)); out += dot(x, y, [1.2, 2, 3.2][i % 7 ? i % 3 ? 0 : 1 : 2]) }
  return circle(r, `fill="${INK}"`) + shape(out, 'fill="#fff"')
}
// Глубина раскрывается под фигурами за t0…t1 и закрывается к t2; медленно вращается.
function well(S, x, y, r, t0, t1, t2, seed) {
  const { T } = S, el = S.put(S.ground, x, y, sky(r, Math.round(r * r / 190), seed) + shape(tone(r, 17, r * .55), `fill="${RED}" opacity=".5"`) + circle(r, `fill="none" stroke="${INK}" stroke-width="14"`) + circle(r, `fill="none" stroke="${RED}" stroke-width="6"`))
  T.show(el, t0, t2, 0, 220)
  T.at(el, 'scale', 0, '0 0').to(el, 'scale', t0, t1, '1 1', OUT).to(el, 'scale', t2 - 220, t2, '.6 .6', 'ease-in').to(el, 'rotate', t0, t2, '50deg')
  return el
}
// Линии скорости сходятся к точке и проворачиваются.
function speed(S, x, y, t0, t1, seed, n = 30) {
  const { T } = S, el = S.put(S.trail, x, y, shape(rays(80, 540, n, seed, 9), `fill="${INK}" opacity=".55"`) + shape(rays(96, 480, Math.round(n / 2), seed + 1, 4), `fill="${RED}"`))
  T.show(el, t0, t1, 140, 160)
  T.at(el, 'scale', 0, '1.7 1.7').to(el, 'scale', t0, t1, '1 1', OUT).at(el, 'rotate', 0, '-5deg').to(el, 'rotate', t0, t1, '7deg')
}
// Ударные волны: кольца тушью с цветной серединой.
function rings(S, x, y, t, n = 3, len = 300, color = RED) {
  const { T } = S
  for (let i = 0; i < n; i++) {
    const s0 = t + i * 55, k = 1.9 + i * .45, el = S.put(S.trail, x, y, circle(60, `fill="none" stroke="${INK}" stroke-width="${13 - i * 3}"`) + circle(60, `fill="none" stroke="${i % 2 ? '#fff' : color}" stroke-width="${7 - i * 2}"`))
    T.show(el, s0, s0 + len, 0, len * .6)
    T.at(el, 'scale', 0, '.25 .25').to(el, 'scale', s0, s0 + len, `${k} ${k}`, OUT)
  }
}
// Прицел: четыре уголка слетаются к клетке и держатся до t1.
function sight(S, x, y, t0, t1, w = 48) {
  const { T } = S
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const c = `M${u * w} ${v * (w - 26)}V${v * w}H${u * (w - 26)}`, el = S.put(S.air, x, y, shape(c, `fill="none" stroke="${INK}" stroke-width="15" stroke-linecap="square"`) + shape(c, `fill="none" stroke="${RED}" stroke-width="7" stroke-linecap="square"`))
    T.show(el, t0, t1, 0, 120)
    T.at(el, 'translate', 0, px(u * 120, v * 120)).to(el, 'translate', t0, t0 + 120, px(0, 0), HIT)
  }
}
// Красные ромбы-искры всплывают и покачиваются.
function motes(S, x, y, n, t0, t1, seed, spread = 160) {
  const { T } = S, d = dice(seed)
  for (let i = 0; i < n; i++) {
    const el = S.put(S.air, x + d(-spread, spread), y + d(-spread * .5, spread * .6), `<rect x="-4.500" y="-4.500" width="9" height="9" transform="rotate(45)" fill="${i % 3 ? RED : '#fff'}" stroke="${INK}" stroke-width="1.800"/>`), s0 = t0 + d(0, (t1 - t0) * .3)
    T.show(el, s0, t1, 80, 140, .95)
    T.run(el, s0, t1, k => ({ translate: px(Math.sin(k * 5 + i) * 12, -k * d(50, 120)), rotate: `${n1(k * d(-200, 200))}deg` }), 6)
  }
}
const X = (r, w = 8) => shape(`M${-r} ${-r}L${r} ${r}M${r} ${-r}L${-r} ${r}`, `stroke="${INK}" stroke-width="${w * 2}" stroke-linecap="round"`) + shape(`M${-r} ${-r}L${r} ${r}M${r} ${-r}L${-r} ${r}`, `stroke="${RED}" stroke-width="${w}" stroke-linecap="round"`)

export const scenes = {
  // ---------- предвидение ----------
  // Прогноз: под чужой фигурой открывается будущее, прицел, красные черновики её ходов зачёркнуты, глаз сжимается в метку.
  foresight0(S, p, t) {
    const { T } = S, [x, y] = S.c(p.sq), end = t + 730, eye = [[-62, 0], [-34, -30], [0, -42], [34, -30], [62, 0], [34, 30], [0, 42], [-34, 30]], rhomb = [[-34, 0], [-17, -20], [0, -40], [17, -20], [34, 0], [17, 20], [0, 40], [-17, 20]]
    T.event(t, 'sound', { kind: 'foreGlass', n: 6 })
    well(S, x, y, 160, t, t + 220, t + 700, 7)
    speed(S, x, y, t, t + 420, 11)
    sight(S, x, y, t + 120, t + 680)
    S.ink(x, y, t + 240, { r: 72, color: RED, lines: 20, dur: 80 })
    rings(S, x, y, t + 245)
    // Черновики будущих ходов разъезжаются от фигуры и зачёркиваются: глаз откроется только после них.
    const base = angle([x, y], [400, 400])
    ;[-.95, 0, .95].forEach((o, i) => {
      const [u, v] = polar(96, base + o), s0 = t + 250 + i * 40
      const echo = S.put(S.trail, x, y, mid(art(p.ch, 'vs-red')))
      T.show(echo, s0, t + 690, 0, 120, .75)
      T.to(echo, 'translate', s0, s0 + 140, px(u, v), OUT)
      const cross = S.put(S.air, x + u, y + v, X(22))
      T.show(cross, s0 + 170, t + 690, 0, 120)
      T.at(cross, 'scale', 0, '2.2 2.2').to(cross, 'scale', s0 + 170, s0 + 220, '1 1', HIT)
    })
    T.event(t + 250, 'sound', { kind: 'swish', dur: 160 }).event(t + 420, 'sound', { kind: 'foreLock' })
    // Глаз раскрывается над фигурой, в зрачке — она же в звёздах; потом сжимается в метку прогноза.
    const box = S.put(S.air, x, y, `<g>${shape(path(eye), `fill="${RED}" stroke="${INK}" stroke-width="15" stroke-linejoin="round"`)}</g><g>${stars(-70, -60, 140, 120, 40, 3)}<g transform="translate(-50 -50)">${art(p.ch, 'vs-red')}</g><rect x="-70" y="-60" width="140" height="120" fill="url(#vs-hatch)" opacity=".6"/></g><path d="M0 -26V26" stroke="#fff" stroke-width="7"/>`)
    const [rim, view, slot] = box.children
    T.show(box, t + 520, null)
    T.at(box, 'scale', 0, '1 .05').to(box, 'scale', t + 520, t + 600, '1 1', OUT).to(box, 'scale', t + 630, end - 10, '.34 .34', HIT).to(box, 'translate', t + 630, end - 10, px(33, -34), HIT)
    T.at(view, 'clipPath', 0, poly(eye)).to(view, 'clipPath', t + 630, end - 10, poly(rhomb))
    T.at(rim.firstChild, 'd', 0, `path("${path(eye)}")`).to(rim.firstChild, 'd', t + 630, end - 10, `path("${path(rhomb)}")`)
    T.show(slot, end - 30, null, 30)
    T.event(t + 520, 'sound', { kind: 'foreGlass', n: 3 }).event(end - 10, 'sound', { kind: 'stamp' })
    motes(S, x, y, 8, t + 300, end + 200, 5)
    return tail(S, p, end)
  },

  // Прогноз сбылся: метка летит по пройденному пути, бьёт в фигуру и запирает её скобами на ход.
  forecastHit(S, p, t) {
    if (p.move) t = S.move(p.move, t, 150)
    const { T } = S, a = S.c(p.from), b = S.c(p.to), end = t + 820
    T.event(t, 'sound', { kind: 'foreGlass', n: 4 })
    well(S, ...b, 130, t, t + 200, t + 760, 13)
    // Красная плёнка пути: копии фигуры на пройденных точках.
    const spots = p.jump ? [0, 1] : [0, .33, .66, 1]
    spots.forEach((k, i) => {
      const el = S.put(S.trail, a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, mid(art(p.ch, 'vs-red')))
      T.show(el, t + i * 60, t + 520, 0, 140, .45 + .12 * i)
    })
    if (!p.jump) {
      const l = S.draw(S.line(a, b, `stroke="${RED}" stroke-width="8"`), t + 40, t + 240)
      T.show(l.el, t + 40, t + 560, 0, 140)
    }
    // Метка-ромб догоняет фигуру по пути и врезается в неё.
    const mark = S.put(S.air, 0, 0, shape('M-26 0L0 -34L26 0L0 34Z', `fill="${RED}" stroke="${INK}" stroke-width="8"`) + shape('M0 -18V18', 'stroke="#fff" stroke-width="6"'))
    T.show(mark, t + 120, t + 340, 40, 0)
    T.at(mark, 'translate', 0, px(a[0] + 34, a[1] - 34)).to(mark, 'translate', t + 120, t + 330, px(b[0], b[1] - 10), 'ease-in').at(mark, 'scale', 0, '1.3 1.3').to(mark, 'rotate', t + 120, t + 330, '360deg')
    T.event(t + 120, 'sound', { kind: 'whoosh', dur: 210 })
    speed(S, ...b, t + 140, t + 520, 17)
    S.ink(b[0], b[1] + 10, t + 335, { r: 80, color: RED, lines: 22, dur: 90 })
    rings(S, ...b, t + 340)
    // Две скобы захлопываются вокруг основания, поперёк ложатся засовы.
    for (const side of [-1, 1]) {
      const el = S.put(S.air, b[0], b[1] + 28, shape(`M${side * 14} -20H${side * 42}V20H${side * 14}`, `fill="none" stroke="${INK}" stroke-width="16"`) + shape(`M${side * 14} -20H${side * 42}V20H${side * 14}`, `fill="none" stroke="${RED}" stroke-width="8"`))
      T.show(el, t + 360, end, 0, 120)
      T.at(el, 'translate', 0, px(side * 60, 0)).to(el, 'translate', t + 360, t + 430, px(0, 0), HIT)
    }
    T.event(t + 430, 'sound', { kind: 'foreLock' })
    for (const k of [0, 1]) {
      const bar = S.put(S.air, b[0], b[1] - 4 + k * 26, `<rect x="-52" y="-6" width="104" height="12" fill="${RED}" stroke="${INK}" stroke-width="4"/>`)
      T.show(bar, t + 440 + k * 40, end, 0, 120)
      T.at(bar, 'scale', 0, '0 1').to(bar, 'scale', t + 440 + k * 40, t + 500 + k * 40, '1 1', HIT)
    }
    // Фигура застывает: красная штриховка поверх, вздрагивает от удара.
    const man = [...S.men.values()].find(m => m.sq === p.to)
    if (man) T.to(man.body, 'translate', t + 335, t + 360, px(0, 6)).to(man.body, 'translate', t + 360, t + 440, px(0, 0), OUT)
    const frost = S.put(S.air, ...b, mid(`<g style="opacity:.55">${art(p.ch, 'vs-red')}</g>`) + `<rect x="-42" y="-46" width="84" height="88" fill="url(#vs-hatch)" opacity=".35"/>`)
    T.show(frost, t + 345, end, 60, 160)
    // Знак пропуска хода раздувается над фигурой и садится в угол.
    const skip = S.put(S.air, b[0] - 32, b[1] - 32, ban)
    T.show(skip, t + 500, end + 120, 0, 160)
    T.at(skip, 'scale', 0, '3 3').to(skip, 'scale', t + 500, t + 580, '1.4 1.4', HIT).to(skip, 'scale', t + 600, t + 700, '1 1', OUT)
    T.event(t + 580, 'sound', { kind: 'stamp' })
    motes(S, ...b, 8, t + 400, end + 120, 9, 120)
    return end
  },

  // Вырезанный миг: поле взятия расходится над звёздами, кадр режут, взятая фигура собирается рядом, удар — в пустоту.
  foresight1(S, p, t) {
    const { T } = S, [x, y] = S.c(p.at), a = S.c(p.by.from), [u, v] = S.c(p.to), end = t + 700
    // Доска краснеет, как старая плёнка.
    const film = S.put(S.ground, 0, 0, `<rect width="800" height="800" fill="${RED}" opacity=".22"/><rect width="800" height="800" fill="url(#vs-hatch)" opacity=".12"/>`)
    T.show(film, t, end, 200, 200)
    // Клетки вокруг взятия расходятся, в щелях звёздная глубина.
    const X0 = x - 150, Y0 = y - 150, deep = S.put(S.ground, 0, 0, `<g style="clip-path:${poly([[X0, Y0], [X0 + 300, Y0], [X0 + 300, Y0 + 300], [X0, Y0 + 300]])}">${stars(X0, Y0, 300, 300, 110, 5)}</g>`)
    T.show(deep, t + 40, end, 0, 120)
    for (let i = 0; i < 9; i++) {
      const cu = x + (i % 3 - 1) * 100, cv = y + (Math.floor(i / 3) - 1) * 100
      if (cu < 0 || cv < 0 || cu > 800 || cv > 800) continue
      const light = ((cu - 50) / 100 + (cv - 50) / 100) % 2 === 0
      const el = S.put(S.ground, cu, cv, `<rect x="-50" y="-50" width="100" height="100" style="fill:var(${light ? '--light' : '--dark'})"/><rect x="-50" y="-50" width="100" height="100" fill="none" stroke="${RED}" stroke-width="3" opacity=".8"/>`)
      T.to(el, 'scale', t + 40, t + 200, '.8 .8', OUT).to(el, 'translate', t + 40, t + 200, px((i % 3 - 1) * 5, (Math.floor(i / 3) - 1) * 5), OUT)
      T.to(el, 'scale', t + 560, end - 10, '1 1', HIT).to(el, 'translate', t + 560, end - 10, px(0, 0), HIT)
    }
    T.event(t, 'sound', { kind: 'foreGlass', n: 5 })
    // Красная копия повторяет последнее движение атакующего.
    const l = S.line(a, [x, y], `stroke="${RED}" stroke-width="8" opacity=".8"`)
    S.draw(l, t + 140, t + 320)
    T.show(l.el, t + 140, t + 600, 0, 140)
    const near = [(x - a[0]) * .86, (y - a[1]) * .86], copy = S.put(S.air, ...a, mid(art(p.by.ch, 'vs-red')))
    T.show(copy, t + 130, end, 30, 120, .9)
    T.to(copy, 'translate', t + 150, t + 360, px(...near), 'ease-in')
    T.event(t + 150, 'sound', { kind: 'whoosh', dur: 210 })
    // Два лезвия смыкаются на поле взятия — миг вырезан.
    for (const side of [-1, 1]) {
      const el = S.put(S.air, x, y, shape(`M-56 ${side * 4}L56 ${side * 4}L0 ${side * 46}Z`, `fill="${RED}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"`))
      T.show(el, t + 220, t + 420, 0, 80)
      T.at(el, 'translate', 0, px(0, side * 110)).to(el, 'translate', t + 220, t + 300, px(0, side * 10), HIT)
    }
    S.ink(x, y, t + 300, { r: 76, color: RED, lines: 22, dur: 85 })
    T.event(t + 300, 'sound', { kind: 'foreLock' })
    // Вырезанная полоса кадра: звёзды сквозь всю доску, раскрывается и смыкается.
    const strip = S.put(S.air, x, 400, `<g style="clip-path:${poly([[-46, -400], [-18, -400], [30, 400], [2, 400]].map(([q, w]) => [q + 22, w]))}">${stars(-60, -400, 120, 800, 120, 8)}</g>` + shape('M-24 -400L24 400M4 -400L52 400', `stroke="${RED}" stroke-width="5"`))
    T.show(strip, t + 290, t + 480, 0, 140)
    T.at(strip, 'scale', 0, '0 1').to(strip, 'scale', t + 290, t + 380, '1 1', OUT)
    // Взятая фигура собирается из красных осколков на соседнем поле.
    S.man(p.man, p.ch, p.to)
    const bits = S.shards(p.ch, p.to, 'vs-red')
    S.gather(bits, [x, y], p.to, t + 310, t + 500, 15, 30)
    for (const { el } of bits) T.at(el, 'opacity', t + 500, 0)
    S.on(p.man, t + 500)
    S.ink(u, v + 10, t + 500, { r: 60, color: '#fff', lines: 16, dur: 80 })
    rings(S, u, v, t + 505, 2, 280)
    speed(S, u, v, t + 420, t + 700, 19, 24)
    // Удар копии приходится в пустоту.
    const hit = angle(a, [x, y]), past = [x - a[0] + Math.cos(hit) * 26, y - a[1] + Math.sin(hit) * 26]
    T.to(copy, 'translate', t + 400, t + 460, px(...past), HIT).to(copy, 'translate', t + 480, end - 30, px(x - a[0], y - a[1]), SOFT)
    const miss = S.put(S.air, x, y, shape('M-50 22Q0 -56 50 -22Q4 -28 -50 22Z', `fill="${RED}" stroke="${INK}" stroke-width="3"`), deg(hit))
    T.show(miss, t + 445, t + 600, 0, 90)
    T.event(t + 450, 'sound', { kind: 'swish', dur: 120 })
    motes(S, u, v, 7, t + 500, end + 160, 23, 110)
    const done = tail(S, p, end)
    const mark = S.put(S.air, u - 32, v - 32, ban)
    T.show(mark, t + 560, done)
    T.at(mark, 'scale', 0, '2.4 2.4').to(mark, 'scale', t + 560, t + 630, '1 1', HIT)
    T.event(t + 630, 'sound', { kind: 'stamp' })
    return done
  },

  // Развилка: звёздное небо под доской, два красных черновика будущего, разрез и две полные позиции рядом.
  foresight2(S, p, t) {
    const { T } = S, end = t + 1400
    S.panel(t, t + 820, RED)
    const night = S.put(S.ground, 0, 0, stars(0, 0, 800, 800, 300, 9))
    T.show(night, t + 40, t + 860, 240, 200, .55)
    T.event(t, 'sound', { kind: 'foreGlass', n: 6 })
    // Два черновика будущего: пути, копии, удары на клетках прихода и узкие полосы над доской.
    p.moves.forEach((m, i) => {
      const a = S.c(m.from), b = S.c(m.to), t0 = t + 80 + i * 200, n = i ? 'II' : 'I'
      speed(S, ...a, t0 - 40, t0 + 260, 41 + i * 3, 22)
      const l = S.draw(S.line(a, b, `stroke="${RED}" stroke-width="10"`), t0, t0 + 180)
      T.show(l.el, t0, t + 760, 0, 140)
      T.show(S.ghost(m.ch, m.to, 'vs-red', S.air), t0 + 150, t + 740, 0, 140, .85)
      S.ink(b[0], b[1], t0 + 180, { r: 62, color: RED, lines: 16, dur: 80, seed: 30 + i })
      rings(S, ...b, t0 + 185, 2, 260)
      const Xc = i ? 560 : 240, box = [[-150, -44], [140, -56], [150, 46], [-138, 54]]
      const frag = S.put(S.air, Xc, 72, shape(path(box), `fill="${INK}" stroke="${RED}" stroke-width="7"`) + `<g style="clip-path:${poly(box)}">${stars(-150, -60, 300, 120, 50, 3 + i)}<g transform="translate(-30 -52)">${art(m.ch)}</g></g>` + text(n, 40, 'x="-96" fill="#fff"'))
      T.show(frag, t0 + 60, t + 760, 0, 140)
      T.at(frag, 'scale', 0, '1 0').to(frag, 'scale', t0 + 60, t0 + 170, '1 1', OUT)
      T.event(t0 + 60, 'sound', { kind: 'swish', dur: 140 })
    })
    // Доска разрезана по косой линии, в щели глубина.
    const cut = k => [[430 - 44 * k, 0], [430 + 44 * k, 0], [370 + 44 * k, 800], [370 - 44 * k, 800]]
    const gap = S.put(S.air, 0, 0, stars(320, 0, 160, 800, 130, 4) + shape('M430 0L370 800', `stroke="${RED}" stroke-width="6"`))
    T.show(gap, t + 600, t + 880, 0, 120)
    T.at(gap, 'clipPath', 0, poly(cut(0))).to(gap, 'clipPath', t + 600, t + 760, poly(cut(1)), OUT)
    T.event(t + 600, 'sound', { kind: 'foreShatter' })
    // Панели раздвигаются в две полные позиции; обведены только изменившиеся фигуры.
    const views = p.moves.map(m => {
      const men = [...S.men.values()].filter(x => x.id !== m.cap?.id).map(x => (x.id === m.id ? { ...x, sq: m.to } : x)), [x, y] = S.c(m.to)
      return `${S.sheet(men)}<rect x="${x - 46}" y="${y - 46}" width="92" height="92" fill="none" stroke="${INK}" stroke-width="20"/><rect x="${x - 46}" y="${y - 46}" width="92" height="92" fill="none" stroke="${RED}" stroke-width="12"/><rect width="800" height="800" fill="none" stroke="${RED}" stroke-width="14"/>`
    })
    const back = S.put(S.air, 0, 0, stars(0, 0, 800, 800, 240, 4))
    T.show(back, t + 760, null, 220)
    S.beside(views, '', t + 780, t + 1000)
    ;['I', 'II'].forEach((n, i) => {
      const s0 = t + 1000 + i * 90, el = S.put(S.air, 200 + i * 400, 160, shape(path([[-46, -32], [44, -38], [48, 32], [-42, 38]]), `fill="${INK}" stroke="${RED}" stroke-width="6"`) + text(n, 42, 'fill="#fff"'))
      T.show(el, s0, null)
      T.at(el, 'scale', 0, '2.4 2.4').to(el, 'scale', s0, s0 + 70, '1 1', HIT).at(el, 'rotate', 0, '-12deg').to(el, 'rotate', s0, s0 + 70, `${i ? 4 : -4}deg`, HIT)
      const burst = S.put(S.air, 200 + i * 400, 160, shape(star(70, 12, 44 + i), `fill="${RED}" opacity=".7"`))
      T.show(burst, s0 + 60, s0 + 140, 0, 60)
      T.event(s0 + 70, 'sound', { kind: 'stamp' })
    })
    motes(S, 400, 520, 12, t + 1050, end, 29, 330)
    return end
  },

  // Общий ответ: один и тот же ход бьёт на обеих досках, половинки печати смыкаются на разделителе.
  forkAnswer(S, p, t, B) {
    const end = t + 980
    ;[S, B].forEach((Q, i) => {
      if (!Q) return
      const m = p.moves[i], a = Q.c(m.from), [x, y] = Q.c(m.to), { T } = Q
      if (!i) T.event(t, 'sound', { kind: 'foreGlass', n: 4 }).event(t + 160, 'sound', { kind: 'whoosh', dur: 200 })
      speed(Q, x, y, t, t + 380, 51 + i)
      const l = Q.draw(Q.line(a, [x, y], `stroke="${RED}" stroke-width="9"`), t + 40, t + 220)
      T.show(l.el, t + 40, t + 560, 0, 140)
      T.show(Q.ghost(m.ch, m.to, 'vs-red'), t + 60, t + 360, 60, 120, .65)
      Q.move(m, t + 180, 160, HIT)
      Q.ink(x, y + 10, t + 340, { r: 66, color: RED, lines: 18, dur: 80, seed: 60 + i })
      rings(Q, x, y, t + 345, 2, 280)
      // Половинки одной печати выезжают из-за краёв и смыкаются на разделителе.
      const seal = Q.put(Q.air, i ? 0 : 800, 400, circle(80, `fill="${RED}" stroke="${INK}" stroke-width="10"`) + circle(62, 'fill="none" stroke="#fff" stroke-width="4"') + shape('M-26 -13H26M-26 13H26', 'stroke="#fff" stroke-width="11"') + shape(tone(76, 14, 50), `fill="${INK}" opacity=".35"`))
      T.show(seal, t + 420, end, 0, 160)
      T.at(seal, 'translate', 0, px(i ? -120 : 120, 0)).to(seal, 'translate', t + 420, t + 520, px(0, 0), HIT)
      T.at(seal, 'rotate', 0, `${i ? 40 : -40}deg`).to(seal, 'rotate', t + 420, t + 520, '0deg', HIT)
      rings(Q, i ? 0 : 800, 400, t + 525, 3, 320)
      if (!i) T.event(t + 520, 'sound', { kind: 'foreLock' }).event(t + 540, 'sound', { kind: 'stamp' })
      motes(Q, i ? 70 : 730, 400, 6, t + 540, end, 70 + i, 60)
    })
    return end
  },

  // Выбор будущего: луч проходит по обеим доскам, отброшенная трескается и осыпается в звёзды, выбранная берётся в рамку.
  forkPick(S, p, t, B) {
    const end = t + 1300, sides = [S, B], keep = sides[p.pick], lose = sides[1 - p.pick]
    sides.forEach((Q, i) => {
      if (!Q) return
      const { T } = Q, beam = Q.put(Q.air, 0, 0, `<rect x="-40" y="0" width="80" height="800" fill="${RED}" opacity=".22"/><rect x="-4" y="0" width="8" height="800" fill="#fff" opacity=".6"/>`)
      T.show(beam, t + i * 120, t + 260 + i * 120, 80, 80)
      T.at(beam, 'translate', 0, px(-40, 0)).to(beam, 'translate', t + i * 120, t + 260 + i * 120, px(840, 0), SOFT)
    })
    S.T.event(t, 'sound', { kind: 'foreGlass', n: 6 }).event(t + 380, 'sound', { kind: 'foreLock' })
    if (lose) {
      // Отброшенная позиция трескается, раскалывается на тонкие пластины, их поглощает глубина.
      const { T } = lose, use = lose.sheet()
      lose.put(lose.ground, 0, 0, stars(0, 0, 800, 800, 260, 6))
      for (const m of lose.men.keys()) lose.off(m, 0)
      const N = 9, d = dice(41), slats = []
      for (let i = 0; i < N; i++) {
        const x0 = -60 + 920 / N * i, x1 = x0 + 920 / N, box = [[x0 + 60, 0], [x1 + 60, 0], [x1 - 60, 800], [x0 - 60, 800]], cx = (x0 + x1) / 2
        const el = lose.put(lose.air, cx, 400, `<g transform="translate(${n1(-cx)} -400)"><g style="clip-path:${poly(box)}">${use}<g class="vs-r">${shape(path(box), `fill="${RED}"`)}</g><g class="vs-l">${shape(`M${n1(x0 + 60)} 0L${n1(x0 - 60)} 800M${n1(x1 + 60)} 0L${n1(x1 - 60)} 800`, `stroke="${RED}" stroke-width="9"`)}</g></g></g>`)
        slats.push({ el, i })
      }
      const cracks = lose.put(lose.air, 400, 400, shape(crack(620, 9, 77, 20), `fill="none" stroke="${INK}" stroke-width="14" stroke-linejoin="round"`) + shape(crack(620, 9, 77, 20), `fill="none" stroke="#fff" stroke-width="5" stroke-linejoin="round"`))
      T.show(cracks, t + 380, t + 620, 0, 60)
      T.at(cracks, 'scale', 0, '.15 .15').to(cracks, 'scale', t + 380, t + 520, '1 1', OUT)
      lose.ink(400, 400, t + 380, { r: 80, color: RED, lines: 22, dur: 90, seed: 80 })
      for (const { el, i } of slats) {
        // Швы пластин проступают только с трещинами: до них позиция выглядит целой.
        const red = el.querySelector('.vs-r'), seam = el.querySelector('.vs-l'), t0 = t + 600 + Math.abs(i - 4) * 30
        T.at(red, 'opacity', 0, 0).to(red, 'opacity', t + 380, t0 + 180, .75)
        T.at(seam, 'opacity', 0, 0).to(seam, 'opacity', t + 420, t + 560, 1)
        T.to(el, 'translate', t0, t0 + 40, px(d(-6, 6), d(-6, 6))).to(el, 'scale', t0 + 40, t0 + 420, '.02 .9', 'ease-in').to(el, 'translate', t0 + 40, t0 + 420, px(d(-40, 40), d(-90, 90)), 'ease-in').to(el, 'rotate', t0 + 40, t0 + 420, `${n1(d(-14, 14))}deg`, 'ease-in')
        T.at(el, 'opacity', t0 + 420, 0)
      }
      lose.T.event(t + 600, 'sound', { kind: 'foreShatter' })
      motes(lose, 400, 460, 12, t + 700, end, 43, 300)
    }
    if (keep) {
      // Выбранная позиция: удар на клетке хода, рамка сжимается к краям и дважды пульсирует.
      const { T } = keep, w = 26, m = p.moves[p.pick], [x, y] = keep.c(m.to)
      speed(keep, x, y, t + 300, t + 760, 47)
      keep.ink(x, y, t + 400, { r: 74, color: RED, lines: 20, dur: 90, seed: 90 })
      rings(keep, x, y, t + 405, 3, 340)
      // Взятие в сбывшейся ветке становится настоящим: на снимке жертвы уже нет, она проступает на своём поле,
      // атакующий отступает на полшага, и по ней идёт град ударов.
      if (m.cap && (p.smash ?? []).some(g => g.includes(m.cap.id))) {
        const v = keep.enlist({ id: m.cap.id, ch: m.cap.ch, sq: m.cap.sq }), man = keep.men.get(m.id), a = keep.c(m.from), b = keep.c(m.cap.sq)
        T.at(v.root, 'opacity', 0, 0).to(v.root, 'opacity', t + 380, t + 420, 1)
        if (man) {
          keep.raise(m.id)
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, back = m.cap.sq === m.to ? 34 : 0
          T.to(man.root, 'translate', t + 380, t + 430, px(x - 50 - (b[0] - a[0]) / len * back, y - 50 - (b[1] - a[1]) / len * back), SOFT)
        }
        // Град идёт только на доске с этим пунктом плана: сбывшаяся B получает его очередь на время вызова.
        const own = keep === S ? null : [keep.item, keep.lens, keep.used]
        if (own) [keep.item, keep.lens, keep.used] = [S.item, S.lens, S.used]
        const hit = keep.smash([m.cap.id], t + 440, { ch: m.ch, sq: m.from })
        if (own) [keep.item, keep.lens, keep.used] = own
        if (!hit) {
          keep.off(m.cap.id, t + 470)
          keep.dust(...b, 10, t + 470, t + 680, { r: 70, color: m.cap.ch < 'a' ? '#fbf6ea' : '#38415a', size: 8, gems: true })
        }
        if (man) T.to(man.root, 'translate', t + 441, t + 500, keep.xy(m.to), SOFT)
      }
      const el = keep.put(keep.air, 400, 400, `<rect x="${-400 + w / 2}" y="${-400 + w / 2}" width="${800 - w}" height="${800 - w}" fill="none" stroke="${INK}" stroke-width="${w}"/><rect x="${-400 + w / 2}" y="${-400 + w / 2}" width="${800 - w}" height="${800 - w}" fill="none" stroke="${RED}" stroke-width="${w * .55}"/>`)
      T.show(el, t + 420, end, 200, 200)
      T.at(el, 'scale', 0, '.6 .6').to(el, 'scale', t + 420, t + 700, '1 1', OUT).to(el, 'scale', t + 760, t + 840, '.985 .985').to(el, 'scale', t + 840, t + 940, '1 1', OUT).to(el, 'scale', t + 980, t + 1060, '.985 .985').to(el, 'scale', t + 1060, t + 1160, '1 1', OUT)
      const glow = keep.put(keep.trail, x, y, shape(rays(70, 190, 22, 5, 7), `fill="${RED}"`) + circle(54, `fill="${PALE}" opacity=".3"`))
      T.show(glow, t + 420, end - 40, 60, 200)
      T.to(glow, 'rotate', t + 420, end - 40, '60deg')
      keep.T.event(t + 700, 'sound', { kind: 'stamp' })
      motes(keep, x, y, 10, t + 500, end, 53, 150)
    }
    return end
  }
}

export const words = {
  foresight0: () => 'Прогноз: сходит — пропустит ещё ход',
  forecastHit: () => 'Прогноз сбылся: фигура пропустит ход',
  foresight1: () => 'Взятая фигура вернулась на соседнее поле',
  foresight2: () => 'Один ответ для обеих позиций',
  forkAnswer: () => 'Ответ сыгран на обеих досках',
  forkPick: p => `Сбылась позиция ${p.pick ? 'B' : 'A'}`
}

export default { scenes, dur, words, sounds }

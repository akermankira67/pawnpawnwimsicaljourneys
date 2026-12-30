// Сцены: набор «Тяжесть».
// Каждая сцена: (S — сцена доски A, p — пункт плана, t — начало в мс, B — вторая доска или null, card — карточка соперника) → конец.
// Время — в мс сцены: каркас растягивает его в k раз и вставляет град ударов (S.smash), см. «API для авторов сцен» в docs/vfx-contract.md.
// Язык набора: масса давит в плоскость доски. Груз падает «из камеры» (большой → обычный), тень сжимается,
// клетка продавливается, пыль летит только вбок, а потом остаётся понятный знак: докуда фигура может дойти.
import { GRAPH, HIT, LIME, OUT, TAU, bars, circle, clamps, dice, n1, path, px, rays, shape, star, tail, text, tone } from '../vfx-scenes.js'

// Длительности, мс: полная длина сцены с хвостом, без замаха и града. loud — по нему считается sceneTime,
// режим «пауза» останавливает часы у обеих программ. После выпуска изменение требует поднять PROTOCOL.
// Постановка в мс сцены: груз и якорь ~950, поле ~1440; в loud это ×1,6 плюс замах — впритык к бюджету 2300/3400.
export const dur = {
  loud: { gravity0: 2300, gravity1: 2300, gravity2: 3400 },
  full: { gravity0: 1500, gravity1: 1500, gravity2: 2200 }
}

const INK = '#17111f', STONE = '#8f8a99'

// Свои голоса: глухой удар массы, каменный треск и гул продавленной доски.
export const sounds = {
  gravityThud(out, at, e, { tone: tn, hiss }) {
    const p = e.power ?? 1
    tn(out, at, { f0: 110, f1: 28, len: .7, peak: .9 * p })
    tn(out, at, { f0: 52, f1: 24, len: 1.1, peak: .5 * p, type: 'triangle' })
    hiss(out, at, { len: .4, peak: .55 * p, type: 'lowpass', f0: 1100, f1: 70 })
  },
  gravityCrack(out, at, e, { hiss }) {
    for (let i = 0; i < 5; i++) hiss(out, at + i * .028 + (i % 2) * .009, { len: .035, peak: .32 - i * .04, type: 'bandpass', f0: 3400 - i * 420, f1: 900, q: 3 })
  },
  gravityGrind(out, at, e, { tone: tn, hiss }) {
    const len = Math.max(.2, (e.dur ?? 400) / 1000)
    hiss(out, at, { len, peak: .26, type: 'lowpass', f0: 260, f1: 110, a: len * .4 })
    tn(out, at, { f0: 46, f1: 36, len, peak: .22, type: 'sawtooth', a: len * .5 })
  },
  gravityLock(out, at, e, { tone: tn, hiss }) {
    tn(out, at, { f0: 1500, f1: 700, len: .05, peak: .16, type: 'square' })
    hiss(out, at, { len: .04, peak: .2, type: 'highpass', f0: 2500, f1: 2500 })
    tn(out, at + .01, { f0: 220, f1: 120, len: .12, peak: .3 })
  }
}

// ---------- общие приёмы набора ----------
const manAt = (S, s) => [...S.men.values()].find(m => m.sq === s)
// Клетка в df, dr от s или -1 за краем: геометрия в номерах клеток, экран (и переворот) даёт S.c.
const step = (s, df, dr) => { const f = s % 8 + df, r = (s >> 3) + dr; return f < 0 || f > 7 || r < 0 || r > 7 ? -1 : r * 8 + f }
const LINES = { r: [[1, 0], [-1, 0], [0, 1], [0, -1]], b: [[1, 1], [1, -1], [-1, 1], [-1, -1]] }
LINES.q = [...LINES.r, ...LINES.b]

// Гиря: трапеция с ручкой, лаймовый пояс и полутон. Начало координат — середина дна.
const WEIGHT = shape('M-42 0H42L31 -60H-31Z', `fill="${GRAPH}" stroke="${INK}" stroke-width="5" stroke-linejoin="round"`) +
  '<path d="M-38 -4H38L29 -56H-29Z" fill="url(#vs-dots)" opacity=".55"/>' +
  `<rect x="-36" y="-36" width="72" height="12" fill="${LIME}" stroke="${INK}" stroke-width="3"/>` +
  shape('M-15 -60V-72Q0 -92 15 -72V-60', `fill="none" stroke="${INK}" stroke-width="12"`) + shape('M-15 -60V-72Q0 -92 15 -72V-60', `fill="none" stroke="${LIME}" stroke-width="5"`)

// Плоские кольца давления расходятся от основания.
function rings(S, x, y, t0, n, { gap = 45, r = 26, grow = 1.9, life = 260, ry = .4 } = {}) {
  for (let i = 0; i < n; i++) {
    const a = t0 + i * gap, el = S.put(S.trail, x, y, `<ellipse rx="${r}" ry="${n1(r * ry)}" fill="none" stroke="${GRAPH}" stroke-width="8"/><ellipse rx="${r}" ry="${n1(r * ry)}" fill="none" stroke="${i % 2 ? '#fff' : LIME}" stroke-width="4"/>`)
    S.T.show(el, a, a + life, 0, life * .55)
    S.T.at(el, 'scale', 0, '.4 .4').to(el, 'scale', a, a + life, `${grow + i * .35} ${grow + i * .35}`, OUT)
  }
}
// Линии падения: тонкие штрихи сверху вниз над клеткой — масса летит в доску.
function rain(S, x, y, t0, t1, n = 7, w = 60, seed = 3) {
  const d = dice(seed)
  for (let i = 0; i < n; i++) {
    const u = x + d(-w, w), len = d(60, 130), a = t0 + (t1 - t0) * i / n * .6, el = S.put(S.trail, u, Math.max(len, y - 60), shape(`M-2 ${-len}L2 ${-len}L1 0L-1 0Z`, `fill="${i % 3 ? GRAPH : LIME}" opacity=".85"`))
    S.T.show(el, a, a + (t1 - t0) * .45, 20, 40)
    S.T.at(el, 'translate', 0, px(0, -140)).to(el, 'translate', a, a + (t1 - t0) * .45, px(0, 40), 'ease-in')
  }
}
// Пыль только в стороны, низко над доской.
const puff = (S, x, y, n, t0, t1, seed, r = 92) => S.dust(x, y, n, t0, t1, { color: STONE, r, r0: 22, flat: .32, size: 7, fall: 6, seed })

// Значок «≤2» с линейкой: штамп, а не надпись.
function badge(S, x, y, t0, t1) {
  const bx = Math.min(770, Math.max(30, x + 30)), by = Math.max(18, y - 38)
  const el = S.put(S.air, bx, by, `<rect x="-26" y="-15" width="52" height="30" rx="4" fill="${GRAPH}" stroke="${LIME}" stroke-width="3.500"/>${text('≤2', 19, `y="-3" fill="${LIME}"`)}<path d="M-18 14V8M-9 14V10M0 14V8M9 14V10M18 14V8" stroke="${LIME}" stroke-width="2"/>`)
  S.T.show(el, t0, t1, 0, 60)
  S.T.at(el, 'scale', 0, '2.4 2.4').to(el, 'scale', t0, t0 + 70, '1 1', HIT).at(el, 'rotate', 0, '-12deg').to(el, 'rotate', t0, t0 + 120, '0deg', OUT)
  S.T.event(t0 + 70, 'sound', { kind: 'stamp' })
  return [bx, by]
}

export const scenes = {
  // ---------- груз ----------
  // 0–200 черты над целью; 150–330 гиря падает в плоскость; 330 удар; до 600 кольца и пыль;
  // 520–640 гиря сжимается в значок «≤2»; 540–780 лучи хода обрываются планкой после второй клетки.
  gravity0(S, p, t) {
    const { T } = S, [x, y] = S.c(p.sq), man = manAt(S, p.sq), hit = t + 330, end = t + 780, stay = end + (p.move ? 200 : 0)
    bars(S, x, y, t, t + 200, 40)
    rain(S, x, y, t + 60, t + 330, 9, 54, 5)
    T.event(t + 120, 'sound', { kind: 'gravityGrind', dur: 260 })
    // Тень под фигурой темнеет и сжимается: что-то тяжёлое уже над ней.
    const shade = S.put(S.trail, x, y + 34, `<ellipse rx="44" ry="15" fill="${INK}"/>`)
    T.show(shade, t + 140, t + 640, 60, 120, .5)
    T.at(shade, 'scale', 0, '1.9 1.9').to(shade, 'scale', t + 140, hit, '.9 .9', 'ease-in')
    // Гиря летит «из камеры» в доску и садится на макушку.
    // У верхнего края гиря садится ниже, чтобы не уйти за доску.
    const wy = Math.max(y - 36, 80), w = S.put(S.air, x, wy, WEIGHT)
    T.show(w, t + 150, t + 650, 60, 80)
    T.at(w, 'scale', 0, '2.6 2.6').at(w, 'translate', 0, px(0, -90)).to(w, 'scale', t + 150, hit, '1 1', 'ease-in').to(w, 'translate', t + 150, hit, px(0, 0), 'ease-in')
    T.to(w, 'translate', hit, hit + 25, px(0, 30), HIT).to(w, 'scale', hit, hit + 25, '1.14 .86', HIT).to(w, 'scale', hit + 60, hit + 150, '1 1', OUT)
    // Сжатие в значок: гиря уходит туда, где останется «≤2».
    const [bx, by] = [Math.min(770, Math.max(30, x + 30)), Math.max(18, y - 38)]
    T.to(w, 'translate', t + 520, t + 640, px(bx - x, by - wy + 10), 'ease-in').to(w, 'scale', t + 520, t + 640, '.3 .3', 'ease-in')
    if (man) {
      T.to(man.body, 'scale', hit - 10, hit + 15, '1.3 .6', HIT).to(man.body, 'scale', t + 520, t + 660, '1 1', OUT)
      T.event(t + 580, 'sound', { kind: 'swish', dur: 120 })
    }
    S.ink(x, y + 18, hit, { r: 60, color: LIME, lines: 18, dur: 80 })
    T.event(hit, 'sound', { kind: 'gravityThud' })
    const dent = S.put(S.ground, x, y + 30, '<ellipse rx="62" ry="28" fill="url(#vs-press)"/>')
    T.show(dent, hit, stay, 0, 160)
    rings(S, x, y + 34, hit + 5, 5)
    puff(S, x, y + 34, 18, hit + 5, hit + 300, 7)
    badge(S, x, y, t + 640, stay)
    // Досягаемость: лаймовый луч на две клетки, планка поперёк, дальше — блёклый пунктир прежней дальности.
    // Линии упираются в фигуры как обычный ход: в свою — до неё, в чужую — включая её.
    const dirs = LINES[p.ch.toLowerCase()] ?? LINES.q, white = p.ch < 'a', occ = new Map([...S.men.values()].map(m => [m.sq, m]))
    dirs.forEach(([df, dr], i) => {
      let far = p.sq, two = p.sq
      for (let k = 1; k <= 7; k++) {
        const n = step(p.sq, df * k, dr * k), o = occ.get(n)
        if (n < 0 || (o && (o.ch < 'a') === white)) break
        far = n
        if (k <= 2) two = n
        if (o) break
      }
      if (two === p.sq) return
      const a = t + 540 + i * 12, b = S.c(two), f = S.c(far), [u, v] = [b[0] - x, b[1] - y], len = Math.hypot(u, v), e = [u / len, v / len]
      if (far !== two) {
        const ghost = S.line(b, f, `stroke="${GRAPH}" stroke-width="5" stroke-dasharray="3 14" opacity=".55"`)
        T.show(ghost.el, a + 60, end + 40, 40, 90)
      }
      const ray = S.draw(S.line([x + e[0] * 34, y + e[1] * 34], b, `stroke="${INK}" stroke-width="11"`), a, a + 90), ray2 = S.draw(S.line([x + e[0] * 34, y + e[1] * 34], b, `stroke="${LIME}" stroke-width="5"`), a, a + 90)
      for (const l of [ray, ray2]) T.show(l.el, a, end + 40, 0, 90)
      // Планка — сразу за второй клеткой, только там, где обычный ход пошёл бы дальше.
      if (far === two) return
      const [cx, cy] = [b[0] + e[0] * 50, b[1] + e[1] * 50], bar = S.put(S.air, cx, cy, `<rect x="-6" y="-24" width="12" height="48" rx="2" fill="${LIME}" stroke="${INK}" stroke-width="4"/>`, Math.atan2(e[1], e[0]) * 360 / TAU)
      T.show(bar, a + 95, end + 40, 0, 90)
      T.at(bar, 'scale', 0, '1 0').to(bar, 'scale', a + 95, a + 130, '1 1', HIT)
    })
    T.event(t + 640, 'sound', { kind: 'gravityLock' }).event(t + 680, 'sound', { kind: 'gravityLock' })
    return tail(S, p, end, 180)
  },

  // ---------- якорь ----------
  // 0–200 печать и стопка черт; 200–270 свая бьёт сверху; 270 удар, трещины к углам, клетка проседает;
  // 300–560 каменная пыль поднимается и оседает; 520–640 цепи и зажимы; 640–780 знак «стоит один ход».
  gravity1(S, p, t) {
    const { T } = S, [x, y] = S.c(p.sq), man = manAt(S, p.sq), hit = t + 270, end = t + 780, stay = end + (p.move ? 200 : 0)
    // Треугольная печать проступает под фигурой и проворачивается.
    const seal = S.put(S.ground, x, y + 8, shape('M0 -44L38 22H-38Z', `fill="none" stroke="${GRAPH}" stroke-width="9" stroke-linejoin="round"`) + shape('M0 -44L38 22H-38Z', `fill="none" stroke="${LIME}" stroke-width="4" stroke-linejoin="round"`) + circle(7, `fill="${LIME}" stroke="${GRAPH}" stroke-width="3"`))
    T.show(seal, t, stay, 80, 160)
    T.at(seal, 'rotate', 0, '-120deg').to(seal, 'rotate', t, t + 200, '0deg', OUT).at(seal, 'scale', 0, '1.6 1.6').to(seal, 'scale', t, t + 200, '1 1', OUT)
    bars(S, x, y, t + 20, t + 190, 22, true)
    rain(S, x, y, t + 80, hit, 7, 40, 9)
    T.event(t + 60, 'sound', { kind: 'gravityGrind', dur: 210 })
    // Свая: тёмная колонна с лаймовыми кольцами падает в клетку.
    const ram = S.put(S.air, x, y - 40, `<rect x="-26" y="-260" width="52" height="260" fill="${GRAPH}" stroke="${INK}" stroke-width="5"/><rect x="-26" y="-260" width="52" height="260" fill="url(#vs-dots)" opacity=".5"/>` + [-40, -110, -180].map(v => `<rect x="-30" y="${v}" width="60" height="10" fill="${LIME}" stroke="${INK}" stroke-width="3"/>`).join(''))
    T.show(ram, t + 190, hit + 140, 30, 110)
    T.at(ram, 'translate', 0, px(0, -320)).to(ram, 'translate', t + 190, hit, px(0, 0), 'ease-in').to(ram, 'translate', hit + 30, hit + 140, px(0, -260), 'ease-in')
    if (man) T.to(man.body, 'scale', hit - 8, hit + 12, '1.24 .66', HIT).to(man.body, 'scale', hit + 90, hit + 220, '1 1', OUT)
    S.ink(x, y + 14, hit, { r: 76, color: LIME, lines: 22, dur: 80 })
    T.event(hit, 'sound', { kind: 'gravityThud' }).event(hit + 15, 'sound', { kind: 'gravityCrack' })
    // Клетка проседает: полутон и тень внутрь.
    const sink = S.put(S.ground, x, y, `<rect x="-50" y="-50" width="100" height="100" fill="${INK}" opacity=".3"/>` + shape(tone(70, 11), `fill="${INK}" opacity=".35"`) + '<path d="M-50 -50H50L42 -42H-42V42L-50 50Z" fill="#000" opacity=".25"/>')
    T.show(sink, hit, stay, 0, 160)
    // Три трещины к углам клетки, за край — коротко.
    const corner = [[-1, -1], [1, -1], [1, 1]].map(([u, v], i) => {
      const pts = [[0, 0], [u * 16 + 4 * v, v * 18 - 3], [u * 32 - 3, v * 30 + 4], [u * 48, v * 47], [u * 60 + 5 * i, v * 58]]
      return path(pts).replace(/Z$/, '')
    }).join('')
    const cr = S.put(S.ground, x, y + 10, shape(corner, `fill="none" stroke="${INK}" stroke-width="7" stroke-linejoin="round"`) + shape(corner, `fill="none" stroke="${LIME}" stroke-width="2.500" stroke-linejoin="round"`))
    T.show(cr, hit + 5, stay, 0, 160)
    T.at(cr, 'scale', 0, '.1 .1').to(cr, 'scale', hit + 5, hit + 70, '1 1', OUT)
    rings(S, x, y + 32, hit + 5, 4, { r: 34, grow: 2.4, life: 300 })
    puff(S, x, y + 34, 16, hit + 5, hit + 280, 23, 120)
    // Каменная пыль: подпрыгивает и оседает обратно — масса тянет вниз.
    const d = dice(17)
    for (let i = 0; i < 16; i++) {
      const a = d(0, TAU), q = d(30, 80), el = S.put(S.air, x + Math.cos(a) * 20, y + 30, circle(d(3, 7), `fill="${i % 4 ? STONE : LIME}" stroke="${INK}" stroke-width="1.200"`)), s0 = hit + d(0, 40), up = d(30, 70)
      T.show(el, s0, s0 + 300, 0, 80)
      T.run(el, s0, s0 + 300, k => ({ translate: px(Math.cos(a) * q * k, Math.sin(a) * q * .3 * k - up * Math.sin(Math.PI * Math.min(1, k * 1.15))) }), 8)
    }
    // Цепи от зажимов к углам клетки натягиваются.
    for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const a = [x + u * 44, y + v * 44], b = [x + u * 20, y + 28 + v * 6], c1 = S.line(a, b, `stroke="${INK}" stroke-width="9" stroke-dasharray="7 5"`, S.trail), c2 = S.line(a, b, `stroke="${LIME}" stroke-width="4" stroke-dasharray="7 5"`, S.trail)
      for (const l of [c1, c2]) { T.show(l.el, t + 520, stay, 40, 120); T.at(l.ink, 'strokeDashoffset', 0, 24).to(l.ink, 'strokeDashoffset', t + 520, t + 620, 0, OUT) }
    }
    clamps(S, x, y, t + 540, t + 620, stay)
    // Клетка взята в тяжёлую рамку: фигура прибита к своему полю.
    const box = S.put(S.trail, x, y, `<rect x="-47" y="-47" width="94" height="94" fill="none" stroke="${INK}" stroke-width="12"/><rect x="-47" y="-47" width="94" height="94" fill="none" stroke="${LIME}" stroke-width="5"/>` + [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => `<rect x="${u * 47 - 8}" y="${v * 47 - 8}" width="16" height="16" fill="${LIME}" stroke="${INK}" stroke-width="3"/>`).join(''))
    T.show(box, t + 560, stay, 0, 120)
    T.at(box, 'scale', 0, '1.7 1.7').to(box, 'scale', t + 560, t + 630, '1 1', HIT)
    T.event(t + 600, 'sound', { kind: 'gravityLock' }).event(t + 625, 'sound', { kind: 'gravityLock' })
    // Запрет хода: перечёркнутая стрелка и «1» над фигурой.
    const no = S.put(S.air, Math.min(766, Math.max(34, x + 32)), Math.max(22, y - 38), circle(21, `fill="${GRAPH}" stroke="${LIME}" stroke-width="4"`) + shape('M-9 7L9 -7M1 -8H9V0', `fill="none" stroke="#fff" stroke-width="3.500"`) + shape('M-14 -14L14 14', `stroke="${LIME}" stroke-width="5"`) + `<rect x="10" y="4" width="18" height="18" rx="3" fill="${LIME}" stroke="${INK}" stroke-width="2.500"/>` + text('1', 14, `x="19" y="13" fill="${INK}"`))
    T.show(no, t + 650, stay, 0, 80)
    T.at(no, 'scale', 0, '2.2 2.2').to(no, 'scale', t + 650, t + 710, '1 1', HIT)
    T.event(t + 710, 'sound', { kind: 'stamp' })
    return tail(S, p, end, 180)
  },

  // ---------- поле тяжести ★ ----------
  // 0–240 общая рамка 2×2; 200–420 плита опускается в плоскость; 420 удар; 420–700 вдавливание и пыль по периметру;
  // 640 второй дожим; 760–1000 плита прозрачнеет, остаются штриховка, перечёркнутое взятие, «2»;
  // 1000–1260 знаки запрета на чужих фигурах внутри (королю — нет).
  gravity2(S, p, t) {
    const { T } = S, c = p.squares.map(s => S.c(s)), x = c.reduce((a, q) => a + q[0], 0) / 4, y = c.reduce((a, q) => a + q[1], 0) / 4, hit = t + 420, hit2 = t + 640, end = t + 1260, stay = end + (p.move ? 200 : 0)
    const inside = [...S.men.values()].filter(m => p.squares.includes(m.sq))
    // Рамка прочерчивается по кругу, уголки защёлкиваются.
    const frame = S.put(S.trail, x, y, `<rect x="-100" y="-100" width="200" height="200" fill="none" stroke="${INK}" stroke-width="11"/>`), frame2 = S.put(S.trail, x, y, `<rect x="-100" y="-100" width="200" height="200" fill="none" stroke="${LIME}" stroke-width="5" stroke-dasharray="800 900"/>`)
    T.show(frame, t, hit, 60, 60)
    T.show(frame2, t, hit, 0, 60)
    T.at(frame2.firstChild, 'strokeDashoffset', 0, 800).to(frame2.firstChild, 'strokeDashoffset', t, t + 200, 0)
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const k = S.put(S.air, x + u * 100, y + v * 100, shape(`M${-u * 24} ${v * 6}H${u * 6}V${-v * 24}`, `fill="none" stroke="${INK}" stroke-width="12" stroke-linejoin="round"`) + shape(`M${-u * 24} ${v * 6}H${u * 6}V${-v * 24}`, `fill="none" stroke="${LIME}" stroke-width="5" stroke-linejoin="round"`))
      T.show(k, t + 160, stay, 0, 120)
      T.at(k, 'translate', 0, px(u * 40, v * 40)).to(k, 'translate', t + 160, t + 230, px(0, 0), HIT)
    }
    T.event(t + 230, 'sound', { kind: 'gravityLock' })
    S.panel(t + 200, t + 820, LIME, -1)
    // Плита с тремя прорезями опускается «из камеры»; тень под ней растёт и темнеет.
    const slab = S.put(S.air, x, y, `<rect x="-98" y="-98" width="196" height="196" rx="5" fill="${LIME}" stroke="${GRAPH}" stroke-width="10"/><rect x="-92" y="-92" width="184" height="184" fill="url(#vs-lime)" opacity=".5"/>` + [-50, 0, 50].map(v => `<rect x="-62" y="${v - 9}" width="124" height="18" fill="${GRAPH}"/>`).join(''))
    T.show(slab, t + 200, null, 130)
    T.at(slab, 'scale', 0, '2.1 2.1').at(slab, 'translate', 0, px(0, -110)).to(slab, 'scale', t + 200, hit, '1 1', 'ease-in').to(slab, 'translate', t + 200, hit, px(0, 0), 'ease-in')
    T.to(slab, 'scale', hit + 60, hit2 - 60, '1.07 1.07', OUT).to(slab, 'scale', hit2 - 60, hit2, '.97 .97', HIT).to(slab, 'scale', hit2 + 60, t + 800, '1 1', OUT)
    // После удара плита просвечивает: видно, как фигуры под ней приседают.
    T.to(slab, 'opacity', hit + 70, hit + 200, .62).to(slab, 'opacity', t + 760, t + 900, .3).to(slab, 'opacity', t + 900, t + 1060, 0)
    const shade = S.put(S.trail, x, y, `<rect x="-104" y="-104" width="208" height="208" fill="${GRAPH}"/>`)
    T.show(shade, t + 200, hit, 130, 0, .45)
    T.at(shade, 'scale', 0, '.45 .45').to(shade, 'scale', t + 200, hit, '1 1', 'ease-in')
    rain(S, x, y, t + 220, hit, 12, 96, 13)
    T.event(t + 200, 'sound', { kind: 'gravityGrind', dur: 240 })
    // Удар: все четыре клетки вдавлены, фигуры приседают, пыль — только по периметру.
    S.ink(x, y, hit, { r: 96, color: LIME, lines: 28, dur: 85 })
    T.event(hit, 'sound', { kind: 'gravityThud' }).event(hit + 20, 'sound', { kind: 'gravityCrack' })
    const dent = S.put(S.ground, x, y, `<rect x="-100" y="-100" width="200" height="200" fill="${GRAPH}" opacity=".4"/>` + shape(tone(150, 15), `fill="${INK}" opacity=".28"`) + '<path d="M-100 -100H100L88 -88H-88V88L-100 100Z" fill="#000" opacity=".28"/>')
    T.show(dent, hit, stay, 130, 200)
    const lines = S.put(S.trail, x, y, shape(rays(150, 340, 30, 16, 10), `fill="${GRAPH}"`))
    T.show(lines, hit, hit + 160, 0, 90)
    const d = dice(19)
    for (const [k, at] of [[28, hit], [16, hit2]]) for (let i = 0; i < k; i++) {
      const side = i % 4, q = d(-100, 100), [u, v, a, b] = [[q, -100, 0, -1], [q, 100, 0, 1], [-100, q, -1, 0], [100, q, 1, 0]][side], el = S.put(S.air, x + u, y + v, circle(d(4, 9), `fill="${i % 5 ? STONE : LIME}"`))
      T.show(el, at + 2, at + 260, 0, 130)
      T.to(el, 'translate', at + 2, at + 260, px(a * d(26, 70) + d(-8, 8), b * d(26, 70) + d(-8, 8)), OUT)
    }
    for (const m of inside) {
      T.to(m.body, 'scale', hit - 15, hit + 5, '1.16 .72', HIT).to(m.body, 'scale', hit + 90, hit2 - 30, '1.06 .9', OUT)
      T.to(m.body, 'scale', hit2 - 10, hit2 + 10, '1.14 .76', HIT).to(m.body, 'scale', hit2 + 120, hit2 + 260, '1 1', OUT)
    }
    rings(S, x, y, hit + 5, 3, { r: 110, grow: 1.35, life: 300, ry: 1 })
    // Дожим: трещины бегут от углов квадрата к центру.
    T.event(hit2, 'sound', { kind: 'gravityThud', power: .6 }).event(hit2, 'quake', { stage: S, on: 'deco', amp: .03, dur: 160 })
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      // Начало координат в углу квадрата: трещина растёт из угла к середине.
      const pts = [[0, 0], [-u * 28 + 6 * v, -v * 24], [-u * 52, -v * 54 - 5 * u], [-u * 76 + 4, -v * 78]], d2 = path(pts).replace(/Z$/, ''), cr = S.put(S.ground, x + u * 98, y + v * 98, shape(d2, `fill="none" stroke="${INK}" stroke-width="6" stroke-linejoin="round"`) + shape(d2, `fill="none" stroke="${LIME}" stroke-width="2.200" stroke-linejoin="round"`))
      T.show(cr, hit2, stay, 0, 160)
      T.at(cr, 'scale', 0, '0 0').to(cr, 'scale', hit2, hit2 + 90, '1 1', OUT)
    }
    rings(S, x, y, hit2 + 5, 2, { r: 104, grow: 1.25, life: 240, ry: 1 })
    // Остаётся: штриховка, перечёркнутый знак взятия и счётчик «2».
    const mark = S.put(S.trail, x, y, `<rect x="-97" y="-97" width="194" height="194" fill="none" stroke="${GRAPH}" stroke-width="9"/><rect x="-97" y="-97" width="194" height="194" fill="none" stroke="${LIME}" stroke-width="4"/>` + shape(Array.from({ length: 9 }, (_, i) => { const k = -160 + i * 40; return `M${Math.max(-97, k - 97)} ${Math.min(97, k + 97)}L${Math.min(97, k + 97)} ${Math.max(-97, k - 97)}` }).join(''), `stroke="${GRAPH}" stroke-width="4" opacity=".45"`))
    T.show(mark, t + 780, stay, 130, 0)
    const no = S.put(S.air, x, y, circle(28, `fill="${GRAPH}" stroke="${LIME}" stroke-width="5"`) + shape('M-11 -11L11 11M11 -11L-11 11', 'stroke="#fff" stroke-width="6"') + shape('M-21 21L21 -21', `stroke="${LIME}" stroke-width="7"`))
    T.show(no, t + 860, stay, 0, 0)
    T.at(no, 'scale', 0, '2.4 2.4').to(no, 'scale', t + 860, t + 920, '1 1', HIT).at(no, 'rotate', 0, '-30deg').to(no, 'rotate', t + 860, t + 960, '0deg', OUT)
    T.event(t + 920, 'sound', { kind: 'stamp' })
    const count = S.put(S.air, Math.min(774, x + 100), Math.max(26, y - 100), `<rect x="-17" y="-17" width="34" height="34" rx="5" fill="${LIME}" stroke="${INK}" stroke-width="4"/>` + text('2', 22, `fill="${INK}"`))
    T.show(count, t + 960, stay, 0, 0)
    T.at(count, 'scale', 0, '0 0').to(count, 'scale', t + 960, t + 1020, '1 1', HIT)
    // Запрет на каждой чужой фигуре внутри: маленький перечёркнутый знак, по очереди. Король без метки.
    inside.filter(m => (m.ch < 'a' ? 'w' : 'b') !== p.c && m.ch.toLowerCase() !== 'k').forEach((m, i) => {
      const [mx, my] = S.c(m.sq), a = t + 1040 + i * 60, el = S.put(S.air, mx - 30, my - 32, circle(13, `fill="${GRAPH}" stroke="${LIME}" stroke-width="3"`) + shape('M-5 -5L5 5M5 -5L-5 5', 'stroke="#fff" stroke-width="3"') + shape('M-10 10L10 -10', `stroke="${LIME}" stroke-width="3.500"`))
      T.show(el, a, stay, 0, 0)
      T.at(el, 'scale', 0, '0 0').to(el, 'scale', a, a + 50, '1 1', HIT)
      T.event(a + 40, 'sound', { kind: 'gravityLock' })
      const halo = S.put(S.trail, mx, my, circle(38, `fill="none" stroke="${LIME}" stroke-width="4"`))
      T.show(halo, a, a + 200, 0, 120)
      T.at(halo, 'scale', 0, '.5 .5').to(halo, 'scale', a, a + 200, '1.4 1.4', OUT)
      S.T.at(m.body, 'translate', a, px(0, 3)).to(m.body, 'translate', a, a + 80, px(0, 0), OUT)
    })
    // Ударная звезда в центре плиты на кадре удара: мелкая, коротко.
    const st = S.put(S.air, x, y, shape(star(34, 11, 23, .5), `fill="${INK}"`) + shape(star(24, 11, 23, .5), 'fill="#fff"'))
    T.show(st, hit, hit + 60)
    return tail(S, p, end, 180)
  }
}

// Табличка после сцены: коротко и в две узкие строки — меньше закрывает фигуры.
export const words = {
  gravity0: () => ['Груз: ход —', 'до двух клеток'],
  gravity1: () => ['Якорь: фигура', 'стоит один ход'],
  gravity2: () => ['Поле тяжести:', 'не брать два хода']
}

export default { scenes, dur, words, sounds }

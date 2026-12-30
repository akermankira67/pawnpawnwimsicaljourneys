// Сцены: набор «Заряд» и его следствия: взрыв мины и тихое погасание.
// Каждая сцена: (S — сцена доски A, p — пункт плана, t — начало в мс, B — вторая доска или null, card — карточка соперника) → конец.
// Время — в мс сцены: каркас растягивает его в k раз и вставляет град ударов (S.smash), см. «API для авторов сцен» в docs/vfx-contract.md.
// Язык набора: кнопка-детонатор, запальный шнур с искрой, тиканье, накал фигуры, огненный шар, дым и выжженная клетка.
import { BODY, COAL, HIT, NS, OUT, ROSE, SOFT, TAU, angle, art, circle, clamp, crack, deg, dice, mid, n1, path, polar, poly, px, rays, seams, shape, star, tail, ticks, tone } from '../vfx-scenes.js'

// Длительности, мс: полная длина сцены с хвостом, без замаха и града. loud — по нему считается sceneTime,
// режим «пауза» останавливает часы у обеих программ. После выпуска изменение требует поднять PROTOCOL.
// Постановка в мс сцены: мина ~760 (+ход), подрыв ~1000, откат ~1420, взрыв ~1360 с ходом, погасание ~1050.
export const dur = {
  loud: { charge0: 2300, charge1: 2300, charge2: 3400, boom: 2300, boomQuiet: 1800 },
  full: { charge0: 1500, charge1: 1500, charge2: 2200, boom: 1700, boomQuiet: 1300 }
}

const INK = '#17111f', SMOKE = '#5a5062', ASH = '#8d8494'
const CELL = poly([[-50, -50], [50, -50], [50, 50], [-50, 50]])

// Свои голоса: треск шнура, тиканье взвода, глубокий взрыв, шипение осечки, перемотка назад.
export const sounds = {
  chargeFuse(out, at, e, { hiss }) {
    const len = Math.max(.12, (e.dur ?? 300) / 1000)
    hiss(out, at, { len, peak: .1, type: 'bandpass', f0: 2600, f1: 5200, q: 3, a: .02 })
    for (let i = 0; i < Math.round(len * 40); i++) hiss(out, at + Math.random() * len, { len: .012, peak: .14 + Math.random() * .1, type: 'highpass', f0: 3500, f1: 3500 })
  },
  chargeTick(out, at, e, { tone: tn }) {
    const i = e.i ?? 0
    tn(out, at, { f0: 1500 + i * 260, f1: 1100 + i * 200, len: .03, peak: .2, type: 'square' })
    tn(out, at + .004, { f0: 620 + i * 90, f1: 400, len: .06, peak: .22 })
  },
  chargeArm(out, at, e, { tone: tn, bell }) {
    tn(out, at, { f0: 880, len: .07, peak: .14, type: 'square' })
    tn(out, at + .09, { f0: 1320, len: .1, peak: .14, type: 'square' })
    bell(out, at + .09, 1760, .5, .05)
  },
  chargeBoom(out, at, e, { tone: tn, hiss }) {
    const p = e.power ?? 1
    tn(out, at, { f0: 85, f1: 22, len: 1.7, peak: 1 * p })
    tn(out, at, { f0: 48, f1: 19, len: 2.1, peak: .6 * p, type: 'triangle' })
    hiss(out, at, { len: .09, peak: .55 * p, type: 'highpass', f0: 5000, f1: 2000 })
    hiss(out, at, { len: 1.6, peak: .9 * p, type: 'lowpass', f0: 5200, f1: 70 })
    hiss(out, at + .15, { len: 2.2, peak: .35 * p, type: 'lowpass', f0: 380, f1: 60, a: .25 })
  },
  chargeFizzle(out, at, e, { tone: tn, hiss }) {
    hiss(out, at, { len: .75, peak: .2, type: 'bandpass', f0: 3000, f1: 500, q: 4, a: .02 })
    for (let i = 0; i < 6; i++) hiss(out, at + i * .07 + Math.random() * .03, { len: .02, peak: .16 - i * .02, type: 'highpass', f0: 3000, f1: 3000 })
    tn(out, at + .45, { f0: 320, f1: 90, len: .35, peak: .14, type: 'triangle' })
  },
  chargeRewind(out, at, e, { tone: tn, hiss }) {
    const len = Math.max(.15, (e.dur ?? 300) / 1000)
    tn(out, at, { f0: 1400, f1: 220, len, peak: .1, type: 'sawtooth', a: .02 })
    tn(out, at, { f0: 700, f1: 110, len, peak: .08, type: 'square', a: .02 })
    hiss(out, at, { len, peak: .12, type: 'bandpass', f0: 5000, f1: 600, q: 2, a: .02 })
  }
}

// ---------- приёмы набора ----------
const manAt = (S, s) => [...S.men.values()].find(m => m.sq === s)

// Запальный шнур: дуга a → b прочерчивается за t0…t1, по ней бежит искра (t1…t2), шнур сгорает за ней.
function fuse(S, a, b, t0, t1, t2, { bend = .32, seed = 1 } = {}) {
  const { T } = S, dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1
  let nx = -dy / L, ny = dx / L
  if (ny > 0) { nx = -nx; ny = -ny } // дуга выгибается вверх
  const c = [(a[0] + b[0]) / 2 + nx * L * bend, (a[1] + b[1]) / 2 + ny * L * bend]
  const pts = Array.from({ length: 25 }, (_, i) => { const k = i / 24, u = 1 - k; return [u * u * a[0] + 2 * u * k * c[0] + k * k * b[0], u * u * a[1] + 2 * u * k * c[1] + k * k * b[1]] })
  const acc = [0]
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  const len = acc.at(-1), d = 'M' + pts.map(q => q.map(n1).join(' ')).join('L'), dash = `stroke-dasharray="${n1(len)} ${n1(len + 40)}"`
  const pos = k => {
    const s = k * len, i = Math.max(1, acc.findIndex(v => v >= s)), f = (s - acc[i - 1]) / (acc[i] - acc[i - 1] || 1)
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f]
  }
  const el = S.put(S.trail, 0, 0, shape(d, `fill="none" stroke="${COAL}" stroke-width="9" stroke-linecap="round" ${dash}`) + shape(d, `fill="none" stroke="${ROSE}" stroke-width="4" stroke-linecap="round" ${dash}`))
  T.show(el, t0, t2 + 30, 0, 30)
  for (const ink of el.children) T.at(ink, 'strokeDashoffset', 0, len).to(ink, 'strokeDashoffset', t0, t1, 0, OUT).to(ink, 'strokeDashoffset', t1, t2, -len)
  const spark = S.put(S.air, 0, 0, shape(star(16, 8, seed, .38), `fill="#fff" stroke="${COAL}" stroke-width="3"`) + circle(5, `fill="${ROSE}"`))
  T.show(spark, t1, t2 + 20)
  T.run(spark, t1, t2, k => ({ translate: px(...pos(k)), rotate: `${Math.round(k * 540)}deg`, scale: k * 12 % 2 < 1 ? '1.15 1.15' : '.85 .85' }), 12)
  T.event(t1, 'sound', { kind: 'chargeFuse', dur: t2 - t1 })
  return pos
}
// Накал: розовая копия фигуры внутри её рисунка вспыхивает в такт тиканью и ярче с каждым тактом.
function glow(S, man, beats, t1) {
  if (!man) return
  const { T } = S, g = document.createElementNS(NS, 'g')
  g.innerHTML = art(man.ch, 'vs-rose')
  man.art.append(g)
  T.at(g, 'opacity', 0, 0)
  beats.forEach((b, i) => {
    T.at(g, 'opacity', b, .45 + .25 * i / Math.max(1, beats.length - 1)).to(g, 'opacity', b, b + 70, .12)
    T.to(man.body, 'scale', b, b + 30, `${n1(104 + 5 * i) / 100} ${n1(104 + 5 * i) / 100}`, HIT).to(man.body, 'scale', b + 30, b + 70, '1 1', OUT)
  })
  T.at(g, 'opacity', t1, 0)
}
// Огоньки обратного отсчёта: n ромбов горят и гаснут по одному. Возвращает моменты тиков.
function countdown(S, x, y, t0, step, n = 3) {
  const { T } = S, beats = []
  for (let i = 0; i < n; i++) {
    const el = S.put(S.air, x + (i - (n - 1) / 2) * 22, y, `<rect x="-7" y="-7" width="14" height="14" transform="rotate(45)" fill="${ROSE}" stroke="${COAL}" stroke-width="3.500"/><circle r="2.500" fill="#fff"/>`)
    const off = t0 + step * (n - i)
    T.show(el, t0, off + 40, 0, 40)
    T.at(el, 'scale', 0, '.2 .2').to(el, 'scale', t0, t0 + 60, '1 1', OUT).to(el, 'scale', off, off + 40, '1.6 .2', HIT)
    beats.push(off)
    T.event(off, 'sound', { kind: 'chargeTick', i })
  }
  return beats.sort((a, b) => a - b)
}
// Огненный шар: тёмная рваная звезда, розовая, белое ядро и полутон; растёт из точки и гаснет медленно.
function blast(S, [x, y], t, { r = 90, seed = 1, life = 560 } = {}) {
  const { T } = S, el = S.put(S.trail, x, y, shape(star(r, 15, seed, .62), `fill="${COAL}"`) + shape(star(r * .82, 15, seed + 1, .6), `fill="${ROSE}"`) + shape(tone(r * .8, 12, r * .34), `fill="${COAL}" opacity=".45"`) + shape(star(r * .48, 11, seed + 2, .55), 'fill="#fff"'))
  T.show(el, t, t + life, 0, life * .55)
  T.at(el, 'scale', 0, '.15 .15').to(el, 'scale', t, t + 170, '1 1', OUT).to(el, 'scale', t + 170, t + life, '1.3 1.3').at(el, 'rotate', 0, '0deg').to(el, 'rotate', t, t + life, '28deg', OUT)
  return el
}
// Ударное кольцо расходится до R.
function shock(S, [x, y], t0, t1, R = 230, w = 11, color = '#fff') {
  const el = S.put(S.trail, x, y, circle(40, `fill="none" stroke="${INK}" stroke-width="${w}"`) + circle(40, `fill="none" stroke="${color}" stroke-width="${n1(w / 2)}"`))
  S.T.show(el, t0, t1, 0, (t1 - t0) * .6)
  S.T.at(el, 'scale', 0, '.35 .35').to(el, 'scale', t0, t1, `${n1(R / 40)} ${n1(R / 40)}`, OUT)
}
// Лучи разлёта: острия у середины, концы далеко.
function burst(S, [x, y], t0, t1, seed = 3, R = 300) {
  const el = S.put(S.trail, x, y, shape(rays(46, R, 28, seed, 11), `fill="${INK}" opacity=".8"`) + shape(rays(60, R * .85, 12, seed + 1, 5), `fill="${ROSE}"`))
  S.T.show(el, t0, t1, 90, (t1 - t0) * .55)
  S.T.at(el, 'scale', 0, '.45 .45').to(el, 'scale', t0, t1, '1.2 1.2', OUT).to(el, 'rotate', t0, t1, '10deg')
}
// Клубы дыма поднимаются, растут и тают.
function smoke(S, x, y, t0, t1, n, seed, r = 40) {
  const { T } = S, d = dice(seed)
  for (let i = 0; i < n; i++) {
    const s0 = t0 + (t1 - t0) * .3 * i / n, z = d(14, 24), el = S.put(S.trail, x + d(-r, r), y + d(-r * .4, r * .4), circle(z, `fill="${SMOKE}" stroke="${INK}" stroke-width="3"`) + circle(z * .45, `fill="${ASH}"`, -z * .25, -z * .3))
    T.show(el, s0, t1, 90, (t1 - s0) * .55, .85)
    T.at(el, 'scale', 0, '.4 .4').to(el, 'scale', s0, t1, `${n1(d(1.5, 2.2))} ${n1(d(1.5, 2.2))}`, OUT).to(el, 'translate', s0, t1, px(d(-34, 34), -d(60, 130)), OUT)
  }
}
// Выжженная клетка: тёмная звезда, полутон и трещины точно в пределах поля.
function scorch(S, [x, y], t0, t1, seed) {
  const el = S.put(S.ground, x, y, `<g style="clip-path:${CELL}">${shape(star(66, 12, seed, .72), `fill="${COAL}" opacity=".8"`)}${shape(tone(60, 11, 6), `fill="${ROSE}" opacity=".55"`)}${shape(crack(50, 6, seed + 3, 6), `fill="none" stroke="${ROSE}" stroke-width="3.500" stroke-linejoin="round"`)}</g>`)
  S.T.show(el, t0, t1, 120, 200)
}
// Уголки на очищенной клетке: глаз сразу видит, какое поле опустело.
function corners(S, [x, y], t0, t1) {
  const d = 'M-46 -22V-46H-22M22 -46H46V-22M46 22V46H22M-22 46H-46V22'
  const el = S.put(S.air, x, y, shape(d, `fill="none" stroke="${INK}" stroke-width="12" stroke-linecap="square"`) + shape(d, `fill="none" stroke="${ROSE}" stroke-width="5" stroke-linecap="square"`))
  S.T.show(el, t0, t1, 60, 140)
  S.T.at(el, 'scale', 0, '1.5 1.5').to(el, 'scale', t0, t0 + 120, '1 1', OUT).to(el, 'scale', t0 + 160, t0 + 240, '1.08 1.08').to(el, 'scale', t0 + 240, t0 + 320, '1 1')
}
// Пломба мины: розовый кружок с белой точкой.
const SEAL = circle(12, `fill="${ROSE}" stroke="${COAL}" stroke-width="4"`) + circle(3.5, 'fill="#fff"')
// Кнопка падает «из камеры», вжимается, вокруг неё короткий знак щелчка.
function detonator(S, x, y, k, t0, press, t1) {
  const { T } = S, b = S.button(x, y, k)
  T.show(b.el, t0, t1, 0, 90)
  T.at(b.el, 'scale', 0, '2.2 2.2').to(b.el, 'scale', t0, t0 + 110, '1 1', HIT).to(b.el, 'scale', press, press + 30, '1.12 .9', HIT).to(b.el, 'scale', press + 30, press + 90, '1 1', OUT)
  b.press(press - 30, press)
  const zap = S.put(S.air, x, y + 4 * k, shape(star(24 * k, 9, 17, .45), `fill="#fff" stroke="${COAL}" stroke-width="4"`))
  T.show(zap, press, press + 70)
  T.at(zap, 'scale', 0, '.5 .5').to(zap, 'scale', press, press + 60, '1.3 1.3', OUT)
  T.event(press, 'sound', { kind: 'click' })
  return b
}

export const scenes = {
  // ---------- мина ----------
  // Владелец: 0–110 кнопка падает над пешкой; 150 щелчок; 180–420 шнур с искрой к пешке; 420 накал и кольца;
  // 490–590 три огонька — три хода соперника; 650 огоньки слетаются в пломбу; 690 пломба впечатывается.
  // Соперник: на доске ничего; на карточке щелчок, искра обегает рамку, три огонька. Одинаково для любой клетки.
  charge0(S, p, t, B, card) {
    const { T } = S, end = t + 760
    if (!p.own) {
      if (card) {
        card.click(t, t + 300)
        const { w, h } = card, r = h / 2, run = w - h, per = 2 * run + TAU * r
        // Точка на рамке карточки: прямые края и полукруги по длине обхода.
        const rim = k => {
          let s = k * per
          if (s < run) return [-run / 2 + s, -r - 3]
          s -= run
          if (s < Math.PI * r) { const a = -Math.PI / 2 + s / r; return [run / 2 + (r + 3) * Math.cos(a), (r + 3) * Math.sin(a)] }
          s -= Math.PI * r
          if (s < run) return [run / 2 - s, r + 3]
          s -= run
          const a = Math.PI / 2 + s / r
          return [-run / 2 + (r + 3) * Math.cos(a), (r + 3) * Math.sin(a)]
        }
        const spark = card.put(shape(star(9, 8, 5, .38), `fill="#fff" stroke="${COAL}" stroke-width="2"`) + circle(3, `fill="${ROSE}"`))
        T.show(spark, t + 200, t + 520, 0, 40)
        T.run(spark, t + 200, t + 520, k => ({ translate: px(...rim(k)), rotate: `${Math.round(k * 720)}deg` }), 16)
        T.event(t + 200, 'sound', { kind: 'chargeFuse', dur: 320 })
        for (let i = 0; i < 3; i++) {
          const el = card.put(`<rect x="-4.500" y="-4.500" width="9" height="9" transform="rotate(45)" fill="${ROSE}" stroke="${COAL}" stroke-width="2"/>`), on = t + 520 + i * 60
          T.show(el, on, end, 0, 90)
          T.at(el, 'translate', 0, px(w / 2 + 14 + i * 15, 0)).at(el, 'scale', 0, '.2 .2').to(el, 'scale', on, on + 60, '1 1', OUT)
          T.event(on, 'sound', { kind: 'chargeTick', i })
        }
        const halo = card.put(card.ring(4, ROSE))
        T.show(halo, t + 680, end, 0, 60)
        T.at(halo, 'scale', 0, '1 1').to(halo, 'scale', t + 680, end, `${n1((1 + 24 / w) * 100) / 100} ${n1((1 + 24 / h) * 100) / 100}`, OUT)
      }
      return tail(S, p, end)
    }
    const [x, y] = S.c(p.sq), man = manAt(S, p.sq), by = Math.max(66, y - 96)
    detonator(S, x, by, 1.25, t, t + 150, t + 520)
    fuse(S, [x + 14, by + 16], [x + 16, y + 26], t + 160, t + 220, t + 420, { bend: .5, seed: 9 })
    // Искра дошла: пешка вздрагивает и наливается цветом, кольца стягиваются к основанию.
    glow(S, man, [t + 420, t + 490, t + 540, t + 590], t + 700)
    T.event(t + 420, 'sound', { kind: 'chargeArm' })
    const dots = S.put(S.trail, x, y, `<g style="clip-path:${CELL}">${shape(tone(72, 12, 14), `fill="${ROSE}" opacity=".7"`)}</g>`)
    T.show(dots, t + 420, t + 640, 0, 140)
    T.at(dots.firstChild, 'scale', 0, '.4 .4').to(dots.firstChild, 'scale', t + 420, t + 640, '1.3 1.3', OUT)
    for (const q of [0, 1, 2]) {
      const r = S.put(S.air, x, y + 26, `<ellipse rx="26" ry="8" fill="none" stroke="${COAL}" stroke-width="7"/><ellipse rx="26" ry="8" fill="none" stroke="${ROSE}" stroke-width="3.500"/>`), s0 = t + 420 + q * 40
      T.show(r, s0, t + 700, 0, 60)
      T.at(r, 'scale', 0, '2 2').to(r, 'scale', s0, s0 + 140, '1 1', OUT).to(r, 'translate', s0 + 140, t + 690, px(0, -12), 'ease-in').to(r, 'scale', t + 640, t + 700, '.2 .2', 'ease-in')
    }
    // Три огонька — три хода соперника — слетаются в пломбу.
    for (let i = 0; i < 3; i++) {
      const on = t + 490 + i * 50, el = S.put(S.air, x + (i - 1) * 22, Math.max(18, y - 46), `<rect x="-7" y="-7" width="14" height="14" transform="rotate(45)" fill="${ROSE}" stroke="${COAL}" stroke-width="3.500"/><circle r="2.500" fill="#fff"/>`)
      const [dx, dy] = [-(i - 1) * 22, y + 14 - Math.max(18, y - 46)]
      T.show(el, on, t + 700, 0, 30)
      T.at(el, 'scale', 0, '.2 .2').to(el, 'scale', on, on + 60, '1.2 1.2', OUT).to(el, 'translate', t + 640, t + 700, px(dx, dy), 'ease-in').to(el, 'scale', t + 640, t + 700, '.3 .3', 'ease-in')
      T.event(on, 'sound', { kind: 'chargeTick', i })
    }
    const seal = S.put(S.air, x, y + 14, SEAL)
    T.show(seal, t + 690, end + (p.move ? 200 : 0), 0, 60)
    T.at(seal, 'scale', 0, '2.4 2.4').to(seal, 'scale', t + 690, t + 730, '1 1', HIT)
    T.event(t + 730, 'sound', { kind: 'stamp' })
    return tail(S, p, end)
  },

  // ---------- подрыв ----------
  // 0–170 кнопка между пешками; 150–400 два шнура с искрами; 170–470 отсчёт «три — два — один» и накал;
  // 400–520 половины кольца смыкаются; 520 град волн; затем огненный шар, кольца, осколки, дым и выжженные клетки.
  charge1(S, p, t) {
    const { T } = S, [a, b] = p.pair, A = S.c(a.sq), B = S.c(b.sq), M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], an = deg(angle(A, B)), hit = t + 520, end = t + 1000
    const up = M[1] > 200, bx = clamp(M[0], 60, 740), by = up ? M[1] - 86 : M[1] + 96
    detonator(S, bx, by, 1.3, t, t + 140, t + 560)
    for (const [q, i] of [[A, 0], [B, 1]]) fuse(S, [bx + (i ? 16 : -16), by + 14], [q[0], q[1] + (up ? -30 : 30)], t + 150, t + 220, t + 400, { bend: .25, seed: 30 + i })
    const beats = countdown(S, bx, up ? Math.max(16, by - 50) : Math.min(784, by + 40), t + 170, 90)
    for (const m of [a, b]) glow(S, S.men.get(m.id), beats, hit)
    // Две половины одного кольца поворачиваются и смыкаются между пешками.
    for (const [q, k] of [[A, 0], [B, 180]]) {
      const el = S.put(S.trail, ...q, `<path d="M0 -44A44 44 0 0 0 0 44" fill="none" stroke="${COAL}" stroke-width="17"/><path d="M0 -44A44 44 0 0 0 0 44" fill="none" stroke="${ROSE}" stroke-width="9"/><path d="M0 -44A44 44 0 0 0 0 44" fill="none" stroke="#fff" stroke-width="2.500"/>`, an + k)
      T.show(el, t + 400, hit + 5)
      T.at(el, 'rotate', 0, '-120deg').to(el, 'rotate', t + 400, t + 470, '0deg', OUT).to(el, 'translate', t + 470, hit, px(Math.hypot(M[0] - A[0], M[1] - A[1]) * .55, 0), HIT)
    }
    S.smash([a.id, b.id], hit, null, true)
    // Взрыв: шар между пешками, кольца и лучи; каждая пешка горит в своей клетке и разлетается.
    // Всё после града — не раньше hit + 5: момент hit на шкале приходится на начало града.
    T.event(hit + 5, 'sound', { kind: 'chargeBoom', power: .85 })
    blast(S, M, hit + 5, { r: 92, seed: 41 })
    burst(S, M, hit + 5, hit + 300, 43, 280)
    shock(S, M, hit + 5, hit + 420, 240)
    shock(S, M, hit + 70, hit + 520, 170, 8, ROSE)
    S.ink(...M, hit + 10, { r: 62, color: ROSE, lines: 24, dur: 90, core: false })
    T.event(hit + 140, 'quake', { stage: S, on: 'deco', amp: .04, dur: 260 })
    for (const [m, i] of [[a, 1], [b, 2]]) {
      S.off(m.id, hit + 5)
      // Вспышка занимает ровно клетку пешки и соседей не задевает.
      const back = S.put(S.trail, ...S.c(m.sq), `<g style="clip-path:${CELL}"><rect x="-50" y="-50" width="100" height="100" fill="${ROSE}"/>${shape(tone(76, 13, 40), `fill="${COAL}"`)}${shape(star(56, 11, 33 + i, .78), `fill="#fff" stroke="${COAL}" stroke-width="5"`)}</g>`)
      T.show(back, hit + 5, hit + 90)
      const sil = S.ghost(m.ch, m.sq, 'vs-hollow', S.air), hatch = S.put(S.air, ...S.c(m.sq), mid(`<g transform="translate(2.4 2.4) scale(.952)" style="clip-path:path('${BODY[m.ch.toLowerCase()]}') view-box"><g transform="translate(50 58)">${shape(rays(5, 62, 16, 40 + i, 7), `fill="${COAL}"`)}</g></g>`))
      T.show(sil, hit + 5, hit + 90)
      T.show(hatch, hit + 5, hit + 90)
      const bits = S.shards(m.ch, m.sq, 'vs-ink')
      for (const { el } of bits) S.trail.append(el.parentNode) // пыль ложится под соседние фигуры
      S.scatter(bits, hit + 90, hit + 420, 70, 50 + i)
      S.dust(...S.c(m.sq), 18, hit + 90, hit + 440, { color: COAL, r: 60, size: 6, fall: 10, seed: 60 + i, layer: S.trail })
      S.dust(...S.c(m.sq), 10, hit + 90, hit + 480, { color: ROSE, r: 90, size: 5, fall: -70, seed: 70 + i, gems: true })
      scorch(S, S.c(m.sq), hit + 120, end, 80 + i)
      corners(S, S.c(m.sq), hit + 520, end)
    }
    smoke(S, ...M, hit + 180, end, 7, 90, 50)
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]), arc = S.put(S.trail, ...A, shape(`M0 20Q${n1(len / 2)} -58 ${n1(len)} 20`, `fill="none" stroke="${SMOKE}" stroke-width="9" stroke-linecap="round" opacity=".75"`), an)
    T.show(arc, hit + 200, end, 90, 160)
    T.to(arc, 'translate', hit + 200, end, px(0, -18))
    return end
  },

  // ---------- откат ----------
  // 0–200 большая кнопка; 100–440 циферблат вырастает из последнего действия и встаёт в середину; 220–1000 стрелки
  // и спицы крутятся назад; 260–910 ходы отматываются в обратном порядке со следами; 930 кадры истории сгорают;
  // 1040 циферблат схлопывается; затем новый ход с ударом.
  charge2(S, p, t) {
    const { T } = S, last = p.undo[0].moved[0] ?? p.undo[1]?.moved[0], [ox, oy] = last ? S.c(last.to) : [400, 400], end = t + 1180
    S.panel(t + 90, end - 30, ROSE)
    detonator(S, clamp(ox, 70, 730), clamp(oy, 90, 700), 1.9, t, t + 130, t + 260)
    T.event(t + 220, 'sound', { kind: 'chargeRewind', dur: 760 })
    // Белый диск вырастает из последнего действия и становится циферблатом, стрелки идут назад.
    const R = 330, face = S.put(S.ground, ox, oy, circle(R, `fill="#fff" stroke="${ROSE}" stroke-width="20" opacity=".93"`) + circle(R - 26, `fill="none" stroke="${COAL}" stroke-width="4"`) + shape(tone(R - 60, 26, 130), `fill="${ROSE}" opacity=".45"`))
    T.show(face, t + 100, end, 0, 80)
    T.at(face, 'scale', 0, '0 0').to(face, 'scale', t + 100, t + 220, '1 1', OUT).to(face, 'translate', t + 220, t + 440, px(400 - ox, 400 - oy), SOFT).to(face, 'scale', t + 1040, end, '0 0', HIT)
    // Деления и спицы перемотки крутятся против часовой.
    const dial = S.put(S.ground, 400, 400, shape(ticks(R - 30, 60, 17), `fill="none" stroke="${COAL}" stroke-width="6"`))
    T.show(dial, t + 300, t + 1040, 160, 60)
    T.to(dial, 'rotate', t + 300, t + 1040, '-240deg', 'cubic-bezier(.3,0,.5,1)')
    const spin = S.put(S.ground, 400, 400, shape(rays(70, 280, 30, 61, 9), `fill="${COAL}" opacity=".28"`) + shape(rays(90, 260, 10, 62, 4), `fill="${ROSE}" opacity=".7"`))
    T.show(spin, t + 260, t + 1040, 180, 120)
    T.to(spin, 'rotate', t + 260, t + 1040, '-420deg', 'cubic-bezier(.4,0,.6,1)')
    for (const [len, w, turn, color] of [[190, 17, -330, COAL], [275, 10, -1440, COAL], [250, 4, -2520, ROSE]]) {
      const hand = S.put(S.ground, 400, 400, shape(path([[-w, 26], [-w * .5, -len], [0, -len - 26], [w * .5, -len], [w, 26]]), `fill="${color}"`))
      T.show(hand, t + 210, t + 1040, 80, 40)
      T.to(hand, 'rotate', t + 220, t + 1000, `${turn}deg`, 'cubic-bezier(.3,0,.4,1)')
    }
    const hub = S.put(S.ground, 400, 400, circle(22, `fill="${COAL}" stroke="${ROSE}" stroke-width="6"`) + shape('M-4 -12L-16 0L-4 12ZM12 -12L0 0L12 12Z', 'fill="#fff"'))
    T.show(hub, t + 220, t + 1040, 60, 40)
    T.run(hub, t + 300, t + 1000, k => ({ scale: k * 8 % 2 < 1 ? '1.15 1.15' : '1 1' }), 8)
    // Сначала ответ соперника, затем прежний ход владельца: в обратном порядке. За фигурой — цепочка следов.
    const span = 650 / p.undo.length
    p.undo.forEach((u, i) => {
      const t0 = t + 260 + span * i, t1 = t0 + span * .82
      T.event(t0, 'sound', { kind: 'swish', dur: span * .6 })
      for (const m of u.moved) {
        S.man(m.id, m.ch, m.from)
        const a = S.c(m.to), b = S.c(m.from), line = S.line(a, b, `stroke="${COAL}" stroke-width="7" stroke-dasharray="3 14"`)
        T.show(line.el, t0, t1 + 40, 0, 60)
        S.slide(m.id, m.to, t0 + span * .2, t1, SOFT)
        for (const [k, o] of [[.3, .25], [.55, .35], [.8, .45]]) {
          const g = S.put(S.trail, a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, mid(art(m.ch, 'vs-rose')))
          const at = t0 + span * (.2 + .6 * k)
          T.show(g, at, t1 + 90, 0, 90, o)
        }
        const head = S.put(S.air, ...b, shape('M0 -18L-22 0L0 18Z', `fill="${ROSE}" stroke="${COAL}" stroke-width="4"`), deg(angle(a, b)) + 180)
        T.show(head, t0, t1, 30, 40)
        T.show(S.ghost(m.ch, m.from, 'vs-rose'), t0 + span * .25, t1 + 60, 0, 90, .55)
        if (m.as !== m.ch) S.turn(m.id, m.as, t0 + span * .2)
      }
      for (const b of u.back) {
        const m = S.man(b.id, b.ch, b.sq), bits = S.shards(b.ch, b.sq), d = dice(90 + i)
        for (const { el, dx, dy } of bits) {
          const a = Math.atan2(dy, dx) + d(-.5, .5), q = d(60, 100)
          T.show(el, t0, t1, 30, 0)
          T.at(el, 'translate', 0, px(Math.cos(a) * q, Math.sin(a) * q + 14)).to(el, 'translate', t0, t1, px(0, 0), 'ease-in')
          T.at(el, 'rotate', 0, `${n1(d(-160, 160))}deg`).to(el, 'rotate', t0, t1, '0deg', 'ease-in')
        }
        S.on(b.id, t1)
        T.at(m.body, 'scale', t1, '1.15 .85').to(m.body, 'scale', t1, t1 + 60, '1 1', OUT)
        S.ink(...S.c(b.sq), t1, { r: 44, color: ROSE, lines: 12, dur: 70, core: false })
      }
      for (const g of u.gone) S.off(g.id, t0 + span * .3)
    })
    // Два отброшенных кадра истории сгорают по краям.
    p.undo.slice(0, 2).forEach((u, i) => {
      const card = 130, x = 315 + i * 170, y = 400, d = dice(77 + i), edge = k => Array.from({ length: 22 }, (_, j) => { const a = TAU * j / 22, s = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))); return polar(card / 2 / s * k * d(.86, 1.04), a) })
      const face = S.put(S.air, x, y, `<g>${shape(path(edge(1.12)), `fill="${COAL}"`)}${shape(path(edge(1.05)), `fill="${ROSE}"`)}</g><g><g transform="translate(${-card / 2} ${-card / 2}) scale(${card / 800})">${S.sheet([], (u.moved[0] ? [u.moved[0].from, u.moved[0].to] : []).map(s => { const [q, w] = S.c(s); return `<rect x="${q - 50}" y="${w - 50}" width="100" height="100" fill="${ROSE}"/>` }).join(''))}</g></g>`)
      T.show(face, t + 930, end + 20, 30, 40)
      T.at(face, 'scale', 0, '1.4 1.4').to(face, 'scale', t + 930, t + 990, '1 1', OUT).to(face, 'scale', t + 1000, end + 20, '.5 .5', 'ease-in').to(face, 'rotate', t + 940, end + 20, `${i ? 16 : -16}deg`)
      T.at(face.children[1], 'clipPath', 0, poly(edge(1.3))).to(face.children[1], 'clipPath', t + 980, end, poly(edge(.05)), 'ease-in')
      S.dust(x, y, 12, t + 1000, end + 60, { color: i ? ROSE : COAL, r: 100, r0: 50, size: 5, fall: -40, seed: 80 + i })
    })
    T.event(t + 980, 'sound', { kind: 'chargeFuse', dur: 200 })
    if (!p.move) return end
    const m = p.move, to = m.exit ?? m.to
    S.streak(m.from, to, end + 60, end + 230, ROSE, 22)
    const stop = S.move(m, end + 30, 110, HIT)
    S.ink(...S.c(to), end + 140, { r: 56, color: ROSE, lines: 16, dur: 80 })
    return Math.max(stop + 40, end + 200)
  },

  // ---------- взрыв ----------
  // Ход; 0–260 мина проявляется: пломба выскакивает, кнопка вжимается сама, искра к жертве, три тика накала;
  // 260 град волн; затем огненный шар, лучи, кольца, осколки обеих фигур, дым, выжженные клетки и уголки.
  boom(S, p, t) {
    if (p.move) t = S.move(p.move, t, 150)
    const { T } = S, [A, V] = p.cells, a = S.c(A), v = S.c(V), split = A !== V, by = S.men.get(p.by.id), vic = S.men.get(p.victim.id), hit = t + 260, end = hit + 950
    const c = split ? [(a[0] + v[0]) / 2, (a[1] + v[1]) / 2] : a
    // Мина проявляется: пломба выскакивает из-под жертвы и кнопка утапливается сама.
    const seal = S.put(S.air, v[0] + 26, v[1] - 28, SEAL)
    T.show(seal, t, hit + 10)
    T.at(seal, 'scale', 0, '2.6 2.6').to(seal, 'scale', t, t + 50, '1.2 1.2', HIT).to(seal, 'scale', t + 160, hit, '1.8 1.8', 'ease-in')
    T.event(t + 50, 'sound', { kind: 'stamp' })
    const up = v[1] > 200, bx = clamp(v[0] + (v[0] > 600 ? -70 : 70), 50, 750), byy = up ? v[1] - 70 : v[1] + 80
    detonator(S, bx, byy, 1.05, t + 20, t + 110, hit)
    fuse(S, [bx, byy + (up ? 12 : -12)], [v[0] + 22, v[1] - 22], t + 100, t + 130, t + 250, { bend: .3, seed: 12 })
    const beats = [t + 120, t + 155, t + 190]
    beats.forEach((b, i) => T.event(b, 'sound', { kind: 'chargeTick', i }))
    glow(S, vic, beats, hit)
    glow(S, by, beats, hit)
    if (split) {
      const pts = `M${v.join(' ')}L${n1((v[0] * 2 + a[0]) / 3 + 12)} ${n1((v[1] * 2 + a[1]) / 3 + 12)}L${n1((v[0] + a[0] * 2) / 3 - 12)} ${n1((v[1] + a[1] * 2) / 3 - 10)}L${a.join(' ')}`
      const jag = S.put(S.air, 0, 0, shape(pts, `fill="none" stroke="${COAL}" stroke-width="13" stroke-linejoin="round"`) + shape(pts, 'fill="none" stroke="#fff" stroke-width="5"'))
      T.show(jag, t + 180, hit + 160)
    }
    S.smash([p.victim.id, p.by.id], hit, null, true)
    for (const s of p.cells) S.mute(s, hit)
    // Огненный шар, лучи и три кольца; тряска декоративных слоёв волной.
    T.event(hit + 5, 'sound', { kind: 'chargeBoom' })
    T.event(hit + 110, 'sound', { kind: 'shatter' })
    blast(S, c, hit + 20, { r: 112, seed: 52, life: 640 })
    blast(S, c, hit + 140, { r: 70, seed: 57, life: 480 })
    burst(S, c, hit + 20, hit + 380, 53, 360)
    shock(S, c, hit + 20, hit + 520, 330, 13)
    shock(S, c, hit + 90, hit + 620, 240, 9, ROSE)
    shock(S, c, hit + 180, hit + 720, 160, 6)
    S.ink(...c, hit + 30, { r: 80, color: ROSE, lines: 28, dur: 90, core: false })
    T.event(hit + 160, 'quake', { stage: S, on: 'deco', amp: .04, dur: 380 })
    // Чёрные силуэты с белыми трещинами изнутри; первой вспыхивает пешка, фигуры разлетаются.
    const pos = [[p.victim, v, hit], [p.by, a, hit + (split ? 90 : 70)]]
    pos.forEach(([m, q, t0], i) => {
      const man = m.id === p.by.id ? by : vic
      if (man) {
        const g = document.createElementNS(NS, 'g')
        g.innerHTML = art(m.ch, 'vs-ink') + seams(m.ch, '#fff', 'none')
        man.art.append(g)
        T.at(man.art.firstChild, 'opacity', hit, 0).at(g, 'opacity', 0, 0).at(g, 'opacity', hit, 1)
        T.to(man.body, 'scale', t0, t0 + 70, '1.18 1.18')
      }
      const flash = S.put(S.trail, ...q, shape(star(split || !i ? 70 : 74, 14, 44 + i, .6), `fill="${i ? ROSE : '#fff'}" stroke="${COAL}" stroke-width="8"`) + shape(rays(84, 150, 20, 46 + i, 7), `fill="${COAL}"`))
      T.show(flash, t0 + 40, t0 + 115)
      S.off(m.id, t0 + 110)
      S.scatter(S.shards(m.ch, split ? m.sq : A, 'vs-ink'), t0 + 110, t0 + 560, 130, 45 + i)
      S.dust(...q, 16, t0 + 110, t0 + 600, { color: i ? COAL : ROSE, r: 110, size: 7, seed: 48 + i, gems: !i })
    })
    S.dust(...c, 16, hit + 120, hit + 800, { color: ROSE, r: 150, size: 6, fall: -110, seed: 59, gems: true })
    smoke(S, ...c, hit + 220, end, 9, 95, 55)
    // Клетки выгорели; контур складывается внутрь и оставляет уголки на опустевших полях.
    for (const [q, i] of (split ? [v, a] : [a]).map((q, i) => [q, i])) {
      scorch(S, q, hit + 120, end, 70 + i)
      const out = S.put(S.air, ...q, shape(star(56, 12, 52, .72), `fill="none" stroke="${COAL}" stroke-width="12"`) + shape(star(56, 12, 52, .72), `fill="none" stroke="${ROSE}" stroke-width="6"`))
      T.show(out, hit + 420, hit + 700, 0, 40)
      T.at(out, 'scale', 0, '1.3 1.3').to(out, 'scale', hit + 450, hit + 700, '0 0', 'ease-in').to(out, 'rotate', hit + 450, hit + 700, '90deg', 'ease-in')
      corners(S, q, hit + 640, end)
    }
    return end
  },

  // ---------- погасание ----------
  // Ход короля; 0–90 пломба выскакивает; 60–240 кнопка, щелчок впустую, второй щелчок; 240–420 искра бежит и
  // захлёбывается; 520 пломба трескается пополам и падает, крестик; дым завивается; король облегчённо выпрямляется.
  boomQuiet(S, p, t) {
    if (p.move) t = S.move(p.move, t, 150)
    const { T } = S, [x, y] = S.c(p.cells[0]), man = manAt(S, p.cells[0]), end = t + 900
    const sx = clamp(x + 30, 20, 780), sy = clamp(y - 32, 20, 780)
    const up = y > 200, bx = clamp(x + (x > 600 ? -72 : 72), 50, 750), by = up ? y - 66 : y + 76
    detonator(S, bx, by, 1, t + 60, t + 210, t + 560)
    const b2 = S.put(S.air, bx, by, shape(star(14, 7, 23, .45), `fill="${ASH}" stroke="${COAL}" stroke-width="3"`))
    T.show(b2, t + 330, t + 380)
    T.event(t + 330, 'sound', { kind: 'click', soft: true })
    // Половинки пломбы: сначала целая, потом трескается и падает.
    const halves = [-1, 1].map(s => {
      const el = S.put(S.air, sx, sy, `<g style="clip-path:${poly(s < 0 ? [[-20, -20], [2, -20], [-3, 0], [3, 20], [-20, 20]] : [[2, -20], [20, -20], [20, 20], [3, 20], [-3, 0]])}">${SEAL}</g>`)
      T.show(el, t, t + 820, 0, 160)
      T.at(el, 'scale', 0, '2.4 2.4').to(el, 'scale', t, t + 90, '1.3 1.3', HIT).to(el, 'scale', t + 400, t + 520, '1 1')
      T.to(el, 'translate', t + 520, t + 820, px(s * 26, 54), 'ease-in').to(el, 'rotate', t + 520, t + 820, `${s * 70}deg`, 'ease-in')
      return el
    })
    T.event(t + 90, 'sound', { kind: 'stamp' })
    const pos = fuse(S, [bx, by + (up ? 12 : -12)], [sx, sy], t + 200, t + 240, t + 420, { bend: .35, seed: 14 })
    // Искра захлёбывается у пломбы: дёргается, сжимается и гаснет.
    const dying = S.put(S.air, ...pos(1), shape(star(14, 8, 15, .4), `fill="#fff" stroke="${COAL}" stroke-width="3"`))
    T.show(dying, t + 420, t + 540, 0, 60)
    T.run(dying, t + 420, t + 540, k => ({ scale: `${n1((1 - k) * (k * 10 % 2 < 1 ? 1.2 : .6) * 100) / 100} ${n1((1 - k) * (k * 10 % 2 < 1 ? 1.2 : .6) * 100) / 100}`, rotate: `${Math.round(k * 300)}deg` }), 10)
    T.event(t + 380, 'sound', { kind: 'chargeFizzle' })
    const cross = S.put(S.air, sx, sy, shape('M-11 -11L11 11M11 -11L-11 11', `stroke="${COAL}" stroke-width="9" stroke-linecap="round"`) + shape('M-11 -11L11 11M11 -11L-11 11', 'stroke="#fff" stroke-width="4" stroke-linecap="round"'))
    T.show(cross, t + 520, end, 0, 120)
    T.at(cross, 'scale', 0, '2 2').to(cross, 'scale', t + 520, t + 570, '1 1', HIT)
    // Дым завивается вверх серыми клубами, пепел осыпается.
    smoke(S, sx, sy, t + 480, end, 6, 77, 14)
    S.dust(sx, sy, 8, t + 520, t + 820, { color: ASH, r: 30, fall: 40, size: 4, seed: 78 })
    // Король жив: пружинит и выпрямляется, вокруг — бледное кольцо полутона.
    if (man) T.to(man.body, 'scale', t + 540, t + 600, '1.08 .9', HIT).to(man.body, 'scale', t + 600, t + 720, '1 1', OUT)
    const calm = S.put(S.trail, x, y, shape(tone(70, 13, 34), `fill="${ASH}" opacity=".55"`))
    T.show(calm, t + 560, end, 120, 160)
    T.at(calm, 'scale', 0, '.6 .6').to(calm, 'scale', t + 560, end, '1.15 1.15', OUT)
    return end
  }
}

export const words = {
  charge1: () => ['Подрыв: обе пешки', 'сняты с доски'],
  charge2: () => ['Откат: прошлый ход отменён,', 'сыгран другой'],
  boom: () => 'Мина взорвалась: сняты обе фигуры',
  boomQuiet: () => 'Мина погасла без взрыва'
}

export default { scenes, dur, words, sounds }

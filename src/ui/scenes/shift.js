// Сцены: набор «Сдвиг».
// Каждая сцена: (S — сцена доски A, p — пункт плана, t — начало в мс, B — вторая доска или null, card — карточка соперника) → конец.
// Время — в мс сцены: каркас растягивает его в k раз и вставляет град ударов (S.smash), см. «API для авторов сцен» в docs/vfx-contract.md.
// Язык набора: клетка складывается гармошкой, фигура прыгает по дуге над препятствием, ткань доски рвётся и сшивается;
// стяжка — полосатый ремень с храповиком, который подтягивает фигуру щелчками.
import { COBALT, HIT, MILK, OUT, SOFT, TAU, angle, art, circle, clamp, deg, dice, gear, grooves, mid, n1, path, pleat, poly, px, rays, room, shape, star, tail, tone } from '../vfx-scenes.js'

// Длительности, мс: полная длина сцены с хвостом, без замаха и града. loud — по нему считается sceneTime,
// режим «пауза» останавливает часы у обеих программ. После выпуска изменение требует поднять PROTOCOL.
// Постановка в мс сцены: пропуск ~900, стяжка ~760 (+ход), разрыв ~1250; в loud это ×1,6 плюс замах.
export const dur = {
  loud: { shift0: 2300, shift1: 2300, shift2: 3400 },
  full: { shift0: 1400, shift1: 1500, shift2: 2100 }
}

const INK = '#17111f'

// Свои голоса: хлопок складки, взлёт, приземление, храповик, щелчок стяжки и треск рвущейся ткани.
export const sounds = {
  shiftFold(out, at, e, { hiss }) {
    hiss(out, at, { len: .11, peak: .3, type: 'bandpass', f0: 700, f1: 1900, q: .9 })
    hiss(out, at + .06, { len: .09, peak: .24, type: 'bandpass', f0: 1100, f1: 2600, q: 1.1 })
  },
  shiftLeap(out, at, e, { tone: tn, hiss }) {
    const len = Math.max(.15, (e.dur ?? 250) / 1000)
    tn(out, at, { f0: 220, f1: 700, len: len * .6, peak: .16, type: 'triangle', a: .02 })
    hiss(out, at, { len, peak: .22, type: 'bandpass', f0: 600, f1: 2800, q: 1.3, a: len * .4 })
  },
  shiftLand(out, at, e, { tone: tn, hiss }) {
    const p = e.power ?? 1
    tn(out, at, { f0: 150, f1: 48, len: .3, peak: .7 * p })
    tn(out, at, { f0: 2200, f1: 900, len: .025, peak: .14 * p, type: 'square' })
    hiss(out, at, { len: .12, peak: .4 * p, type: 'lowpass', f0: 2600, f1: 300 })
  },
  shiftRatchet(out, at, e, { tone: tn, hiss }) {
    const i = e.i ?? 0
    tn(out, at, { f0: 2600 - i * 200, f1: 1500, len: .02, peak: .2, type: 'square' })
    tn(out, at + .005, { f0: 520 + i * 60, f1: 300, len: .05, peak: .22 })
    hiss(out, at, { len: .03, peak: .12, type: 'highpass', f0: 3000, f1: 3000 })
  },
  shiftSnap(out, at, e, { tone: tn, hiss }) {
    tn(out, at, { f0: 1800, f1: 600, len: .04, peak: .25, type: 'square' })
    tn(out, at, { f0: 180, f1: 60, len: .22, peak: .6 })
    hiss(out, at, { len: .07, peak: .3, type: 'bandpass', f0: 1500, f1: 700, q: 1 })
  },
  shiftRip(out, at, e, { hiss }) {
    const len = Math.max(.15, (e.dur ?? 300) / 1000), n = Math.round(len * 45)
    for (let i = 0; i < n; i++) hiss(out, at + len * i / n + Math.random() * .006, { len: .016, peak: .18 + .14 * Math.random(), type: 'bandpass', f0: 1200 + Math.random() * 2600, f1: 900, q: 2.5 })
    hiss(out, at, { len, peak: .1, type: 'highpass', f0: 1800, f1: 4000, a: len * .3 })
  }
}

// ---------- приёмы набора ----------
const ease = k => k * k * (3 - 2 * k)
// Высота дуги: у верхнего края ниже, чтобы фигура не вылетела за доску.
const lift = (a, b, len) => Math.max(22, Math.min(clamp(46 + len * .2, 60, 130), Math.min(a[1], b[1]) - 56))

// Прыжок по дуге a → b: корень фигуры идёт по прямой, подъём — вверх по экрану; тень и следы остаются на доске.
function leap(S, m, a, b, t0, t1, h, seed = 1) {
  const { T } = S, at = k => [a[0] + (b[0] - a[0]) * ease(k), a[1] + (b[1] - a[1]) * ease(k)]
  T.run(m.root, t0, t1, k => ({ translate: px(at(k)[0] - 50, at(k)[1] - 50) }), 12)
  T.run(m.lift, t0, t1, k => ({ translate: px(0, -h * Math.sin(Math.PI * k)) }), 12)
  T.run(m.body, t0, t1, k => ({ rotate: `${n1(Math.sin(TAU * k) * -8 * Math.sign(b[0] - a[0] || 1))}deg` }), 8)
  // Тень на доске: под вершиной дуги меньше и бледнее.
  const shade = S.put(S.trail, 0, 0, `<ellipse rx="36" ry="12" fill="${INK}"/>`)
  T.show(shade, t0, t1 + 20, 0, 40, .45)
  T.run(shade, t0, t1, k => ({ translate: px(at(k)[0], at(k)[1] + 34), scale: `${n1((1 - .45 * Math.sin(Math.PI * k)) * 100) / 100} ${n1((1 - .45 * Math.sin(Math.PI * k)) * 100) / 100}` }), 12)
  // Цепочка следов по дуге.
  for (const [k, o] of [[.2, .3], [.38, .4], [.56, .5], [.74, .6]]) {
    const [x, y] = at(k), g = S.put(S.trail, x, y - h * Math.sin(Math.PI * k), mid(art(m.ch, 'vs-cobalt')))
    const s0 = t0 + (t1 - t0) * k
    T.show(g, s0, s0 + 190, 0, 150, o)
  }
  T.event(t0, 'sound', { kind: 'shiftLeap', dur: t1 - t0 })
  return at
}
// Пунктир дуги: точки ложатся по траектории одна за другой, держатся и гаснут.
function arcLine(S, a, b, h, t0, t1, t2) {
  const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - h * 2]
  for (let i = 1; i < 12; i++) {
    const k = i / 12, u = 1 - k, x = u * u * a[0] + 2 * u * k * c[0] + k * k * b[0], y = u * u * a[1] + 2 * u * k * c[1] + k * k * b[1] - 20, s0 = t0 + (t1 - t0) * k
    const el = S.put(S.trail, x, y, circle(i % 3 ? 5 : 7, `fill="${i % 3 ? MILK : COBALT}" stroke="${INK}" stroke-width="3"`))
    S.T.show(el, s0, t2, 0, 160)
    S.T.at(el, 'scale', 0, '.2 .2').to(el, 'scale', s0, s0 + 50, '1 1', OUT)
  }
}
// Плоские кольца удара у основания фигуры.
function rings(S, x, y, t0, n = 2, color = COBALT) {
  for (let i = 0; i < n; i++) {
    const s0 = t0 + i * 60, el = S.put(S.trail, x, y + 30, `<ellipse rx="30" ry="11" fill="none" stroke="${INK}" stroke-width="8"/><ellipse rx="30" ry="11" fill="none" stroke="${i % 2 ? MILK : color}" stroke-width="4"/>`)
    S.T.show(el, s0, s0 + 300, 0, 170)
    S.T.at(el, 'scale', 0, '.5 .5').to(el, 'scale', s0, s0 + 300, `${2 + i * .5} ${2 + i * .5}`, OUT)
  }
}
// Препятствие пригибается, пока над ним проходит прыгун, и пружинит обратно.
function duck(S, id, tm) {
  const o = S.men.get(id)
  if (!o) return
  S.T.to(o.body, 'scale', tm - 70, tm, '1.14 .72', HIT).to(o.body, 'scale', tm + 40, tm + 170, '1 1', OUT)
}
export const scenes = {
  // ---------- пропуск ----------
  // 0–300 борозды и складка под препятствием; 0–200 прыгун приседает; 120–260 пунктир дуги; 220–520 прыжок,
  // препятствие пригибается на середине; 520 приземление: тушь, кольца; до 900 пунктир дуги держится и гаснет.
  shift0(S, p, t) {
    const { T } = S, a = S.c(p.from), b = S.c(p.to), o = S.c(p.over.sq), an = angle(a, b), len = Math.hypot(b[0] - a[0], b[1] - a[1]), h = lift(a, b, len), land = t + 520, end = t + 900, m = S.men.get(p.man)
    grooves(S, o, an, t, t + 320)
    pleat(S, p.over.sq, an, t + 140, t + 220, t + 400, t + 560)
    T.event(t + 160, 'sound', { kind: 'shiftFold' })
    T.to(m.body, 'scale', t + 40, t + 200, '1.12 .84', 'ease-in').to(m.body, 'scale', t + 200, t + 240, '.88 1.14', HIT)
    arcLine(S, a, b, h, t + 120, t + 260, end)
    S.streak(p.from, p.to, t + 230, t + 460, COBALT, 24)
    S.raise(p.man)
    S.mute(p.from, t + 220)
    leap(S, m, a, b, t + 220, land, h, 3)
    duck(S, p.over.id, t + 370)
    m.sq = p.to
    T.to(m.body, 'scale', land, land + 30, '1.22 .78', HIT).to(m.body, 'scale', land + 30, land + 140, '1 1', OUT)
    T.event(land, 'sound', { kind: 'shiftLand' })
    S.ink(...b, land, { r: 58, color: MILK, lines: 16 })
    rings(S, ...b, land, 2)
    S.dust(b[0], b[1] + 30, 10, land, land + 320, { color: MILK, r: 70, r0: 20, flat: .35, size: 6, fall: 4, seed: 7 })
    if (p.cap && !p.hold) {
      if (S.smashing(p.cap.id)) S.smash([p.cap.id], land, { ch: p.ch, sq: p.from })
      else S.off(p.cap.id, land)
    }
    return end
  },

  // ---------- стяжка ----------
  // 0–150 полосатый ремень тянется от своей фигуры к подтягиваемой; 180/280/380 храповик щёлкает, фигура подаётся;
  // 450–500 рывок на поле; затем штифт между фигурами, ремень сматывается, сзади расправляется клетка.
  shift1(S, p, t) {
    const { T } = S, a = S.c(p.from), b = S.c(p.to), M = S.c(p.mate), an = angle(a, b), end = t + 760, m = S.men.get(p.man), snap = t + 500
    const L = Math.hypot(a[0] - M[0], a[1] - M[1]), step = Math.hypot(b[0] - a[0], b[1] - a[1])
    grooves(S, b, an, t, t + 260)
    pleat(S, p.to, an, t + 40, t + 200, t + 440, snap + 40, true)
    // Ремень: полосы молока по кобальту, на конце крюк. Растёт от своей фигуры к подтягиваемой.
    let stripes = ''
    for (let x = 6; x < L - 20; x += 16) stripes += `M${x} -9l8 18`
    const strap = S.put(S.trail, ...M, `<rect x="0" y="-11" width="${n1(L)}" height="22" fill="${COBALT}" stroke="${INK}" stroke-width="4"/>` + shape(stripes, `stroke="${MILK}" stroke-width="5"`) + shape(`M${n1(L - 6)} -20Q${n1(L + 22)} -20 ${n1(L + 22)} 0Q${n1(L + 22)} 20 ${n1(L - 6)} 20`, `fill="none" stroke="${INK}" stroke-width="10" stroke-linecap="round"`) + shape(`M${n1(L - 6)} -20Q${n1(L + 22)} -20 ${n1(L + 22)} 0Q${n1(L + 22)} 20 ${n1(L - 6)} 20`, `fill="none" stroke="${MILK}" stroke-width="4" stroke-linecap="round"`), deg(angle(M, a)))
    T.show(strap, t, end - 60, 0, 80)
    T.at(strap, 'scale', 0, '0 1').to(strap, 'scale', t, t + 150, '1 1', OUT)
    // Храповик у своей фигуры поворачивается на зубец с каждым щелчком.
    const ratchet = S.put(S.air, M[0], Math.max(40, M[1] - 58), shape(gear(22, 10, 6), `fill="${COBALT}" stroke="${INK}" stroke-width="3.500" fill-rule="evenodd"`) + circle(6, `fill="${MILK}" stroke="${INK}" stroke-width="3"`))
    T.show(ratchet, t + 60, end, 60, 120)
    T.at(ratchet, 'scale', 0, '.3 .3').to(ratchet, 'scale', t + 60, t + 150, '1 1', OUT)
    S.raise(p.man)
    S.mute(p.from, t + 180)
    const ticks = [t + 180, t + 280, t + 380]
    ticks.forEach((k, i) => {
      const q = .14 * (i + 1), at = [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q]
      T.to(m.root, 'translate', k, k + 40, px(at[0] - 50, at[1] - 50), HIT)
      T.to(m.body, 'scale', k, k + 30, '.9 1.08', HIT).to(m.body, 'scale', k + 30, k + 80, '1 1', OUT)
      T.to(strap, 'scale', k, k + 40, `${n1((L - step * q) / L * 100) / 100} 1.25`, HIT).to(strap, 'scale', k + 40, k + 90, `${n1((L - step * q) / L * 100) / 100} 1`, OUT)
      T.to(ratchet, 'rotate', k, k + 40, `${-36 * (i + 1)}deg`, HIT)
      T.event(k, 'sound', { kind: 'shiftRatchet', i })
      const spark = S.put(S.air, M[0] + 18, Math.max(40, M[1] - 58) - 18, shape(star(11, 7, 40 + i, .42), `fill="${MILK}" stroke="${INK}" stroke-width="2.500"`))
      T.show(spark, k, k + 60)
    })
    // Рывок: фигура встаёт на поле, ремень сжимается до соседства.
    S.streak(p.from, p.to, t + 440, t + 600, COBALT, 26)
    T.to(m.root, 'translate', t + 450, snap, S.xy(p.to), HIT)
    T.event(t + 450, 'sound', { kind: 'swish', dur: 50 })
    m.sq = p.to
    T.to(strap, 'scale', t + 450, snap, `${n1((L - step) / L * 100) / 100} 1`, HIT).to(strap, 'scale', snap + 80, end - 60, '0 1', 'ease-in')
    T.to(ratchet, 'rotate', t + 450, snap, '-200deg', HIT)
    T.to(m.body, 'scale', snap, snap + 30, '1.18 .82', HIT).to(m.body, 'scale', snap + 30, snap + 140, '1 1', OUT)
    T.event(snap, 'sound', { kind: 'shiftSnap' })
    S.ink(...b, snap, { r: 54, color: MILK, lines: 14, dur: 70 })
    rings(S, ...b, snap, 2)
    // Штифт между фигурами и полутон на обеих: теперь они стоят вплотную.
    const pin = S.put(S.trail, (b[0] + M[0]) / 2, (b[1] + M[1]) / 2, shape('M0 -40V40', `stroke="${MILK}" stroke-width="13"`) + shape('M0 -40V40', `stroke="${COBALT}" stroke-width="6"`), deg(an))
    T.show(pin, snap - 5, end, 0, 120)
    T.at(pin, 'scale', 0, '1 0').to(pin, 'scale', snap - 5, snap + 60, '1 1', OUT)
    for (const q of [b, M]) {
      const el = S.put(S.trail, ...q, shape(tone(64, 12, 30), `fill="${COBALT}" opacity=".55"`))
      T.show(el, snap + 20, end, 80, 140)
      T.at(el, 'scale', 0, '.5 .5').to(el, 'scale', snap + 20, end, '1.2 1.2', OUT)
    }
    // За спиной растягивается новая клетка обычной ширины.
    pleat(S, p.from, an, snap - 1, snap, snap + 120, end)
    return tail(S, p, end)
  },

  // ---------- разрыв ----------
  // 0–260 штрихи собираются в гребёнку; 190–700 клин вырезает ткань вдоль пути; 240–380 приседание;
  // 380–640 прыжок над препятствием; 640 удар в жертву (град или стирание полосами); до 1250 клин сшивается стежками.
  shift2(S, p, t) {
    const { T } = S, a = S.c(p.from), b = S.c(p.to), an = angle(a, b), rot = deg(an), len = Math.hypot(b[0] - a[0], b[1] - a[1]), end = t + 1250, m = S.men.get(p.man), hit = t + 640
    S.panel(t, t + 760, COBALT, -1)
    // Штрихи собираются в гребёнку. У края доски она сжимается внутрь: ни один зубец не выходит за поле.
    const d = dice(23), ux = Math.cos(an), uy = Math.sin(an), out = (u, v) => [a[0] + u * ux - v * uy, a[1] + u * uy + v * ux]
    const up = Math.min(77, room(a, uy, -ux) - 5), low = Math.min(77, room(a, -uy, ux) - 5)
    for (let i = 0; i < 9; i++) {
      const y = 5 - up + (up + low - 10) * i / 8, at = out(0, y), ahead = room(at, ux, uy) - 6
      const x0 = -Math.min(42, room(at, -ux, -uy) - 6), x1 = Math.min(78, ahead), c = (x0 + x1) / 2
      const el = S.put(S.trail, ...out(c, y), shape(path([[x0 - c, -5], [x1 - c - 16, -2], [x1 - c, 0], [x1 - c - 16, 2], [x0 - c, 5]]), `fill="${i % 2 ? COBALT : MILK}" stroke="${INK}" stroke-width="2"`), rot)
      // Начальное место тоже внутри доски.
      const q = out(c + d(-200, -90), y + d(-90, 90)).map(v => clamp(v, 70, 730)), w = out(c, y), dx = q[0] - w[0], dy = q[1] - w[1]
      T.show(el, t, t + 260, 20, 50)
      T.at(el, 'translate', 0, px(dx * ux + dy * uy, dy * ux - dx * uy)).at(el, 'rotate', 0, `${n1(d(-24, 24))}deg`)
      T.to(el, 'translate', t, t + 180, px(0, 0), OUT).to(el, 'rotate', t, t + 180, '0deg', OUT).to(el, 'translate', t + 190, t + 250, px(Math.max(0, Math.min(len, ahead - x1)), 0), HIT)
    }
    // Взмах вырезает клин вдоль линии движения.
    const W = Math.min(58, up, low), far = Math.min(70, room(b, ux, uy) - 6), wedge = k => path([[-10, 0], [len * k * .5, -W * .55 * k], [(len + far - 8) * k, -W * k], [(len + far - 32) * k, 0], [(len + far) * k, W * k], [len * k * .5, W * .55 * k]])
    const cut = S.put(S.ground, ...a, shape(wedge(1), `fill="${COBALT}" stroke="${MILK}" stroke-width="6"`) + shape(Array.from({ length: 9 }, (_, i) => `M${n1(len * (.15 + i * .1))} ${n1(-W * .5 * (.15 + i * .1))}l-20 ${n1(W * (.2 + i * .1))}`).join(''), `fill="none" stroke="${MILK}" stroke-width="5" opacity=".8"`), rot)
    T.show(cut, t + 190, t + 1000)
    T.at(cut, 'scale', 0, '0 .3').to(cut, 'scale', t + 190, t + 250, '1 1', HIT).to(cut, 'scale', t + 860, t + 1000, '1 0', HIT)
    T.event(t + 190, 'sound', { kind: 'shiftRip', dur: 260 })
    T.to(m.body, 'scale', t + 240, t + 380, '1.14 .82', 'ease-in').to(m.body, 'scale', t + 380, t + 420, '.88 1.14', HIT)
    // Атакующий прыгает над препятствием и упирается в жертву; занимает поле, когда она стёрта.
    const near = [b[0] - ux * 40, b[1] - uy * 40], h = lift(a, near, len)
    arcLine(S, a, near, h, t + 260, t + 400, t + 900)
    S.streak(p.from, p.to, t + 400, t + 620, MILK, 30)
    S.raise(p.man)
    S.mute(p.from, t + 380)
    leap(S, m, a, near, t + 380, hit, h, 5)
    duck(S, p.over.id, t + 510)
    m.sq = p.to
    T.to(m.body, 'scale', hit, hit + 30, '1.2 .8', HIT).to(m.body, 'scale', hit + 30, hit + 120, '1 1', OUT)
    T.event(hit, 'sound', { kind: 'shiftLand', power: 1 })
    S.ink(...b, hit - 8, { r: 86, color: MILK, dur: 85 })
    const capped = p.cap && !p.hold
    if (capped && S.smashing(p.cap.id)) S.smash([p.cap.id], hit, { ch: p.ch, sq: p.from })
    else if (capped) {
      // Жертва стирается полосами от ближнего края к дальнему.
      S.off(p.cap.id, hit)
      for (let i = 0; i < 7; i++) {
        const q0 = -60 + i * 17.2, band = [[q0, -80], [q0 + 17.6, -80], [q0 + 17.6, 80], [q0, 80]].map(([u, v]) => [u * Math.cos(an) - v * Math.sin(an) + 50, u * Math.sin(an) + v * Math.cos(an) + 50])
        const el = S.put(S.air, ...b, `<g transform="translate(-50 -50)"><g style="clip-path:${poly(band)}">${art(p.cap.ch)}</g></g>`), off = hit + 25 + i * 18
        T.show(el, hit, off + 60, 0, 30)
        T.to(el, 'translate', off, off + 60, px(Math.cos(an) * 40 + Math.sin(an) * (i % 2 ? 30 : -30), Math.sin(an) * 40 - Math.cos(an) * (i % 2 ? 30 : -30)), OUT)
      }
    }
    if (!p.hold) T.to(m.root, 'translate', hit + 80, hit + 160, S.xy(p.to), SOFT)
    // После удара: лучи и кольца на поле жертвы, обрывки ткани разлетаются.
    const burst = S.put(S.trail, ...b, shape(rays(40, 200, 22, 71, 9), `fill="${INK}" opacity=".75"`) + shape(rays(50, 170, 10, 72, 4), `fill="${COBALT}"`))
    T.show(burst, hit + 10, hit + 330, 60, 180)
    T.at(burst, 'scale', 0, '.5 .5').to(burst, 'scale', hit + 10, hit + 330, '1.2 1.2', OUT)
    rings(S, ...b, hit + 20, 3)
    const dd = dice(73)
    for (let i = 0; i < 8; i++) {
      const ang = an + Math.PI + dd(-1.2, 1.2), r = dd(60, 130), el = S.put(S.air, ...b, shape(path([[-9, -4], [9, -6], [7, 5], [-8, 4]]), `fill="${i % 2 ? COBALT : MILK}" stroke="${INK}" stroke-width="2"`))
      T.show(el, hit + 20, hit + 420, 0, 200)
      T.to(el, 'translate', hit + 20, hit + 420, px(Math.cos(ang) * r, Math.sin(ang) * r + 30), OUT).to(el, 'rotate', hit + 20, hit + 420, `${n1(dd(-300, 300))}deg`, OUT)
    }
    // Края клина сшиваются: стежки ложатся один за другим от начала к концу.
    const seam = S.put(S.trail, ...a, shape(`M0 0H${n1(len + 50)}`, `stroke="${COBALT}" stroke-width="7"`), rot)
    T.show(seam, t + 900, end, 60, 80)
    const n = Math.max(3, Math.round(len / 22))
    for (let i = 0; i < n; i++) {
      const s0 = t + 920 + 180 * i / n, st = S.put(S.trail, ...out(10 + i * 22, 0), shape('M-4 -9L4 9', `stroke="${MILK}" stroke-width="5" stroke-linecap="round"`), rot)
      T.show(st, s0, end, 0, 80)
      T.at(st, 'scale', 0, '0 0').to(st, 'scale', s0, s0 + 40, '1 1', OUT)
      if (i % 3 === 0) T.event(s0, 'sound', { kind: 'shiftRatchet', i: i % 4 })
    }
    return end
  }
}

export const words = {
  shift0: () => 'Пропуск: прыжок через фигуру',
  shift1: () => ['Стяжка: фигура подтянута', 'к своей'],
  shift2: p => (p.cap && !p.hold ? ['Разрыв: прыжок', 'и взятие за препятствием'] : 'Разрыв: прыжок через фигуру')
}

export default { scenes, dur, words, sounds }

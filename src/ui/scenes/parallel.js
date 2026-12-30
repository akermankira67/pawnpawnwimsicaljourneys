// Сцены: «Боковая линия» набора «Параллель» и следствия: перенос с доски B (до двух фигур и обычный ход), закрытие доски B.
// Каждая сцена: (S — сцена доски A, p — пункт плана, t — начало в мс, B — вторая доска или null, card — карточка соперника) → конец.
// Время — в мс сцены: каркас растягивает его в k раз и вставляет град ударов (S.smash), см. «API для авторов сцен» в docs/vfx-contract.md.
// Язык набора: переход случается, когда фигура зажата между двумя поверхностями — страницей, лоскутами, полотном.
// Вторая доска открывается и закрывается неспешно: игрок должен успеть прочитать, что произошло и почему.
import { HIT, MILK, OUT, SOFT, TAU, art, circle, fold, mid, n1, poly, px, shape, text } from '../vfx-scenes.js'
import { name } from '../../core/chess.js'

// Длительности, мс: полная длина сцены с хвостом, без замаха и града. loud — по нему считается sceneTime,
// режим «пауза» останавливает часы у обеих программ. После выпуска изменение требует поднять PROTOCOL.
// Постановки в мс сцены: боковая линия 1450, перенос 1300, закрытие ~1350.
// full у боковой линии длиннее: подписи досок должны висеть не меньше 2,5 с.
export const dur = {
  loud: { parallel2: 3400, gift: 2300, sideClose: 2300 },
  full: { parallel2: 2900, gift: 1600, sideClose: 1700 }
}

const INK = '#17111f', PLUM = '#2c2347', TEAL = '#8CE8DC', LILAC = '#B798EF', PINK = '#FF9EC1'

// Свои голоса: шорох ткани, щелчок складки, стежок и перелистывание страницы.
export const sounds = {
  parallelCloth(out, at, e, { hiss }) {
    const len = Math.max(.15, (e.dur ?? 300) / 1000), n = Math.max(3, Math.round(len / .07))
    for (let i = 0; i < n; i++) hiss(out, at + i * len / n, { len: len / n * 1.6, peak: .09 + .05 * Math.sin(i * 2.3) ** 2, type: 'bandpass', f0: 1400 + (i * 523) % 1700, f1: 2600, q: .9 })
  },
  parallelSnap(out, at, e, { tone, hiss }) {
    hiss(out, at, { len: .05, peak: .35, type: 'highpass', f0: 2200, f1: 4000 })
    tone(out, at, { f0: 980, f1: 260, len: .12, peak: .3, type: 'triangle' })
    tone(out, at, { f0: 140, f1: 60, len: .2, peak: .4 })
  },
  parallelStitch(out, at, e, { bell, NOTES }) {
    const ns = NOTES.parallel
    bell(out, at, ns[(e.i ?? 0) % 3] * 2, .35, .07)
  },
  parallelPage(out, at, e, { hiss, tone }) {
    hiss(out, at, { len: .22, peak: .16, type: 'bandpass', f0: 700, f1: 3000, q: .7, a: .12 })
    tone(out, at + .18, { f0: 300, f1: 180, len: .08, peak: .12 })
  }
}

// Кольца по полу: волна от перехода.
function ripple(S, x, y, t0, n = 3, r = 40, color = PINK) {
  for (let i = 0; i < n; i++) {
    const a = t0 + i * 50, el = S.put(S.trail, x, y, circle(r, `fill="none" stroke="${PLUM}" stroke-width="9"`) + circle(r, `fill="none" stroke="${i % 2 ? TEAL : color}" stroke-width="4.500"`))
    S.T.show(el, a, a + 280, 0, 160)
    S.T.at(el, 'scale', 0, '.4 .4').to(el, 'scale', a, a + 280, `${1.6 + i * .4} ${1.6 + i * .4}`, OUT)
  }
}
// Двойной стежок вокруг клетки прошивается по кругу.
function stitch(X, s, t0, t1, i0 = 0) {
  const [x, y] = X.c(s), { T } = X
  ;[46, 35].forEach((r, i) => {
    const per = 8 * r, el = X.put(X.trail, x, y, `<rect x="${-r}" y="${-r}" width="${2 * r}" height="${2 * r}" fill="none" stroke="${PLUM}" stroke-width="9"/>`), sew = X.put(X.trail, x, y, `<rect x="${-r}" y="${-r}" width="${2 * r}" height="${2 * r}" fill="none" stroke="${i ? LILAC : TEAL}" stroke-width="5" stroke-dasharray="11 8"/>`)
    T.show(el, t0 + i * 60, t1, 60, 120)
    T.show(sew, t0 + i * 60, t1, 0, 120)
    T.at(sew, 'strokeDashoffset', 0, per).to(sew, 'strokeDashoffset', t0 + i * 60, t0 + 160 + i * 60, 0)
    T.event(t0 + 40 + i * 70, 'sound', { kind: 'parallelStitch', i: i + i0 })
  })
}
// Полосатая лента пролетает от a к b: след перехода сквозь ткань.
function ribbon(S, a, b, t0, t1, w = 30) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), el = S.put(S.trail, ...a, `<g transform="translate(0 0)">${S.cloth(Math.max(40, len), w, 7)}</g>`, Math.atan2(b[1] - a[1], b[0] - a[0]) * 360 / TAU)
  S.T.show(el, t0, t1, 0, (t1 - t0) * .4)
  S.T.at(el, 'scale', 0, '0 1').to(el, 'scale', t0, t0 + (t1 - t0) * .45, '1 1', OUT)
  return el
}
// Табличка над доской: мягко появляется и стоит до конца сцены.
const plate = (X, s, x, y, bg, t0, k = 1) => {
  const w = s.length * 17 + 30, el = X.put(X.air, x, y, `<g transform="scale(${k})"><rect x="${-w / 2}" y="-24" width="${w}" height="48" rx="6" fill="${bg}" stroke="${PLUM}" stroke-width="5"/>${text(s, 26, `fill="${INK}"`)}</g>`)
  X.T.show(el, t0, null, 130)
  X.T.at(el, 'scale', 0, '.6 .6').to(el, 'scale', t0, t0 + 160, '1 1', OUT)
  return el
}
// Место для подписи на доске: три пустые клетки подряд, ближе к верху; иначе — над верхним краем первой горизонтали.
function spot(X, busy) {
  const at = {}
  for (let s = 0; s < 64; s++) at[X.c(s).join()] = s
  let best = null
  for (let row = 0; row < 8; row++) for (let col = 0; col <= 5; col++) {
    if ([0, 1, 2].some(i => busy.has(at[[(col + i) * 100 + 50, row * 100 + 50].join()]))) continue
    const cost = Math.abs(row - 2) + Math.abs(col - 2.5) * .3
    if (!best || cost < best.cost) best = { cost, x: col * 100 + 150, y: row * 100 + 50 }
  }
  return best ?? { x: 400, y: 26 }
}

export const scenes = {

  // ---------- боковая линия ★ ----------
  // С доской B: 0 подписи обеих досок; 0–180 полотно закрывает B; 300–760 полотно сворачивается валиком и открывает
  // прошлую позицию; 820–1180 на B зачёркнут прежний ход и сыгран новый; до 1450 обе доски стоят рядом, B светится.
  // Без доски B: полотно открывает прошлое поверх A, затем обе позиции ложатся рядом в половину размера.
  parallel2(S, p, t, B) {
    const end = t + 1450
    const story = (X, layer, t0) => {
      // На прошлой доске прежний ход зачёркнут и уходит, новый остаётся тонкой линией.
      const { T } = X, m = p.moveB, a = X.c(m.from), b = X.c(m.to)
      if (p.old) {
        const u = X.c(p.old.from), v = X.c(p.old.to), M = [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2], l = X.line(u, v, 'stroke="#5b4a86" stroke-width="13" opacity=".8"', layer), x = X.put(layer, ...M, shape('M-26 -26L26 26M26 -26L-26 26', `stroke="${PINK}" stroke-width="13" stroke-linecap="round"`))
        X.draw(l, t0 - 220, t0 - 120)
        T.show(l.el, t0 - 220, t0 + 220, 0, 120)
        T.show(x, t0 - 100, t0 + 220, 0, 120)
        T.at(x, 'scale', 0, '2 2').to(x, 'scale', t0 - 100, t0 - 50, '1 1', HIT)
        T.event(t0 - 50, 'sound', { kind: 'stamp' })
      }
      const n = X.draw(X.line(a, b, `stroke="${INK}" stroke-width="16"`, layer), t0 + 120, t0 + 280), n2 = X.draw(X.line(a, b, `stroke="${TEAL}" stroke-width="9"`, layer), t0 + 120, t0 + 280)
      for (const l of [n, n2]) T.show(l.el, t0 + 120, null)
      const man = X.put(layer, ...a, mid(art(m.ch)))
      T.to(man, 'translate', t0 + 160, t0 + 340, px(b[0] - a[0], b[1] - a[1]), SOFT)
      T.show(man, 0, null)
      T.event(t0 + 160, 'sound', { kind: 'swish', dur: 180 })
    }
    const rest = p.men.filter(m => m.id !== p.moveB.id && m.id !== p.moveB.cap?.id)
    if (B) {
      const { T } = B, box = B.put(B.air, 0, 0, B.sheet(rest, '<rect width="800" height="800" fill="url(#vs-dots)" opacity=".22"/>'))
      T.show(box, t + 250, null)
      story(B, box, t + 880)
      // Полотно закрывает B и потом сворачивается валиком слева направо.
      const veil = B.put(B.air, 400, 0, `<g transform="translate(-420 400)">${B.cloth(840, 840)}</g><g transform="translate(-420 400) rotate(90) translate(-430 0)">${B.cloth(860, 70, 6)}</g><g transform="translate(-392 400) rotate(90) translate(-430 0)">${B.cloth(860, 22, 9, true)}</g>`)
      T.show(veil, t, t + 800, 130, 60)
      T.at(veil, 'scale', 0, '1 0').to(veil, 'scale', t, t + 180, '1 1', OUT)
      T.run(veil, t + 300, t + 780, k => ({ translate: px(900 * k * k * (3 - 2 * k), 0) }), 10)
      T.event(t, 'sound', { kind: 'parallelCloth', dur: 200 }).event(t + 300, 'sound', { kind: 'parallelCloth', dur: 460 })
      // Подписи: с первого кадра до конца — их успевают прочитать.
      const busyB = new Set([...rest.map(m => m.sq), p.moveB.from, p.moveB.to]), sB = spot(B, busyB)
      plate(B, 'B · Прошлое', sB.x, sB.y, TEAL, t)
      const busyA = new Set([...S.men.values()].map(m => m.sq)), sA = spot(S, busyA)
      plate(S, 'A · Настоящее', sA.x, sA.y, MILK, t)
      // A стоит на месте, её край прошивается полосатой каймой; B после открытия светится бирюзой.
      const rim = S.put(S.air, 0, 0, '<rect x="9" y="9" width="782" height="782" fill="none" stroke="#17111f" stroke-width="20"/><rect x="9" y="9" width="782" height="782" fill="none" stroke="url(#vs-cloth)" stroke-width="13" stroke-dasharray="3128 3200"/>')
      S.T.show(rim, t, null, 130)
      S.T.at(rim.lastChild, 'strokeDashoffset', 0, 3128).to(rim.lastChild, 'strokeDashoffset', t, t + 320, 0)
      const glow = B.put(B.air, 0, 0, `<rect x="9" y="9" width="782" height="782" fill="none" stroke="${INK}" stroke-width="20"/><rect x="9" y="9" width="782" height="782" fill="none" stroke="${TEAL}" stroke-width="12"/>`)
      T.show(glow, t + 700, null, 130)
      T.run(glow, t + 840, end, k => ({ opacity: n1(.7 + .3 * Math.cos(k * TAU * 2)) }), 12)
      B.ink(400, 400, t + 780, { r: 90, color: TEAL, lines: 26, dur: 80, core: false })
      T.event(t + 780, 'sound', { kind: 'chime', set: 'parallel', big: true })
      return end
    }
    const { T } = S, A = S.sheet(), past = S.sheet(rest, '<rect width="800" height="800" fill="url(#vs-dots)" opacity=".22"/>')
    const X = k => [[800 - 480 * k, 0], [800 - 340 * k, 800]]
    // Полосатое полотно идёт от края: за сгибом открывается прошлая позиция.
    const full = S.put(S.air, 0, 0, past)
    T.show(full, t, t + 640)
    T.at(full, 'clipPath', 0, poly([[801, 0], [802, 0], [802, 800], [801, 800]]))
    T.run(full, t + 80, t + 600, k => { const e = k * k * (3 - 2 * k), [u, v] = X(e); return { clipPath: poly([u, [801, 0], [801, 800], v]) } }, 10)
    const roll = S.put(S.air, 0, 0, `<g transform="translate(800 400) rotate(-10)"><g transform="translate(-34 0) rotate(90) translate(-430 -30)">${S.cloth(860, 74, 6)}</g><g transform="translate(14 0) rotate(90) translate(-430 0)">${S.cloth(860, 26, 9, true)}</g></g>`)
    T.show(roll, t, t + 640, 0, 60)
    T.at(roll, 'translate', 0, px(130, 0)).to(roll, 'translate', t, t + 80, px(20, 0)).run(roll, t + 80, t + 600, k => { const e = k * k * (3 - 2 * k); return { translate: px(20 - 420 * e, 0) } }, 10)
    T.event(t, 'sound', { kind: 'parallelCloth', dur: 600 })
    // Затем обе доски ложатся рядом.
    const [, right] = S.beside([A + '<rect width="800" height="800" fill="none" stroke="#17111f" stroke-width="12"/>', past + `<rect width="800" height="800" fill="none" stroke="${TEAL}" stroke-width="14"/>`],
      `<rect width="800" height="800" fill="url(#vs-cloth)"/><rect width="800" height="800" fill="${PLUM}" opacity=".6"/>`, t + 620, t + 860)
    T.event(t + 620, 'sound', { kind: 'parallelSnap' })
    story(S, right, t + 1000)
    // Подписи: сначала на пустых клетках своей позиции, потом над половинками — на полосатом фоне, мимо фигур.
    const sA = spot(S, new Set([...S.men.values()].map(m => m.sq))), sB = spot(S, new Set([...rest.map(m => m.sq), p.moveB.from, p.moveB.to]))
    for (const [s, label, bg, x] of [[sA, 'A · Настоящее', MILK, 206], [sB, 'B · Прошлое', TEAL, 606]]) {
      const el = plate(S, label, s.x, s.y, bg, t)
      T.to(el, 'translate', t + 620, t + 860, px(x - s.x, 160 - s.y), OUT).to(el, 'scale', t + 620, t + 860, '.62 .62', OUT)
    }
    return end
  },

  // ---------- перенос с доски B ----------
  // 0–250 одноимённые поля обеих досок прошиты двойным стежком; 250–450 на B лоскуты зажимают фигуры, они уходят;
  // 450–600 ленты перелетают к A; 520–800 на A фигуры выходят из складки; 900–1300 B складывается в полосу и уходит.
  // Затем обычный ход на A (с 820).
  gift(S, p, t, B) {
    const { T } = S, end = t + 1300, arrive = t + 660
    p.men.forEach((g, i) => {
      const [x, y] = S.c(g.sq), d = i * 40
      stitch(S, g.sq, t + d, end, i * 2)
      if (B) {
        stitch(B, g.sq, t + 40 + d, t + 900, 2 + i * 2)
        const [u, v] = B.c(g.sq), m = B.men.get(g.id)
        B.lappets(g.sq, t + 250 + d, t + 400 + d, t + 440 + d, t + 580 + d)
        if (m) T.to(m.body, 'scale', t + 330 + d, t + 400 + d, '.1 1.1', 'ease-in')
        B.off(g.id, t + 410 + d)
        B.ink(u, v, t + 405 + d, { r: 66, color: PINK, lines: 16, dur: 75 })
        // Лента уходит с B к краю, за которым доска A.
        ribbon(B, [u, v], [-60, v], t + 420 + d, t + 640 + d, 28)
      }
      // На A лента входит с края и приводит фигуру в складку.
      const edge = x > 400 ? 860 : -60, at = arrive + d
      ribbon(S, [edge, y], [x, y], t + 470 + d, t + 700 + d, 28)
      S.lappets(g.sq, t + 520 + d, t + 620 + d, at, t + 800 + d)
      S.man(g.id, g.ch, g.sq)
      S.on(g.id, at)
      S.ink(x, y, at + 10, { r: 74, color: PINK, dur: 80 })
      T.at(S.men.get(g.id).body, 'scale', at, '.6 1.12').to(S.men.get(g.id).body, 'scale', at + 20, at + 180, '1 1', OUT)
      ripple(S, x, y, at + 20, 3, 42, TEAL)
      S.dust(x, y, 16, at + 20, at + 400, { color: LILAC, r: 110, size: 7, gems: true, seed: 9 + i })
    })
    if (B) {
      T.event(t + 250, 'sound', { kind: 'parallelCloth', dur: 200 })
      T.event(t + 405, 'sound', { kind: 'parallelSnap' })
      fold(B, t + 900, t + 1300)
      T.event(t + 900, 'sound', { kind: 'parallelCloth', dur: 400 })
    }
    T.event(t + 470, 'sound', { kind: 'whoosh', dur: 200 })
    T.event(arrive + 10, 'sound', { kind: 'parallelSnap' })
    // Обычный ход после переноса.
    return Math.max(end, p.move ? (S.move(p.move, t + 860, 180) ?? t + 1100) + 120 : end)
  },

  // ---------- доска B закрывается ----------
  // Ходы на обеих досках; B темнеет; 100–460 полотно опускается на B сверху; 520 печать причины;
  // до 860 держим; 860–1150 закрытая доска складывается в полосу и уходит за край. Итог партии — сразу.
  sideClose(S, p, t, B) {
    let e = t
    if (p.move) e = Math.max(e, S.move(p.move, t, 140))
    if (!B) return e
    if (p.moveB) e = Math.max(e, B.move(p.moveB, t, 130, SOFT))
    const { T } = B, t0 = e + (e > t ? 60 : 0)
    // Общая рамка: внешняя группа складывается, внутренняя держит полотно и печать.
    const floor = B.put(B.air, 0, 0, '<rect width="800" height="800" style="fill:var(--bg, #131824)"/>')
    const dim = B.put(B.air, 0, 0, `<rect width="800" height="800" fill="${INK}"/>`)
    const outer = B.put(B.air, 800, 0, ''), inner = B.put(outer, -800, 0, '')
    const cloth = B.put(inner, 400, 0, `<g transform="translate(-420 420)">${B.cloth(840, 840)}</g>`)
    const roll = B.put(inner, 400, 0, `<g transform="translate(-430 0)">${B.cloth(860, 56, 6)}</g>`)
    if (p.why === 'result') {
      // Партия решена на доске A: вторую закрываем быстро, без печати.
      T.show(cloth, t0, null, 130)
      T.at(cloth, 'scale', 0, '1 .2').to(cloth, 'scale', t0, t0 + 140, '1 1', OUT)
      T.at(roll, 'opacity', 0, 0)
      T.at(floor, 'opacity', 0, 0).at(dim, 'opacity', 0, 0)
      T.event(t0, 'sound', { kind: 'parallelCloth', dur: 150 })
      return t0 + 260
    }
    T.show(dim, t0, t0 + 520, 130, 0, .45)
    T.show(cloth, t0 + 100, null, 130)
    T.at(cloth, 'scale', 0, '1 0').to(cloth, 'scale', t0 + 100, t0 + 460, '1 1', SOFT)
    T.show(roll, t0 + 100, t0 + 520, 60, 80)
    T.run(roll, t0 + 100, t0 + 460, k => { const q = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; return { translate: px(0, n1(q * 840)) } }, 10)
    T.event(t0 + 100, 'sound', { kind: 'parallelCloth', dur: 360 })
    // Печать причины посреди полотна.
    const icon = {
      check: `<g transform="scale(.9)">${mid(art(p.c === 'w' ? 'K' : 'k'))}</g>` + circle(52, `fill="none" stroke="${PINK}" stroke-width="7" stroke-dasharray="14 9"`) + shape('M18 -40L4 -6H20L2 30', `fill="none" stroke="${PINK}" stroke-width="8" stroke-linejoin="round"`),
      over: shape('M-30 -30L30 30M30 -30L-30 30', `stroke="${PINK}" stroke-width="14" stroke-linecap="round"`),
      unused: `<rect x="-34" y="-28" width="40" height="40" fill="none" stroke="${TEAL}" stroke-width="5" stroke-dasharray="7 6"/>` + shape('M30 -4H-8M4 -16L-8 -4L4 8', `fill="none" stroke="${MILK}" stroke-width="6" stroke-linejoin="round"`) + shape('M-36 30L36 -34', `stroke="${PINK}" stroke-width="8" stroke-linecap="round"`),
      none: `<rect x="-30" y="-30" width="60" height="60" fill="none" stroke="${TEAL}" stroke-width="6" stroke-dasharray="9 8"/>` + circle(5, `fill="${TEAL}"`)
    }[p.why] ?? ''
    const seal = B.put(inner, 400, 400, circle(84, `fill="${INK}" stroke="${PINK}" stroke-width="9"`) + circle(70, `fill="none" stroke="${LILAC}" stroke-width="3"`) + icon)
    T.show(seal, t0 + 520, null, 0)
    T.at(seal, 'scale', 0, '2.4 2.4').to(seal, 'scale', t0 + 520, t0 + 590, '1 1', HIT).at(seal, 'rotate', 0, '-16deg').to(seal, 'rotate', t0 + 520, t0 + 700, '-4deg', OUT)
    T.event(t0 + 590, 'sound', { kind: 'stamp' }).event(t0 + 590, 'sound', { kind: 'parallelSnap' })
    B.ink(400, 400, t0 + 590, { r: 92, color: PINK, lines: 22, dur: 80, core: false })
    // Закрытая доска складывается в узкую полосу и уходит за край, под ней — пустое место.
    T.show(floor, t0 + 860, null)
    T.to(outer, 'scale', t0 + 860, t0 + 1060, '.06 1', SOFT).to(outer, 'translate', t0 + 1070, t0 + 1150, px(90, 0), HIT)
    T.event(t0 + 860, 'sound', { kind: 'parallelCloth', dur: 260 }).event(t0 + 1070, 'sound', { kind: 'whoosh', dur: 120 })
    return t0 + 1150
  }
}

// Что сцена должна сказать словами: табличка после неё. Строки короткие — табличка узкая и меньше закрывает фигуры.
const NAMES = { p: 'Пешка', n: 'Конь', b: 'Слон', r: 'Ладья', q: 'Ферзь', k: 'Король' }
const CLOSED = {
  check: ['Доска B закрыта:', 'шах, переноса нет'],
  over: ['Доска B закрыта:', 'ходов больше нет'],
  unused: ['Доска B закрыта:', 'перенос не выбран'],
  none: ['Доска B закрыта:', 'переносить некого'],
  result: ['Партия окончена,', 'доска B закрыта']
}
export const words = {
  parallel2: () => ['Доска B', 'из прошлого'],
  sideClose: p => CLOSED[p.why],
  gift: p => (p.men.length === 1 ? [`${NAMES[p.men[0].ch.toLowerCase()]} с доски B`, `теперь на ${name(p.men[0].sq)}`] : ['С доски B перенесены:', p.men.map(m => `${NAMES[m.ch.toLowerCase()]} ${name(m.sq)}`).join(', ')])
}

export default { scenes, dur, words, sounds }

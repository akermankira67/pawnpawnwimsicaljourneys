// Сцены: набор «Параллель» и следствия: ход двойника, перенос с доски B, закрытие доски B.
// Каждая сцена: (S — сцена доски A, p — пункт плана, t — начало в мс, B — вторая доска или null, card — карточка соперника) → конец.
// Время — в мс сцены: каркас растягивает его в k раз и вставляет град ударов (S.smash), см. «API для авторов сцен» в docs/vfx-contract.md.
// Язык набора: переход случается, когда фигура зажата между двумя поверхностями — страницей, лоскутами, полотном.
// Вторая доска открывается и закрывается неспешно: игрок должен успеть прочитать, что произошло и почему.
import { HIT, MILK, OUT, SOFT, TAU, art, circle, dice, fold, mid, n1, poly, px, shape, text } from '../vfx-scenes.js'
import { name } from '../../core/chess.js'

// Длительности, мс: полная длина сцены с хвостом, без замаха и града. loud — по нему считается sceneTime,
// режим «пауза» останавливает часы у обеих программ. После выпуска изменение требует поднять PROTOCOL.
// Постановки в мс сцены: отголосок и двойник ~930, ход двойника ~760, боковая линия 1450, перенос 1300, закрытие ~1350.
// full у боковой линии длиннее: подписи досок должны висеть не меньше 2,5 с.
export const dur = {
  loud: { parallel0: 2300, parallel1: 2300, doubleMove: 1800, parallel2: 3400, gift: 2300, sideClose: 2300 },
  full: { parallel0: 1500, parallel1: 1500, doubleMove: 1100, parallel2: 2900, gift: 1600, sideClose: 1700 }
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

// ---------- общие приёмы набора ----------
const manAt = (S, s) => [...S.men.values()].find(m => m.sq === s)
const step = (s, df, dr) => { const f = s % 8 + df, r = (s >> 3) + dr; return f < 0 || f > 7 || r < 0 || r > 7 ? -1 : r * 8 + f }
const page = (html = '') => `<rect x="-50" y="-50" width="100" height="100" fill="url(#vs-cloth)" stroke="${PLUM}" stroke-width="4"/><rect x="-38" y="-38" width="76" height="76" fill="${MILK}" stroke="${PLUM}" stroke-width="3"/><rect x="-38" y="-38" width="76" height="76" fill="url(#vs-dots)" opacity=".4"/>${html}`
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
  // ---------- отголосок ----------
  // 0–220 за фигурой поднимаются страницы прошлых позиций, на старом поле проступает её прошлое;
  // 220–420 выбранная страница накрывает фигуру; 420 фигура исчезает между страницей и тенью;
  // 420–700 лента несёт её по следу; 640–820 страница отгибается на старом поле — та же фигура там.
  parallel0(S, p, t) {
    const { T } = S, a = S.c(p.from), b = S.c(p.to), gone = t + 420, back = t + 720, end = t + 930
    // Две страницы с номерами очередей, выбранная — розовым краем.
    for (const k of [2, 1]) {
      const on = k === p.back, dx = 30 + k * 14, dy = -26 - k * 14, el = S.put(S.air, a[0] + dx, a[1] + dy, `<g transform="scale(.56)">${page(mid(art(p.ch, 'vs-lilac')))}</g>` + `<rect x="-29" y="-29" width="58" height="58" fill="none" stroke="${on ? PINK : PLUM}" stroke-width="${on ? 6 : 3}"/>`)
      T.show(el, t + (2 - k) * 50, on ? t + 240 : t + 360, 80, on ? 0 : 120, on ? 1 : .75)
      T.at(el, 'translate', 0, px(-dx, -dy + 30)).to(el, 'translate', t + (2 - k) * 50, t + 160 + (2 - k) * 50, px(0, 0), OUT)
      T.at(el, 'rotate', 0, `${-14 * k}deg`).to(el, 'rotate', t, t + 200, `${6 - 4 * k}deg`, OUT)
      S.tag('−' + k, Math.min(778, a[0] + dx + 20), Math.max(18, a[1] + dy - 26), t + 80 + (2 - k) * 50, on ? t + 400 : t + 360, on ? PINK : LILAC, INK, 38)
    }
    T.event(t + 20, 'sound', { kind: 'parallelPage' })
    // На старом поле — прошлое: силуэт той же фигуры и пунктир следа.
    const past = S.put(S.trail, ...b, mid(art(p.ch, 'vs-lilac')))
    T.show(past, t + 80, back, 140, 60, .55)
    const l = S.line(a, b, `stroke="${PLUM}" stroke-width="6" stroke-dasharray="2 13"`)
    T.show(l.el, t + 80, end, 60, 120)
    // Страница наклоняется к доске и накрывает фигуру.
    const lid = S.put(S.air, a[0] - 50, a[1], `<g transform="translate(50 0)">${page(mid(art(p.ch, 'vs-lilac')))}</g>`)
    T.show(lid, t + 220, t + 560)
    T.at(lid, 'scale', 0, '-.55 1.1').to(lid, 'scale', t + 220, t + 360, '.12 1.18', 'ease-in').to(lid, 'scale', t + 360, gone, '1 1', HIT)
    T.to(lid, 'scale', gone + 60, t + 560, '1 0', HIT)
    T.event(t + 230, 'sound', { kind: 'parallelPage' })
    const shade = S.put(S.trail, a[0], a[1] + 36, `<ellipse rx="34" ry="10" fill="${PLUM}"/>`)
    T.show(shade, t + 200, gone + 120, 0, 80)
    T.to(shade, 'scale', t + 300, gone, '.2 .6', 'ease-in')
    S.off(p.man, gone)
    S.ink(...a, gone, { r: 62, color: PINK, lines: 16, dur: 70 })
    T.event(gone, 'sound', { kind: 'parallelSnap' })
    ripple(S, ...a, gone + 10, 2, 36)
    // Лента и три отпечатка вдоль следа: фигура идёт сквозь ткань назад.
    ribbon(S, a, b, gone + 20, back + 20, 30)
    T.event(gone + 20, 'sound', { kind: 'parallelCloth', dur: 280 })
    for (const k of [.25, .5, .75]) {
      const at = gone + 60 + k * 200, el = S.put(S.air, a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, mid(art(p.ch, 'vs-lilac')))
      T.show(el, at, at + 160, 0, 120, .7)
      T.at(el, 'scale', 0, '.8 .8').to(el, 'scale', at, at + 160, '1.05 1.05', OUT)
    }
    // На старом поле страница отгибается с другого края — под ней та же фигура.
    const sheet = S.put(S.air, b[0] + 50, b[1], `<g transform="translate(-50 0)">${page(mid(art(p.ch, 'vs-lilac')))}</g>`), under = S.put(S.air, b[0] + 50, b[1], `<rect x="-100" y="-50" width="100" height="100" fill="${PINK}" stroke="${PLUM}" stroke-width="4"/>`)
    T.show(sheet, t + 600, back, 40, 0)
    T.to(sheet, 'scale', back - 80, back, '0 1.06', 'ease-in')
    T.show(under, back, back + 100)
    T.at(under, 'scale', 0, '0 1.06').to(under, 'scale', back, back + 50, '-.5 1.06', 'ease-out').to(under, 'scale', back + 50, back + 100, '0 1.06', 'ease-in')
    T.event(back - 80, 'sound', { kind: 'parallelPage' })
    S.jump(p.man, p.to, back - 40)
    S.on(p.man, back)
    const m = S.men.get(p.man)
    T.at(m.body, 'scale', back, '.6 1.12').to(m.body, 'scale', back + 10, back + 150, '1 1', OUT)
    S.ink(...b, back + 10, { r: 58, color: PINK, lines: 14, dur: 70, core: false })
    T.event(back + 10, 'sound', { kind: 'parallelSnap' })
    ripple(S, ...b, back + 20, 3, 38, LILAC)
    S.tag('−' + p.back, b[0] + 34, b[1] - 40, back + 60, end + 60, PINK, INK, 40)
    return end
  },

  // ---------- двойник ----------
  // 0–200 в тени пешки отражается взятая фигура; 200–380 лоскуты смыкаются; 400 пешка выходит из складки
  // с узнаваемой тенью; 460–760 точки ходов заимствованной фигуры; 760–900 значок на основании и «2».
  parallel1(S, p, t) {
    const { T } = S, [x, y] = S.c(p.sq), m = manAt(S, p.sq), out = t + 420, end = t + 930
    // Отражение в «луже» под пешкой: вверх ногами, сиреневое.
    const pool = S.put(S.trail, x, y + 40, `<ellipse rx="44" ry="13" fill="${PLUM}" opacity=".5"/><ellipse rx="44" ry="13" fill="url(#vs-cloth)" opacity=".55"/>`)
    T.show(pool, t, out, 120, 60)
    T.at(pool, 'scale', 0, '.2 .2').to(pool, 'scale', t, t + 160, '1 1', OUT)
    const echo = S.put(S.trail, x, y + 40, `<g transform="scale(.9 -.5)"><g transform="translate(-50 -88)">${art(p.as, 'vs-lilac')}</g></g>`)
    T.show(echo, t + 60, out, 120, 60, .8)
    T.event(t + 40, 'sound', { kind: 'parallelCloth', dur: 200 })
    S.lappets(p.sq, t + 200, t + 360, t + 420, t + 580)
    T.event(t + 200, 'sound', { kind: 'parallelCloth', dur: 220 })
    S.ink(x, y, out - 20, { r: 68, color: PINK, lines: 16, dur: 75 })
    T.event(out - 20, 'sound', { kind: 'parallelSnap' })
    // Из складки выходит пешка, за ней — тень взятой фигуры.
    const twin = S.put(S.trail, x, y, `<g transform="translate(16 -10) scale(1.16)">${mid(art(p.as, 'vs-lilac'))}</g>`)
    T.show(twin, out, end + 40, 0, 60, .92)
    T.at(twin, 'scale', 0, '.4 1').to(twin, 'scale', out + 10, out + 160, '1 1', OUT)
    if (m) T.at(m.body, 'scale', out, '.6 1.1').to(m.body, 'scale', out + 10, out + 150, '1 1', OUT)
    ripple(S, x, y + 20, out, 3, 40)
    // Чем теперь ходит пешка: клетки заимствованной фигуры загораются по очереди.
    const white = p.ch < 'a', occ = new Map([...S.men.values()].map(q => [q.sq, q])), dots = []
    if (p.as.toLowerCase() === 'n') {
      for (const [df, dr] of [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]) { const s = step(p.sq, df, dr); if (s >= 0 && !(occ.get(s) && (occ.get(s).ch < 'a') === white)) dots.push({ s, k: 1 }) }
    } else {
      for (const [df, dr] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) for (let k = 1; k < 8; k++) {
        const s = step(p.sq, df * k, dr * k), o = occ.get(s)
        if (s < 0 || (o && (o.ch < 'a') === white)) break
        dots.push({ s, k })
        if (o) break
      }
    }
    dots.forEach(({ s, k }, i) => {
      const [u, v] = S.c(s), a = t + 470 + (k - 1) * 45 + (p.as.toLowerCase() === 'n' ? i * 22 : 0), el = S.put(S.air, u, v, `<rect x="-11" y="-11" width="22" height="22" transform="rotate(45)" fill="${LILAC}" stroke="${PLUM}" stroke-width="4"/><circle r="3.500" fill="#fff"/>`)
      T.show(el, a, end + 40, 0, 120)
      T.at(el, 'scale', 0, '0 0').to(el, 'scale', a, a + 60, '1 1', HIT)
      const l = S.line([x, y], [u, v], `stroke="${LILAC}" stroke-width="4" stroke-dasharray="3 9" opacity=".8"`)
      T.show(l.el, a - 20, end + 40, 40, 120)
    })
    for (let i = 0; i < 3; i++) T.event(t + 480 + i * 70, 'sound', { kind: 'parallelStitch', i })
    // На основании — силуэт заимствованной фигуры и число ходов.
    const mark = S.put(S.air, x, y + 34, `<rect x="-19" y="-15" width="38" height="30" rx="5" fill="${TEAL}" stroke="${PLUM}" stroke-width="3"/><g transform="scale(.28)">${mid(art(p.as, 'vs-ink'))}</g>`)
    T.show(mark, t + 760, end + 40, 0, 0)
    T.at(mark, 'scale', 0, '2.2 2.2').to(mark, 'scale', t + 760, t + 820, '1 1', HIT)
    T.event(t + 820, 'sound', { kind: 'stamp' })
    S.tag('2', Math.min(774, x + 34), Math.max(18, y - 40), t + 800, end + 40, PINK, INK, 30)
    return end + 40
  },

  // ---------- ход двойника ----------
  // 0–160 тень встаёт за пешкой; 160–420 тень ведёт по пути заимствованной фигуры, лента следом;
  // пешка идёт за ней на 60 мс позже; на месте тень втягивается обратно в пешку.
  doubleMove(S, p, t) {
    const { T } = S, m = p.move, a = S.c(m.from), b = S.c(m.to), knight = p.as.toLowerCase() === 'n'
    const knee = knight ? (Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? [b[0] - a[0], 0] : [0, b[1] - a[1]]) : [(b[0] - a[0]) / 2, (b[1] - a[1]) / 2]
    const K = [a[0] + knee[0], a[1] + knee[1]], D = [b[0] - a[0], b[1] - a[1]], go = t + 160, lead = 60, run = 240
    const twin = S.put(S.trail, ...a, `<g transform="translate(12 -8) scale(1.12)">${mid(art(p.as, 'vs-lilac'))}</g>`)
    T.show(twin, t, go + run + 160, 60, 120, .92)
    T.at(twin, 'scale', 0, '.3 .6').to(twin, 'scale', t, go, '1 1', OUT)
    T.event(t, 'sound', { kind: 'parallelCloth', dur: 160 })
    S.lappets(m.from, t, t + 110, t + 130, t + 230)
    T.to(twin, 'translate', go, go + run / 2, px(...knee), 'ease-in').to(twin, 'translate', go + run / 2, go + run, px(...D), 'ease-out')
    T.to(twin, 'scale', go + run, go + run + 140, '.3 .3', 'ease-in')
    const way = S.draw(S.line(a, K, `stroke="${LILAC}" stroke-width="10"`), go, go + run / 2), way2 = S.draw(S.line(K, b, `stroke="${TEAL}" stroke-width="10"`), go + run / 2, go + run)
    for (const l of [way, way2]) T.show(l.el, go, go + run + 260, 0, 140)
    ribbon(S, a, K, go + 20, go + run + 120, 22)
    ribbon(S, K, b, go + run / 2 + 20, go + run + 160, 22)
    T.event(go, 'sound', { kind: 'whoosh', dur: run })
    // Отпечатки тени вдоль пути.
    for (const k of [.33, .66]) {
      const at = go + run * k, pt = k < .5 ? [a[0] + knee[0] * k * 2, a[1] + knee[1] * k * 2] : [K[0] + (b[0] - K[0]) * (k - .5) * 2, K[1] + (b[1] - K[1]) * (k - .5) * 2], el = S.put(S.trail, ...pt, mid(art(p.as, 'vs-lilac')))
      T.show(el, at, at + 200, 0, 150, .6)
    }
    S.raise(m.id)
    S.mute(m.from, t)
    let land
    if (m.cap || m.hold) land = S.move(m, go + lead, run, SOFT)
    else {
      const man = S.man(m.id, m.ch, m.from)
      T.to(man.root, 'translate', go + lead, go + lead + run / 2, px(K[0] - 50, K[1] - 50), 'ease-in')
      man.sq = -1
      land = S.move(m, go + lead + run / 2, run / 2, 'ease-out')
    }
    S.ink(...b, land, { r: 60, color: PINK, lines: 14, dur: 70, core: false })
    T.event(land, 'sound', { kind: 'parallelSnap' })
    ripple(S, ...b, land + 10, 3, 38)
    return Math.max(go + run + 260, land + 300)
  },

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
  // 0–250 одноимённые поля обеих досок прошиты двойным стежком; 250–450 на B лоскуты зажимают фигуру, она уходит;
  // 450–600 лента перелетает к A; 520–800 на A фигура выходит из складки; 900–1300 B складывается в полосу и уходит.
  gift(S, p, t, B) {
    const { T } = S, [x, y] = S.c(p.sq), end = t + 1300, arrive = t + 660
    stitch(S, p.sq, t, end)
    if (B) {
      stitch(B, p.sq, t + 40, t + 900, 2)
      const [u, v] = B.c(p.sq), m = B.men.get(p.man)
      B.lappets(p.sq, t + 250, t + 400, t + 440, t + 580)
      T.event(t + 250, 'sound', { kind: 'parallelCloth', dur: 200 })
      if (m) T.to(m.body, 'scale', t + 330, t + 400, '.1 1.1', 'ease-in')
      B.off(p.man, t + 410)
      B.ink(u, v, t + 405, { r: 66, color: PINK, lines: 16, dur: 75 })
      T.event(t + 405, 'sound', { kind: 'parallelSnap' })
      // Лента уходит с B к краю, за которым доска A.
      ribbon(B, [u, v], [-60, v], t + 420, t + 640, 28)
      fold(B, t + 900, t + 1300)
      T.event(t + 900, 'sound', { kind: 'parallelCloth', dur: 400 })
    }
    // На A лента входит с края и приводит фигуру в складку.
    const edge = x > 400 ? 860 : -60
    ribbon(S, [edge, y], [x, y], t + 470, t + 700, 28)
    T.event(t + 470, 'sound', { kind: 'whoosh', dur: 200 })
    S.lappets(p.sq, t + 520, t + 620, t + 660, t + 800)
    S.man(p.man, p.ch, p.sq)
    S.on(p.man, arrive)
    S.ink(x, y, arrive + 10, { r: 74, color: PINK, dur: 80 })
    T.event(arrive + 10, 'sound', { kind: 'parallelSnap' })
    T.at(S.men.get(p.man).body, 'scale', arrive, '.6 1.12').to(S.men.get(p.man).body, 'scale', arrive + 20, arrive + 180, '1 1', OUT)
    ripple(S, x, y, arrive + 20, 3, 42, TEAL)
    S.dust(x, y, 16, arrive + 20, arrive + 400, { color: LILAC, r: 110, size: 7, gems: true, seed: 9 })
    return end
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
const AS = { n: 'конь', b: 'слон' }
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
  gift: p => [`${NAMES[p.ch.toLowerCase()]} с доски B`, `теперь на ${name(p.sq)}`],
  parallel0: p => ['Отголосок:', p.back === 1 ? 'на ход назад' : 'на 2 хода назад'],
  parallel1: p => ['Двойник: пешка ходит', `как ${AS[p.as.toLowerCase()] ?? 'взятая фигура'} два хода`]
}

export default { scenes, dur, words, sounds }

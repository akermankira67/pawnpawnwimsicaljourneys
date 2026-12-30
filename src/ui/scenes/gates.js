// Сцены: набор «Порталы» (ключ gates) и проход через ворота.
// Каждая сцена: (S — сцена доски A, p — пункт плана, t — начало в мс, B — вторая доска или null, card — карточка соперника) → конец.
// Время — в мс сцены: каркас растягивает его в k раз и вставляет град ударов (S.smash), см. «API для авторов сцен» в docs/vfx-contract.md.
// Язык набора: доска — ткань на молниях. Проём расстёгивается, фигура проваливается под подкладку,
// по изнанке бежит латунный бегунок со сжатой копией фигуры, и на выходе её выталкивает наверх.
import { AZURE, BRASS, HIT, OUT, SOFT, art, circle, clamp, dice, mid, n1, px, rays, shape, tail } from '../vfx-scenes.js'

// Длительности, мс: полная длина сцены с хвостом, без замаха и града. loud — по нему считается sceneTime,
// режим «пауза» останавливает часы у обеих программ. После выпуска изменение требует поднять PROTOCOL.
// Постановка в мс сцены: туннель и ворота ~950, проход ~1050, обмен ~1400; в loud это ×1,6 плюс замах.
export const dur = {
  loud: { gates0: 2300, gates1: 2300, gatePass: 2000, gates2: 3400 },
  full: { gates0: 1500, gates1: 1500, gatePass: 1400, gates2: 2200 }
}

const INK = '#17111f', NAVY = '#0b1c30', DEEP = '#0f2a42'

// Свои голоса: треск зубцов молнии и глухой провал в проём (up — выход наверх).
export const sounds = {
  gateZip(out, at, e, { tone: tn, hiss }) {
    const len = Math.max(.08, (e.dur ?? 200) / 1000), n = Math.max(6, Math.round(len * 60))
    for (let i = 0; i < n; i++) tn(out, at + len * (i / n) ** .85, { f0: 2700 + (i % 3) * 320, f1: 1300, len: .012, peak: .1, type: 'square' })
    hiss(out, at, { len, peak: .08, f0: 3600, f1: 2400, q: 2 })
  },
  gateGulp(out, at, e, { tone: tn, hiss }) {
    const up = !!e.up
    tn(out, at, { f0: up ? 70 : 240, f1: up ? 280 : 50, len: .24, peak: .5 })
    tn(out, at, { f0: up ? 140 : 480, f1: up ? 520 : 90, len: .14, peak: .12, type: 'triangle' })
    hiss(out, at, { len: .22, peak: .2, type: 'lowpass', f0: up ? 300 : 1600, f1: up ? 1800 : 180 })
  }
}

// ---------- общие приёмы набора ----------
// Квадратичная дуга от a до b с выгибом bend: точка и направление на доле k, длина пути.
function arc(a, b, bend) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L
  const c = [clamp((a[0] + b[0]) / 2 + nx * bend * 2, 30, 770), clamp((a[1] + b[1]) / 2 + ny * bend * 2, 30, 770)]
  const at = k => [0, 1].map(j => (1 - k) ** 2 * a[j] + 2 * k * (1 - k) * c[j] + k * k * b[j])
  const dir = k => Math.atan2(2 * (1 - k) * (c[1] - a[1]) + 2 * k * (b[1] - c[1]), 2 * (1 - k) * (c[0] - a[0]) + 2 * k * (b[0] - c[0]))
  let len = 0
  for (let i = 1; i <= 24; i++) { const p = at(i / 24), q = at((i - 1) / 24); len += Math.hypot(p[0] - q[0], p[1] - q[1]) }
  return { d: `M${n1(a[0])} ${n1(a[1])}Q${n1(c[0])} ${n1(c[1])} ${n1(b[0])} ${n1(b[1])}`, at, dir, len }
}

// Шов по изнанке от a до b: прочерчивается за t0…t1, бегунок едет в голове шва, за ним — сжатая копия фигуры ch.
// Латунные стежки бегут до t2 и гаснут к t3. Лежит под фигурами.
function tunnel(S, a, b, bend, t0, t1, t2, t3, ch = null) {
  const { T } = S, r = arc(a, b, bend), dash = `stroke-dasharray="${n1(r.len)} ${n1(r.len + 40)}"`
  const el = S.put(S.trail, 0, 0, shape(r.d, `fill="none" stroke="${NAVY}" stroke-width="24" stroke-linecap="round" ${dash}`) + shape(r.d, `fill="none" stroke="${AZURE}" stroke-width="15" stroke-linecap="round" ${dash}`) + shape(r.d, `fill="none" stroke="${BRASS}" stroke-width="9" stroke-dasharray="5 6"`))
  const [outer, mid0, teeth] = el.children
  T.show(el, t0, t3, 0, Math.max(60, t3 - t2))
  for (const x of [outer, mid0]) T.at(x, 'strokeDashoffset', 0, r.len + 20).to(x, 'strokeDashoffset', t0, t1, 0, SOFT)
  T.at(teeth, 'opacity', 0, 0).to(teeth, 'opacity', t0 + (t1 - t0) * .5, t1, 1).to(teeth, 'strokeDashoffset', t1, t2, -88)
  // Бегунок поворачивается по шву, копия фигуры остаётся стоять прямо.
  const run = (el2, lag, turn) => T.run(el2, t0, t1, k => { const q = SOFT_K(Math.max(0, k - lag) / (1 - lag)), [x, y] = r.at(q); return turn ? { translate: px(x, y), rotate: `${n1(r.dir(q) * 180 / Math.PI)}deg` } : { translate: px(x, y) } }, 14)
  if (ch) {
    const rider = S.put(S.trail, 0, 0, `<g transform="scale(.7)">${circle(54, `fill="${NAVY}" opacity=".75"`)}${circle(54, `fill="none" stroke="${BRASS}" stroke-width="5"`)}${mid(art(ch, 'vs-azure'))}</g>`)
    T.show(rider, t0, t1 + 30, 40, 50, .95)
    T.at(rider, 'translate', 0, px(...a))
    run(rider, .12, false)
  }
  const slider = S.put(S.trail, 0, 0, '<path d="M-12 -13H10L15 0L10 13H-12Z" fill="#f3d27c" stroke="#4a3510" stroke-width="2.500"/><path d="M-12 -5H-30V5H-12Z" fill="#E7BD59" stroke="#4a3510" stroke-width="2.500"/>')
  T.show(slider, t0, t1 + 40, 0, 40)
  T.at(slider, 'translate', 0, px(...a))
  run(slider, 0, true)
  T.event(t0, 'sound', { kind: 'gateZip', dur: (t1 - t0) * 1.4 })
  return r
}
const SOFT_K = k => k * k * (3 - 2 * k)

// Линии скорости сходятся к точке и проворачиваются.
function speed(S, x, y, t0, t1, seed, n = 28) {
  const { T } = S, el = S.put(S.trail, x, y, shape(rays(70, 520, n, seed, 9), `fill="${INK}" opacity=".5"`) + shape(rays(84, 470, Math.round(n / 2), seed + 1, 4), `fill="${AZURE}"`))
  T.show(el, t0, t1, 140, 160)
  T.at(el, 'scale', 0, '1.6 1.6').to(el, 'scale', t0, t1, '1 1', OUT).at(el, 'rotate', 0, '-6deg').to(el, 'rotate', t0, t1, '6deg')
}

// Ударные волны: эллипсы у основания фигуры расходятся по ткани.
function rings(S, x, y, t, n = 3, len = 300) {
  const { T } = S
  for (let i = 0; i < n; i++) {
    const s0 = t + i * 55, k = 2 + i * .5, el = S.put(S.trail, x, y + 30, `<ellipse rx="44" ry="18" fill="none" stroke="${NAVY}" stroke-width="${11 - i * 2}"/><ellipse rx="44" ry="18" fill="none" stroke="${i % 2 ? BRASS : AZURE}" stroke-width="${6 - i}"/>`)
    T.show(el, s0, s0 + len, 0, len * .6)
    T.at(el, 'scale', 0, '.3 .3').to(el, 'scale', s0, s0 + len, `${k} ${k}`, OUT)
  }
}

// Столб света над проёмом: вырастает и тает.
function pillar(S, x, y, t0, t1) {
  const { T } = S, el = S.put(S.air, x, y + 34, `<path d="M-30 0L-20 -150H20L30 0Z" fill="${AZURE}" opacity=".35"/><path d="M-12 0L-7 -170H7L12 0Z" fill="#fff" opacity=".55"/>`)
  T.show(el, t0, t1, 60, 140)
  T.at(el, 'scale', 0, '1 0').to(el, 'scale', t0, t0 + 120, '1 1', OUT).to(el, 'scale', t1 - 140, t1, '.4 1.1')
}

// Брызги латуни и синевы из проёма.
const splash = (S, x, y, t0, t1, seed) => {
  S.dust(x, y + 30, 12, t0, t1, { color: AZURE, r: 90, size: 7, fall: -30, flat: .6, seed, gems: true })
  S.dust(x, y + 30, 8, t0, t1, { color: BRASS, r: 70, size: 5, fall: -10, flat: .6, seed: seed + 3, gems: true })
}

export const scenes = {
  // ---------- порталы ----------
  // Туннель: проём на входе и на выходе, фигура уходит под ткань и выныривает на другом поле.
  gates0(S, p, t) {
    const { T } = S, a = S.c(p.from), b = S.c(p.to), end = t + 940, m = S.men.get(p.man)
    // Сквозь щель видно другое поле.
    const peek = `<path d="M-50 -20H0V20H-50Z" style="fill:var(--light)" opacity=".5"/><path d="M0 -20H50V20H0Z" style="fill:var(--dark)" opacity=".5"/><path d="M-50 -8H50" stroke="${AZURE}" stroke-width="14" opacity=".55"/>`
    const A = S.zip(a[0], a[1] + 34, { lining: peek }), B = S.zip(b[0], b[1] + 34, { lining: peek })
    T.show(A.el, t, end, 0, 60)
    T.show(B.el, t + 80, end, 0, 60)
    A.open(t, t + 200)
    B.open(t + 80, t + 270)
    T.event(t, 'sound', { kind: 'gateZip', dur: 220 }).event(t + 80, 'sound', { kind: 'gateZip', dur: 210 })
    speed(S, ...a, t + 40, t + 380, 5)
    pillar(S, ...a, t + 120, t + 420)
    // Фигура проваливается за подкладку.
    S.raise(p.man)
    T.to(m.body, 'scale', t + 150, t + 210, '1.12 .86', 'ease-in').to(m.body, 'scale', t + 210, t + 240, '1 1', HIT)
    S.sink(m, t + 210, t + 380)
    T.event(t + 210, 'sound', { kind: 'gateGulp' })
    splash(S, ...a, t + 330, t + 560, 7)
    // По изнанке бежит шов, на нём — сжатая копия фигуры.
    tunnel(S, a, b, 46, t + 280, t + 560, t + 820, t + 920, p.ch)
    // Выход: копия выныривает, ткань вздрагивает.
    const twin = S.enlist({ id: 'twin', ch: p.ch, sq: p.to })
    T.at(twin.root, 'opacity', 0, 0).at(twin.root, 'opacity', t + 560, 1)
    S.rise(twin, t + 560, t + 720)
    T.event(t + 560, 'sound', { kind: 'gateGulp', up: true })
    T.to(twin.body, 'scale', t + 720, t + 750, '1.14 .86').to(twin.body, 'scale', t + 750, t + 820, '1 1', OUT)
    S.ink(b[0], b[1] + 34, t + 715, { r: 62, color: AZURE, lines: 18, dur: 80 })
    rings(S, ...b, t + 720)
    speed(S, ...b, t + 600, t + 900, 9)
    pillar(S, ...b, t + 640, t + 930)
    splash(S, ...b, t + 715, t + 930, 11)
    A.close(t + 700, t + 860)
    B.close(t + 760, t + 920)
    T.event(t + 700, 'sound', { kind: 'gateZip', dur: 160 }).event(t + 760, 'sound', { kind: 'gateZip', dur: 160 })
    return end
  },

  // Ворота: два проёма расстёгиваются, их сшивает латунный шов, над обоими встают столбы света.
  gates1(S, p, t) {
    const { T } = S, end = t + 700, [P, Q] = p.pair.map(s => S.c(s))
    const ovals = p.pair.map((s, i) => {
      const o = S.oval(s), [x, y] = S.c(s), t0 = t + i * 90
      o.open(t0, t0 + 260)
      T.event(t0, 'sound', { kind: 'gateZip', dur: 260 })
      speed(S, x, y, t0, t0 + 340, 13 + i, 22)
      rings(S, x, y - 20, t0 + 240, 2, 260)
      pillar(S, x, y, t0 + 420, t0 + 640 - i * 60)
      const glint = S.put(S.air, x, y + 10, shape('M0 -30L6 -6L30 0L6 6L0 30L-6 6L-30 0L-6 -6Z', `fill="#fff" stroke="${AZURE}" stroke-width="3"`))
      T.show(glint, t + 560 + i * 30, end + 20, 0, 60)
      T.at(glint, 'scale', 0, '.2 .2').to(glint, 'scale', t + 560 + i * 30, t + 620 + i * 30, '1.3 1.3', OUT).to(glint, 'rotate', t + 560, end, '90deg')
      return o
    })
    tunnel(S, P, Q, 40, t + 300, t + 540, t + 680, end)
    for (const [x, y] of [P, Q]) S.ink(x, y + 10, t + 545, { r: 48, color: AZURE, lines: 14, dur: 70, core: false })
    const done = tail(S, p, end)
    // Проёмы держатся до самого settle (t1 = null): дальше их сменят значки ворот на доске без пустого промежутка.
    for (const o of ovals) T.show(o.el, t, null)
    return done
  },

  // Проход: вход в ворота, шов по изнанке, выход. Взятие на выходе — град ударов из проёма входа.
  gatePass(S, p, t) {
    const { T } = S, m = p.move, man = S.man(m.id, m.ch, m.from)
    const A = S.oval(m.to), B = S.oval(m.exit), a = S.c(m.to), b = S.c(m.exit)
    T.show(A.el, t, null)
    T.show(B.el, t, null)
    for (const s of [m.to, m.exit]) S.mute(s, t)
    S.untie(t)
    // Проёмы вздрагивают, к входу тянутся линии скорости.
    rings(S, a[0], a[1] - 20, t, 2, 240)
    rings(S, b[0], b[1] - 20, t + 40, 2, 240)
    speed(S, ...a, t, t + 300, 17)
    if (m.from !== m.to) S.streak(m.from, m.to, t + 20, t + 220, AZURE, 24)
    S.slide(m.id, m.to, t, t + 200)
    t += 200
    const lip = { L: 38, H: 31, y: 60 }
    // Край проёма подворачивается, фигура проваливается за подкладку.
    const curl = S.put(S.trail, a[0], a[1] + 10, shape('M-40 6Q0 46 40 6Q30 40 0 42Q-30 40 -40 6Z', `fill="${BRASS}" stroke="#4a3510" stroke-width="3"`))
    T.show(curl, t, t + 320, 40, 60)
    S.lip(man, t + 40, null, lip)
    T.to(man.body, 'scale', t, t + 50, '1.1 .88').to(man.body, 'translate', t + 50, t + 210, px(0, 116), HIT).at(man.root, 'opacity', t + 210, 0)
    T.event(t + 50, 'sound', { kind: 'gateGulp' })
    splash(S, ...a, t + 170, t + 400, 21)
    tunnel(S, a, b, 50, t + 180, t + 440, t + 700, t + 800, m.ch)
    // Взятие на выходе: копии атакующего летят из проёма входа, пока сама фигура под тканью.
    let rise = t + 440
    if (m.cap && !m.hold && S.smashing(m.cap.id)) S.smash([m.cap.id], rise, { ch: m.ch, sq: m.to })
    else if (m.cap && !m.hold && S.men.has(m.cap.id)) {
      S.off(m.cap.id, rise + 120)
      S.dust(...S.c(m.cap.sq), 10, rise + 120, rise + 320, { r: 70, color: m.cap.ch < 'a' ? '#fbf6ea' : '#38415a', size: 8, gems: true })
    }
    const twin = S.enlist({ id: 'twin' + m.id, ch: m.ch, sq: m.exit })
    T.at(twin.root, 'opacity', 0, 0).at(twin.root, 'opacity', rise + 10, 1)
    S.lip(twin, rise + 10, rise + 190, lip)
    T.at(twin.body, 'translate', 0, px(0, 116)).to(twin.body, 'translate', rise + 10, rise + 180, px(0, 0), OUT)
    T.to(twin.body, 'scale', rise + 180, rise + 210, '1.14 .86').to(twin.body, 'scale', rise + 210, rise + 280, '1 1', OUT)
    T.event(rise + 10, 'sound', { kind: 'gateGulp', up: true })
    S.ink(b[0], b[1] + 10, rise + 175, { r: 64, color: AZURE, lines: 18, dur: 80 })
    rings(S, ...b, rise + 180)
    speed(S, ...b, rise + 40, rise + 400, 23)
    pillar(S, ...b, rise + 60, rise + 400)
    splash(S, ...b, rise + 175, rise + 400, 25)
    const end = rise + 480
    A.shut(rise + 250, rise + 410)
    B.shut(rise + 300, end - 10)
    T.event(rise + 250, 'sound', { kind: 'gateZip', dur: 170 }).event(rise + 300, 'sound', { kind: 'gateZip', dur: 200 })
    T.at(A.el, 'opacity', end, 0).at(B.el, 'opacity', end, 0)
    return end
  },

  // Обмен: обе фигуры уходят под ткань, их копии встречаются на изнанке и выныривают на чужих местах.
  gates2(S, p, t) {
    const { T } = S, [a, b] = p.pair, A = S.c(a.sq), B = S.c(b.sq), end = t + 1400, M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], d = dice(51)
    S.panel(t, t + 1240, AZURE)
    // Доска выворачивается изнанкой: тёмная подкладка с латунной строчкой.
    let stitch = ''
    for (let i = -8; i < 16; i++) stitch += `M${i * 100} 0L${i * 100 + 800} 800`
    const back = S.put(S.ground, 0, 0, `<rect width="800" height="800" fill="${DEEP}" opacity=".62"/>` + shape(stitch, `fill="none" stroke="${BRASS}" stroke-width="3" stroke-dasharray="6 9" opacity=".45"`))
    T.show(back, t + 120, t + 1200, 220, 240)
    T.to(back.lastChild, 'strokeDashoffset', t + 120, t + 1200, -150)
    const zips = [a, b].map((m, i) => {
      const [x, y] = S.c(m.sq), flap = S.put(S.trail, x, y, `<rect x="-47" y="-47" width="94" height="94" fill="${NAVY}" stroke="${AZURE}" stroke-width="5"/><path d="M-47 -47L47 47M47 -47L-47 47" stroke="#1c4a70" stroke-width="3"/>`)
      T.show(flap, t + 40, t + 1240, 40, 60)
      T.at(flap, 'scale', 0, '1 0').to(flap, 'scale', t + 40, t + 220, '1 1', OUT).to(flap, 'scale', t + 1100, t + 1230, '1 0', HIT)
      const z = S.zip(x, y + 36, { L: 48, H: 14 })
      T.show(z.el, t + i * 60, t + 1240, 0, 40)
      z.open(t + i * 60, t + 230 + i * 60)
      T.event(t + i * 60, 'sound', { kind: 'gateZip', dur: 220 })
      speed(S, x, y, t + i * 60, t + 420, 31 + i, 24)
      return z
    })
    // Обе фигуры приседают и проваливаются.
    for (const m of [a, b]) {
      const man = S.raise(m.id)
      T.to(man.body, 'scale', t + 200, t + 260, '1.12 .86', 'ease-in').to(man.body, 'scale', t + 260, t + 290, '1 1', HIT)
      S.sink(man, t + 260, t + 440)
      splash(S, ...S.c(m.sq), t + 380, t + 600, m === a ? 41 : 47)
    }
    T.event(t + 260, 'sound', { kind: 'gateGulp' })
    // Два шва навстречу; копии проходят друг мимо друга в середине — там удар.
    tunnel(S, A, B, 62, t + 400, t + 780, t + 1000, t + 1140, a.ch)
    tunnel(S, B, A, 62, t + 400, t + 780, t + 1000, t + 1140, b.ch)
    T.event(t + 520, 'sound', { kind: 'whoosh', dur: 200 })
    S.ink(...M, t + 590, { r: 84, color: AZURE, lines: 24, dur: 90 })
    rings(S, M[0], M[1] - 30, t + 595, 3, 340)
    for (let i = 0; i < 10; i++) {
      const el = S.put(S.air, ...M, `<rect x="-5" y="-5" width="10" height="10" transform="rotate(45)" fill="${i % 2 ? BRASS : '#fff'}" stroke="${INK}" stroke-width="2"/>`), an = d(0, Math.PI * 2), r = d(90, 170)
      T.show(el, t + 600, t + 900, 0, 160)
      T.to(el, 'translate', t + 600, t + 900, px(Math.cos(an) * r, Math.sin(an) * r), OUT).to(el, 'rotate', t + 600, t + 900, `${n1(d(-300, 300))}deg`)
    }
    // Копии выныривают на чужих местах.
    for (const [m, to, i] of [[a, b.sq, 0], [b, a.sq, 1]]) {
      const twin = S.enlist({ id: 'twin' + m.id, ch: m.ch, sq: to }), [x, y] = S.c(to), t0 = t + 790 + i * 50
      T.at(twin.root, 'opacity', 0, 0).at(twin.root, 'opacity', t0, 1)
      S.rise(twin, t0, t0 + 190)
      T.to(twin.body, 'scale', t0 + 190, t0 + 220, '1.14 .86').to(twin.body, 'scale', t0 + 220, t0 + 300, '1 1', OUT)
      S.ink(x, y + 10, t0 + 185, { r: 60, color: AZURE, lines: 16, dur: 80 })
      rings(S, x, y, t0 + 190)
      pillar(S, x, y, t0 + 120, t0 + 480)
      splash(S, x, y, t0 + 185, t0 + 420, 61 + i)
    }
    T.event(t + 790, 'sound', { kind: 'gateGulp', up: true })
    zips.forEach((z, i) => { z.close(t + 1080 + i * 40, t + 1220 + i * 40); T.event(t + 1080 + i * 40, 'sound', { kind: 'gateZip', dur: 150 }) })
    // Латунные искры медленно оседают до конца.
    S.dust(...M, 14, t + 1000, end, { color: BRASS, r: 220, r0: 30, size: 6, fall: 40, seed: 71, gems: true })
    return end
  }
}

export const words = {
  gates0: () => 'Фигура прошла туннелем',
  gates1: () => 'Ворота открыты до конца следующего хода',
  gatePass: () => 'Фигура прошла через ворота',
  gates2: () => 'Фигуры поменялись местами'
}

export default { scenes, dur, words, sounds }

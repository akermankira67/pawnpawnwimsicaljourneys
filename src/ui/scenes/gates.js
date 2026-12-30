// Сцены набора «Порталы» (ключ gates): проход через ворота. Сами умения набора идут общей сценой (extra.js).
// Каждая сцена: (S — сцена доски A, p — пункт плана, t — начало в мс, B — вторая доска или null, card — карточка соперника) → конец.
// Время — в мс сцены: каркас растягивает его в k раз и вставляет град ударов (S.smash), см. «API для авторов сцен» в docs/vfx-contract.md.
// Язык набора: доска — ткань на молниях. Проём расстёгивается, фигура проваливается под подкладку,
// по изнанке бежит латунный бегунок со сжатой копией фигуры, и на выходе её выталкивает наверх.
import { AZURE, BRASS, HIT, OUT, SOFT, art, circle, clamp, mid, n1, px, rays, shape } from '../vfx-scenes.js'

// Длительности, мс: полная длина сцены с хвостом, без замаха и града. loud — по нему считается sceneTime,
// режим «пауза» останавливает часы у обеих программ. После выпуска изменение требует поднять PROTOCOL.
// Постановка в мс сцены: туннель и ворота ~950, проход ~1050, обмен ~1400; в loud это ×1,6 плюс замах.
export const dur = {
  loud: { gatePass: 2000 },
  full: { gatePass: 1400 }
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
}

export const words = {
  gatePass: () => 'Фигура прошла через ворота'
}

export default { scenes, dur, words, sounds }

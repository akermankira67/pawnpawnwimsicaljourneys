// Сцены: набор «Ремонт».
// Каждая сцена: (S — сцена доски A, p — пункт плана, t — начало в мс, B — вторая доска или null, card — карточка соперника) → конец.
// Время — в мс сцены: каркас растягивает его в k раз и вставляет град ударов (S.smash), см. «API для авторов сцен» в docs/vfx-contract.md.
// Образ набора — мастерская: чертёж клетки, проволочный каркас, швы-стежки, лак и золотая заливка трещин.
import { BODY, HIT, NS, OUT, PINK, SOFT, TEAL, art, ban, circle, clamp, crack, dice, disc, mid, n1, path, poly, px, rays, seams, shape, star, tail, text, tone } from '../vfx-scenes.js'

// Длительности, мс: полная длина сцены с хвостом, без замаха и града. loud — по нему считается sceneTime,
// режим «пауза» останавливает часы у обеих программ. После выпуска изменение требует поднять PROTOCOL.
export const dur = {
  loud: { repair0: 2300, repair1: 2300, repair2: 3400 },
  full: { repair0: 1400, repair1: 1400, repair2: 2000 }
}

const INK = '#17111f'
const UP = 'polygon(-60px 60px,60px 60px,60px 60px,-60px 60px) view-box', OPEN = 'polygon(-60px 60px,60px 60px,60px -60px,-60px -60px) view-box'

// Чертёж клетки: пунктирная рамка, диагонали и мерные засечки рисуются по очереди.
function blueprint(S, s, t0, t1) {
  const [x, y] = S.c(s), { T } = S
  const el = S.put(S.ground, x, y, `<rect x="-50" y="-50" width="100" height="100" fill="${TEAL}" opacity=".28"/>` +
    shape('M-50 -50L50 50M50 -50L-50 50M0 -50V50M-50 0H50', `stroke="${TEAL}" stroke-width="2" stroke-dasharray="6 6" opacity=".9"`) +
    `<rect x="-46" y="-46" width="92" height="92" fill="none" stroke="${INK}" stroke-width="7"/><rect x="-46" y="-46" width="92" height="92" fill="none" stroke="${TEAL}" stroke-width="3.500" stroke-dasharray="14 6"/>` +
    shape([-30, -10, 10, 30].map(k => `M${k} -46V-38M${k} 46V38M-46 ${k}H-38M46 ${k}H38`).join(''), `stroke="#fff" stroke-width="3"`))
  T.show(el, t0, t1, 0, 140)
  T.at(el, 'scale', 0, '.2 .2').to(el, 'scale', t0, t0 + 90, '1 1', OUT).at(el, 'rotate', 0, '-45deg').to(el, 'rotate', t0, t0 + 90, '0deg', OUT)
  return el
}
// Тонкое кольцо: расходится и гаснет.
function wave(S, x, y, t0, t1, color = TEAL, r = 60, k = 2.6, w = 9) {
  const el = S.put(S.trail, x, y, circle(r, `fill="none" stroke="${INK}" stroke-width="${w + 6}"`) + circle(r, `fill="none" stroke="${color}" stroke-width="${w}"`))
  S.T.show(el, t0, t1, 0, (t1 - t0) * .7)
  S.T.at(el, 'scale', 0, '.3 .3').to(el, 'scale', t0, t1, `${k} ${k}`, OUT)
}
// Стежки поперёк шва вспыхивают один за другим, каждый — щелчок.
function stitches(S, a, b, t0, t1, n = 5, color = PINK) {
  const { T } = S, an = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI
  for (let i = 0; i < n; i++) {
    const k = (i + .5) / n, at = t0 + (t1 - t0) * i / n
    const el = S.put(S.trail, a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, shape('M-7 -11L7 11M7 -11L-7 11', `stroke="${INK}" stroke-width="9" stroke-linecap="round"`) + shape('M-7 -11L7 11M7 -11L-7 11', `stroke="${color}" stroke-width="4.500" stroke-linecap="round"`), an)
    T.show(el, at, t1 + 160, 0, 120)
    T.at(el, 'scale', 0, '1.8 1.8').to(el, 'scale', at, at + 40, '1 1', HIT)
    T.event(at, 'sound', { kind: 'repairSnap', i })
  }
}
// Блик лака проходит по фигуре наискосок.
function gloss(S, ch, s, t0, t1) {
  const [x, y] = S.c(s), el = S.put(S.air, x, y, `<g style="clip-path:path('${BODY[ch.toLowerCase()]}') view-box" transform="translate(-47.6 -47.6) scale(.952)"><g><path d="M-30 0H0L-40 100H-70Z" fill="#fff" opacity=".85"/><path d="M8 0H20L-20 100H-32Z" fill="#fff" opacity=".6"/></g></g>`)
  const band = el.firstChild.firstChild
  S.T.show(el, t0, t1, 0, 40)
  S.T.at(band, 'translate', 0, px(0, 0)).to(band, 'translate', t0, t1, px(170, 0), SOFT)
}
// Золотая заливка швов: проступает и уходит снизу вверх.
function kintsugi(S, ch, s, t0, t1) {
  const el = S.put(S.air, ...S.c(s), mid(seams(ch, '#FFD447', INK)))
  S.T.show(el, t0, t1, 30, 0)
  S.T.at(el, 'clipPath', 0, 'polygon(-60px -60px,60px -60px,60px 60px,-60px 60px) view-box').to(el, 'clipPath', t0 + (t1 - t0) * .45, t1, 'polygon(-60px -60px,60px -60px,60px -60px,-60px -60px) view-box', 'ease-in')
}

// Чертёжный лист: поля становятся синькой с мелкой и крупной сеткой. Растёт от клетки и сходит к ней же.
function sheet(S, x, y, t0, t1, t2, t3) {
  const fine = Array.from({ length: 33 }, (_, i) => `M${i * 25} 0V800M0 ${i * 25}H800`).join(''), wide = Array.from({ length: 9 }, (_, i) => `M${i * 100} 0V800M0 ${i * 100}H800`).join('')
  const el = S.world('#3a8f96', '#1f626b', shape(fine, 'stroke="#c6fffa" stroke-width="1" opacity=".22"') + shape(wide, 'stroke="#c6fffa" stroke-width="2.500" opacity=".45"'))
  S.T.at(el, 'clipPath', 0, disc(0, x, y)).to(el, 'clipPath', t0, t1, disc(1150, x, y), 'ease-in').to(el, 'clipPath', t2, t3, disc(0, x, y), 'ease-out')
  return el
}
// Лист чертежа с проволочной фигурой: висит над клеткой, а к моменту сборки слетает в неё.
function draft(S, ch, s, t0, t1) {
  const { T } = S, [x, y] = S.c(s), cx = clamp(x, 110, 690), cy = y > 400 ? y - 210 : y + 210
  const grid = [-52, -26, 0, 26, 52].map(k => `M${k} -74V74M-74 ${k}H74`).join('')
  const el = S.put(S.air, cx, cy, `<rect x="-80" y="-80" width="160" height="160" rx="10" fill="#0f3a42" stroke="${INK}" stroke-width="9"/>` + shape(grid, 'stroke="#c6fffa" stroke-width="1.500" opacity=".3"') +
    `<rect x="-70" y="-70" width="140" height="140" rx="5" fill="none" stroke="${TEAL}" stroke-width="3" stroke-dasharray="12 6"/>` +
    shape('M-62 70V-62M-62 -62L-67 -52M-62 -62L-57 -52M70 62H-50M70 62L60 57M70 62L60 67', `stroke="${PINK}" stroke-width="3" fill="none"`) +
    `<g class="w" transform="scale(1.35)">${mid(art(ch, 'vs-wire'))}</g>`)
  const w = el.querySelector('.w')
  T.show(el, t0, t1, 50, 0)
  T.at(el, 'scale', 0, '.3 .3').to(el, 'scale', t0, t0 + 90, '1.2 1.2', OUT).at(el, 'rotate', 0, '-8deg').to(el, 'rotate', t0, t0 + 90, '3deg', OUT)
  T.at(w, 'clipPath', 0, 'polygon(-70px 70px,70px 70px,70px 70px,-70px 70px) view-box').to(w, 'clipPath', t0 + 60, t0 + 220, 'polygon(-70px 70px,70px 70px,70px -70px,-70px -70px) view-box')
  T.to(el, 'translate', t1 - 90, t1, px(x - cx, y - cy), HIT).to(el, 'scale', t1 - 90, t1, '.5 .5', HIT).to(el, 'rotate', t1 - 90, t1, '0deg', HIT)
  const l = S.line([cx, cy + (cy < y ? 80 : -80)], [x, y], `stroke="${TEAL}" stroke-width="4" stroke-dasharray="6 8"`)
  T.show(l.el, t0 + 90, t1 - 90, 40, 30)
  return el
}
// Катушка перемотки под фигурой: большая, со спицами, крутится против часовой стрелки.
function spool(S, x, y, r) {
  const holes = Array.from({ length: 6 }, (_, i) => { const a = i * Math.PI / 3; return circle(r * .17, `fill="#0f3a42" stroke="${INK}" stroke-width="4"`, Math.cos(a) * r * .55, Math.sin(a) * r * .55) }).join('')
  const arrows = [0, 90, 180, 270].map(q => `<g transform="rotate(${q})">${shape(`M${-r * .2} ${-r * 1.06}L${r * .08} ${-r * .94}L${-r * .2} ${-r * .82}Z`, `fill="${PINK}" stroke="${INK}" stroke-width="4"`)}</g>`).join('')
  return S.put(S.ground, x, y, `<g opacity=".7">` + circle(r, `fill="${TEAL}" stroke="${INK}" stroke-width="10"`) + circle(r * .86, `fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="${n1(r * .2)} ${n1(r * .1)}"`) + holes + circle(r * .16, `fill="#fff" stroke="${INK}" stroke-width="5"`) + '</g>' + arrows)
}

export const scenes = {
  // ---------- возврат: пешка на шаг назад ----------
  repair0(S, p, t) {
    const { T } = S, a = S.c(p.from), b = S.c(p.to), m = S.men.get(p.man), back = t + 300, land = t + 370, end = t + 600
    // Доска становится чертёжным листом, под пешкой — большая катушка перемотки.
    sheet(S, ...b, t + 20, t + 170, land + 80, end)
    const sp = spool(S, a[0], a[1], 150)
    T.show(sp, t, end, 180, 180)
    T.at(sp, 'scale', 0, '.4 .4').to(sp, 'scale', t, t + 140, '1 1', OUT).to(sp, 'rotate', t, land, '-540deg', 'cubic-bezier(.4,0,.6,1)')
    T.to(sp, 'translate', back, land, px(b[0] - a[0], b[1] - a[1]), HIT).to(sp, 'scale', land, end, '1.3 1.3', 'ease-in')
    // Чертёж и проволочная форма на прежнем месте пешки.
    blueprint(S, p.to, t + 40, end)
    const mould = S.ghost(p.ch, p.to, 'vs-wire')
    T.show(mould, t + 60, land + 20, 30, 40)
    T.at(mould, 'clipPath', 0, UP).to(mould, 'clipPath', t + 60, t + 220, OPEN)
    // Катушка перемотки вокруг пешки крутится против часовой стрелки.
    const arrows = [0, 120, 240].map(r => `<g transform="rotate(${r})"><path d="M-16 -62L4 -53L-16 -44Z" fill="${PINK}" stroke="${INK}" stroke-width="3"/></g>`).join('')
    const reel = S.put(S.trail, a[0], a[1] + 4, circle(54, `fill="none" stroke="${INK}" stroke-width="15"`) + circle(54, `fill="none" stroke="${TEAL}" stroke-width="8" stroke-dasharray="30 12"`) + arrows)
    T.show(reel, t, land + 120, 60, 120)
    T.at(reel, 'scale', 0, '.3 .3').to(reel, 'scale', t, t + 110, '1 1', OUT).to(reel, 'rotate', t, land, '-720deg', 'cubic-bezier(.4,0,.6,1)')
    T.to(reel, 'translate', back, land, px(b[0] - a[0], b[1] - a[1]), HIT).to(reel, 'scale', land, land + 120, '0 0', 'ease-in')
    // Знак перемотки над пешкой.
    const rw = S.put(S.air, a[0], Math.max(30, a[1] - 72), `<rect x="-30" y="-17" width="60" height="34" rx="8" fill="${INK}"/><rect x="-27" y="-14" width="54" height="28" rx="6" fill="none" stroke="${TEAL}" stroke-width="3"/>` + shape('M-2 -10L-20 0L-2 10ZM18 -10L0 0L18 10Z', `fill="${TEAL}"`))
    T.show(rw, t + 60, back, 0, 60)
    T.at(rw, 'scale', 0, '1.8 1.8').to(rw, 'scale', t + 60, t + 110, '1 1', HIT)
    T.event(t + 80, 'sound', { kind: 'repairRewind' })
    // Шов к прежнему месту и стежки по нему.
    const seam = S.draw(S.line([a[0], a[1] + 30], [b[0], b[1] + 30], `stroke="${TEAL}" stroke-width="9"`), t + 110, t + 200)
    T.show(seam.el, t + 110, end, 0, 140)
    stitches(S, [a[0], a[1] + 30], [b[0], b[1] + 30], t + 190, t + 290, 4)
    // Крупинки лака бегут к прежнему месту раньше пешки.
    const d = dice(6)
    for (let i = 0; i < 14; i++) {
      const el = S.put(S.trail, a[0] + d(-20, 20), a[1] + 30 + d(-12, 8), circle(d(3, 7), `fill="${i % 3 ? TEAL : PINK}" stroke="${INK}" stroke-width="1.500"`)), t0 = t + 120 + i * 9
      T.show(el, t0, end, 0, 90)
      T.to(el, 'translate', t0, t0 + 110, px(b[0] - a[0], b[1] - a[1]), SOFT)
    }
    T.to(m.body, 'scale', t + 220, back, '1.12 .84', 'ease-in')
    // Копии пешки отступают первыми: ход разматывается назад.
    for (let i = 1; i <= 3; i++) {
      const k = i / 4, el = S.put(S.trail, a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, mid(art(p.ch, 'vs-teal')))
      T.show(el, back - 40 + 15 * (3 - i), land + 120, 0, 120, .2 + .12 * i)
    }
    T.show(S.ghost(p.ch, p.from, 'vs-teal'), back, end, 0, 180, .5)
    S.slide(p.man, p.to, back, land, HIT)
    T.to(m.body, 'scale', land, land + 50, '1 1', OUT)
    S.ink(b[0], b[1] + 10, land, { r: 56, color: TEAL, lines: 14 })
    // Форма застывает лаком поверх пешки.
    T.show(S.ghost(p.ch, p.to, 'vs-teal', S.air), land, land + 90, 0, 60, .7)
    gloss(S, p.ch, p.to, land + 60, land + 180)
    S.dust(b[0], b[1] - 10, 12, land, end, { color: TEAL, r: 70, size: 6, gems: true, seed: 4 })
    wave(S, b[0], b[1] + 20, land + 10, end + 40)
    const done = tail(S, p, end)
    // Пешка этим ходом больше не ходит.
    const no = S.put(S.air, b[0] - 32, b[1] - 32, ban)
    T.show(no, land + 70, done)
    T.at(no, 'scale', 0, '2 2').to(no, 'scale', land + 70, land + 120, '1 1', HIT)
    return done
  },

  // ---------- восстановление: взятая пешка возвращается на исходную клетку ----------
  repair1(S, p, t) {
    const { T } = S, [x, y] = S.c(p.sq), m = S.man(p.man, p.ch, p.sq), from = [x + (x > 400 ? -270 : 270), S.tray(p.c)], join = t + 560, end = t + 820
    sheet(S, x, y, t, t + 150, join + 60, end)
    blueprint(S, p.sq, t, end)
    draft(S, p.ch, p.sq, t + 60, join)
    const wire = S.ghost(p.ch, p.sq, 'vs-wire')
    T.at(wire, 'clipPath', 0, UP).to(wire, 'clipPath', t + 30, t + 190, OPEN)
    T.show(wire, t + 30, join + 20, 20, 60)
    const halo = S.put(S.trail, x, y + 34, `<ellipse rx="40" ry="14" fill="none" stroke="${TEAL}" stroke-width="5"/><ellipse rx="54" ry="20" fill="none" stroke="${PINK}" stroke-width="3" stroke-dasharray="16 12"/>`)
    T.show(halo, t, end, 60, 120)
    T.to(halo, 'rotate', t, end, '220deg')
    // Нить от лотка потерь к клетке: по ней приходят детали.
    const thread = S.draw(S.line(from, [x, y + 10], `stroke="${PINK}" stroke-width="5" stroke-dasharray="10 10"`), t + 80, t + 200)
    T.show(thread.el, t + 80, join, 0, 120)
    T.event(t + 60, 'sound', { kind: 'repairRewind', soft: true })
    // Кусочки прилетают из лотка: сперва основание, последним навершие.
    const bits = S.shards(p.ch, p.sq)
    S.gather(bits, from, p.sq, t + 160, join, 5, 60)
    for (const { el } of bits) T.at(el, 'opacity', join, 0)
    for (let i = 0; i < 6; i++) T.event(t + 410 + i * 26, 'sound', { kind: 'repairSnap', i })
    S.on(p.man, join)
    S.ink(x, y, join - 10, { r: 62, color: TEAL, lines: 16, dur: 70 })
    T.event(join, 'sound', { kind: 'repairWeld' })
    kintsugi(S, p.ch, p.sq, join, join + 220)
    gloss(S, p.ch, p.sq, join + 120, join + 230)
    T.at(m.body, 'scale', join, '1.14 .88').to(m.body, 'scale', join, join + 70, '1 1', OUT)
    S.dust(x, y - 20, 14, join, end, { color: TEAL, r: 80, size: 6, gems: true, seed: 9 })
    S.dust(x, y - 10, 10, join + 20, end, { color: '#FFD447', r: 60, size: 3, seed: 10 })
    wave(S, x, y + 10, join + 10, end + 20)
    wave(S, x, y + 10, join + 60, end + 20, PINK, 50, 3.2, 6)
    return end
  },

  // ---------- сборка: своя пешка разбирается, взятая фигура возвращается ----------
  repair2(S, p, t) {
    const { T } = S, { donor } = p, a = S.c(donor.sq), b = S.c(p.sq), burst = t + 440, join = t + 1000, end = t + 1220
    S.panel(t, burst + 40, TEAL, -1)
    // Крупный план пешки в косой панели: по ней пойдут трещины.
    const cx = a[0] < 400 ? 560 : 240, cy = a[1] < 400 ? 540 : 260
    const box = [[-190, -120], [170, -160], [190, 130], [-165, 165]]
    const zoom = S.put(S.air, cx, cy, shape(path(box), `fill="${TEAL}" stroke="${INK}" stroke-width="12"`) + `<g style="clip-path:${poly(box)}">${shape(rays(90, 300, 34, 14, 9), `fill="${INK}"`)}<g transform="translate(-150 -165) scale(3)">${art(donor.ch)}</g><g class="z"></g></g>`)
    const lens = zoom.querySelector('.z')
    T.show(zoom, t + 20, burst, 30, 60)
    T.at(zoom, 'scale', 0, '.7 .7').to(zoom, 'scale', t + 20, t + 90, '1 1', OUT)
    // Пешку уничтожает умение: град ударов каркаса (ударные волны, трещины, счётчик, тряска, стоп-кадр).
    // Вставка идёт в момент первого удара: всё, что дальше, сдвигается на её длину, крупный план держится весь град.
    const d = dice(8)
    const aim = S.put(S.trail, a[0], a[1], shape(tone(120, 13, 40), `fill="${INK}" opacity=".45"`) + shape(rays(70, 330, 30, 17, 8), `fill="${INK}" opacity=".55"`) + shape(rays(80, 300, 12, 19, 4), `fill="${TEAL}"`))
    T.show(aim, t + 20, burst + 80, 180, 180)
    T.at(aim, 'scale', 0, '1.4 1.4').to(aim, 'scale', t + 20, burst, '1 1', 'ease-in').to(aim, 'rotate', t + 20, burst + 80, '14deg')
    if (!S.smash([donor.id], t + 120, null, true)) {
      // Без града (обычные эффекты без вставки не бывают, но на всякий случай) — один удар клином.
      S.ink(a[0], a[1], t + 300, { r: 60, color: TEAL, seed: 9 })
      T.event(t + 300, 'sound', { kind: 'repairChisel', i: 0, n: 1 })
    }
    // Пешка разлетается на пластины, они зависают и летят к новому месту.
    S.off(donor.id, burst)
    S.ink(a[0], a[1], burst, { r: 82, color: TEAL, seed: 12 })
    T.event(burst, 'sound', { kind: 'shatter' })
    const plates = S.shards(donor.ch, donor.sq)
    plates.forEach(({ el, dx, dy }, i) => {
      const t0 = burst + i * 5, an = Math.atan2(dy, dx), up = [Math.cos(an) * d(40, 70), Math.sin(an) * d(30, 60) - 30], t1 = t + 620 + i * 24
      T.show(el, t0, t1 + 130, 0, 30)
      T.to(el, 'translate', t0, t0 + 120, px(...up), OUT).to(el, 'rotate', t0, t0 + 120, `${n1(d(-120, 120))}deg`, OUT)
      T.to(el, 'translate', t1, t1 + 130, px(b[0] - a[0] + d(-14, 14), b[1] - a[1] + d(-10, 20)), HIT).to(el, 'rotate', t1, t1 + 130, '0deg', HIT)
    })
    // Основание катится ребром.
    const base = S.put(S.trail, a[0], a[1] + 26, `${circle(17, `fill="${donor.ch < 'a' ? '#fbf6ea' : '#38415a'}" stroke="${INK}" stroke-width="4"`)}<path d="M-17 0H17M0 -17V17" stroke="${PINK}" stroke-width="4"/>`)
    T.show(base, burst + 20, t + 760, 0, 40)
    T.to(base, 'translate', burst + 40, t + 720, px(b[0] - a[0], b[1] - a[1]), SOFT).to(base, 'rotate', burst + 40, t + 720, `${b[0] >= a[0] ? 720 : -720}deg`, SOFT)
    const seam = S.draw(S.line([a[0], a[1] + 43], [b[0], b[1] + 43], `stroke="${PINK}" stroke-width="5" opacity=".8"`), burst + 40, t + 720)
    T.show(seam.el, burst + 20, join, 0, 160)
    const ring = S.put(S.trail, a[0], a[1] + 30, `<ellipse rx="36" ry="13" fill="none" stroke="${TEAL}" stroke-width="6"/>`)
    T.show(ring, burst, end, 0, 420)
    // На стартовом поле: чертёж, каркас, детали из лотка и пластины пешки.
    sheet(S, ...b, t + 380, t + 540, join + 60, end)
    blueprint(S, p.sq, t + 380, end)
    draft(S, p.ch, p.sq, t + 470, join)
    const wire = S.ghost(p.ch, p.sq, 'vs-wire')
    T.at(wire, 'clipPath', 0, UP).to(wire, 'clipPath', t + 420, t + 620, OPEN)
    T.show(wire, t + 420, join + 10, 60, 40)
    const bits = S.shards(p.ch, p.sq), m = S.man(p.man, p.ch, p.sq)
    S.gather(bits, [b[0] + (b[0] > 400 ? -260 : 260), S.tray(p.c)], p.sq, t + 560, join - 10, 13, 80)
    for (const { el } of bits) T.at(el, 'opacity', join, 0)
    for (let i = 0; i < 6; i++) T.event(t + 800 + i * 30, 'sound', { kind: 'repairSnap', i: i + 2 })
    S.on(p.man, join)
    S.ink(b[0], b[1], join, { r: 86, color: TEAL, dur: 80 })
    T.event(join, 'sound', { kind: 'repairWeld', big: true })
    const inked = S.ghost(p.ch, p.sq, 'vs-ink', S.air)
    T.show(inked, join, join + 70)
    kintsugi(S, p.ch, p.sq, join + 60, join + 200)
    gloss(S, p.ch, p.sq, join + 90, join + 200)
    T.at(m.body, 'scale', join, '1.18 1.18').to(m.body, 'scale', join + 70, join + 150, '1 1', OUT)
    S.dust(...b, 14, join + 60, end, { color: PINK, r: 90, size: 6, gems: true, seed: 3 })
    S.dust(b[0], b[1] - 10, 10, join + 60, end, { color: TEAL, r: 120, size: 5, gems: true, seed: 14 })
    for (let i = 0; i < 3; i++) wave(S, b[0], b[1] + 10, join + 20 + i * 45, end + 20, [TEAL, '#fff', PINK][i], 60 - i * 6, 2.8 + i * .4, 9 - i * 2)
    return end
  }
}

export const words = {
  repair0: () => 'Возврат: пешка шагнула назад',
  repair1: () => 'Восстановление: пешка вернулась',
  repair2: () => 'Сборка: пешка отдана, фигура вернулась'
}

// Свои голоса: мастерская.
export const sounds = {
  // Перемотка: свист ленты вниз.
  repairRewind(out, at, e, { tone, hiss }) {
    const k = e.soft ? 0.6 : 1
    tone(out, at, { f0: 1400, f1: 260, len: 0.32, peak: 0.1 * k, type: 'sawtooth' })
    tone(out, at + 0.02, { f0: 1100, f1: 200, len: 0.3, peak: 0.07 * k, type: 'triangle' })
    hiss(out, at, { len: 0.34, peak: 0.16 * k, f0: 3600, f1: 700, q: 2 })
  },
  // Деталь встаёт на место; i — высота ступени.
  repairSnap(out, at, e, { tone, hiss }) {
    const f = 700 + 90 * ((e.i ?? 0) % 6)
    tone(out, at, { f0: f * 1.6, f1: f * 0.6, len: 0.045, peak: 0.24, type: 'triangle' })
    hiss(out, at, { len: 0.018, peak: 0.12, f0: 4200, q: 2 })
  },
  // Сварка и лак: шипение с треском и низкий гул.
  repairWeld(out, at, e, { tone, hiss, bell, NOTES }) {
    const len = e.big ? 0.6 : 0.4
    hiss(out, at, { len, peak: 0.2, type: 'highpass', f0: 4500, f1: 2500, q: 0.7 })
    for (let i = 0; i < 7; i++) hiss(out, at + 0.03 + i * 0.05, { len: 0.012, peak: 0.12, f0: 6000 - i * 300, q: 6 })
    tone(out, at, { f0: 70, f1: 45, len, peak: 0.3 })
    NOTES.repair.forEach((f, i) => bell(out, at + 0.08 + i * 0.06, f * 2, 0.7, 0.06))
  },
  // Удар клина: металл и короткий низ; к концу серии — сильнее.
  repairChisel(out, at, e, { tone, hiss, bell }) {
    const q = (e.i ?? 0) / Math.max(1, (e.n ?? 2) - 1)
    bell(out, at, 1250 + 140 * ((e.i ?? 0) % 3), 0.22, 0.06 + 0.05 * q)
    tone(out, at, { f0: 260, f1: 70, len: 0.08 + 0.06 * q, peak: 0.35 + 0.35 * q })
    hiss(out, at, { len: 0.03, peak: 0.25, type: 'bandpass', f0: 3000, f1: 900, q: 1 })
  }
}

export default { scenes, dur, words, sounds }

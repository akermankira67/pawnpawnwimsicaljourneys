// Сцены: набор «Пауза».
// Каждая сцена: (S — сцена доски A, p — пункт плана, t — начало в мс, B — вторая доска или null, card — карточка соперника) → конец.
// Время — в мс сцены: каркас растягивает его в k раз и вставляет град ударов (S.smash), см. «API для авторов сцен» в docs/vfx-contract.md.
// Образ набора — циферблат: стрелки летят, щёлкают и встают, мир замирает, лишние ходы идут «между тиками», потом время срывается дальше.
import { GOLD, HIT, OUT, PLUM, art, circle, clamp, dice, disc, gear, mid, motes, n1, path, px, rays, shape, star, tail, text, ticks, tone } from '../vfx-scenes.js'

// Длительности, мс: полная длина сцены с хвостом, без замаха и града. loud — по нему считается sceneTime,
// режим «пауза» останавливает часы у обеих программ. После выпуска изменение требует поднять PROTOCOL.
export const dur = {
  loud: { pause0: 2300, pause1: 2300, pause2: 3400 },
  full: { pause0: 1400, pause1: 1400, pause2: 2000 }
}

const INK = '#17111f'

// Циферблат: зубчатый обод, деления, римские черты и две стрелки. Стрелки — отдельные группы: их крутит шкала.
function dial(S, layer, x, y, r, alpha = 1) {
  const hand = (len, w) => shape(path([[-w, r * .1], [-w * .45, -len], [0, -len - w * 1.6], [w * .45, -len], [w, r * .1]]), `fill="${GOLD}" stroke="${INK}" stroke-width="${n1(r * .022 + 2)}" stroke-linejoin="round"`)
  const marks = Array.from({ length: 12 }, (_, i) => { const a = i * Math.PI / 6, q = i % 3 ? .07 : .13; return `M${n1(Math.sin(a) * r * .74)} ${n1(-Math.cos(a) * r * .74)}L${n1(Math.sin(a) * r * (.74 - q))} ${n1(-Math.cos(a) * r * (.74 - q))}` }).join('')
  const el = S.put(layer, x, y, `<g opacity="${alpha}"><path fill-rule="evenodd" d="${gear(r, 40, r * .07)}" fill="${GOLD}" stroke="${INK}" stroke-width="${n1(r * .02 + 2)}"/>` +
    circle(r * .8, `fill="${PLUM}" stroke="${INK}" stroke-width="${n1(r * .03 + 2)}"`) + shape(tone(r * .78, Math.max(9, r * .06), r * .3), `fill="${GOLD}" opacity=".18"`) +
    shape(ticks(r * .78, 60, r * .04), `stroke="${GOLD}" stroke-width="${n1(r * .012 + 1.5)}"`) + shape(marks, `stroke="#fff" stroke-width="${n1(r * .03 + 2)}" stroke-linecap="round"`) + '</g>' +
    `<g opacity="${alpha}">${hand(r * .42, r * .06)}</g><g opacity="${alpha}">${hand(r * .64, r * .04)}</g>` + circle(r * .07, `fill="${GOLD}" stroke="${INK}" stroke-width="${n1(r * .02 + 2)}"`))
  const [, hour, minute] = el.children
  return { el, hour, minute }
}

// Стрелки разгоняются и с лязгом встают на «двенадцать»; с отдачей назад.
function freeze(T, d, t0, lock, turns = 3) {
  const end = 360 * turns
  T.to(d.minute, 'rotate', t0, lock, `${end}deg`, 'cubic-bezier(.3,.6,.5,1)').to(d.minute, 'rotate', lock, lock + 25, `${end - 9}deg`, OUT).to(d.minute, 'rotate', lock + 25, lock + 60, `${end}deg`, OUT)
  T.to(d.hour, 'rotate', t0, lock, `${30 * turns}deg`, 'cubic-bezier(.3,.6,.5,1)').to(d.hour, 'rotate', lock, lock + 25, `${30 * turns - 4}deg`, OUT).to(d.hour, 'rotate', lock + 25, lock + 60, `${30 * turns}deg`, OUT)
  return end
}
// Время снова идёт: стрелки срываются с места.
function resume(T, d, go, end, from, hours) {
  T.to(d.minute, 'rotate', go, end, `${from + 300}deg`, 'ease-in').to(d.hour, 'rotate', go, end, `${hours + 25}deg`, 'ease-in')
}
// Ударная волна — тонкое кольцо, расходится и гаснет.
function wave(S, x, y, t0, t1, color = GOLD, r = 60, k = 2.8, w = 9) {
  const el = S.put(S.trail, x, y, circle(r, `fill="none" stroke="${INK}" stroke-width="${w + 6}"`) + circle(r, `fill="none" stroke="${color}" stroke-width="${w}"`))
  S.T.show(el, t0, t1, 0, (t1 - t0) * .7)
  S.T.at(el, 'scale', 0, '.3 .3').to(el, 'scale', t0, t1, `${k} ${k}`, OUT)
}
// Остаточные копии фигуры вдоль пути: мир стоит, видно каждое положение.
function echo(S, ch, from, to, t0, t1, n = 3) {
  const a = S.c(from), b = S.c(to)
  for (let i = 1; i <= n; i++) {
    const k = i / (n + 1), el = S.put(S.trail, a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, mid(art(ch, 'vs-gold')))
    S.T.show(el, t0 + 12 * i, t1, 0, (t1 - t0) * .55, .22 + .14 * i)
  }
}
// Щелчок остановки: мелкий знак удара над фигурой.
function clank(S, x, y, t, seed) {
  const el = S.put(S.air, x, Math.max(36, y - 66), shape(star(30, 9, seed, .5), `fill="${INK}"`) + shape(star(21, 9, seed, .5), `fill="${GOLD}"`) + shape(star(10, 9, seed + 1, .5), 'fill="#fff"'))
  S.T.show(el, t, t + 70)
  S.T.at(el, 'scale', 0, '.5 .5').to(el, 'scale', t, t + 40, '1.2 1.2', OUT)
}
// Номер лишнего хода в круглом жетоне.
function badge(S, n, x, y, t0, t1) {
  const el = S.put(S.air, Math.min(770, Math.max(30, x)), Math.min(770, Math.max(30, y)), circle(19, `fill="${PLUM}" stroke="${INK}" stroke-width="7"`) + circle(19, `fill="none" stroke="${GOLD}" stroke-width="3.500"`) + text(n, n.length > 1 ? 15 : 19, `fill="${GOLD}"`))
  S.T.show(el, t0, t1, 0, 60)
  S.T.at(el, 'scale', 0, '2 2').to(el, 'scale', t0, t0 + 50, '1 1', HIT)
  return el
}

export const scenes = {
  // ---------- подготовка: лишний шаг коня или слона на соседнее поле ----------
  pause0(S, p, t) {
    const { T } = S, [x, y] = S.c(p.from), [X, Y] = S.c(p.to), man = S.men.get(p.man)
    const lock = t + 150, hop = t + 280, land = t + 340, go = t + 470, end = t + 620
    // Мир встаёт: тона полей меняются местами, по полю — полутон.
    const neg = S.world('#5d4478', '#FFDF83', '<rect width="800" height="800" fill="url(#vs-dots)" opacity=".2"/>')
    T.at(neg, 'clipPath', 0, disc(0, x, y)).to(neg, 'clipPath', lock - 20, lock + 140, disc(1150, x, y), OUT).to(neg, 'clipPath', go, end, disc(0, X, Y), 'ease-in')
    // Большой циферблат под фигурами: стрелки летят и встают.
    const big = dial(S, S.ground, clamp(x, 220, 580), clamp(y, 220, 580), 300, .55)
    T.show(big.el, t, end, 180, 180)
    T.at(big.el, 'scale', 0, '.5 .5').to(big.el, 'scale', t, lock, '1 1', OUT).to(big.el, 'scale', go, end, '1.4 1.4', 'ease-in')
    const turned = freeze(T, big, t, lock)
    T.event(lock, 'sound', { kind: 'pauseStop' })
    clank(S, x, y, lock, 5)
    // Пылинки повисают, пока время стоит.
    motes(S, x, y - 20, 14, t, lock, go, end + 40, 210)
    // Пока стоит время, стрелка вздрагивает на месте: тики идут, а время нет.
    for (const [i, q] of [lock + 70, lock + 110].entries()) {
      T.event(q, 'sound', { kind: 'pauseTick', i })
      T.to(big.minute, 'rotate', q, q + 12, `${turned + 4}deg`, HIT).to(big.minute, 'rotate', q + 12, q + 30, `${turned}deg`, OUT)
    }
    // Малое кольцо-циферблат несёт фигуру на соседнее поле.
    const ring = S.put(S.trail, x, y + 30, `<ellipse rx="52" ry="20" fill="none" stroke="${INK}" stroke-width="13"/><ellipse rx="52" ry="20" fill="none" stroke="${GOLD}" stroke-width="7"/>` + shape(ticks(48, 24, 6), `transform="scale(1 .38)" stroke="#fff" stroke-width="3"`))
    T.show(ring, lock, end, 60, 120)
    T.at(ring, 'scale', 0, '.3 .3').to(ring, 'scale', lock, lock + 60, '1 1', OUT).to(ring, 'rotate', lock, end, '40deg')
    T.to(ring, 'translate', hop, land, px(X - x, Y - y), HIT).to(ring, 'scale', land, land + 50, '1.3 1.3', OUT).to(ring, 'scale', go, end, '0 0', 'ease-in')
    T.to(man.body, 'scale', hop - 60, hop, '1.12 .86', 'ease-in')
    T.show(S.ghost(p.ch, p.from, 'vs-gold'), hop, go + 60, 0, 150, .55)
    echo(S, p.ch, p.from, p.to, hop, go)
    S.slide(p.man, p.to, hop, land, HIT)
    S.streak(p.from, p.to, hop + 5, land + 140, GOLD, 22)
    T.to(man.body, 'scale', land, land + 50, '1 1', OUT)
    S.ink(X, Y + 10, land, { r: 60, color: GOLD, seed: 7 })
    T.event(land + 20, 'sound', { kind: 'pauseTick', i: 3 })
    badge(S, '+1', X - 36, Y - 38, land + 30, end)
    // Время срывается дальше: стрелки летят, волны расходятся.
    resume(T, big, go, end, turned, 90)
    T.event(go, 'sound', { kind: 'pauseGo' })
    wave(S, X, Y, go, end + 40)
    wave(S, X, Y, go + 50, end + 40, '#fff', 50, 3.6, 6)
    return tail(S, p, end)
  },

  // ---------- двойной темп: два хода подряд разными фигурами ----------
  pause1(S, p, t) {
    const { T } = S, [a, b] = p.steps, [x, y] = S.c(a.from), n = b ? 2 : 1, lock = t + 160, go = t + 250 + 190 * n, end = go + 200, far = 1130
    // Мир сереет, по нему расходятся круги делений.
    const grey = S.world('#C4B9CF', '#77628C', shape(ticks(400, 120, 18), `transform="translate(400 400)" stroke="${PLUM}" stroke-width="3" opacity=".45"`) + [120, 240, 360, 480].map(r => circle(r, `fill="none" stroke="${PLUM}" stroke-width="2" opacity=".35"`, x, y)).join('') + '<rect width="800" height="800" fill="url(#vs-dots)" opacity=".16"/>')
    T.at(grey, 'clipPath', 0, disc(0, x, y)).to(grey, 'clipPath', t + 20, lock + 40, disc(far, x, y), 'ease-in').to(grey, 'clipPath', go, end, disc(0, x, y), 'ease-out')
    const big = dial(S, S.ground, clamp(x, 220, 580), clamp(y, 220, 580), 270, .5)
    T.show(big.el, t, end, 180, 180)
    T.at(big.el, 'scale', 0, '.4 .4').to(big.el, 'scale', t, lock, '1 1', OUT).to(big.el, 'scale', go, end, '1.5 1.5', 'ease-in')
    let turned = freeze(T, big, t, lock)
    T.event(lock, 'sound', { kind: 'pauseStop' })
    clank(S, x, y, lock, 9)
    const ring = S.put(S.trail, x, y, circle(100, `fill="none" stroke="${GOLD}" stroke-width="9" vector-effect="non-scaling-stroke"`) + circle(108, 'fill="none" stroke="#fff" stroke-width="3" vector-effect="non-scaling-stroke"') + shape(ticks(96, 48, 6), `stroke="${GOLD}" stroke-width="2.500" fill="none"`))
    T.show(ring, t, lock + 60, 0, 60)
    T.at(ring, 'scale', 0, '0 0').to(ring, 'scale', t, lock + 60, '11.3 11.3', 'ease-in')
    motes(S, 400, 400, 18, t, lock - 40, go + 20, end + 30, 380, 9)
    const go1 = (m, t0, i) => {
      const [u, v] = S.c(m.to)
      S.streak(m.from, m.to, t0 + 50, end, GOLD, 24)
      T.show(S.ghost(m.ch, m.from, 'vs-gold'), t0 + 40, end, 0, 160, .55)
      echo(S, m.ch, m.from, m.to, t0 + 50, t0 + 260)
      T.to(S.man(m.id, m.ch, m.from).body, 'scale', t0, t0 + 50, '1.12 .86', 'ease-in')
      const smash = m.cap && !m.hold && S.smashing(m.cap.id), cap = m.cap && !m.hold && !smash
      // Номер хода висит над фигурой, пока стоит время.
      badge(S, i ? 'II' : 'I', u - 34, v - 36, t0 + 110, end)
      S.move(cap ? { ...m, cap: null } : m, t0 + 50, 70, HIT)
      T.to(S.men.get(m.id).body, 'scale', t0 + 120, t0 + 150, '1 1', OUT)
      // Каждый лишний ход — одно деление на остановленном циферблате.
      T.event(t0 + 120, 'sound', { kind: 'pauseTick', i: i + 1 })
      T.to(big.minute, 'rotate', t0 + 120, t0 + 140, `${turned + 30}deg`, HIT)
      turned += 30
      if (!smash) S.ink(u, v + 6, t0 + 122, { r: 56, color: GOLD, seed: 11 + i })
      if (cap) {
        // Осколки повисают до возвращения времени.
        S.off(m.cap.id, t0 + 120)
        const d = dice(17)
        for (const { el, dx, dy } of S.shards(m.cap.ch, m.cap.sq)) {
          const an = Math.atan2(dy, dx) + d(-.3, .3), q = d(38, 62), ux = Math.cos(an) * q, uy = Math.sin(an) * q - 8, r = d(-70, 70)
          T.show(el, t0 + 120, end + 30, 0, 90)
          T.to(el, 'translate', t0 + 120, t0 + 165, px(ux, uy), OUT).to(el, 'rotate', t0 + 120, t0 + 165, `${n1(r)}deg`, OUT)
          T.to(el, 'translate', go, end + 30, px(ux * 1.2, uy + 90), 'ease-in').to(el, 'rotate', go, end + 30, `${n1(r * 2)}deg`, 'ease-in')
        }
      }
    }
    go1(a, t + 210, 0)
    if (b) go1(b, t + 400, 1)
    // Время срывается: стрелки летят, серость сходит, волна от последней клетки.
    resume(T, big, go, end, turned, 90)
    T.event(go, 'sound', { kind: 'pauseGo' })
    const [u, v] = S.c((b ?? a).to)
    wave(S, u, v, go, end + 30)
    wave(S, x, y, go + 40, end + 30, '#fff', 50, 3.4, 6)
    return end + 30
  },

  // ---------- длинная пауза: до трёх шагов одной фигурой ----------
  pause2(S, p, t) {
    const { T } = S, m0 = p.steps[0], n = p.steps.length, [x, y] = S.c(m0.from), lock = t + 170, wide = t + 300 + 190 * n, [fx, fy] = S.c(p.steps.at(-1).to)
    const hit = wide + 40 * n + 40, end = hit + 250
    S.panel(t + 30, t + 330, GOLD)
    // Мир темнеет до чернил с золотой сеткой делений.
    const dark = S.world('#2c1b40', '#4f3568', `<rect width="800" height="800" fill="url(#vs-dots)" opacity=".35"/>` + shape(ticks(560, 120, 26), `transform="translate(400 400)" stroke="${GOLD}" stroke-width="3" opacity=".35"`))
    T.show(dark, t + 100, end, 180, 180)
    // Два крупных обода у краёв доски разом останавливаются.
    for (const [cx, cy, r, sp] of [[-120, 170, 330, 60], [930, 640, 380, -48]]) {
      const g = S.put(S.ground, cx, cy, `<path fill-rule="evenodd" d="${gear(r, 34, 26)}" fill="${GOLD}" stroke="${PLUM}" stroke-width="6"/>` + shape(ticks(r - 80, 60, 15), `stroke="${PLUM}" stroke-width="6" fill="none"`) + circle(r - 112, `fill="none" stroke="${GOLD}" stroke-width="9"`))
      T.show(g, t, end, 180, 180)
      T.at(g, 'rotate', 0, `${-sp * 2}deg`).to(g, 'rotate', t, lock, '0deg', 'cubic-bezier(.3,.6,.5,1)').to(g, 'rotate', hit + 40, end, `${sp * 1.6}deg`, 'ease-in')
    }
    // Циферблат во всю доску: стрелки встают, на каждом шаге — деление.
    const big = dial(S, S.ground, 400, 400, 360, .62)
    T.show(big.el, t + 40, end, 180, 180)
    T.at(big.el, 'scale', 0, '.6 .6').to(big.el, 'scale', t + 40, lock, '1 1', OUT).to(big.el, 'scale', hit + 40, end, '1.3 1.3', 'ease-in')
    let turned = freeze(T, big, t + 40, lock, 4)
    T.event(lock, 'sound', { kind: 'pauseStop', big: true })
    clank(S, x, y, lock, 13)
    const sil = S.put(S.trail, x, y, shape(rays(66, 190, 26, 3, 8), `fill="${GOLD}"`))
    T.show(sil, lock, lock + 110, 0, 60)
    T.at(sil, 'scale', 0, '.6 .6').to(sil, 'scale', lock, lock + 110, '1.2 1.2', OUT)
    motes(S, x, y, 18, t, lock, hit + 40, end + 40, 280, 12)
    // Золотая цепь пути копится шаг за шагом.
    const chain = [S.c(m0.from), ...p.steps.map(m => S.c(m.to))]
    p.steps.forEach((m, i) => {
      const t0 = t + 300 + 190 * i, [u, v] = S.c(m.from), back = wide + 40 * i
      const l = S.line(chain[i], chain[i + 1], `stroke="${GOLD}" stroke-width="7" stroke-dasharray="2 14"`)
      T.show(l.el, t0 + 50, hit + 40, 0, 0)
      T.at(l.el, 'opacity', hit + 40, 0)
      const g = S.ghost(m.ch, m.from, 'vs-gold')
      T.show(g, t0 + 40, back + 80, 0, 0, .72)
      T.to(g, 'translate', back, back + 80, px(fx - u, fy - v), HIT)
      badge(S, String(i + 1), u - 33, v - 34, t0 + 30, back + 60)
      T.to(S.men.get(m.id).body, 'scale', t0, t0 + 50, '1.14 .84', 'ease-in')
      echo(S, m.ch, m.from, m.to, t0 + 50, t0 + 220)
      S.move(m, t0 + 50, 50, HIT)
      T.to(S.men.get(m.id).body, 'scale', t0 + 100, t0 + 125, '1 1', OUT)
      S.streak(m.from, m.to, t0 + 55, t0 + 250, GOLD, 26)
      T.event(t0 + 100, 'sound', { kind: 'pauseTick', i: i + 1 })
      T.to(big.minute, 'rotate', t0 + 100, t0 + 120, `${turned + 30}deg`, HIT)
      turned += 30
    })
    // Все копии стягиваются в одну клетку — удар.
    S.ink(fx, fy, hit, { r: 88, color: GOLD, dur: 80, seed: 8 })
    T.to(S.men.get(m0.id).body, 'scale', hit, hit + 30, '1.14 1.14').to(S.men.get(m0.id).body, 'scale', hit + 30, hit + 120, '1 1', OUT)
    resume(T, big, hit + 40, end, turned, 120)
    T.event(hit + 40, 'sound', { kind: 'pauseGo', big: true })
    for (let i = 0; i < 3; i++) wave(S, fx, fy, hit + 40 + i * 45, end + 20, i % 2 ? '#fff' : GOLD, 60 - i * 6, 3 + i * .5, 9 - i * 2)
    S.dust(fx, fy, 16, hit + 30, end, { color: GOLD, r: 140, size: 7, gems: true, seed: 23 })
    return end
  }
}

export const words = {
  pause0: () => 'Подготовка: лишний шаг перед ходом',
  pause1: () => 'Двойной темп: два хода подряд',
  pause2: p => (p.steps.length > 1 ? `Длинная пауза: ${p.steps.length} шага подряд` : 'Длинная пауза: шаг одной фигурой')
}

// Свои голоса: часовой механизм.
export const sounds = {
  // Лязг остановки: удар по колоколу, низ проваливается.
  pauseStop(out, at, e, { tone, hiss, bell, NOTES }) {
    const [a, b] = NOTES.pause
    tone(out, at, { f0: 2600, f1: 900, len: 0.03, peak: 0.3, type: 'square' })
    bell(out, at, a / 2, e.big ? 1.6 : 1.1, 0.16)
    bell(out, at + 0.01, b, e.big ? 1.2 : 0.8, 0.07)
    tone(out, at, { f0: e.big ? 110 : 150, f1: 38, len: e.big ? 0.9 : 0.5, peak: 0.55 })
    hiss(out, at, { len: 0.5, peak: 0.2, type: 'lowpass', f0: 3000, f1: 120 })
  },
  // Сухой тик; i — высота ступени.
  pauseTick(out, at, e, { tone, hiss }) {
    const f = 2400 + 260 * (e.i ?? 0)
    tone(out, at, { f0: f, f1: f * 0.7, len: 0.018, peak: 0.28, type: 'square' })
    tone(out, at + 0.004, { f0: 900, f1: 500, len: 0.05, peak: 0.18, type: 'triangle' })
    hiss(out, at, { len: 0.02, peak: 0.14, f0: 5000, q: 3 })
  },
  // Время срывается: трещотка разгоняется и уходит вверх.
  pauseGo(out, at, e, { tone, hiss }) {
    const n = e.big ? 12 : 9
    for (let i = 0; i < n; i++) { const q = i / n, s = at + 0.32 * (1 - (1 - q) ** 1.6); tone(out, s, { f0: 1800 + 900 * q, f1: 900, len: 0.014, peak: 0.12 + 0.1 * q, type: 'square' }) }
    tone(out, at, { f0: 120, f1: 700, len: 0.4, peak: 0.12, type: 'sawtooth', a: 0.35 })
    hiss(out, at + 0.1, { len: 0.45, peak: 0.22, f0: 600, f1: 3500, q: 1.2, a: 0.25 })
  }
}

export default { scenes, dur, words, sounds }

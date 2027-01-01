import { menOf } from './vfx-plan.js'
import { circle, shape, ticks, px, ROSE } from './vfx-scenes.js'

// Снимки в порядке просмотра. Обе доски используют ориентацию текущего поля.
export function historyJump(S, states, reverse) {
  const { T } = S
  const sheets = states.map(s => S.sheet(s.pos ? menOf(s) : s.board.flatMap((ch, sq) => ch ? [{ ch, sq }] : [])))
  if (reverse) {
    const end = 800
    sheets.forEach((sheet, i) => {
      const t = 650 * i / (sheets.length - 1)
      T.show(S.put(S.crew, 0, 0, sheet), t, null, i ? 80 : 0)
    })
    const ink = `stroke="${ROSE}" stroke-width="7" fill="none"`
    const dial = S.put(S.air, 400, 400, circle(312, 'fill="#30092d" fill-opacity=".52"') +
      circle(302, ink) + shape(ticks(290, 60, 16) + ticks(290, 12, 38), ink))
    const hand = S.put(S.air, 400, 400, shape('M0 30V-247M-14 -218L0 -247L14 -218', 'stroke="white" stroke-width="10" fill="none"') + circle(16, `fill="${ROSE}"`))
    T.show(dial, 0, end, 70, 140).show(hand, 0, end, 70, 140)
    T.to(hand, 'rotate', 0, end, '-1080deg')
    T.event(0, 'sound', { kind: 'chargeRewind', dur: 760 })
    return end
  }

  // Одна лента под неподвижной маской. Меняем снимок в самой густой части мазка.
  const end = 840, cut = 410
  T.show(S.put(S.crew, 0, 0, sheets[0]), 0, cut)
  T.show(S.put(S.crew, 0, 0, sheets.at(-1)), cut, null)
  const mask = S.put(S.air, 0, 0, '')
  mask.setAttribute?.('style', 'clip-path:inset(0) view-box')
  const shade = S.put(mask, 0, 0, '<rect width="800" height="800" fill="#470012"/>')
  T.show(shade, 0, end, cut, end - cut, .66)
  const brush = S.put(mask, 0, 0, smears())
  T.at(brush, 'translate', 0, px(1110, 0)).to(brush, 'translate', 0, end, px(-1820, 0))
  T.event(0, 'sound', { kind: 'foreSkip' })
  return end
}

// Одинаковый рисунок для повторных просмотров.
function smears() {
  let seed = 2027
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const colors = ['#97031d', '#f5112f', '#bf0021', '#690018', '#d90024', '#ed0826']
  const rows = [], hairs = []
  function streak(x, y, w, h, tilt, color) {
    return shape('M0 0L16 -39 72 -56 100 -38 78 0 110 40 36 48Z',
      `fill="${color}" transform="matrix(${w/100} ${tilt/100} 0 ${h/100} ${x} ${y})"`)
  }
  for (let i = 0; i < 36; i++) {
    const y = i * 23 + Math.floor(rand()*11), x = Math.round(rand()*210 - 150 + Math.sin(y*.024)*62)
    const h = 30 + Math.floor(rand()*35), tilt = Math.round(rand()*24 - 12)
    rows.push(`<rect x="${x+80}" y="${y-23}" width="750" height="48" fill="#3c0012"/>`)
    rows.push(streak(x, y, 750 + Math.floor(rand()*455), h, tilt, colors[i % 6]))
    for (let j = 0; j < 14; j++) {
      const r = rand(), s = rand()
      hairs.push(streak(x + Math.round(r*390-202), y + Math.round((rand()-.5)*h),
        Math.round(235+s*810), Math.round(1+5*r*r), tilt, s>.83 ? '#ff7b78' : s>.45 ? '#ff1a33' : '#520010'))
    }
    if (i % 3 === 0) hairs.push(streak(x-125, y, 560, 2, tilt, '#ffb4a1'))
  }
  return rows.join('') + '<g opacity=".74">' + hairs.join('') + '</g>'
}

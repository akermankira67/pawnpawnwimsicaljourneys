import { menOf } from './vfx-plan.js'
import { circle, shape, ticks, stars, poly, px, OUT, ROSE, RED } from './vfx-scenes.js'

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

  // Полосы расходятся, открывая звёзды. Из разрыва собирается новая позиция.
  S.put(S.ground, 0, 0, stars(0, 0, 800, 800, 190, 9) + `<rect width="800" height="800" fill="${RED}" opacity=".36"/>`)
  for (let i = 0; i < 8; i++) {
    const y = 130 * i, dx = i % 2 ? 850 : -850
    const clip = poly([[0, y], [800, y - 240], [800, y - 109], [0, y + 131]])
    const strip = sheet => S.put(S.crew, 0, 0, `<g style="clip-path:${clip}">${sheet}</g>`)
    const old = strip(sheets[0]), next = strip(sheets[1])
    T.to(old, 'translate', 45 + i * 10, 315, px(dx, -.3 * dx))
    T.at(next, 'translate', 0, px(-dx, .3 * dx)).to(next, 'translate', 335 + i * 12, 660, px(0, 0), OUT)
    const cut = S.put(S.air, 0, y, shape('M0 0L800 -240', `stroke="${RED}" stroke-width="9"`) +
      shape('M0 0L800 -240', 'stroke="white" stroke-width="2"'))
    T.show(cut, i * 10, 620, 55, 240)
  }
  T.event(0, 'sound', { kind: 'foreGlass', n: 6 }).event(245, 'sound', { kind: 'foreShatter' })
  return 660
}

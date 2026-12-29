// Собственный набор «Грань»: фигуры как сложенные из бумаги, свет слева, тень справа.
import { typeOf, colorOf } from '../core/chess.js'

// Левый контур от верха до низа; правая половина достраивается зеркально.
const HALF = {
  p: [[50, 25], [40, 29], [35, 38], [40, 48], [34, 53], [34, 58], [43, 59], [37, 75], [29, 79], [29, 88]],
  r: [[50, 20], [44, 20], [44, 28], [37, 28], [37, 20], [27, 20], [27, 38], [35, 44], [33, 73], [26, 78], [26, 88]],
  b: [[50, 9], [37, 27], [34, 40], [42, 52], [34, 56], [34, 61], [43, 62], [36, 75], [27, 79], [27, 88]],
  q: [[50, 10], [43, 34], [30, 14], [31, 37], [15, 25], [27, 56], [35, 61], [31, 74], [24, 79], [24, 88]],
  k: [[46, 6], [46, 13], [39, 13], [39, 20], [46, 20], [46, 28], [32, 31], [22, 42], [29, 57], [35, 61], [31, 74], [24, 79], [24, 88]]
}
const KNIGHT = {
  body: [[55, 10], [48, 21], [37, 26], [20, 48], [19, 57], [26, 64], [37, 58], [48, 56], [37, 74], [27, 79], [27, 88], [77, 88], [77, 79], [71, 74], [76, 54], [73, 35], [64, 21]],
  shade: [[55, 10], [64, 21], [73, 35], [76, 54], [71, 74], [77, 79], [77, 88], [54, 88], [58, 73], [63, 53], [58, 34]],
  facet: [[48, 21], [37, 26], [20, 48], [44, 44], [58, 34]]
}
const DETAILS = {
  r: '<path class="ln" d="M35 44H65M33 73H67"/>',
  b: '<path class="ln" d="M43 62H57M36 75H64"/><path class="cut" d="M50 26L56 37L50 48L44 37Z"/>',
  q: '<path class="ln" d="M28 56H72M31 74H69"/><path class="cut" d="M50 42L54 48L50 54L46 48Z"/>',
  k: '<path class="ln" d="M29 57H71M31 74H69"/><path class="cut" d="M50 35L57 43L50 51L43 43Z"/>',
  p: '<path class="ln" d="M43 59H57M37 75H63"/>',
  n: '<path class="ln" d="M37 74H71"/><path class="cut" d="M42 33L48 36L42 40L38 38Z"/>'
}
const d = pts => 'M' + pts.map(p => p.join(' ')).join('L') + 'Z'
const mirror = pts => pts.map(([x, y]) => [100 - x, y]).reverse()

function drawing(t) {
  if (t === 'n') return `<path class="bd" d="${d(KNIGHT.body)}"/><path class="lt" d="${d(KNIGHT.facet)}"/><path class="sh" d="${d(KNIGHT.shade)}"/>${DETAILS.n}<path class="ol" d="${d(KNIGHT.body)}"/>`
  const left = HALF[t], body = [...left, ...mirror(left)]
  const shade = [[50, left[0][1]], ...left.map(([x, y]) => [100 - x, y]), [50, 88]]
  return `<path class="bd" d="${d(body)}"/><path class="sh" d="${d(shade)}"/>${DETAILS[t]}<path class="ol" d="${d(body)}"/>`
}
const cache = Object.fromEntries([...'prbqkn'].map(t => [t, drawing(t)]))
const NAMES = { p: 'пешка', r: 'ладья', b: 'слон', q: 'ферзь', k: 'король', n: 'конь' }

export const pieceName = p => NAMES[typeOf(p)]
export const pieceSvg = p => `<svg class="pc pc-${colorOf(p)}" viewBox="0 0 100 100" aria-hidden="true">${cache[typeOf(p)]}</svg>`

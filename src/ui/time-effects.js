// Время остановилось: только два снимка видны противнику, даже при взятиях и перемотке.
import { circle, px } from './vfx-scenes.js'

export function stoppedTime(S, before, after, total, sound = true) {
  const { T } = S, snap = Math.min(2750, total - Math.min(220, total * .12)), sweep = snap * .65
  const old = S.sheet(before), next = S.sheet(after)
  T.show(S.put(S.crew, 0, 0, old), 0, snap)
  T.show(S.put(S.crew, 0, 0, next), snap, null)

  const gray = S.put(S.air, 0, 0, `<g style="filter:grayscale(1) brightness(.84)">${old}</g>`)
  const clip = r => `circle(${r}px at 400px 400px) view-box`
  T.show(gray, 0, snap)
  T.at(gray, 'clipPath', 0, clip(0)).to(gray, 'clipPath', 0, sweep, clip(620), 'ease-out')
  const wave = S.put(S.air, 400, 400,
    circle(620, 'fill="none" stroke="#fff" stroke-width="4" vector-effect="non-scaling-stroke"') +
    circle(608, 'fill="none" stroke="#a8a8a8" stroke-opacity=".8" stroke-width="2" vector-effect="non-scaling-stroke"') +
    circle(632, 'fill="none" stroke="#272727" stroke-opacity=".6" stroke-width="2" vector-effect="non-scaling-stroke"'))
  T.show(wave, 0, sweep, Math.min(70, sweep / 5), Math.min(150, sweep / 5))
  T.at(wave, 'scale', 0, '.001').to(wave, 'scale', 0, sweep, '1', 'ease-out')

  // Короткое возвращение цвета. Не показываем промежуточные фигуры даже на один кадр.
  const flash = S.put(S.air, 0, 0, '<rect width="800" height="800" fill="#fff"/>')
  const clear = Math.min(total, snap + 220)
  T.show(flash, snap, clear, 0, clear - snap, .26)
  if (sound) T.event(0, 'sound', { kind: 'timeStop', dur: snap, fit: true })
  return total
}

let filterId = 0
function reverb(S, man, start, end, filter) {
  const { T } = S
  T.at(man.body, 'filter', 0, 'none').at(man.body, 'filter', start, `url(#${filter})`)
    .at(man.body, 'filter', end, 'none')
  // Небольшая горизонтальная вибрация внутри группы; клетка остаётся точной.
  T.at(man.body, 'translate', start, '0px 0px')
  for (let t = start + 35, j = 0; t < end - 35; t += 35, j++) {
    T.to(man.body, 'translate', t - 35, t, px(j % 2 ? -2.7 : 2.7, 0))
  }
  T.to(man.body, 'translate', end - 30, end, '0px 0px')
}
function echo(S, man, to, start, end, stop) {
  const { T } = S, [x, y] = S.c(man.sq), [u, v] = S.c(to)
  for (let i = 1; i <= 3; i++) {
    const ghost = S.ghost(man.ch, man.sq, ''), delay = i * 19, last = Math.min(end + delay, stop - 25)
    T.show(ghost, start + delay, Math.min(last + 65, stop), 20, Math.min(65, stop - last), .29 - i * .05)
    T.at(ghost, 'translate', 0, '0px 0px').to(ghost, 'translate', start + delay, last, px(u - x, v - y))
  }
}

// Быстрые шаги, с размытием только фигур (доска, координаты и значки остаются неподвижными).
export function fastForward(S, p, start, duration) {
  const { T } = S
  const steps = (p.steps ?? [p.delta]).filter(d => d.moved.length || d.gone.length || d.back.length)
  const n = steps.length + (p.move ? 1 : 0), lead = 135
  const stride = Math.min(220, (duration - lead - 180) / Math.max(1, n))
  const end = start + lead + Math.max(1, n) * stride + 120
  const filter = 'vs-speed-' + ++filterId
  S.low.firstChild.insertAdjacentHTML('beforeend', `<filter id="${filter}" x="-40%" y="-12%" width="180%" height="124%" color-interpolation-filters="sRGB">
    <feGaussianBlur in="SourceGraphic" stdDeviation="3 0.4" result="blur"/>
    <feComponentTransfer in="blur" result="faded"><feFuncA type="linear" slope=".28"/></feComponentTransfer>
    <feOffset in="faded" dx="-12" result="left"/><feOffset in="faded" dx="12" result="right"/>
    <feMerge><feMergeNode in="left"/><feMergeNode in="right"/><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`)
  const moving = new Set(steps.flatMap(d => d.moved.map(m => m.id)))
  if (p.move) { moving.add(p.move.id); if (p.move.castle) moving.add(p.move.castle.id) }
  for (const man of S.men.values()) {
    const color = man.ch === man.ch.toUpperCase() ? 'w' : 'b'
    if (moving.has(man.id) || color === (p.own ? (p.c === 'w' ? 'b' : 'w') : p.c)) reverb(S, man, start + 25, end, filter)
  }
  // Нарастающий свист; тот же голос перемещений, но выше и короче.
  T.event(start, 'sound', { kind: 'castSweep', set: 'speed', slot: Number(p.id.at(-1)) })
  function stepSound(from, i) {
    for (const e of T.events.slice(from)) if (e.kind === 'swish') {
      e.pitch = 1.15 + i * .09
      e.dur = Math.min(e.dur, stride * .85)
    }
  }
  steps.forEach((d, i) => {
    const t = start + lead + i * stride, land = t + stride * .78, from = T.events.length
    for (const m of d.moved) {
      const man = S.men.get(m.id)
      if (!man) continue
      if (man.sq !== m.to) {
        echo(S, man, m.to, t, land, end)
        if (p.speedBurst?.id === m.id && i === steps.length - 1) {
          S.move(p.speedBurst, t, land - t)
          T.event(t, 'sound', { kind: 'swish', dur: land - t })
        } else S.slide(m.id, m.to, t, land)
      }
      if (m.as !== m.ch && !(p.speedBurst?.id === m.id && i === steps.length - 1)) S.turn(m.id, m.as, land)
    }
    for (const m of d.gone) S.off(m.id, land)
    for (const m of d.back) { S.man(m.id, m.ch, m.sq); S.on(m.id, land) }
    stepSound(from, i)
  })
  if (p.move) {
    const t = start + lead + steps.length * stride, from = T.events.length, man = S.men.get(p.move.id)
    if (man && man.sq !== p.move.to) echo(S, man, p.move.to, t, t + stride * .68, end)
    S.move(p.move, t, stride * .68)
    if (p.move.hold) T.event(t, 'sound', { kind: 'swish', dur: stride * .68 })
    stepSound(from, steps.length)
  }
  return end
}

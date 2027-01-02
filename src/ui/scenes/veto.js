import { px, SOFT } from '../vfx-scenes.js'

// Порядок от текущей позиции к исходной. Через каждые полклетки — отдельный слепок.
export function echoes(paths, simultaneous) {
  const copies = [], origins = []
  for (const path of paths) {
    const start = copies.length
    for (const m of path) {
      const n = Math.max(1, 2 * Math.max(Math.abs((m.from & 7) - (m.to & 7)), Math.abs((m.from >> 3) - (m.to >> 3))))
      for (let i = 0; i < n; i++) copies.push({ m, fraction: i / n, first: copies.length === start })
    }
    const size = copies.length - start
    for (let j = start; j < copies.length; j++) {
      copies[j].appear = simultaneous ? (j - start) / size : j
    }
    origins.push({ m: path.at(-1), appear: simultaneous ? 1 : copies.length })
  }
  if (!simultaneous) {
    copies.sort((a,b) => (a.m.order ?? 0) - (b.m.order ?? 0))
    copies.forEach((e,i) => { e.appear = i / copies.length })
    for (const e of origins) e.appear = (copies.findLastIndex(c => c.m === e.m) + 1) / copies.length
  }
  return { copies, origins }
}

export const vetoSounds = {
  vetoAppear(out, at, e, { hiss, tone }) {
    hiss(out, at, { f0: 1600, f1: 5900, len: .28, peak: .055, a: .11 })
    tone(out, at + .09, { f0: 930, f1: 1250, len: .2, peak: .035 })
  },
  vetoGlass(out, at, e, { hiss, tone }) {
    tone(out, at, { f0: 148, f1: 48, len: .22, peak: .29 })
    for (const delay of [0, .055, .14, .26]) {
      hiss(out, at + delay, { f0: 3900, f1: 740, q: 2, len: .19, peak: .21 * Math.exp(-10 * delay) })
    }
  }
}

export function vetoTiming(p, t = 0) {
  const { copies, origins } = echoes(p.paths ?? [], p.simultaneous)
  for (const m of p.delta.gone) copies.push({ m:{...m,from:m.sq,to:m.sq}, fraction:0, first:true, appear:0 })
  const wave = Math.min(1150, copies.length * 105)
  const fade = 1150, crack = t + wave + fade + 130
  const gap = Math.min(63, 850 / Math.max(1, copies.length - 1))
  const end = crack + gap * Math.max(0, copies.length - 1) + 470
  return { copies, origins, wave, fade, crack, gap, end }
}

export function veto(S, p, t) {
  const { T } = S
  const { copies, origins, wave, fade, crack, gap, end } = vetoTiming(p,t)
  const cue = (kind, at, i) => T.event(at, 'sound', { kind, pitch: .94 + (i * 7 % 13) / 100 })
  // Слепки независимы от настоящей фигуры, в том числе при ходе туда и обратно.
  copies.forEach(({ m, fraction, first, appear }, i) => {
    const [a,b] = S.c(m.from), [u,v] = S.c(m.to)
    const x = a + (u-a)*fraction, y = b + (v-b)*fraction
    const ghost = S.ghost(m.ch, m.from, 'vs-gold', S.air)
    const at = t + appear * wave, hit = crack + i * gap
    T.show(ghost, at, hit + 145, first ? 220 : fade, 145, first ? 1 : .82)
    T.at(ghost, 'translate', 0, px(x-a,y-b))
    T.run(ghost, hit-130, hit+90, k => ({
      translate: px(x-a+Math.sin(k*23)*2.5,y-b+Math.sin(k*17)*1.6)
    }), 12)
    if (first) T.to(S.men.get(m.id).root, 'opacity', t, t+220, 0)
    else cue('vetoAppear', at, i)
    cue('vetoGlass', hit, i)
    for (const color of ['#ffb024','#fff2ab']) {
      S.dust(x,y,6,hit,hit+430,{ color, gems:true, seed:i*13+color.charCodeAt(3), size:9, r:112, fall:70 })
    }
  })
  for (const [i,{m,appear}] of origins.entries()) {
    const at = t + appear * wave
    const ghost = S.ghost(m.as, m.to, 'vs-gold', S.air)
    T.show(ghost, at, end, fade, 260)
    cue('vetoAppear', at, i)
    S.jump(m.id,m.to,t+225)
    if (S.men.get(m.id).ch !== m.as) S.turn(m.id,m.as,t+225)
    T.to(S.men.get(m.id).root,'opacity',end-260,end,1,SOFT)
  }
  for (const m of p.delta.back) {
    const man = S.man(m.id,m.ch,m.sq)
    const ghost = S.ghost(m.ch,m.sq,'vs-gold',S.air)
    T.show(ghost,crack,end,230,200)
    T.to(man.root,'opacity',end-200,end,1)
    cue('vetoAppear',crack,m.sq)
  }
  if (!copies.length && !p.delta.back.length) {
    const king = p.squares?.[0]
    if (king !== undefined) T.show(S.ghost(p.c==='w'?'K':'k', king,'vs-gold',S.air),t,end,fade,350)
    cue('vetoAppear',t,0)
  }
  const done = p.move ? S.move(p.move,end+50,180) : end
  return (done ?? end) + 80
}

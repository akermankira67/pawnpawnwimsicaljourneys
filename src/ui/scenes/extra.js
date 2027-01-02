import { veto, vetoSounds } from './veto.js'
import { signature } from './signatures.js'
import { name } from '../../core/chess.js'
// Общая сцена умения для всех наборов: печать набора, следы сдвигов, возвращения и снятия, узор на затронутых клетках,
// затем обычный ход очереди, если он есть. Локальные рисунки поверх общей шкалы: орбиты, штрихи, волны, нити и частицы.
import { SETS } from '../../core/sets.js'
import { circle, shape, star, tone, px, HIT, OUT, SOFT, TINT } from '../vfx-scenes.js'
import { powerIcon } from '../power-icons.js'
import { doom, sounds as deathSounds } from './deaths.js'

export const scenes = {}, dur = { loud:{}, full:{} }, words = {}
// Голоса гибели фигур (scenes/deaths.js): стили по умениям — таблица DEATH в vfx-plan.js.
// Короткие шумовые жесты для умений без собственной звуковой сцены.
// Начальная и конечная частоты фильтра, резонанс, длительность в секундах.
const textures = {
  pause: [1800, 120, 8, .26], repair: [550, 3400, 12, .23], shift: [4200, 230, 2, .19],
  foresight: [950, 4100, 18, .32], gates: [240, 2000, 7, .35], gravity: [370, 65, 3, .46],
  parallel: [1400, 520, 14, .3], precision: [3100, 680, 4, .08], blade: [6200, 2400, 9, .18],
  flame: [800, 4900, 1, .41], web: [3600, 1100, 17, .14], void: [950, 80, 5, .52],
  script: [5200, 1800, 2, .11], bloom: [490, 1700, 14, .27], haze: [4100, 600, 1, .48],
  zero: [2400, 95, 12, .18], thread: [1800, 3600, 19, .12], disc: [2300, 730, 13, .33],
  repel: [160, 900, 2, .17], speed: [420, 5100, 5, .14], spin: [2600, 280, 9, .37],
  shelter: [870, 240, 7, .21], pack: [760, 150, 4, .13], bubble: [540, 2300, 16, .1],
  magnet: [190, 1300, 10, .42]
}
export const sounds = {
  ...deathSounds,
  ...vetoSounds,
  castSweep(out, at, { set, slot }, { hiss }) {
    const [f0, f1, q, len] = textures[set]
    for (let j = 0; j <= slot; j++) {
      hiss(out, at + j * .075, { f0, f1, q, len, peak: .22 / (1 + j * .45), a: .008 })
    }
  },
  // Капли дождя, два глухих шага и раскат грома.
  calamityRain(out, at, e, { hiss }) {
    for (const delay of [0, .037, .12, .19, .205, .29]) {
      hiss(out, at + delay, { f0: 6200, f1: 1800, q: 4, len: .075, peak: .19 })
    }
  },
  calamitySteps(out, at, e, { tone, hiss }) {
    for (const delay of [0, .19]) {
      tone(out, at + delay, { f0: 130, f1: 54, len: .16, peak: .32 })
      hiss(out, at + delay, { f0: 1400, f1: 270, q: 1, len: .1, peak: .24 })
    }
  },
  calamityThunder(out, at, e, { hiss, tone }) {
    hiss(out, at, { f0: 5100, f1: 360, q: 1, len: .14, peak: .44 })
    hiss(out, at + .07, { type: 'lowpass', f0: 480, f1: 90, len: .85, peak: .5 })
    tone(out, at + .08, { f0: 88, f1: 32, len: .64, peak: .24, type: 'triangle' })
  }
}

function castSound(T, key, i, t, end) {
  if (key === 'charge') {
    if (i === 0) T.event(t, 'sound', { kind: 'chargeTick' }).event(end, 'sound', { kind: 'chargeArm' })
    else T.event(t, 'sound', { kind: 'chargeFuse', dur: end - t }).event(end, 'sound', { kind: 'chargeBoom', power: .45 })
  } else if (key === 'foresight') {
    T.event(t, 'sound', { kind: 'foreSkip', slot: i })
  } else if (key === 'calamity') {
    T.event(t, 'sound', { kind: ['calamityRain', 'calamitySteps', 'calamityThunder'][i] })
  } else {
    T.event(t, 'sound', { kind: 'castSweep', set: key, slot: i }).event(end, 'sound', { kind: 'stamp' })
  }
}
const ink = '#17111f'
const strokes = {
  pause:'M-9 -40V-90M9 -40V-90',
  repair:'M0 -30L-12 -60 0 -96 12 -60Z',
  charge:'M6 -96L-10 -60H6L-6 -28',
  shift:'M-20 -40H20V-70H-20ZM-8 -70V-96H28V-70',
  foresight:'M-26 -64Q0 -92 26 -64Q0 -36 -26 -64M0 -70a6 6 0 1 1 1 0',
  gates:'M-16 -34V-70A16 16 0 0 1 16 -70V-34',
  gravity:'M0 -96V-36M-14 -50L0 -36 14 -50',
  parallel:'M-22 -40V-82H10V-40ZM-10 -82V-96H22V-54H10',
  precision:'M0 -24L-7 -50 0 -95 7 -50Z',
  blade:'M-40 36Q-25 -55 65 -84Q-18 -32 -40 36Z',
  flame:'M0 -28Q-36 -50 -3 -100Q-6 -68 14 -75Q26 -40 0 -28',
  web:'M0 0L0 -110M0 -40L35 -20M0 -80L69 -40',
  void:'M0 -90Q90 -50 10 5Q54 -44 0 -90',
  script:'M-12 -42L-16 -84 16 -84 12 -42ZM-8 -74H8M-8 -64H4',
  bloom:'M0 -30Q-45 -48 0 -88Q45 -48 0 -30',
  haze:'M0 -55a15 15 0 1 1 1 0M18 -80a5 5 0 1 1 1 0',
  zero:'M-18 -62L0 -44 18 -62M0 -44V-95',
  thread:'M0 0C-75 -25 75 -72 0 -112',
  disc:'M-35 -45A57 57 0 0 1 35 -45L42 -58A72 72 0 0 0 -42 -58Z',
  repel:'M0 -34V-92M-15 -76L0 -92 15 -76',
  speed:'M-24 -44L0 -65 24 -44M-24 -70L0 -91 24 -70',
  spin:'M0 -25Q-65 -50 0 -88Q82 -110 100 -15',
  shelter:'M-18 -42V-90L18 -80V-42Z',
  pack:'M-16 -24L-8 -92M0 -24L10 -102M16 -24L28 -89',
  bubble:'M0 -36a22 22 0 1 1 1 0M-13 -55Q-13 -68 0 -71',
  calamity:'M-10 -90L-13 -47 5 -51 0 -18 25 -63 4 -60 14 -90Z',
  magnet:'M0 -88V-32M-15 -48L0 -32 15 -48'
}
function trace(S,key,i,s,t) {
  const {T}=S, [x,y]=S.c(s), color=TINT[key]
  const n=key==='web'?6:4+i*2
  const motif=Array.from({length:n},(_,j)=>'<g transform="rotate('+360*j/n+')">'+
    shape(strokes[key], 'fill="none" stroke="'+ink+'" stroke-width="9"')+
    shape(strokes[key], 'fill="none" stroke="'+color+'" stroke-width="4"')+'</g>').join('')
  const wheel=S.put(S.trail,x,y,shape(tone(84,11,30),'fill="'+color+'" opacity=".5"')+motif)
  const inward=['void','magnet','zero','shelter'].includes(key)
  T.show(wheel,t,t+560,100,170)
  T.at(wheel,'scale',0,inward?'1.35':'.2').to(wheel,'scale',t,t+480,inward?'.25':String(.9+i*.21),OUT)
  const turn=['spin','disc','void','blade'].includes(key)?250:18
  T.to(wheel,'rotate',t,t+520,(i===1?-turn:turn)+'deg')
  const flare=S.put(S.air,x,y,shape(star(48,9,13+i,.5),'fill="'+ink+'"')+
    shape(star(37,9,13+i,.5),'fill="'+color+'"')+circle(11,'fill="white"'))
  T.show(flare,t+250,t+420,25,90)
  T.at(flare,'scale',0,'.2').to(flare,'scale',t+250,t+325,'1.1',HIT)
}
for (const [key,set] of Object.entries(SETS)) set.powers.forEach((spec,i)=>{
  const id=key+i
  // Звёздное «Откат» и «Боковая линия», «Стёртое время» — свои сцены в модулях наборов.
  if (['charge2','parallel2','foresight2'].includes(id)) return
  // Полные длины с замахом: постановка до ~800 мс сцены (звезда ~980), вместе с обычным ходом после умения.
  dur.full[id]=i===2?1550:1200
  dur.loud[id]=i===2?2600:2100
  // Мина тайная: о ней сцена молчит даже для владельца.
  words[id]=p=>(id==='charge0'?[]:[p.predicted ? 'Эпитафия сбылась' : spec.name])
  scenes[id]=(S,p,t)=>{
    const {T}=S, color=TINT[key], pts=p.squares??[]
    const end=t+(i===2?520:340)
    if (id === 'zero2') return veto(S,p,t)
    castSound(T,key,i,t,end)
    // Чужая мина: на доске только сам ход.
    if (p.id==='charge0' && !p.own) return p.move ? S.move(p.move,end,150) : end
    const special=signature(S,p,key,t,end)
    if (!special) {
      const at=p.move?.from ?? pts[0]
      const [x,y]=at===undefined ? [400,400] : S.c(at)
      const glyph=powerIcon(key,i).replace(/^<svg[^>]*>|<\/svg>$/g,'')
      const seal=S.put(S.air,x,y,circle(34,'fill="'+ink+'" stroke="'+color+'" stroke-width="4"')+
        '<g transform="translate(-24 -24) scale(2)" fill="none" stroke="'+color+'" stroke-width="1.8">'+glyph+'</g>')
      T.show(seal,t,end,65,100)
      T.at(seal,'scale',0,'1.4').to(seal,'scale',t,t+190,'.85',OUT)
    }
    const steps = p.steps ?? [p.delta]
    const stride = (end - t) / steps.length
    steps.forEach((delta, j) => playDelta(S, p, delta, t + (j + 1) * stride, Math.min(200, stride * .85), color))
    const doomed = new Set(p.death ? p.delta.gone.map(m => m.sq) : [])
    // Узор на клетках; на клетках гибнущих фигур его нет — их гибель показывает сама постановка.
    const bare=new Set([...doomed,...(p.doom??[]).map(x=>x.twin)])
    if (!special) pts.filter(s=>!bare.has(s)).forEach((s,j)=>trace(S,key,i,s,end-250+Math.min(j,5)*16))
    // Обычный ход очереди — после умения.
    const done=p.move ? (S.move(p.move,end+60,180) ?? end+240) : end
    return Math.max(end+420,done+160)
  }
})
// Цвет гибели после хода: набор, чья метка её вызвала.
const SET_OF = { dissolve:'haze', bolt:'calamity', strangle:'web', burn:'flame', erase:'shift', crush:'gravity', cross:'script', vortex:'void', crash:'repel', fade:'zero' }
function materialize(S,m,t) {
  const man=S.man(m.id,m.ch,m.sq)
  S.on(m.id,t)
  S.T.at(man.body,'scale',t,'.1 .1').to(man.body,'scale',t,t+190,'1 1',OUT)
}
words.aftermath = p => p.gone.filter(m => m.source !== undefined).map(m => `Преследование: ${name(m.source)} → ${name(m.sq)}`)
dur.loud.aftermath=1650
dur.full.aftermath=960
scenes.aftermath=(S,p,t)=>{
  if (p.move) S.move(p.move,t,150)
  for (const m of p.back) {
    trace(S,'void',0,m.sq,t+160)
    materialize(S,m,t+360)
  }
  // Гибель от метки после хода — по набору метки (m.death из плана), в своё время сцены, без вставки.
  const {T}=S, a=T.map(t+160), b=T.map(t+640)
  p.gone.forEach((m,i)=>{
    if (m.source !== undefined) {
      trace(S,'calamity',1,m.source,t)
      S.streak(m.source,m.sq,t+110,t+610,TINT.calamity,15)
      T.show(S.put(S.trail,...S.c(m.sq),circle(45,'fill="none" stroke="'+TINT.calamity+'" stroke-width="7"')),t+140,t+730,50,120)
    } else trace(S,'haze',1,m.sq,t+100)
    const man=S.men.get(m.id)
    if (man) doom(S,[{ style:m.death??'fade', man }],a+i*40,b-a-i*40,{ mode:T.mode, set:SET_OF[m.death]??'haze' })
    S.off(m.id,t+700)
  })
  return t+760
}

export function playDelta(S, p, { moved, gone, back }, end, span, color) {
  const { T } = S
  // Клетки фигур, которые гибнут своей постановкой: пришедший туда боец ждёт рядом и входит после гибели.
  const doomed=new Set(p.death?gone.map(m=>m.sq):[])
  // Общая метка времени для всех участников массового сдвига.
  for (const m of moved) {
    const [a,b]=S.c(m.from), [u,v]=S.c(m.to)
    if (p.id === 'repair0') {
      S.T.at(S.men.get(m.id).root,'opacity',end-span,0)
      S.jump(m.id,m.to,end+1)
      S.on(m.id,end+1)
      continue
    }
    const trail=S.put(S.trail,a,b,shape('M0 0L'+(u-a)+' '+(v-b),'stroke="'+color+'" stroke-width="9" stroke-dasharray="16 7"'))
    T.show(trail,end-span,end+180,60,130)
    if (doomed.has(m.to)) {
      const man=S.raise(m.id), l=Math.hypot(u-a,v-b)||1, k=Math.min(80,l*.62)
      S.mute(man.sq,end-span)
      T.event(end-span,'sound',{kind:'swish',dur:span})
      T.to(man.root,'translate',end-span,end,px(u-50-(u-a)/l*k,v-50-(v-b)/l*k),SOFT)
      S.slide(m.id,m.to,end+1,end+70)
    } else S.slide(m.id,m.to,end-span,end)
    if (m.as!==m.ch) S.turn(m.id,m.as,end)
  }
  // Снятые умением гибнут по смыслу умения (p.death) или под градом ударов; вернувшиеся встают уже после этого.
  const victims = p.smash?.find(ids => gone.some(m => ids.includes(m.id)))
  if (victims) S.smash(victims,end)
  for (const m of gone) S.off(m.id,end+1)
  for (const m of back) {
    if (p.id.startsWith('repair') || p.id==='thread2') {
      S.man(m.id,m.ch,m.sq)
      S.on(m.id,end+1)
    } else materialize(S,m,end+1)
  }
}

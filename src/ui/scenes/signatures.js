import { circle, shape, px, OUT, SOFT, art } from '../vfx-scenes.js'

const ink = '#19182c', cyan = '#77faff', pink = '#ff84c8', green = '#47ffae'
const stroke = (color, width) => `fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`

function strand(S, a, b, color, t, end) {
  for (const [c, w] of [[ink, 7], [color, 4], ['white', 1]]) {
    const l = S.line(a, b, stroke(c, w), S.air)
    S.draw(l, t, t + (end - t) * .48, OUT)
    S.T.show(l.el, t, end, 20, 85)
  }
}

function restore(S, p, t, end) {
  const { T } = S
  for (const m of [...p.delta.back, ...p.delta.moved]) {
    const sq = m.sq ?? m.to, [x, y] = S.c(sq)
    const parts = S.shards(m.ch, sq)
    S.gather(parts, m.from == null ? [x,y] : S.c(m.from), sq, t, end, sq + 1, m.from == null ? 240 : 65)
    for (const { el } of parts) T.at(el, 'opacity', end, 0)
    for (const [r, color] of [[52, pink], [62, cyan]]) {
      const rim = S.put(S.air, x, y, circle(r, stroke(color, 3)))
      T.show(rim, t, end + 140, 70, 135)
      T.at(rim, 'scale', 0, '1.8').to(rim, 'scale', t, end, '.7', SOFT)
    }
    S.dust(x,y,14,end,end+220,{ color: cyan, gems: true, seed: sq })
  }
  T.event(t, 'sound', { kind: 'foreGlass' }).event(end, 'sound', { kind: 'chime', set: 'repair' })
}

function disc(S, p, t, end) {
  const [src, pawn] = p.squares, donor = [...S.men.values()].find(m => m.sq === src)
  if (!donor) return
  const to = p.id === 'disc1' ? (p.squares[2] ?? pawn) : p.move?.from ?? p.delta.back[0]?.sq ?? src
  const [x,y] = S.c(src), [u,v] = S.c(to), { T } = S
  const disk = S.put(S.air,x,y,circle(34,'fill="#eeeaff" stroke="#262342" stroke-width="4"') +
    circle(26,stroke('#9272e9',7)) + shape('M-29 -6L-11 -3M4 10L11 29M9 -8L22 -22',stroke(cyan,7)) +
    circle(9,'fill="#272441" stroke="white" stroke-width="3"'))
  T.show(disk,t,end,40,55)
  T.run(disk,t,end,k=>({translate:px((u-x)*k,(v-y)*k+(y<130?1:-1)*85*Math.sin(k*Math.PI)),rotate:720*k+'deg',scale:String(.32+.8*Math.sin(k*Math.PI))}),16)
  const ghost = S.ghost(donor.ch,to,'vs-lilac',S.air)
  T.show(ghost,end-90,end+135,70,120,.84)
  T.event(t,'sound',{kind:'gateZip'}).event(end-35,'sound',{kind:'foreLock'})
}

function pages(S,p,t,end) {
  const { T } = S, [x,y] = S.c(p.squares[0]), mid = t+(end-t)*.4
  for (const sign of [-1,1]) {
    const page = S.put(S.air,x,y,`<g transform="scale(${sign} 1)">` +
      shape('M0 -34Q25 -48 49 -38V34Q23 24 0 40Z','fill="#fff2cb" stroke="#321e38" stroke-width="3"') +
      shape('M4 -32V33',stroke('#ba9069',2))+'</g>')
    T.show(page,t,end,20,45)
    T.at(page,'scale',0,'.01 1').to(page,'scale',t,mid,'1 1',OUT).to(page,'scale',end-65,end,'.03 1')
    for(let i=0;i<4;i++){
      const a=mid-45+i*24
      const mark=S.put(S.air,x+sign*25,y-22+i*12,shape('M-14 1q5 -7 8 0t7 -1t6 0l7 -2',stroke(i===3?'#ae2654':ink,2.4)))
      T.show(mark,a,end-25,18,36)
      T.at(mark,'scale',0,'.02 1').to(mark,'scale',a,a+48,'1 1')
    }
  }
  const command = { script0: 'МОЛЧИ', script1: 'СТЕРЕТЬ', script2: 'АТАКУЙ' }[p.id]
  const order = S.put(S.air,x,y+(y<100?54:-54),
    '<rect x="-47" y="-13" width="94" height="26" rx="3" fill="#fff2cb" stroke="#321e38" stroke-width="2"/>' +
    `<text fill="#932045" font-family="sans-serif" font-weight="bold" font-size="17" text-anchor="middle" y="6">${command}</text>`)
  T.show(order,mid,end+100,45,75)
  if(p.id==='script2' && p.squares.length>1) strand(S,[x,y],S.c(p.squares[1]),pink,mid,end+85)
  T.event(t,'sound',{kind:'parallelPage'}).event(mid,'sound',{kind:'click'})
}

function gravity(S,p,t,end) {
  const { T }=S, hit=t+(end-t)*.62
  const targets=new Set([...p.frozen, ...p.delta.gone.map(m=>m.id)])
  for(const id of targets){
    const man=S.men.get(id)
    if(!man)continue
    const [x,y]=S.c(man.sq)
    const cracks=S.put(S.trail,x,y+34,shape('M-49 10L-35 0L-40 -8L-11 0L4 -11L23 1L32 -7L48 7M-35 0L-24 13M23 1L15 13',stroke(ink,4)))
    T.show(cracks,hit,end+245,35,135)
    const press=S.put(S.air,x,y,shape('M-33 -42L0 -23L33 -42M-33 -60L0 -41L33 -60',stroke('#cbff57',7)))
    T.show(press,t,end+40,65,90)
    T.at(press,'translate',0,px(0,-54)).to(press,'translate',t,hit,px(0,16),'ease-in')
    if(p.frozen.includes(id)) T.to(man.body,'scale',t,hit,'1.14 .53','ease-in').to(man.body,'scale',hit,end,'1.05 .82',OUT)
  }
  T.event(hit,'sound',{kind:'slam'})
}

function strings(S,p,t,end) {
  const {T}=S, [a,b]=p.squares, web=p.id.startsWith('web'), color=web?green:cyan
  const [x,y]=S.c(a)
  if(p.id==='web1'){
    const [u,v]=S.c(b)
    for(const dx of [-24,0,24]){
      const line=S.put(S.air,x,y,shape(`M${dx+32} -830L${dx} -12`,stroke(green,4))+circle(5,'fill="white"',dx,-12))
      T.show(line,t,end+90,55,80)
      T.to(line,'translate',t+(end-t)*.15,end,px(u-x,v-y),SOFT)
    }
  } else if(web){
    const [u,v]=p.id==='web2'?S.c(a+18):[x,y], r=p.id==='web2'?146:46
    const cx=(x+u)/2,cy=(y+v)/2
    for(let i=-2;i<=2;i++){
      const d=i*r/2
      strand(S,[cx-r,cy+d],[cx+r,cy+d],green,t,end+130)
      strand(S,[cx+d,cy-r],[cx+d,cy+r],green,t,end+130)
    }
    for(const dir of [-1,1]) strand(S,[cx-r,cy-dir*r],[cx+r,cy+dir*r],green,t+60,end+130)
    const edge=S.put(S.air,cx,cy,`<rect x="-${r}" y="-${r}" width="${2*r}" height="${2*r}" ${stroke(green,4)}/>`)
    T.show(edge,t,end+230,90,160)
  } else if(b!=null){
    const [u,v]=S.c(b)
    for(const offset of [-5,5])strand(S,[x+offset,y],[u+offset,v],color,t,end+80)
    for(const m of p.delta.back){
      const [X,Y]=S.c(m.sq)
      for(let j=0;j<9;j++){
        const h=Y+35-j*9, dir=j%2?1:-1
        strand(S,[X-34*dir,h],[X+34*dir,h-9],j%2?cyan:pink,t+j*30,end+50)
      }
      const woven=S.put(S.air,X-50,Y-50,art(m.ch,'vs-teal'))
      T.show(woven,t,end,45,36)
      T.at(woven,'clipPath',0,'inset(100% 0 0) fill-box').to(woven,'clipPath',t,end,'inset(0% 0 0) fill-box')
    }
  }
  T.event(t,'sound',{kind:web?'gateZip':'parallelStitch'})
}

const casts={repair:restore,disc,script:pages,gravity,thread:strings,web:strings}
export function signature(S,p,key,t,end){
  if(!Object.hasOwn(casts,key) || !p.squares?.length)return false
  casts[key](S,p,t,end)
  return true
}

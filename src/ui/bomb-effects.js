import { circle, shape, ticks, px, ROSE, SOFT, OUT, HIT, star, dice, poly } from './vfx-scenes.js'

// Один и тот же разлом для сработавшей бомбы и прыжка по истории.
// Время — реальные миллисекунды. Удар в образце начинается через 630 мс.
export function rewindBoard(S, sheets, t = 0, center = [400,400]) {
  const { T } = S, [cx,cy] = center, hit = t+630, join = hit+1020, end = join+1400
  const rand = dice(408)
  const layer = S.air
  T.show(S.put(layer,0,0,sheets[0]),t,hit)
  T.event(t,'sound',{kind:'chargeBoom',pitch:1})
  T.event(hit+590,'sound',{kind:'chargeRewind',fit:true,dur:end-hit-590})
  T.show(S.put(layer,0,0,'<rect width="800" height="800" fill="#220f28"/>'),hit,join)
  const grid = Array.from({length:7},(_,y)=>Array.from({length:7},(_,x)=>[
    x*800/6 + (x && x<6 ? rand(-40,40) : 0),y*800/6 + (y && y<6 ? rand(-40,40) : 0)
  ]))
  for (let y=0;y<6;y++) for (let x=0;x<6;x++) {
    const [a,b] = grid[y].slice(x), [c,d] = grid[y+1].slice(x)
    for (const tri of [[a,b,c],[b,c,d]]) {
      const shard = S.put(layer,0,0,'<g style="clip-path:'+poly(tri)+'">'+sheets[0]+'</g>')
      const u = (a[0]+d[0])/2, v = (a[1]+d[1])/2
      shard.setAttribute?.('style','transform-origin:'+px(u,v))
      const far = px((u-cx)*1.8+rand(-100,100),(v-cy)*1.8+rand(-100,100))
      T.show(shard,hit,join)
      T.to(shard,'translate',hit,hit+460,far,OUT).to(shard,'translate',hit+460,join,px(0,0),HIT)
      T.to(shard,'rotate',hit,hit+460,rand(-115,115)+'deg',OUT).to(shard,'rotate',hit+460,join,'0deg',HIT)
    }
  }
  flash(S,center,hit,290)
  sheets.forEach((s,i) => {
    const at = join + i*1170/Math.max(1,sheets.length-1)
    T.show(S.put(layer,0,0,s),at,null,i ? Math.min(115,1000/sheets.length) : 0)
  })
  const ink='stroke="'+ROSE+'" stroke-width="6" fill="none"'
  const dial=S.put(layer,400,400,circle(312,ink)+shape(ticks(290,60,18)+ticks(290,12,38),ink))
  const hand=S.put(layer,400,400,shape('M0 30V-247M-14 -218L0 -247L14 -218','stroke="white" stroke-width="9" fill="none"')+circle(16,'fill="'+ROSE+'"'))
  T.show(dial,join,end,100,200).show(hand,join,end,100,200)
  T.to(hand,'rotate',join,end,'-1080deg',SOFT)
  return end
}

function flash(S,[x,y],t,r) {
  const g=S.put(S.air,x,y,shape(star(r,24,71,.52),'fill="#fc3975"')+
    shape(star(r*.82,19,23,.7),'fill="#ffb243"')+circle(r*.38,'fill="#fff7cf"'))
  S.T.show(g,t,t+620,0,430)
  S.T.at(g,'scale',0,'.04').to(g,'scale',t,t+190,'1',OUT).to(g,'scale',t+190,t+620,'1.25')
  S.T.to(g,'rotate',t,t+620,'32deg')
}

export function bombScene(S, p, t) {
  const { T } = S
  for (const path of p.trail) {
    const [x,y]=S.c(path[0]), [u,v]=S.c(path.at(-1))
    S.mute(path[0],t,'charge.bubble')
    const ball=S.put(S.air,x,y,circle(39,'fill="#ff78ce" fill-opacity=".4" stroke="white" stroke-width="3"')+
      shape('M-29 -12Q-22 -33 0 -32','fill="none" stroke="#ffe2ff" stroke-width="7"')+
      shape('M1 33Q26 30 32 6','fill="none" stroke="cyan" stroke-width="5"')+circle(6,'fill="white"',-15,-14))
    T.show(ball,t,t+640,75,45)
    T.to(ball,'translate',t,t+610,px(u-x,v-y),SOFT)
    T.event(t,'sound',{kind:'swish',pitch:1.2})
  }
  if (p.rewind) return rewindBoard(S,p.frames.map(men=>S.sheet(men)),t,S.c(p.rewind.sq))
  if (!p.blasts.length) return t+640
  T.event(t,'sound',{kind:'chargeBoom',pitch:1})
  for (const b of p.blasts) {
    const center=S.c(b.sq), hit=t+630
    for (const s of b.cells) {
      const tile=S.put(S.air,...S.c(s),'<rect x="-49" y="-49" width="98" height="98" fill="#ff4281" fill-opacity=".29" stroke="#ffaf81" stroke-width="3"/>')
      T.show(tile,hit-130,hit+830,120,400)
    }
    for (const m of b.dead) {
      S.off(m.id,hit)
      S.dust(...S.c(m.sq),15,hit,hit+690,{gems:true,color:'#ffd28c',size:10,r:136,seed:m.sq,fall:70})
    }
    flash(S,center,hit,206)
    S.dust(...center,45,hit,hit+1000,{color:ROSE,size:11,r:270,fall:95})
  }
  return t+2190
}

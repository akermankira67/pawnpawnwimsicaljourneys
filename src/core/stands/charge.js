// Killer Queen. Секретная цель — id фигуры или строка q0…q63 для пустого поля.
// На стороне соперника до срабатывания хранится только обязательство и pid:null.
import { CELLS, DIRS, FOREVER, OPEN, addFx, adjacent, edit, entry, inCheck, fixRights, offset, other, own, qKill, wall, name } from '../kit.js'
import { sha256 } from '../sha256.js'

export const target = (pos, s) => pos.at[s] || 'q' + s
export const armed = (pos, c) => pos.fx.some(f => f.owner === c && ['mine','charge.bubble'].includes(f.kind))
const why = S => armed(S.pos,S.pos.turn) ? 'Сначала должна сработать установленная бомба' : null

function plant(dust) {
  return {
    why, calm:true,
    say:[dust ? 'Выберите носителя Bites the Dust' : 'Выберите свою фигуру или пустое поле', OPEN],
    list(S) {
      const c = S.pos.turn
      const cells = own(S.pos,c).map(m => m.s)
      if (!dust) cells.push(...CELLS.filter(s => !S.pos.at[s] && !wall(S.pos,s)))
      return cells.map(s => entry(S,[s],addFx(S,S.pos,'mine',other(c),FOREVER,{
        pid:target(S.pos,s), dust
      }),{ then:true, note:'' }))
    }
  }
}

const bubble = {
  why, say:['Выберите свою фигуру','Выберите соседнее поле по направлению выстрела'],
  list(S) {
    const c = S.pos.turn
    return own(S.pos,c,'pnbrqk').flatMap(({s}) => DIRS.flatMap(([dx,dy]) => {
      const to = offset(s,dx,dy)
      if (to < 0) return []
      const q = addFx(S,S.pos,'charge.bubble',c,FOREVER,{ sq:s, dx, dy })
      return [entry(S,[s,to],q,{ note:'Пузырь ' + name(s) + ' → ' + name(to) })]
    }))
  }
}

function trigger(f, id, pos, visits) {
  if (typeof id === 'string' && /^q\d+$/.test(id)) {
    const sq = Number(id.slice(1))
    return !f.dust && visits.has(sq) ? sq : -1
  }
  const p = pos.pc[id]
  if (!p || p.c !== f.owner || !p.fate || p.fate === 'hidden') return -1
  return p.lost.sq
}

// Сначала движутся пузыри. Взрыв может уничтожить носителя другой бомбы.
export function resolveBombs(S, end, raw, act) {
  const c = S.pos.turn, fx = end.fx
  const trail = [], blasts = [], burned = [], info = {}
  if (!fx.some(f => f.kind === 'mine' || f.kind === 'charge.bubble')) return act.x || act.y ? null : { end, info, burned }
  let q = edit(end)
  const visits = new Set(raw.pos.visits ?? [])
  q.at.forEach((id,s) => { if (id && S.pos.at[s] !== id) visits.add(s) })
  function drop(f) {
    burned.push(f.eid)
    q.fx = q.fx.filter(x => x.eid !== f.eid)
  }
  function explode(sq) {
    const dead = []
    for (const cell of [sq,...adjacent(sq)]) {
      const id = q.at[cell]
      if (!id || q.pc[id].t === 'k') continue
      dead.push({ id, sq:cell })
      if (raw.m?.promo && raw.m.id === id) q.pc[id] = {...q.pc[id],t:"p"}
      qKill(q,id,'power')
    }
    blasts.push({sq,dead})
  }
  for (const f of fx.filter(x => x.kind === 'charge.bubble')) {
    if (burned.includes(f.eid)) continue
    let s = f.sq
    const path = [s]
    trail.push(path)
    const blocked = () => q.at[s] || wall(q,s) || q.fx.some(b => b.kind === f.kind && b.eid !== f.eid && b.sq === s)
    let hit = S.pos.fx.some(b => b.eid === f.eid) && blocked()
    for (let i=0; i<2 && !hit; i++) {
      s = offset(s,f.dx,f.dy)
      if (s < 0) break
      path.push(s)
      hit = blocked() || offset(s,f.dx,f.dy) < 0
    }
    if (s < 0 || hit) {
      drop(f)
      if (hit) {
        for (const b of q.fx.filter(x => x.kind === f.kind && x.sq === s)) drop(b)
        explode(s)
      }
    } else q.fx = q.fx.map(x => x.eid === f.eid ? {...x,sq:s} : x)
  }
  const mines = q.fx.filter(f => f.kind === 'mine')
  const pending = new Set(mines)
  let rewind = null
  for (let pass=0; pass<2; pass++) for (const f of mines) {
    if (!pending.has(f)) continue
    const mine = f.owner === c
    const proof = mine ? act.y : act.v
    const id = f.pid ?? proof?.id
    const sq = trigger(f,id,q,visits)
    if (sq < 0) continue
    if (f.pid === null && (!f.h || !proof || sha256(proof.s + ':' + id) !== f.h)) return null
    const v = f.s ? {id,s:f.s} : proof
    if (mine) { if (v) info.y = v }
    else { info.x = 1; if (v) info.v = v }
    pending.delete(f)
    drop(f)
    if (!f.dust) explode(sq)
    else if (q.pc[id].lost.cause === 'capture') rewind = { eid:f.eid, sq }
  }
  const foe = mines.find(f => f.owner !== c)
  if (foe && !info.x && (!foe.dust || Object.entries(q.pc).some(([id,p]) => p.c === foe.owner && p.fate && !S.pos.pc[id]?.fate))) {
    if (foe.pid === null && act.x === undefined) return {need:true, y:info.y}
    info.x = 0
  }
  if ((act.x ?? 0) !== (info.x ?? 0) && act.x !== undefined || act.y && !info.y) return null
  const visual = trail.length || blasts.length || rewind ? { trail, blasts, rewind, at:end.at, types:end.at.map(id => id ? end.pc[id].t : null) } : null
  q = fixRights(edit(q))
  // Если взрыв открыл шах сходившему, он должен сразу ответить.
  if (blasts.length && inCheck(q,c)) q = {...q,turn:c,ep:null,blastCheck:true}
  return {end:q, info, burned, visual}
}

export default {
  powers:[plant(false), bubble, plant(true)],
  labels:{'charge.bubble':'Взрывной пузырь'},
  restore:(S,c) => S.pos.fx.some(f => f.owner === c && f.kind === 'mine' && f.dust)
}

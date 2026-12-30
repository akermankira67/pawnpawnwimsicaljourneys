import { EXTRA } from '../core/extra.js'
// Что показать после записи хода: чистое сравнение двух состояний движка, без DOM и без расчёта правил.
// Клетки 0..63, фигуры { id, ch, sq }. Клетка мины попадает в план только её владельцу.
import { giftOptions, inCheck } from '../core/powers.js'
import { fileOf, rankOf, sq, parseSq, other } from '../core/chess.js'
import { DURS } from './scenes/index.js'

const make = (c, t) => (c === 'w' ? t.toUpperCase() : t)

// Копия расстановки, по которой ходы проигрываются шаг за шагом.
class Sim {
  constructor(pos) {
    this.at = [...pos.at]
    this.pc = pos.pc
    this.ep = pos.ep
    this.ch = {}
    this.as = new Map(pos.fx.filter(f => f.kind === 'double').map(f => [f.pid, f.as]))
    this.gates = pos.fx.filter(f => f.kind === 'gates')
  }
  char(id) { return this.ch[id] ?? make(this.pc[id].c, this.pc[id].t) }
  man(id, s = this.at.indexOf(id)) { return { id, ch: this.char(id), sq: s } }
  on(s) { return this.at[s] ? this.man(this.at[s], s) : null }
  put(id, to) {
    const from = this.at.indexOf(id)
    if (from >= 0) this.at[from] = 0
    this.at[to] = id
  }
  // Ход строкой. Проход ворот даёт вход в to и выход в exit.
  move(str) {
    const from = parseSq(str.slice(0, 2)), to = parseSq(str.slice(2, 4)), id = this.at[from]
    if (!id) return null
    const { c } = this.pc[id], man = this.man(id, from), t = man.ch.toLowerCase(), df = fileOf(to) - fileOf(from)
    const out = { id, ch: man.ch, from, to, cap: this.on(to), castle: null, promo: null }
    if (t === 'p' && !this.as.has(id) && df && !out.cap && this.ep?.sq === to) out.cap = this.on(sq(fileOf(to), rankOf(from)))
    if (t === 'k' && Math.abs(df) === 2) {
      const row = rankOf(from), rook = this.on(sq(df > 0 ? 7 : 0, row))
      out.castle = { id: rook.id, ch: rook.ch, from: rook.sq, to: sq(df > 0 ? 5 : 3, row) }
    }
    if (out.cap) this.at[out.cap.sq] = 0
    this.put(id, to)
    if (out.castle) this.put(out.castle.id, out.castle.to)
    if (/[qrbn]/.test(str[4] ?? '')) this.ch[id] = out.promo = make(c, str[4])
    if (str.endsWith('@')) {
      const g = this.gates.find(g => (g.owner ?? c) === c && (g.a === to || g.b === to))
      if (g) { out.exit = g.a === to ? g.b : g.a; this.put(id, out.exit) }
    }
    return out
  }
}

// Чем позиция b отличается от a: кто переехал, вернулся, исчез.
export function diff(a, b) {
  const A = new Sim(a), B = new Sim(b), out = { moved: [], back: [], gone: [] }
  a.at.forEach((id, s) => {
    if (!id) return
    const to = b.at.indexOf(id)
    if (to < 0) out.gone.push(A.man(id, s))
    else if (to !== s || A.char(id) !== B.char(id)) out.moved.push({ id, ch: A.char(id), as: B.char(id), from: s, to })
  })
  b.at.forEach((id, s) => { if (id && !a.at.includes(id)) out.back.push(B.man(id, s)) })
  return out
}

// Фигуры на доске board ('A'|'B') такими, какими их видно в состоянии S. Для развилки — два варианта.
export function menOf(S, board = 'A') {
  let pos = board === 'A' || S.fork ? S.pos : (S.side ?? S.gift)?.pos
  if (!pos) return null
  const sim = new Sim(pos)
  if (S.fork) {
    sim.move(S.fork.moves[board === 'A' ? 0 : 1])
    if (S.fork.reply) sim.move(S.fork.reply)
  }
  return sim.at.flatMap((id, s) => (id ? [sim.man(id, s)] : []))
}

const FIELD = [0, 1, 8, 9]
// Набор стороны c ещё закрыт для соперника: неизвестен программе или известен, но не раскрыт.
const hidden = (S, c) => !S.sets[c] || (!!S.hash?.[c] && !S.shown?.[c])

// Сцена самого умения. rest — обычный ход, который ещё предстоит показать.
function power(S, after, act, c, viewer, sim) {
  const key = after.sets[c] ?? S.sets[c], k = act.k, id = key + act.p, own = viewer === c, head = { id, c }
  const last = typeof k.at(-1) === 'string' && k.at(-1).length >= 4 ? k.at(-1) : null
  const shift = to => { const man = sim.on(k[0]); sim.put(man.id, to); return { man: man.id, ch: man.ch, from: k[0], to } }
  const between = (a, b) => {
    const df = Math.sign(fileOf(b) - fileOf(a)), dr = Math.sign(rankOf(b) - rankOf(a))
    return sim.on(sq(fileOf(b) - df, rankOf(b) - dr))
  }
  if (Object.hasOwn(EXTRA,key)) {
    const delta=diff(S.pos,after.pos)
    const squares=[...new Set([
      ...k.filter(Number.isInteger),
      ...after.pos.fx.filter(f=>f.cells && !S.pos.fx.some(old=>old.eid===f.eid)).flatMap(f=>f.cells),
      ...delta.moved.map(m=>m.to), ...delta.back.map(m=>m.sq)
    ])]
    const secret=key==='web' && act.p>0 && !own
    return {scene:{...head,delta,squares:secret?[27,28,35,36]:squares}}
  }
  switch (id) {
    case 'pause0': return { scene: { ...head, ...shift(k[1]) }, last }
    case 'pause1': return { scene: { ...head, steps: [sim.move(k[0])] }, last }
    case 'pause2': {
      const steps = k.slice(1).map((to, i) => { const man = sim.on(k[i]), cap = sim.on(to); if (cap) sim.at[to] = 0; sim.put(man.id, to); return { id: man.id, ch: man.ch, from: k[i], to, cap, castle: null, promo: null } })
      return { scene: { ...head, steps }, hit: steps.at(-1) }
    }
    case 'repair0': return { scene: { ...head, ...shift(S.pos.pc[S.pos.at[k[0]]].last) }, last }
    case 'repair1': return { scene: { ...head, sq: k[0], man: after.pos.at[k[0]], ch: make(c, 'p') } }
    case 'repair2': { const man = after.pos.at[k[1]]; return { scene: { ...head, donor: sim.on(k[0]), sq: k[1], man, ch: make(c, S.pos.pc[man].t) } } }
    case 'charge0': return { scene: own && k[0] !== null ? { ...head, own, sq: k[0] } : { ...head, own: false }, last }
    case 'charge1': return { scene: { ...head, pair: [sim.on(k[0]), sim.on(k[1])] } }
    case 'shift0': case 'shift2': {
      const over = between(k[0], k[1]), cap = sim.on(k[1])
      if (cap) sim.at[k[1]] = 0
      const move = shift(k[1])
      return { scene: { ...head, ...move, over, cap }, hit: cap && { id: move.man, ch: move.ch, from: k[0], to: k[1], cap } }
    }
    case 'shift1': {
      const mate = 2 * k[1] - k[0]
      return { scene: { ...head, ...shift(k[1]), mate }, last }
    }
    case 'foresight0': case 'gravity0': case 'gravity1': return { scene: { ...head, sq: k[0], ch: sim.on(k[0]).ch }, last }
    case 'foresight1': {
      const { cap } = S.pos, from = S.line.at(-1)?.pos.at.indexOf(cap.by) ?? -1, by = sim.man(cap.by)
      sim.put(cap.id, k[0])
      return { scene: { ...head, man: cap.id, ch: sim.char(cap.id), at: cap.sq, to: k[0], by: { ...by, from: from < 0 ? by.sq : from } }, last }
    }
    case 'gates0': return { scene: { ...head, ...shift(k[1]) } }
    case 'gates1': { sim.gates = [{ a: k[0], b: k[1] }]; return { scene: { ...head, pair: [k[0], k[1]] }, last } }
    case 'gates2': return { scene: { ...head, pair: [sim.on(k[0]), sim.on(k[1])] } }
    case 'gravity2': return { scene: { ...head, squares: FIELD.map(d => k[0] + d) }, last }
    case 'parallel0': {
      const man = S.pos.at[k[0]], past = S.line.filter(x => x.c === c).slice(-2)
      const back = past.length - past.findLastIndex(x => x.pos.at.indexOf(man) === k[1])
      return { scene: { ...head, ...shift(k[1]), back } }
    }
    case 'parallel1': return { scene: { ...head, sq: k[0], ch: sim.on(k[0]).ch, as: make(c, k[1]) } }
  }
  return { scene: head, last }
}

export function plan({ before: S, after, rec, viewer }) {
  const act = rec?.act, c = rec?.c
  if (!S?.pos || !after?.pos || !act || !c) return []
  const list = [], rival = other(viewer), set = after.sets[c] ?? S.sets[c]
  // Первое применение раскрыло набор соперника: блик на его карточке идёт перед всем остальным.
  if (hidden(S, rival) && !hidden(after, rival)) return [{ id: 'reveal', c: rival, set: after.sets[rival] }, ...story({ S, after, viewer, act, c, list, set })]
  return story({ S, after, viewer, act, c, list, set })
}

function story({ S, after, viewer, act, c, list, set }) {
  // Раскрытие без хода и признание мата доску не меняют.
  if (['m', 'p', 't', 'r', 'c'].every(f => act[f] === undefined)) return []

  // Развилка: пока ничего не сыграно, позиция одна.
  if (act.p === 2 && set === 'foresight') return [{ id: 'foresight2', c, moves: act.k.map(m => new Sim(S.pos).move(m)) }]
  if (act.r !== undefined) return [{ id: 'forkAnswer', c, moves: S.fork.moves.map(m => { const sim = new Sim(S.pos); sim.move(m); return sim.move(act.r) }) }]

  let sim = new Sim(S.pos), move = null, hit = null
  if (act.c !== undefined) list.push({ id: 'forkPick', c, pick: act.c, moves: S.fork.moves.map(m => new Sim(S.pos).move(m)) })
  else if (act.t !== undefined) list.push({ id: 'gift', c, man: act.t, ch: make(c, after.pos.pc[act.t].t), sq: after.pos.at.indexOf(act.t) })
  else if (act.p !== undefined) {
    const id = set + act.p
    if (id === 'charge2') {
      const i = after.line.length - 1, stops = [S.pos, ...S.line.slice(i).map(x => x.pos).reverse()]
      list.push({ id, c, undo: stops.slice(1).map((pos, j) => diff(stops[j], pos)) })
      sim = new Sim(S.line[i].pos)
      move = sim.move(act.k[0])
    } else if (id === 'parallel2') {
      const old = S.line.findLast(x => x.c === c), B = new Sim(old.pos)
      const men = B.at.flatMap((x, s) => (x ? [B.man(x, s)] : []))
      const mv = old.mv && { from: parseSq(old.mv.slice(0, 2)), to: parseSq(old.mv.slice(2, 4)) }
      list.push({ id, c, men, old: mv, moveB: B.move(act.k[0]) })
    } else {
      const { scene, last, hit: struck } = power(S, after, act, c, viewer, sim)
      list.push(scene)
      if (last) move = sim.move(last)
      hit = struck ?? null
    }
  } else move = sim.move(act.m)
  hit = move?.cap ? move : hit

  // Ход показывает та сцена, которой он принадлежит; ворота делят его на вход и выход.
  if (move) {
    if (act.x === 1 && move.cap) move.hold = true
    const twin = act.m !== undefined && S.pos.fx.find(f => f.kind === 'double' && f.pid === move.id)
    if (move.exit !== undefined) list.push({ id: 'gatePass', c, move })
    else if (twin) list.push({ id: 'doubleMove', c, as: make(c, twin.as), move })
    else if (list[0]?.id === 'pause1') list[0].steps.push(move)
    else if (list.length) list[0].move = move
  }
  if (act.x === 1 && hit) {
    const boom = after.pos.pc[hit.id].fate !== null, to = hit.exit ?? hit.to
    hit.hold = boom
    const steps = list[0]?.steps
    if (boom && steps) steps.at(-1).hold = true
    if (boom && list[0]?.id === 'shift2') list[0].hold = true
    list.push({ id: boom ? 'boom' : 'boomQuiet', c, cells: [to, hit.cap.sq], by: { id: hit.id, ch: hit.ch, sq: to }, victim: hit.cap })
  } else if (hit) delete hit.hold

  // Метки, которых больше нет. Откат снимает их сам, показ развилки ещё ничего не меняет.
  if (list[0]?.id !== 'charge2') {
    const left = new Set(after.pos.fx.map(f => f.eid)), ends = []
    for (const f of S.pos.fx) {
      if (left.has(f.eid)) continue
      const own = viewer === f.owner, end = { id: 'effectEnd', kind: f.kind, c: f.owner, own }
      if (f.kind === 'mine') {
        // Чужая мина гаснет молча: сопернику нельзя узнать ни клетку, ни сам момент.
        const s = own && f.pid ? after.pos.at.indexOf(f.pid) : -1
        if (s >= 0 && act.x !== 1) ends.push({ ...end, why: 'time', sq: s })
        continue
      }
      if (f.cells) { ends.push({...end,squares:f.concealed && !own?[27,28,35,36]:f.cells}); continue }
      if (f.kind === 'gates') { if (move?.exit === undefined || f.owner !== c) ends.push({ ...end, why: 'time', squares: [f.a, f.b] }); continue }
      if (f.kind === 'field') { ends.push({ ...end, why: 'time', squares: FIELD.map(d => f.sq + d) }); continue }
      const from = S.pos.at.indexOf(f.pid), to = after.pos.at.indexOf(f.pid)
      if (from < 0) continue
      if (f.kind === 'forecast' && after.pos.fx.some(x => x.kind === 'freeze' && x.pid === f.pid && !S.pos.fx.some(o => o.eid === x.eid))) {
        list.push({ id: 'forecastHit', c: f.owner, man: f.pid, ch: new Sim(after.pos).char(f.pid), from, to, jump: move?.exit !== undefined })
        continue
      }
      ends.push({ ...end, why: to < 0 ? 'taken' : f.kind === 'forecast' ? 'idle' : 'time', sq: to < 0 ? from : to, ...(f.as && { as: make(f.owner, f.as) }) })
    }
    list.push(...ends)
  }

  // Вторая доска закрылась без переноса.
  if ((S.side && !after.side && !after.gift) || (S.gift && !after.gift && act.t === undefined)) {
    let moveB = null, why = giftOptions(S).length ? 'unused' : 'none' // переносить могло быть и некого
    if (S.side) {
      const B = new Sim(S.side.pos)
      moveB = act.b ? B.move(act.b) : null
      const { pos, by, left } = S.side, pc = Object.fromEntries(Object.entries(pos.pc).map(([id, x]) => [id, { ...x, t: B.ch[id]?.toLowerCase() ?? x.t }]))
      why = after.result ? 'result' : left === 1 && inCheck({ ...pos, at: B.at, pc }, by) ? 'check' : 'over'
    }
    list.push({ id: 'sideClose', c: (S.side ?? S.gift).by, why, moveB })
  } else if (list[0]?.id === 'parallel2' && !after.side) list.push({ id: 'sideClose', c, why: after.result ? 'result' : 'over', moveB: null })

  // Возврат из укрытия и гибель в облаке могут случиться после обычного хода.
  if (!list.some(p=>p.delta) && S.pos.fx.some(f=>f.kind==='cloud'||f.kind==='shelter') && !S.fork && !after.fork) {
    const delta=diff(S.pos,after.pos)
    const back=delta.back.filter(m=>S.pos.pc[m.id]?.fate==='hidden')
    const gone=delta.gone.filter(m=>S.pos.fx.some(f=>f.kind==='cloud'&&f.cells.includes(m.sq)) && !after.pos.at[m.sq])
    if (back.length||gone.length) list.push({id:'aftermath',c,back,gone})
  }
  // Обычный ход виден сам по себе, если показывать больше нечего.
  if (move && list.length && act.m !== undefined && !list.some(x => x.move)) list[0].move = move
  for (const p of list) { const s = smashOf(p); if (s.length) p.smash = s }
  return list
}

// Фигуры, которые умение снимает с доски: каждой группе — свой град ударов. Обычное взятие без умения сюда не входит,
// взятие с миной — тоже: его покажет взрыв.
function smashOf(p) {
  const one = m => (m?.cap && !m.hold ? [[m.cap.id]] : [])
  if (p.delta?.gone.length && !p.delta.back.length) return [p.delta.gone.map(m=>m.id)]
  if (p.id === 'pause1' || p.id === 'pause2') return p.steps.flatMap(one)
  if (p.id === 'shift0' || p.id === 'shift2') return p.cap && !p.hold ? [[p.cap.id]] : []
  if (p.id === 'charge1') return [p.pair.map(m => m.id)]
  // Звёздный «Ремонт» разбирает свою пешку: это тоже уничтожение умением.
  if (p.id === 'repair2') return [[p.donor.id]]
  if (p.id === 'boom') return [[p.victim.id, p.by.id]]
  if (p.id === 'doubleMove' || p.id === 'gatePass') return one(p.move)
  // Развилка: взятие в выбранной ветке сбывается только при выборе — это снятие фигуры умением.
  if (p.id === 'forkPick') return one(p.moves[p.pick])
  return []
}

// ---------- длительности ----------
// Таблица длительностей сцен собирается здесь: общие такты ниже, длины самих сцен — в dur модулей scenes/<набор>.js.
// Из столбца loud считается sceneTime: по нему режим «пауза» останавливает часы у обеих программ.
// После выпуска изменение требует поднять PROTOCOL: любое число loud здесь или в dur модулей и правила timeline ниже.
// intro — замах до сцены умения (introStar — у звёздного), k — во сколько раз медленнее идёт сама постановка,
// smash/smash2 — град ударов (первый в очереди и каждый следующий). Длина сцены — полная, вместе с хвостом.
const BEAT = {
  loud: { intro: 600, introStar: 900, k: 1.6, smash: 2000, smash2: 500 },
  full: { intro: 250, introStar: 400, k: 1.15, smash: 1000, smash2: 400 }
}
export const DUR = { loud: { ...DURS.loud, ...BEAT.loud }, full: { ...DURS.full, ...BEAT.full } }
export const MAX_SCENE = 8000
const POWER = /^(pause|repair|charge|shift|foresight|gates|gravity|parallel)[012]$/
export const isPower = p => POWER.test(p.id) || Object.hasOwn(EXTRA,p.id.slice(0,-1))
export const introOf = (p, mode) => (isPower(p) ? DUR[mode][p.id.endsWith('2') ? 'introStar' : 'intro'] : 0)

// Где в очереди начинается и сколько длится каждая сцена; gaps — длины града ударов по порядку.
// Угасания меток идут одновременно, блик карточки — поверх всего.
export function timeline(list, mode = 'loud') {
  const D = DUR[mode] ?? DUR.loud
  let first = true
  const all = list.map(p => (p.smash ?? []).map(() => { const g = first ? D.smash : D.smash2; first = false; return g }))
  const lay = () => {
    let t = 0, end = 0
    const items = list.map((p, i) => {
      const gaps = all[i], base = (D[p.id] ?? 0) + (p.id === 'effectEnd' && p.move ? 150 * D.k : 0)
      const d = base + gaps.reduce((a, b) => a + b, 0)
      if (p.id === 'reveal') { end = Math.max(end, d); return { p, t0: 0, d, gaps } }
      const t0 = t
      end = Math.max(end, t0 + d)
      t = p.id === 'effectEnd' ? t + (p.move ? 150 * D.k : 0) : t0 + d
      return { p, t0, d, gaps }
    })
    return { items, total: Math.round(end) }
  }
  let out = lay()
  // Очередь не длиннее MAX_SCENE: сперва убираем поздние грады (0 — по этой группе обычное снятие), потом укорачиваем
  // первый, но не меньше 800 мс. Так sceneTime и настоящая длина совпадают и в самых длинных ходах.
  const flat = all.flatMap((g, i) => g.map((_, j) => [i, j]))
  for (const [i, j] of flat.slice(1).reverse()) { if (out.total <= MAX_SCENE) break; all[i][j] = 0; out = lay() }
  if (out.total > MAX_SCENE && flat.length) { const [i, j] = flat[0]; all[i][j] = Math.max(800, all[i][j] - (out.total - MAX_SCENE)); out = lay() }
  return out
}

// Полная «яркая» длительность сцен одного хода. Только по публичному виду: клетка мины, нераскрытый набор и мат,
// который видит одна сторона, на неё не влияют. Без DOM и настроек; в классике сцен нет — 0.
export function sceneTime({ before, after, rec }) {
  try {
    if (!before?.pos || !after?.pos || !rec?.act || !rec.c) return 0
    const list = plan({ before, after, rec, viewer: other(rec.c) }).filter(p => !(p.id === 'effectEnd' && p.kind === 'mine'))
    return Math.min(MAX_SCENE, timeline(list, 'loud').total)
  } catch { return 0 }
}

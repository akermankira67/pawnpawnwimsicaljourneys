// Что показать после записи хода: чистое сравнение двух состояний движка, без DOM и без расчёта правил.
// Клетки 0..63, фигуры { id, ch, sq }. Клетка мины попадает в план только её владельцу.
import { giftOptions, inCheck } from '../core/powers.js'
import { fileOf, rankOf, sq, parseSq, other } from '../core/chess.js'
import { SETS } from '../core/sets.js'
import { DURS } from './scenes/index.js'

const make = (c, t) => (c === 'w' ? t.toUpperCase() : t)
// Строка обычного хода среди выборов умения: 'e2e4', 'e7e8q', 'c3e5@'.
const MOVE = /^[a-h][1-8][a-h][1-8]/

// Копия расстановки, по которой ходы проигрываются шаг за шагом.
class Sim {
  constructor(pos, gates = pos.fx.filter(f => f.kind === 'gates')) {
    this.at = [...pos.at]
    this.pc = pos.pc
    this.ep = pos.ep
    this.ch = {}
    this.gates = gates
  }
  char(id) { return this.ch[id] ?? make(this.pc[id].c, this.pc[id].t) }
  man(id, s = this.at.indexOf(id)) { return { id, ch: this.char(id), sq: s } }
  on(s) { return this.at[s] ? this.man(this.at[s], s) : null }
  put(id, to) {
    const from = this.at.indexOf(id)
    if (from >= 0) this.at[from] = 0
    this.at[to] = id
  }
  // Ход строкой. Проход ворот даёт вход в to и выход в exit; взятие при проходе — на выходе.
  move(str) {
    const from = parseSq(str.slice(0, 2)), to = parseSq(str.slice(2, 4)), id = this.at[from]
    if (!id) return null
    const { c } = this.pc[id], man = this.man(id, from), t = man.ch.toLowerCase(), df = fileOf(to) - fileOf(from)
    const gate = str.endsWith('@') ? this.gates.find(g => (g.owner ?? c) === c && g.a === to) : null
    const land = gate ? gate.b : to
    const out = { id, ch: man.ch, from, to, cap: this.on(land), castle: null, promo: null }
    if (gate) out.exit = land
    if (t === 'p' && !gate && df && !out.cap && this.ep?.sq === to) out.cap = this.on(sq(fileOf(to), rankOf(from)))
    if (t === 'k' && Math.abs(df) === 2) {
      const row = rankOf(from), rook = this.on(sq(df > 0 ? 7 : 0, row))
      if (rook) out.castle = { id: rook.id, ch: rook.ch, from: rook.sq, to: sq(df > 0 ? 5 : 3, row) }
    }
    if (out.cap) this.at[out.cap.sq] = 0
    this.put(id, land)
    if (out.castle) this.put(out.castle.id, out.castle.to)
    if (/[qrbn]/.test(str[4] ?? '')) this.ch[id] = out.promo = make(c, str[4])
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

// Набор стороны c ещё закрыт для соперника: неизвестен программе или известен, но не раскрыт.
const hidden = (S, c) => !S.sets[c] || (!!S.hash?.[c] && !S.shown?.[c])
const CENTER = [27, 28, 35, 36]
// Погибла в эту очередь: в начале очереди была жива.
const freshly = (B, A, id) => !!A.pc[id]?.fate && !B.pc[id]?.fate && A.pc[id].lost?.ply === B.ply

// Позиция перед последним обычным ходом очереди, восстановленная по итогу: кто ушёл с from и кого взял этим ходом.
// Только по открытым данным (prev, lost), поэтому у обеих программ она одна и та же. null — восстановить не вышло.
function unplay(B, A, str, c) {
  const from = parseSq(str.slice(0, 2)), to = parseSq(str.slice(2, 4)), ids = Object.keys(A.pc).map(Number)
  const went = id => !!A.pc[id] && A.pc[id].c === c && A.pc[id].prev === from &&
    (A.at.includes(id) ? A.at.indexOf(id) !== B.at.indexOf(id) : freshly(B, A, id))
  const id = went(A.at[to]) ? A.at[to] : ids.find(went)
  if (!id) return null
  const at = [...A.at], pc = { ...A.pc }, s = at.indexOf(id), land = s >= 0 ? s : A.pc[id].lost.sq
  if (s >= 0) at[s] = 0
  if (at[from]) return null
  at[from] = id
  pc[id] = { ...pc[id], fate: null, ...(/[qrbn]/.test(str[4] ?? '') && { t: 'p' }) }
  const df = fileOf(to) - fileOf(from), row = rankOf(from)
  if (pc[id].t === 'k' && Math.abs(df) === 2) {
    const r = sq(df > 0 ? 5 : 3, row), corner = sq(df > 0 ? 7 : 0, row)
    if (at[r] && !at[corner]) { at[corner] = at[r]; at[r] = 0 }
  }
  // Взятая этим ходом фигура: на поле прихода или, при взятии на проходе, рядом с ним.
  for (const v of ids) {
    const l = A.pc[v].lost
    if (A.pc[v].c !== c && freshly(B, A, v) && l.cause === 'capture' && l.by === id && !at[l.sq] && (l.sq === land || l.sq === sq(fileOf(to), row))) {
      at[l.sq] = v
      pc[v] = { ...pc[v], fate: null }
    }
  }
  return { pos: { ...A, at, pc, ep: B.ep }, land }
}

// Сцена самого умения — общая для всех наборов: кто сдвинулся, вернулся, исчез, какие клетки затронуты.
// Обычный ход после умения (последний выбор — строка хода) возвращается отдельно: его покажет та же сцена.
function power(S, after, act, c, viewer) {
  const key = after.sets[c] ?? S.sets[c], k = act.k, id = key + act.p, own = viewer === c
  // Серии ходов (несколько строк-ходов в выборах) показываем целиком по разнице: обычный ход отделяем,
  // только когда строка хода в выборах одна и стоит последней.
  const moves = k.filter(x => typeof x === 'string' && MOVE.test(x))
  const last = moves.length === 1 && k.at(-1) === moves[0] ? moves[0] : null
  const mid = last ? unplay(S.pos, after.pos, last, c) : null, pos = mid?.pos ?? after.pos
  const delta = diff(S.pos, pos)
  const move = mid ? new Sim(pos, last.endsWith('@') ? [{ a: parseSq(last.slice(2, 4)), b: mid.land, owner: c }] : []).move(last) : null
  // Взятие умением, по которому могла сработать мина соперника.
  const taken = delta.gone.find(m => { const l = after.pos.pc[m.id].lost; return after.pos.pc[m.id].c !== c && l?.cause === 'capture' && after.pos.pc[l.by]?.c === c })
  const by = taken && after.pos.pc[taken.id].lost.by
  const hit = taken ? { id: by, ch: make(c, (S.pos.pc[by] ?? after.pos.pc[by]).t), from: S.pos.at.indexOf(by), to: taken.sq, cap: taken } : null
  const head = { id, c, own, delta }
  // Чужая мина: ни клетки, ни метки — только сам ход.
  if (id === 'charge0' && !own) return { scene: head, move, hit }
  const fresh = after.pos.fx.filter(f => f.kind !== 'mine' && !S.pos.fx.some(o => o.eid === f.eid))
  const squares = !own && fresh.some(f => f.concealed) ? CENTER : [...new Set([
    ...k.filter(Number.isInteger),
    ...fresh.flatMap(f => f.cells ?? (f.pid ? [pos.at.indexOf(f.pid)] : [])),
    ...delta.moved.map(m => m.to), ...delta.back.map(m => m.sq), ...delta.gone.map(m => m.sq)
  ])].filter(s => s >= 0 && s < 64)
  // Снятые умением с доски (укрытые не в счёт): по ним идёт град ударов.
  const kill = delta.gone.filter(m => ['captured', 'erased'].includes(after.pos.pc[m.id].fate)).map(m => m.id)
  return { scene: { ...head, squares, ...(kill.length && { kill }) }, move, hit }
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

  let move = null, hit = null
  if (act.c !== undefined) list.push({ id: 'forkPick', c, pick: act.c, moves: S.fork.moves.map(m => new Sim(S.pos).move(m)) })
  else if (act.t !== undefined) {
    // Перенос с доски B: до двух фигур встают на свои клетки, затем обычный ход на A.
    const board = S.gift?.pos, ids = [].concat(act.t), at = [...S.pos.at], pc = { ...S.pos.pc }
    const men = board ? ids.flatMap(id => { const s = board.at.indexOf(id); return s < 0 ? [] : [{ id, ch: make(c, board.pc[id].t), sq: s }] }) : []
    for (const m of men) { at[m.sq] = m.id; pc[m.id] = board.pc[m.id] }
    list.push({ id: 'gift', c, men })
    if (typeof act.m === 'string') move = new Sim({ ...S.pos, at, pc }).move(act.m)
  } else if (act.p !== undefined) {
    const id = set + act.p
    if (id === 'charge2') {
      const i = after.line.length - 1, stops = [S.pos, ...S.line.slice(i).map(x => x.pos).reverse()]
      list.push({ id, c, undo: stops.slice(1).map((pos, j) => diff(stops[j], pos)) })
      move = new Sim(S.line[i].pos).move(act.k[0])
    } else if (id === 'parallel2') {
      const old = S.line.findLast(x => x.c === c), B = new Sim(old.pos)
      const men = B.at.flatMap((x, s) => (x ? [B.man(x, s)] : []))
      const mv = old.mv && { from: parseSq(old.mv.slice(0, 2)), to: parseSq(old.mv.slice(2, 4)) }
      list.push({ id, c, men, old: mv, moveB: B.move(act.k[0]) })
    } else {
      const out = power(S, after, act, c, viewer)
      list.push(out.scene)
      move = out.move
      hit = out.hit
    }
  } else move = new Sim(S.pos).move(act.m)
  hit = move?.cap ? move : hit

  // Ход показывает та сцена, которой он принадлежит; ворота делят его на вход и выход.
  if (move) {
    if (act.x === 1 && move.cap) move.hold = true
    if (move.exit !== undefined) list.push({ id: 'gatePass', c, move })
    else if (list.length) list[0].move = move
  }
  if (act.x === 1 && hit) {
    const boom = after.pos.pc[hit.id]?.fate !== null, to = hit.exit ?? hit.to
    hit.hold = boom
    // Взрыв снимает обе фигуры сам: граду умения они не достаются.
    const kill = list[0]?.kill
    if (boom && kill) { list[0].kill = kill.filter(id => id !== hit.id && id !== hit.cap.id); if (!list[0].kill.length) delete list[0].kill }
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
      if (f.kind === 'gates') { if (move?.exit === undefined || f.owner !== c) ends.push({ ...end, why: 'time', squares: [f.a, f.b] }); continue }
      if (f.cells) { ends.push({ ...end, why: 'time', squares: f.concealed && !own ? CENTER : f.cells }); continue }
      const from = S.pos.at.indexOf(f.pid), to = after.pos.at.indexOf(f.pid)
      if (from < 0) continue
      ends.push({ ...end, why: to < 0 ? 'taken' : 'time', sq: to < 0 ? from : to })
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

  // Метки могут вернуть укрытую фигуру или снять чужую и после обычного хода.
  if (!list.some(p => p.delta || p.undo || p.id === 'gift') && S.pos.fx.length && !S.fork && !after.fork) {
    const delta = diff(S.pos, after.pos)
    const back = delta.back.filter(m => S.pos.pc[m.id]?.fate === 'hidden')
    const gone = delta.gone.filter(m => {
      const p = after.pos.pc[m.id]
      return p.fate && p.fate !== 'hidden' && p.lost?.cause !== 'capture' && !(act.x === 1 && hit && m.id === hit.id)
    })
    if (back.length || gone.length) list.push({ id: 'aftermath', c, back, gone })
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
  if (p.kill?.length) return [p.kill]
  if (p.id === 'boom') return [[p.victim.id, p.by.id]]
  if (p.id === 'gatePass') return one(p.move)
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
// Сцена умения любого из наборов: ключ набора и номер умения.
export const isPower = p => /^[a-z]+[012]$/.test(p.id) && Object.hasOwn(SETS, p.id.slice(0, -1))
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

// Общий слой режима «С умениями»: позиция, обычные ходы, хуки эффектов и помощники для наборов.
// Чистые функции. Позиция pos — обычный JSON; функции с именем на «q» правят только что созданную копию.
import { sq, fileOf, rankOf, name, other, isAttacked, PIECES, PROMOTIONS } from './chess.js'

export { sq, fileOf, rankOf, name, other, PIECES, PROMOTIONS }
export const PRICE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
export const LETTER = { p: '', n: 'К', b: 'С', r: 'Л', q: 'Ф', k: 'Кр' }
export const ROOKS = { K: 7, Q: 0, k: 63, q: 56 }
export const OPEN = 'Выберите обычный ход'
export const DONE = 'Проверьте и подтвердите'
export const CELLS = Array.from({ length: 64 }, (_, i) => i)
export const FOREVER = 1e9

export const make = (c, t) => (c === 'w' ? t.toUpperCase() : t)
export const inside = (f, r) => f >= 0 && f < 8 && r >= 0 && r < 8
export const edge = s => s < 8 || s > 55
export const shade = s => (fileOf(s) + rankOf(s)) & 1
export const gap = (a, b) => Math.max(Math.abs(fileOf(a) - fileOf(b)), Math.abs(rankOf(a) - rankOf(b)))
export const dest = m => m.exit ?? m.to
export const uniq = list => [...new Set(list)]
export const offset = (s, x, y) => (inside(fileOf(s) + x, rankOf(s) + y) ? s + x + 8 * y : -1)
export const adjacent = s => CELLS.filter(t => gap(t, s) === 1)
export const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
// Клетки между a и b по прямой или диагонали, без концов; null, если не на одном луче.
export const ray = (a, b) => {
  const x = fileOf(b) - fileOf(a), y = rankOf(b) - rankOf(a)
  if (a === b || (x && y && Math.abs(x) !== Math.abs(y))) return null
  const d = Math.sign(x) + 8 * Math.sign(y)
  return Array.from({ length: gap(a, b) - 1 }, (_, i) => a + (i + 1) * d)
}
// Все клетки луча от s в направлении [x, y], до края доски, s не входит.
export const line = (s, x, y) => {
  const out = []
  for (let t = offset(s, x, y); t >= 0; t = offset(t, x, y)) out.push(t)
  return out
}
export const box = (s, n) => CELLS.filter(t => fileOf(t) >= fileOf(s) && rankOf(t) >= rankOf(s) && fileOf(t) < fileOf(s) + n && rankOf(t) < rankOf(s) + n)
// Своя половина доски: горизонтали 1–4 у белых, 5–8 у чёрных.
export const half = (c, s) => (c === 'w' ? rankOf(s) < 4 : rankOf(s) > 3)

// ---------- реестр эффектов ----------
// EFFECTS[kind] — хуки эффекта. Регистрирует набор через register(); ядро вызывает их само.
//   still: true                 — фигура f.pid обездвижена: не ходит, не берёт, своими умениями не перемещается (поля контролирует).
//   mute: true                  — фигура f.pid не может быть источником умения (см. source()).
//   geo(f, id, pos) → {as?, add?:[типы]} | null — геометрия обычных ходов фигуры id: замена или добавка.
//   blocks(pos, f, step) → bool — запрет шага step = { c, id, from, to, cap }; проверяется для обычных ходов и в allowed().
//   wall: true                  — клетки f.cells закрыты для прохода, приземления и линий атаки обеих сторон.
//   reserve: true               — клетки f.cells заняты для приземления, лучи проходят насквозь.
//   ghost: true                 — сквозь фигуру f.pid проходят обычные ходы фигур стороны f.owner (до конца эффекта).
//   end(ctx, f)                 — в конце каждой очереди, пока эффект жив в её начале; ctx описан в endTurn ядра.
//   sticky: true                — эффект не снимается при гибели фигуры f.pid (скрытая мина не выдаёт себя).
//   zone: true                  — открытая зона/ловушка/портал: снимается «Сбросом» (вместе с f.cells-эффектами).
//   penalty: true               — ограничение или вражеская метка на фигуре: снимается «Очисткой».
export const EFFECTS = {}
export function register(effects = {}) {
  for (const [kind, hooks] of Object.entries(effects)) {
    if (EFFECTS[kind]) throw new Error(`Эффект ${kind} зарегистрирован дважды`)
    EFFECTS[kind] = hooks
  }
}
const hook = kind => EFFECTS[kind] ?? {}
// Встроенные эффекты ядра.
register({
  freeze: { still: true, penalty: true },
  wall: { wall: true, zone: true },
  gates: { zone: true },
  mine: { sticky: true }
})

// ---------- позиция ----------
// pos = { at: Array(64) id|0, pc: {id: piece}, turn, rights, rook, ep: {sq,id}|null, half, fx: [effect], ply, hits: [] }
// piece = { c, t (текущий тип), o (исходный тип), home, moved, prev: клетка, с которой фигура в последний раз ушла | null,
//           fate: null | 'captured' (в потерях, можно вернуть) | 'erased' (вернуть нельзя) | 'hidden' (укрыта),
//           lost?: { sq, cause: 'capture'|'power'|'sacrifice', by: id|null, ply, t } — последняя гибель, created?: true }
// effect = { eid, kind, owner, of: чей счётчик очередей, until, pid?, cells?, … } — жив, пока led.played[of] < until.
const LOOK = new WeakMap()
export function look(pos) {
  let v = LOOK.get(pos)
  if (v) return v
  const as = new Map(), add = new Map(), still = new Set(), mute = new Set(), walls = new Set(), reserved = new Set(), ghosts = []
  for (const f of pos.fx) {
    const h = hook(f.kind)
    if (h.still && f.pid) still.add(f.pid)
    if (h.mute && f.pid) mute.add(f.pid)
    if (h.wall) for (const s of f.cells) walls.add(s)
    if (h.reserve) for (const s of f.cells) reserved.add(s)
    if (h.ghost && f.pid) ghosts.push(f)
  }
  for (const f of pos.fx) {
    const g = hook(f.kind).geo
    if (!g) continue
    for (let s = 0; s < 64; s++) {
      const id = pos.at[s]
      if (!id) continue
      const r = g(f, id, pos)
      if (r?.as) as.set(id, r.as)
      if (r?.add?.length) add.set(id, uniq([...(add.get(id) ?? []), ...r.add]))
    }
  }
  const raw = pos.at.map(id => (id ? make(pos.pc[id].c, pos.pc[id].t) : null))
  const eff = as.size ? pos.at.map((id, s) => (as.has(id) ? make(pos.pc[id].c, as.get(id)) : raw[s])) : raw
  LOOK.set(pos, v = { raw, eff, as, add, still, mute, walls, reserved, ghosts, legal: {} })
  return v
}

export const chars = (pos, { effective = false } = {}) => look(pos)[effective ? 'eff' : 'raw'].slice()
export const kingSq = (pos, c) => look(pos).raw.indexOf(make(c, 'k'))
// Атаки только по обычной геометрии; стены закрывают линии.
function threatened(board, c, pos) {
  const k = board.indexOf(make(c, 'k'))
  if (k < 0) return false
  const { walls } = look(pos)
  if (walls.size) { board = board.slice(); for (const s of walls) if (!board[s]) board[s] = '#' }
  return isAttacked(board, k, other(c))
}
export const inCheck = (pos, c) => threatened(look(pos).raw, c, pos)
// Свой король под ударом сейчас или после истечения эффектов, которые гаснут в конце этой очереди (pos.gone — их eid,
// ядро заполняет в начале очереди). Каталог: сроки истекают раньше проверки безопасности королей.
// Отметить в позиции эффекты, гаснущие в конце очереди стороны pos.turn (played — журнал сыгранных ходов).
export function markGone(pos, played) {
  const c = pos.turn, gone = pos.fx.filter(f => f.of === c && f.until <= played[c] + 1 && f.until < FOREVER).map(f => f.eid)
  const q = { ...pos }
  if (gone.length) q.gone = gone; else delete q.gone
  return q
}
export const exposed = (pos, c) => inCheck(pos, c) ||
  (!!pos.gone?.length && pos.turn === c && inCheck({ ...pos, fx: pos.fx.filter(f => !pos.gone.includes(f.eid)) }, c))
// Атакует ли фигура на s клетку target по обычной геометрии.
export function attacks(pos, s, target) {
  const ch = look(pos).raw[s]
  if (!ch || s === target) return false
  const dx = fileOf(target) - fileOf(s), dy = rankOf(target) - rankOf(s), t = ch.toLowerCase(), def = PIECES[t]
  if (t === 'p') return Math.abs(dx) === 1 && dy === (ch === 'P' ? 1 : -1)
  if (def.leaps?.some(([x, y]) => x === dx && y === dy)) return true
  return !!def.slides?.some(([x, y]) => x === Math.sign(dx) && y === Math.sign(dy)) &&
    !!ray(s, target)?.every(t => !pos.at[t] && !look(pos).walls.has(t))
}
// Что будет с королями, если переставить буквы на доске: [[клетка, буква|null], …].
export function probe(pos, c, edits) {
  const b = look(pos).raw.slice()
  for (const [s, ch] of edits) b[s] = ch
  return { safe: !threatened(b, c, pos), check: threatened(b, other(c), pos) }
}

// ---------- правки копии ----------
export const edit = pos => ({ ...pos, at: pos.at.slice(), pc: { ...pos.pc }, hits: [...(pos.hits ?? [])] })
// Гибель фигуры: в потери (или навсегда), метки снимаются, кроме липких.
export function qKill(q, id, cause = 'power', by = null, fate = 'captured') {
  const s = q.at.indexOf(id)
  if (s >= 0) q.at[s] = 0
  const p = q.pc[id]
  q.pc[id] = { ...p, fate, lost: { sq: s >= 0 ? s : p.lost?.sq ?? p.home, cause, by, ply: q.ply ?? 0, t: p.t } }
  q.fx = q.fx.filter(f => f.pid !== id || hook(f.kind).sticky)
  q.half = -1
  if (q.ep?.id === id) q.ep = null
}
// Взятие: исполнитель by забирает фигуру id. Взятие запоминается для ловушек (мина, предупреждение, страховка).
export function qCapture(q, by, id) {
  qKill(q, id, 'capture', by)
  q.hits = [...(q.hits ?? []), { by, id }]
}
// Перемещение живой фигуры на to; prev — откуда ушла.
export function qMove(q, id, to) {
  if (q.fx.some(f => f.kind === 'mine')) q.visits = [...(q.visits ?? []),to]
  q.travel = [...(q.travel ?? []), id]
  const from = q.at.indexOf(id)
  if (from >= 0) q.at[from] = 0
  q.at[to] = id
  q.pc[id] = { ...q.pc[id], fate: null, moved: true, prev: from >= 0 ? from : q.pc[id].prev }
  if (q.pc[id].t === 'p') q.half = -1
}
// Возврат фигуры из потерь (или из укрытия) на to: без меток, без рокировки и двойного шага.
export function qRevive(q, id, to) {
  q.at[to] = id
  q.pc[id] = { ...q.pc[id], fate: null, moved: true }
  q.fx = q.fx.filter(f => f.pid !== id || f.kind === 'mine' || f.kind === 'foresight.mark')
  q.half = -1
}
// Новая пешка (или фигура типа t) с новым ID; стартовое поле — место создания.
export function qCreate(q, c, s, t = 'p') {
  const id = Math.max(0, ...Object.keys(q.pc).map(Number)) + 1
  q.at[s] = id
  q.pc[id] = { c, t, o: t, home: s, moved: true, prev: null, fate: null, created: true }
  q.half = -1
  return id
}
export function fixRights(q) {
  q.rights = [...q.rights].filter(x => {
    const king = q.at[x < 'a' ? 4 : 60]
    return q.at[ROOKS[x]] === q.rook[x] && q.rook[x] && !q.pc[q.rook[x]].moved && king && q.pc[king].t === 'k' && q.pc[king].c === (x < 'a' ? 'w' : 'b')
  }).join('')
  return q
}
// Одновременная перестановка живых фигур: [[id, to], …].
export const relocate = (pos, ...pairs) => {
  const q = edit(pos)
  for (const [id] of pairs) { const s = q.at.indexOf(id); if (s >= 0) q.at[s] = 0 }
  for (const [id, to] of pairs) {
    const from = pos.at.indexOf(id)
    q.at[to] = id
    q.pc[id] = { ...q.pc[id], fate: null, moved: true, prev: from >= 0 ? from : q.pc[id].prev }
    if (q.pc[id].t === 'p') q.half = -1
  }
  return fixRights(q)
}

// ---------- обычные ходы ----------
// move = { str, id, from, to, exit?, cap: id|0, t, promo?, ep?, castle?, dbl?, geo? }
export const geometry = PIECES
function* pseudo(pos, c, from, info) {
  const { at, pc } = pos, id = at[from], p = pc[id], base = info.as.get(id) ?? p.t
  const types = uniq([base, ...(info.add.get(id) ?? [])])
  const seen = new Set()
  for (const t of types) for (const m of pseudoAs(pos, c, from, info, id, p, t, t !== base)) {
    if (seen.has(m.str)) continue
    seen.add(m.str)
    yield m
  }
}
const free4 = (pos, info, s) => !pos.at[s] && !info.walls.has(s) && !info.reserved.has(s)
function* pseudoAs(pos, c, from, info, id, p, t, extra) {
  const { at, pc } = pos, def = geometry[t]
  const f0 = fileOf(from), r0 = rankOf(from), dir = c === 'w' ? 1 : -1
  const ghost = s => info.ghosts.some(f => f.owner === c && at[s] === f.pid)
  // Пешка, которая ходит чужой геометрией, на крайние горизонтали не попадает.
  const fits = to => !info.walls.has(to) && !info.reserved.has(to) && (!at[to] || (pc[at[to]].c !== c && pc[at[to]].t !== 'k')) && !(p.t === 'p' && t !== 'p' && edge(to))
  const move = (to, more) => ({ str: name(from) + name(to) + (more?.promo ?? ''), id, from, to, cap: at[to], t: p.t, ...(extra && { geo: t }), ...more })

  if (def.pawn) {
    if (!inside(f0, r0 + dir)) return
    const step = function* (to) {
      if (edge(to) && p.t === 'p') for (const promo of PROMOTIONS) yield move(to, { promo })
      else if (!edge(to) || p.t !== 'p') yield move(to)
    }
    const one = from + 8 * dir
    if (free4(pos, info, one)) {
      yield* step(one)
      // Тихий пешечный шаг на вход ворот; на крайнюю горизонталь пешка через ворота не выходит.
      for (const g of pos.fx) {
        if (g.kind !== 'gates' || g.owner !== c || g.a !== one || info.walls.has(g.b) || info.reserved.has(g.b) || (p.t === 'p' && edge(g.b))) continue
        const hit = at[g.b]
        if (!hit || (pc[hit].c !== c && pc[hit].t !== 'k')) yield { ...move(one), str: name(from) + name(one) + '@', exit: g.b, cap: hit }
      }
      const two = one + 8 * dir
      if (!extra && !p.moved && r0 === (c === 'w' ? 1 : 6) && free4(pos, info, two)) yield move(two, { dbl: true })
    }
    for (const df of [-1, 1]) {
      if (!inside(f0 + df, r0 + dir)) continue
      const to = one + df
      if (at[to]) { if (fits(to) && pc[at[to]].c !== c) yield* step(to) }
      else if (!extra && pos.ep?.sq === to && at[to - 8 * dir] === pos.ep.id && pc[pos.ep.id].c !== c) yield move(to, { ep: true, cap: pos.ep.id })
    }
    return
  }
  const gates = pos.fx.filter(f => f.kind === 'gates' && f.owner === c && t !== 'k')
  const out = function* (to) {
    yield move(to)
    if (at[to]) return
    for (const g of gates) {
      if (to !== g.a) continue
      const hit = at[g.b]
      if (info.walls.has(g.b) || info.reserved.has(g.b)) continue
      if (!hit || (pc[hit].c !== c && pc[hit].t !== 'k')) yield { ...move(to), str: name(from) + name(to) + '@', exit: g.b, cap: hit }
    }
  }
  for (const [df, dr] of def.leaps ?? []) if (inside(f0 + df, r0 + dr)) { const to = sq(f0 + df, r0 + dr); if (fits(to)) yield* out(to) }
  for (const [df, dr] of def.slides ?? []) {
    for (let f = f0 + df, r = r0 + dr; inside(f, r); f += df, r += dr) {
      const to = sq(f, r)
      if (info.walls.has(to)) break
      if (fits(to) && !ghost(to)) yield* out(to)
      if (at[to] && !ghost(to)) break
    }
  }
  const row = c === 'w' ? 0 : 56
  if (t !== 'k' || extra || from !== row + 4) return
  const board = info.raw.slice()
  for (const s of info.walls) if (!board[s]) board[s] = '#'
  const calm = list => list.every(f => !isAttacked(board, row + f, other(c)))
  for (const [side, empty, safe, to] of [['k', [5, 6], [4, 5, 6], 6], ['q', [1, 2, 3], [4, 3, 2], 2]]) {
    const right = make(c, side), rook = pos.rook[right]
    if (!pos.rights.includes(right) || info.still.has(rook)) continue
    if (empty.every(f => free4(pos, info, row + f)) && calm(safe)) yield move(row + to, { castle: side })
  }
}

// Запрет шага по эффектам (обычный ход или спецперемещение своей фигуры id из from в to).
export function allowedStep(pos, c, id, from, to, cap = 0) {
  if (!pos.fx.length) return true
  for (const f of pos.fx) {
    const b = hook(f.kind).blocks
    if (b && b(pos, f, { c, id, from, to, cap })) return false
  }
  return true
}

// Ходы по одному: проверкам «есть ли хоть один» полный список не нужен.
function* moves(pos, c) {
  const info = look(pos)
  if (info.legal[c]) { yield* info.legal[c]; return }
  for (let from = 0; from < 64; from++) {
    const id = pos.at[from]
    if (!id || pos.pc[id].c !== c || info.still.has(id)) continue
    for (const m of pseudo(pos, c, from, info)) {
      if (pos.ban === m.str || !allowedStep(pos, c, id, from, m.to, m.exit === undefined ? m.cap : 0) ||
        (m.exit !== undefined && !allowedStep(pos, c, id, m.to, m.exit, m.cap))) continue
      if (!exposed(doMove(pos, m), c)) yield m
    }
  }
}
export function legal(pos, c) {
  const { legal } = look(pos)
  return legal[c] ??= [...moves(pos, c)]
}
export const some = (pos, c, fits = () => true) => { for (const m of moves(pos, c)) if (fits(m)) return true; return false }
export const find = (pos, c, str) => legal(pos, c).find(m => m.str === str) ?? null

export function doMove(pos, m) {
  const q = edit(pos), p = q.pc[m.id], to = dest(m)
  if (pos.fx.some(f => f.kind === 'mine')) q.visits = [...(pos.visits ?? []),m.to,to]
  q.travel = [...(pos.travel ?? []), m.id]
  if (m.cap) qCapture(q, m.id, m.cap)
  q.at[m.from] = 0
  q.at[to] = m.id
  q.pc[m.id] = { ...p, t: m.promo ?? p.t, moved: true, prev: m.from }
  if (m.castle) {
    const row = m.from - 4, [a, b] = m.castle === 'k' ? [7, 5] : [0, 3], rook = q.at[row + a]
    q.travel.push(rook)
    q.at[row + a] = 0
    q.at[row + b] = rook
    q.pc[rook] = { ...q.pc[rook], moved: true, prev: row + a }
  }
  if (p.t === 'p') q.half = -1
  q.ep = m.dbl ? { sq: (m.from + m.to) / 2, id: m.id } : null
  return fixRights(q)
}

// ---------- запись ----------
export function san(pos, m) {
  if (m.castle) return m.castle === 'k' ? '0–0' : '0–0–0'
  const goal = name(m.to) + (m.exit === undefined ? '' : '→' + name(m.exit))
  if (m.t === 'p' && !m.geo && !look(pos).as.has(m.id)) return (m.cap ? name(m.from)[0] + '×' : '') + goal + (m.promo ? '=' + LETTER[m.promo] : '')
  const rivals = legal(pos, pos.pc[m.id].c).filter(o => o.to === m.to && o.t === m.t && o.id !== m.id && o.exit === m.exit)
  const n = name(m.from)
  const hint = m.t === 'p' ? n : !rivals.length ? '' : rivals.every(o => fileOf(o.from) !== fileOf(m.from)) ? n[0]
    : rivals.every(o => rankOf(o.from) !== rankOf(m.from)) ? n[1] : n
  return LETTER[m.t] + hint + (m.cap ? '×' : '') + goal
}
export const spot = (pos, s) => LETTER[pos.pc[pos.at[s]].t] + name(s)

// ---------- выборки для умений ----------
// Фигуры стороны c (типы строкой, по умолчанию все, кроме короля): [{ s, id }].
export const own = (pos, c, types = 'pnbrq') => pos.at.flatMap((id, s) => (id && pos.pc[id].c === c && types.includes(pos.pc[id].t) ? [{ s, id }] : []))
export const foes = (pos, c, types = 'pnbrq') => own(pos, other(c), types)
// Свободна ли клетка для приземления: пусто, не стена, не зарезервирована.
export const free = (pos, s) => s >= 0 && s < 64 && !pos.at[s] && !look(pos).walls.has(s) && !look(pos).reserved.has(s)
export const stuck = (pos, id) => look(pos).still.has(id)
// Может ли фигура быть источником умения: не обездвижена и не лишена способностей.
export const source = (pos, id) => !look(pos).still.has(id) && !look(pos).mute.has(id)
export const wall = (pos, s) => look(pos).walls.has(s)
export const pieceAt = (pos, s) => (pos.at[s] ? pos.pc[pos.at[s]] : null)
export const isFoe = (pos, c, s) => { const p = pieceAt(pos, s); return !!p && p.c !== c && p.t !== 'k' }
export const isOwn = (pos, c, s) => { const p = pieceAt(pos, s); return !!p && p.c === c && p.t !== 'k' }
export const isKing = (pos, s) => pieceAt(pos, s)?.t === 'k'
// Потери стороны c, которые можно вернуть: [{ id, …piece }].
export const lost = (pos, c) => Object.entries(pos.pc).filter(([, p]) => p.c === c && p.fate === 'captured').map(([id, p]) => ({ ...p, id: +id }))
// Фигуры стороны c, погибшие в прошлую очередь соперника (сейчас очередь c).
export const diedLastTurn = (pos, c) => lost(pos, c).filter(p => p.lost?.ply === (pos.ply ?? 0) - 1)
// Ставит фигуру на пустую клетку: пешке нельзя на крайние горизонтали.
export const canStand = (pos, id, s) => free(pos, s) && !(pos.pc[id].t === 'p' && edge(s))
export const canStandType = (pos, t, s) => free(pos, s) && !(t === 'p' && edge(s))

// Метка с номером очереди. len — сколько очередей стороны of она живёт (считая с текущей, если of — сам игрок, то
// until = номер текущего хода + len - 1 … см. ниже). led — журнал S.led, c — кто ставит.
//   Для меток на соперника: живёт len его следующих очередей: until = played[of] + len.
//   Для своих меток: len = 0 — до конца этой очереди, len = 1 — до конца следующей своей очереди и т.д.: until = played[c] + 1 + len.
export function addFx(S, pos, kind, of, len, extra = {}) {
  const c = S.pos.turn, n = S.led.played[c] + 1
  const until = len >= FOREVER ? FOREVER : of === c ? n + len : S.led.played[of] + len
  return { ...pos, fx: [...pos.fx, { eid: `${c}${n}${kind}.${pos.fx.length}`, kind, owner: c, of, until, ...extra }] }
}
// Эффекты, у которых срок вышел.
export const alive = (fx, led) => fx.filter(f => led.played[f.of] < f.until && !led.burned.includes(f.eid))

// ---------- варианты для списков умений ----------
// Вариант list(S) из позиции q после выборов k. then — фильтр обычного хода, который идёт после выборов
// (умения «до» и «ответ»; true — любой ход). Тогда подготовка не может дать шах, а обычный ход обязан существовать.
// Без then очередь заканчивается сразу. Свой король в любом случае не остаётся под шахом.
export function entry(S, k, q, { then = null, note, span, ...more } = {}) {
  if (!q) return null
  const c = S.pos.turn
  if (exposed(q, c)) return null
  const fits = then === true ? () => true : then
  if (fits && (inCheck(q, other(c)) || !some(q, c, fits))) return null
  const cells = k.filter(Number.isInteger)
  return { k, pos: q, span: span ?? [cells[0] ?? null, cells.at(-1) ?? null], note: note ?? cells.map(name).join(' · '), ...(fits && { then: fits }), ...more }
}

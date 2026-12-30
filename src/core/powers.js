// Движок режима «С наборами». Чистые функции: состояние S — обычный JSON и после создания не меняется.
// Каждое умение — список допустимых выборов: по нему работают и подсказки, и проверка действия, и поиск мата.
import { sq, fileOf, rankOf, name, parseSq, other, isAttacked, PIECES, PROMOTIONS, START_FEN, fromFen, insufficientMaterial } from './chess.js'
import { EXTRA } from './extra.js'
import { SETS } from './sets.js'
import { sha256 } from './sha256.js'

export const STAR_LOSS = 13
const FIRST = 4 // первые три своих хода без умений
const PRICE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
const LETTER = { p: '', n: 'К', b: 'С', r: 'Л', q: 'Ф', k: 'Кр' }
const ROOKS = { K: 7, Q: 0, k: 63, q: 56 }
const OPEN = { say: 'Выберите обычный ход' }

const make = (c, t) => (c === 'w' ? t.toUpperCase() : t)
const inside = (f, r) => f >= 0 && f < 8 && r >= 0 && r < 8
const edge = s => s < 8 || s > 55
const shade = s => (fileOf(s) + rankOf(s)) & 1
const gap = (a, b) => Math.max(Math.abs(fileOf(a) - fileOf(b)), Math.abs(rankOf(a) - rankOf(b)))
const dest = m => m.exit ?? m.to
const uniq = list => [...new Set(list)]
const isSet = x => typeof x === 'string' && Object.hasOwn(SETS, x)
// Набор стороны ещё не раскрыт сопернику. Обе программы судят об этом одинаково, даже если одна из них набор знает.
const secret = (S, c) => !S.shown[c] && (!!S.hash[c] || !S.sets[c])
const inField = (f, s) => [f.sq, f.sq + 1, f.sq + 8, f.sq + 9].includes(s)

// ---------- позиция ----------
// Производные данные считаем один раз на позицию.
const LOOK = new WeakMap()
function look(pos) {
  let v = LOOK.get(pos)
  if (v) return v
  const as = new Map(), still = new Set(), heavy = new Set(), fields = []
  for (const f of pos.fx) {
    if (f.kind === 'double' || f.kind==='mimic') as.set(f.pid, f.as)
    else if (f.kind==='beast') as.set(f.pid,'u')
    else if (f.kind==='armor') as.set(f.pid,'v')
    else if (f.kind === 'freeze' || f.kind === 'anchor') still.add(f.pid)
    else if (f.kind === 'weight') heavy.add(f.pid)
    else if (f.kind === 'field') fields.push(f)
  }
  const raw = pos.at.map(id => (id ? make(pos.pc[id].c, pos.pc[id].t) : null))
  const eff = as.size ? pos.at.map((id, s) => (as.has(id) ? make(pos.pc[id].c, as.get(id)) : raw[s])) : raw
  LOOK.set(pos, v = { raw, eff, as, still, heavy, fields, legal: {} })
  return v
}

export const chars = (pos, { effective = false } = {}) => look(pos)[effective ? 'eff' : 'raw'].slice()
export const kingSq = (pos, c) => look(pos).raw.indexOf(make(c, 'k'))
const geometry = { ...PIECES, u:PIECES.k, v:{...PIECES.r,leaps:PIECES.n.leaps} }
function attacked(pos,board,s,c) {
  if (pos.fx.some(f=>f.kind==='wall')) {
    board=board.slice()
    for (const f of pos.fx) if (f.kind==='wall') for(const t of f.cells) board[t]='#'
  }
  if (isAttacked(board,s,c)) return true
  for (const f of pos.fx) if (f.kind==='armor'||f.kind==='beast') {
    const type=f.kind==='armor'?'v':'u'
    for (const [x,y] of geometry[type].leaps) if (board[offset(s,x,y)]===make(c,type)) return true
    if (type==='v') for (const [x,y] of PIECES.r.slides) {
      for (let t=offset(s,x,y);t>=0;t=offset(t,x,y)) if (board[t]) {
        if (board[t]===make(c,type)) return true
        break
      }
    }
  }
  return false
}
const threatened = (board, c, pos) => {
  const k = board.indexOf(make(c, 'k'))
  return k >= 0 && attacked(pos,board,k,other(c))
}
export const inCheck = (pos, c) => threatened(look(pos).eff, c, pos)
export const lossOf = (pos, c) =>
  Object.values(pos.pc).reduce((n, p) => n + (p.c === c && p.fate === 'captured' ? PRICE[p.o] : 0), 0)

// Что будет с королями, если переставить буквы на доске: [[клетка, буква|null], …].
function probe(pos, c, edits) {
  const b = look(pos).eff.slice()
  for (const [s, ch] of edits) b[s] = ch
  return { safe: !threatened(b, c, pos), check: threatened(b, other(c), pos) }
}

const edit = pos => ({ ...pos, at: pos.at.slice(), pc: { ...pos.pc } })
// Дальше правки только что созданной копии.
function take(q, id, fate = 'captured') {
  q.at[q.at.indexOf(id)] = 0
  q.pc[id] = { ...q.pc[id], fate, last: null }
  // Мина остаётся до срока: её пропажа выдала бы, какая пешка была помечена.
  q.fx = q.fx.filter(f => f.pid !== id || f.kind === 'mine')
  q.half = -1
}
function shiftTo(q, id, to) {
  const from = q.at.indexOf(id)
  if (from >= 0 && q.at[from] === id) q.at[from] = 0
  q.at[to] = id
  q.pc[id] = { ...q.pc[id], fate: null, moved: true, last: null }
  if (q.pc[id].t === 'p') q.half = -1
}
function fixRights(q) {
  q.rights = [...q.rights].filter(x => {
    const king = q.at[x < 'a' ? 4 : 60]
    return q.at[ROOKS[x]] === q.rook[x] && king && q.pc[king].t === 'k' && q.pc[king].c === (x < 'a' ? 'w' : 'b')
  }).join('')
  return q
}
const relocate = (pos, ...pairs) => {
  const q = edit(pos)
  for (const [id] of pairs) if (!q.pc[id].fate) q.at[q.at.indexOf(id)] = 0
  for (const [id, to] of pairs) shiftTo(q, id, to)
  return fixRights(q)
}

// ---------- обычные ходы ----------
function* pseudo(pos, c, from, info) {
  const { at, pc } = pos, id = at[from], p = pc[id], t = info.as.get(id) ?? p.t, def = geometry[t]
  const f0 = fileOf(from), r0 = rankOf(from), dir = c === 'w' ? 1 : -1
  const bound = t !== 'k' && info.fields.some(f => f.of === c && inField(f, from))
  const reach = info.heavy.has(id) ? 2 : 8
  const fits = to => (!at[to] || (!bound && pc[at[to]].c !== c && pc[at[to]].t !== 'k')) && !(p.t === 'p' && t !== 'p' && edge(to))
  const move = (to, extra) => ({ str: name(from) + name(to) + (extra?.promo ?? ''), id, from, to, cap: at[to], t: p.t, ...extra })

  if (def.pawn) {
    const step = function* (to) {
      if (edge(to)) for (const promo of PROMOTIONS) yield move(to, { promo })
      else yield move(to)
    }
    if (pos.fx.some(f=>f.pid===id && f.kind==='glide')) for (const d of [-1,1]) {
      for (let j=1;j<=2;j++) {
        const s=offset(from,d*j,0)
        if (s<0||at[s]) break
        yield move(s)
      }
    }
    if (!bound && pos.fx.some(f=>f.pid===id && f.kind==='reverse')) for (const x of [-1,1]) {
      const s=offset(from,x,-dir)
      if (s>=0 && !edge(s) && at[s] && fits(s)) yield move(s)
    }
    if (!inside(f0, r0 + dir)) return
    const one = from + 8 * dir
    if (!at[one]) {
      yield* step(one)
      const two = one + 8 * dir
      if (!p.moved && r0 === (c === 'w' ? 1 : 6) && !at[two]) yield move(two, { dbl: true })
    }
    if (bound) return
    for (const df of [-1, 1]) {
      if (!inside(f0 + df, r0 + dir)) continue
      const to = one + df
      if (at[to]) { if (fits(to)) yield* step(to) }
      else if (pos.ep?.sq === to && at[to - 8 * dir] === pos.ep.id && pc[pos.ep.id].c !== c) yield move(to, { ep: true, cap: pos.ep.id })
    }
    return
  }
  const gates = 'nbr'.includes(p.t) ? pos.fx.filter(f => f.kind === 'gates' && f.owner === c) : []
  const out = function* (to) {
    yield move(to)
    if (at[to]) return
    for (const g of gates) {
      const exit = to === g.a ? g.b : to === g.b ? g.a : null
      if (exit !== null && !at[exit]) yield { ...move(to), str: name(from) + name(to) + '@', exit }
    }
  }
  for (const [df, dr] of def.leaps ?? []) if (inside(f0 + df, r0 + dr)) { const to = sq(f0 + df, r0 + dr); if (fits(to)) yield* out(to) }
  for (const [df, dr] of def.slides ?? []) {
    for (let i = 1, f = f0 + df, r = r0 + dr; i <= reach && inside(f, r); i++, f += df, r += dr) {
      const to = sq(f, r)
      if (fits(to)) yield* out(to)
      if (at[to]) break
    }
  }
  const row = c === 'w' ? 0 : 56
  if (t !== 'k' || from !== row + 4) return
  const calm = list => list.every(f => !attacked(pos,info.eff, row + f, other(c)))
  for (const [side, empty, safe, to] of [['k', [5, 6], [4, 5, 6], 6], ['q', [1, 2, 3], [4, 3, 2], 2]]) {
    const right = make(c, side), rook = pos.rook[right]
    if (!pos.rights.includes(right) || info.still.has(rook) || (side === 'q' && info.heavy.has(rook))) continue
    if (empty.every(f => !at[row + f]) && calm(safe)) yield move(row + to, { castle: side })
  }
}

// Ходы по одному: проверкам «есть ли хоть один» полный список не нужен.
function* moves(pos, c) {
  const info = look(pos)
  if (info.legal[c]) { yield* info.legal[c]; return }
  const b = info.eff.slice()
  for (let from = 0; from < 64; from++) {
    const id = pos.at[from]
    if (!id || pos.pc[id].c !== c || info.still.has(id)) continue
    for (const m of pseudo(pos, c, from, info)) {
      if (pos.ban===m.str || !allowedStep(pos,c,id,from,m.to,m.cap) ||
        (m.exit!==undefined && !allowedStep(pos,c,id,m.to,m.exit,false))) continue
      if (m.castle) {
        const d=m.castle==='k'?1:-1, rook=from+(d===1?3:-4)
        if (!allowedStep(pos,c,id,from,from+d,false) || !allowedStep(pos,c,pos.at[rook],rook,from+d,false)) continue
      }
      const to = dest(m), me = b[from], hit = b[to], gone = m.ep ? pos.at.indexOf(m.cap) : -1, pawn = b[gone]
      b[from] = null
      if (gone >= 0) b[gone] = null
      b[to] = me
      const bad = threatened(b, c, pos) || (pos.fx.some(f=>f.release===c) &&
        inCheck(released(doMove(pos,m),c),c))
      b[to] = hit
      if (gone >= 0) b[gone] = pawn
      b[from] = me
      if (!bad) yield m
    }
  }
}
export function legal(pos, c) {
  const { legal } = look(pos)
  return legal[c] ??= [...moves(pos, c)]
}
const some = (pos, c, fits = () => true) => { for (const m of moves(pos, c)) if (fits(m)) return true; return false }
const find = (pos, c, str) => legal(pos, c).find(m => m.str === str) ?? null

function doMove(pos, m) {
  const q = edit(pos), p = q.pc[m.id], to = dest(m)
  if (m.cap) take(q, m.cap)
  q.at[m.from] = 0
  q.at[to] = m.id
  const single = p.t === 'p' && !m.cap && !m.promo && Math.abs(to - m.from) === 8
  q.pc[m.id] = { ...p, t: m.promo ?? p.t, moved: true, last: single ? m.from : null }
  if (m.castle) {
    const row = m.from - 4, [a, b] = m.castle === 'k' ? [7, 5] : [0, 3], rook = q.at[row + a]
    q.at[row + a] = 0
    q.at[row + b] = rook
    q.pc[rook] = { ...q.pc[rook], moved: true }
  }
  if (p.t === 'p') q.half = -1
  return fixRights(q)
}

const alive = (fx, led) => fx.filter(f => led.played[f.of] < f.until && !led.burned.includes(f.eid))

// Конец очереди c: сроки, сработавший прогноз, взятие на проходе от последнего шага, смена очереди.
function endTurn(base, pos, c, led, { m = null, cap = null, mid = base } = {}) {
  const fx = alive(pos.fx, led), where = id => [base, mid, pos].map(x => x.at.indexOf(id))
  for (const f of pos.fx) {
    // Ушла и вернулась за одну очередь — тоже сходила.
    if (f.kind !== 'forecast' || f.of !== c || pos.pc[f.pid].fate || uniq(where(f.pid)).length === 1) continue
    fx.push({ eid: `${f.owner}${led.played[f.owner]}freeze`, kind: 'freeze', owner: f.owner, of: c, until: led.played[c] + 1, pid: f.pid })
  }
  const q = {
    ...pos, turn: other(c), fx, cap, half: pos.half + 1,
    ep: m?.dbl ? { sq: (m.from + m.to) / 2, id: m.id } : null
  }
  delete q.ban
  return resolveRules(base,q,c,led,m)
}
const passed = (led, c) => ({ ...led, played: { ...led.played, [c]: led.played[c] + 1 } })
const closed = (S, base, pos, m, mid) => endTurn(base, pos, base.turn, passed(S.led, base.turn), { m, mid })

// ---------- запись ----------
function san(pos, m) {
  if (m.castle) return m.castle === 'k' ? '0–0' : '0–0–0'
  const goal = name(m.to) + (m.exit === undefined ? '' : '→' + name(m.exit))
  if (m.t === 'p' && !look(pos).as.has(m.id)) return (m.cap ? name(m.from)[0] + '×' : '') + goal + (m.promo ? '=' + LETTER[m.promo] : '')
  const rivals = legal(pos, pos.pc[m.id].c).filter(o => o.to === m.to && o.t === m.t && o.id !== m.id && o.exit === m.exit)
  const n = name(m.from)
  const hint = m.t === 'p' ? n : !rivals.length ? '' : rivals.every(o => fileOf(o.from) !== fileOf(m.from)) ? n[0]
    : rivals.every(o => rankOf(o.from) !== rankOf(m.from)) ? n[1] : n
  return LETTER[m.t] + hint + (m.cap ? '×' : '') + goal
}
const spot = (pos, s) => LETTER[pos.pc[pos.at[s]].t] + name(s)

// ---------- умения ----------
// list(S) → варианты { k: выборы до обычного хода, pos: позиция после них, then: кто может ходить | null, … }.
const foesOf = (pos, c, types) => own(pos, other(c), types)
const own = (pos, c, types) => pos.at.flatMap((id, s) => (id && pos.pc[id].c === c && types.includes(pos.pc[id].t) ? [{ s, id }] : []))
const free = (pos, s) => !pos.at[s] && !zoneAt(pos,s,'shelter') && !zoneAt(pos,s,'wall')
const stuck = (pos, id) => look(pos).still.has(id)
const letter = (pos, s) => look(pos).eff[s]
const CELLS = Array.from({ length: 64 }, (_, i) => i)

function mark(S, pos, kind, of, len, extra) {
  const c = S.pos.turn, n = S.led.played[c] + 1
  return { ...pos, fx: [...pos.fx, { eid: `${c}${n}${kind}`, kind, owner: c, of, until: (of === c ? n : S.led.played[of]) + len, ...extra }] }
}
// Метки не меняют доску, поэтому обычный ход после них есть ровно тогда, когда он есть сейчас.
const marks = (S, targets, kind, len, extra) =>
  (some(S.pos, S.pos.turn) ? targets.map(({ s, id }) => ({ k: [s], pos: mark(S, S.pos, kind, other(S.pos.turn), len, extra(s, id)), then: () => true, note: name(s) })) : [])

// Спецперемещение своей фигуры; must — что ещё требуется от получившейся позиции.
function slide(S, id, from, to, must = () => true) {
  const { pos } = S, r = probe(pos, pos.turn, [[from, null], [to, letter(pos, from)]])
  return r.safe && must(r) ? { k: [from, to], pos: relocate(pos, [id, to]), span: [from, to], note: `${spot(pos, from)}–${name(to)}` } : null
}
// «До»: сдвиг без шаха, затем обычный ход.
function before(S, id, from, to, fits = () => true) {
  const e = slide(S, id, from, to, r => !r.check)
  return e && some(e.pos, S.pos.turn, fits) ? { ...e, then: fits } : null
}
// Прыжок через одну фигуру: сразу за ней пусто или, при grab, стоит чужая фигура.
function jumps(S, grab) {
  const { pos } = S, c = pos.turn, { fields } = look(pos), out = []
  for (const { s, id } of own(pos, c, 'rbq')) {
    if (stuck(pos, id) || (grab && fields.some(f => f.of === c && inField(f, s)))) continue
    for (const [df, dr] of PIECES[pos.pc[id].t].slides) {
      let f = fileOf(s) + df, r = rankOf(s) + dr
      while (inside(f, r) && free(pos, sq(f, r))) { f += df; r += dr }
      if (!inside(f, r) || !inside(f + df, r + dr) || !pos.at[sq(f, r)] || pos.pc[pos.at[sq(f, r)]].t === 'k') continue
      const to = sq(f + df, r + dr), hit = pos.at[to]
      if (grab ? !hit || pos.pc[hit].c === c || pos.pc[hit].t === 'k' : hit) continue
      if (!probe(pos, c, [[s, null], [to, letter(pos, s)]]).safe) continue
      const q = edit(pos)
      if (hit) take(q, hit)
      shiftTo(q, id, to)
      out.push({ k: [s, to], pos: fixRights(q), cap: hit ? { id, from: s, to, cap: hit } : null, span: [s, to], note: `${spot(pos, s)}${hit ? '×' : '–'}${name(to)}` })
    }
  }
  return out
}

const lost = (pos, c) => Object.entries(pos.pc).filter(([, p]) => p.c === c && p.fate === 'captured').map(([id, p]) => ({ ...p, id: +id }))
const revive = (pos, id, to) => {
  const q = edit(pos)
  q.at[to] = id
  q.pc[id] = { ...q.pc[id], fate: null, last: null }
  q.half = -1
  return q
}
const lastOwn = (S, c) => S.line.findLastIndex(x => x.c === c)
// Прошлая своя запись, к которой ещё можно откатиться.
const rewind = (S, c) => {
  const i = lastOwn(S, c)
  return i >= 0 && !S.line.slice(i).some(x => x.star) ? i : -1
}
// Вторая доска: только расстановка, права и очередь.
const branch = pos => ({ ...pos, fx: [], cap: null, ban:null, tempo:{} })
const mined = pos => pos.fx.some(f => f.kind === 'mine')
// Во время развилки умения отключены, поэтому и проход через ворота не годится.
const forkable = (pos, m) => m.exit === undefined && !m.castle && !m.ep && !m.promo && !(m.cap && pos.pc[m.cap].o === 'p' && mined(pos))

const KINDS = { n: 'Конь', b: 'Слон' }
const POWERS = {
  pause: [
    { say: ['Выберите коня или слона', 'Выберите соседнее поле', 'Сходите другой фигурой'],
      list: S => own(S.pos, S.pos.turn, 'nb').filter(x => !stuck(S.pos, x.id)).flatMap(({ s, id }) =>
        CELLS.filter(to => gap(s, to) === 1 && free(S.pos, to)).flatMap(to => before(S, id, s, to, m => m.id !== id) ?? [])) },
    { say: ['Первый ход: без взятия и шаха', 'Второй ход другой фигурой'], mv: true,
      list: S => legal(S.pos, S.pos.turn).flatMap(m => {
        if (m.t === 'k' || m.cap || m.castle || m.promo) return []
        const pos = doMove(S.pos, m), fits = x => x.id !== m.id && x.t !== 'k' && !x.castle
        return inCheck(pos, other(S.pos.turn)) || !some(pos, S.pos.turn, fits) ? [] : [{ k: [m.str], pos, then: fits, m, note: san(S.pos, m), quiet: true }]
      }) },
    { node: longPause }
  ],
  repair: [
    { say: ['Выберите свою пешку', 'Сходите другой фигурой'],
      list: S => own(S.pos, S.pos.turn, 'p').flatMap(({ s, id }) => {
        const to = S.pos.pc[id].last
        if (to === null || !free(S.pos, to) || stuck(S.pos, id)) return []
        const e = before(S, id, s, to, m => m.id !== id)
        return e ? [{ ...e, k: [s] }] : []
      }) },
    { say: ['Выберите исходную клетку взятой пешки'],
      list: S => lost(S.pos, S.pos.turn).flatMap(p =>
        (p.o === 'p' && p.t === 'p' && free(S.pos, p.home) && probe(S.pos, p.c, [[p.home, make(p.c, 'p')]]).safe
          ? [{ k: [p.home], pos: revive(S.pos, p.id, p.home), span: [p.home, p.home], note: name(p.home) }] : [])) },
    { say: ['Выберите пешку, которую снимете', 'Выберите стартовое поле взятой фигуры'],
      list: S => own(S.pos, S.pos.turn, 'p').flatMap(({ s, id }) => lost(S.pos, S.pos.turn).flatMap(p => {
        if (!'nbr'.includes(p.o) || !free(S.pos, p.home) || !probe(S.pos, p.c, [[s, null], [p.home, make(p.c, p.t)]]).safe) return []
        const q = edit(S.pos)
        take(q, id, 'sacrificed')
        return [{ k: [s, p.home], pos: revive(q, p.id, p.home), span: [s, p.home], note: `${name(s)}, ${LETTER[p.t]}${name(p.home)}` }]
      })) }
  ],
  charge: [
    { say: ['Выберите свою пешку', OPEN.say], calm: true,
      why: S => S.pos.fx.some(f => f.kind === 'mine' && f.owner === S.pos.turn) && 'Мина уже стоит',
      list: S => marks(S, own(S.pos, S.pos.turn, 'p'), 'mine', 3, (s, pid) => ({ pid })).map(e => ({ ...e, note: '' })) },
    { say: ['Выберите свою пешку', 'Выберите соседнюю пешку соперника'],
      list: S => own(S.pos, S.pos.turn, 'p').flatMap(a => foesOf(S.pos, S.pos.turn, 'p').flatMap(b => {
        if (gap(a.s, b.s) !== 1 || !probe(S.pos, S.pos.turn, [[a.s, null], [b.s, null]]).safe) return []
        const q = edit(S.pos)
        take(q, a.id)
        take(q, b.id)
        return [{ k: [a.s, b.s], pos: q, span: [a.s, b.s], note: `${name(a.s)}, ${name(b.s)}` }]
      })) },
    { say: ['Сделайте другой ход из прошлой позиции'], past: true,
      list: S => {
        const c = S.pos.turn, i = rewind(S, c)
        if (i < 0) return []
        // Расходы и погасшие метки не возвращаются, сроки идут по часам настоящего.
        const old = S.line[i], base = { ...old.pos, fx: alive(old.pos.fx, S.led) }, fits = m => m.str !== old.mv
        return !inCheck(base, other(c)) && some(base, c, fits) ? [{ k: [], pos: base, base, line: S.line.slice(0, i), key: old.key, then: fits, note: '' }] : []
      } }
  ],
  shift: [
    { say: ['Выберите ладью, слона или ферзя', 'Выберите поле за препятствием'], list: S => jumps(S, false) },
    { say: ['Выберите свою фигуру', 'Подтяните её на поле', OPEN.say],
      list: S => own(S.pos, S.pos.turn, 'pnbrq').filter(x => !stuck(S.pos, x.id)).flatMap(({ s, id }) =>
        PIECES.r.slides.flatMap(([df, dr]) => {
          const f = fileOf(s), r = rankOf(s)
          if (!inside(f + 2 * df, r + 2 * dr)) return []
          const to = sq(f + df, r + dr), mate = S.pos.pc[S.pos.at[sq(f + 2 * df, r + 2 * dr)]]
          if (!free(S.pos, to) || mate?.c !== S.pos.turn || mate.t === 'k' || (S.pos.pc[id].t === 'p' && edge(to))) return []
          return before(S, id, s, to) ?? []
        })) },
    { say: ['Выберите ладью, слона или ферзя', 'Выберите фигуру за препятствием'], list: S => jumps(S, true) }
  ],
  foresight: [
    { say: ['Отметьте чужую фигуру', OPEN.say], calm: true, list: S => marks(S, foesOf(S.pos, S.pos.turn, 'pnbrq'), 'forecast', 1, (s, pid) => ({ pid })) },
    { say: ['Выберите поле для спасённой фигуры', 'Сходите другой фигурой'], calm: true,
      list: S => {
        const { pos } = S, { cap, turn: c } = pos, p = cap && pos.pc[cap.id]
        if (!p || p.c !== c || !p.fate || !'pnb'.includes(p.t)) return []
        return CELLS.flatMap(to => {
          if (gap(to, cap.sq) !== 1 || !free(pos, to) || (p.t === 'p' && edge(to))) return []
          const q = edit(pos)
          shiftTo(q, cap.id, to)
          q.half = -1
          const e = { k: [to], pos: q, span: [cap.sq, to], note: `${LETTER[p.t]}${name(to)}` }, fits = m => m.id !== cap.id
          if (inCheck(q, other(c))) return [e]
          return some(q, c, fits) ? [{ ...e, then: fits }] : []
        })
      } },
    { node: fork, past: true }
  ],
  gates: [
    { say: ['Выберите коня или слона', 'Выберите поле того же цвета'],
      list: S => own(S.pos, S.pos.turn, 'nb').filter(x => !stuck(S.pos, x.id)).flatMap(({ s, id }) =>
        CELLS.filter(to => gap(s, to) <= 3 && free(S.pos, to) && shade(to) === shade(s)).flatMap(to => slide(S, id, s, to) ?? [])) },
    { say: ['Выберите первую клетку', 'Выберите вторую клетку', OPEN.say], calm: true,
      why: S => S.pos.fx.some(f => f.kind === 'gates' && f.owner === S.pos.turn) && 'Ворота уже открыты',
      list: S => {
        const cells = CELLS.filter(s => !edge(s) && free(S.pos, s)), c = S.pos.turn, easy = some(S.pos, c)
        // Без обычных ходов пара годится, только если сам проход через неё даёт ход.
        return cells.flatMap(a => cells.flatMap(b => {
          if (a === b) return []
          const open = () => mark(S, S.pos, 'gates', c, 1, { a, b })
          return easy || some(open(), c) ? [{ k: [a, b], get pos() { return open() }, then: () => true, note: `${name(a)}, ${name(b)}` }] : []
        }))
      } },
    { say: ['Выберите свою фигуру', 'Выберите вторую фигуру'],
      list: S => {
        const { pos } = S, mine = own(pos, pos.turn, 'nbrq').filter(x => !stuck(pos, x.id))
        return mine.flatMap(a => mine.flatMap(b =>
          // Обмен одинаковых фигур ничего не меняет и был бы пропуском хода.
          (pos.pc[a.id].t === pos.pc[b.id].t || !probe(pos, pos.turn, [[a.s, letter(pos, b.s)], [b.s, letter(pos, a.s)]]).safe ? []
            : [{ k: [a.s, b.s], pos: relocate(pos, [a.id, b.s], [b.id, a.s]), span: [a.s, b.s], note: `${spot(pos, a.s)}, ${spot(pos, b.s)}` }])))
      } }
  ],
  gravity: [
    { say: ['Выберите чужого слона, ладью или ферзя', OPEN.say], calm: true, list: S => marks(S, foesOf(S.pos, S.pos.turn, 'brq'), 'weight', 1, (s, pid) => ({ pid })) },
    { say: ['Выберите чужую пешку, коня или слона', OPEN.say], calm: true, list: S => marks(S, foesOf(S.pos, S.pos.turn, 'pnb'), 'anchor', 1, (s, pid) => ({ pid })) },
    { say: ['Выберите нижний левый угол квадрата', OPEN.say], calm: true,
      list: S => marks(S, CELLS.filter(s => fileOf(s) < 7 && rankOf(s) < 7).map(s => ({ s })), 'field', 2, s => ({ sq: s })) }
  ],
  parallel: [
    { say: ['Выберите коня или слона', 'Выберите прежнее поле'],
      list: S => {
        const { pos } = S, past = S.line.filter(x => x.c === pos.turn).slice(-2)
        return own(pos, pos.turn, 'nb').filter(x => !stuck(pos, x.id)).flatMap(({ s, id }) =>
          uniq(past.map(x => x.pos.at.indexOf(id))).flatMap(to => (to >= 0 && free(pos, to) && slide(S, id, s, to)) || []))
      } },
    { say: ['Выберите свою пешку', 'Как она будет ходить?'],
      list: S => {
        const { pos } = S, c = pos.turn, types = uniq(lost(pos, c).map(p => p.t)).filter(t => 'nb'.includes(t)).sort().reverse()
        return own(pos, c, 'p').filter(x => !look(pos).as.has(x.id)).flatMap(({ s, id }) => types.flatMap(as =>
          (probe(pos, c, [[s, make(c, as)]]).safe ? [{ k: [s, as], pos: mark(S, pos, 'double', c, 2, { pid: id, as }), span: [s, s], note: `${name(s)} как ${as === 'n' ? 'конь' : 'слон'}` }] : [])))
      } },
    { say: ['Сделайте другой ход на доске B'], mv: true, past: true, calm: true, board: 'B',
      list: S => {
        const c = S.pos.turn, old = S.line[lastOwn(S, c)]
        if (!old) return []
        const B = branch(old.pos)
        if (inCheck(B, other(c))) return []
        return legal(B, c).filter(m => m.str !== old.mv).map(m => ({ k: [m.str], pos: S.pos, m, board: B, note: san(B, m), quiet: true }))
      } }
  ]
}

// Дополнительные правила. Сначала получаем все цели из одного снимка, затем
// перемещаем их одновременно. У занятого назначения нет приоритета по ID.
function batch(pos, pairs) {
  const valid = pairs.filter(([id,to]) => id && !stuck(pos,id) && pos.pc[id].t !== 'k' &&
    to >= 0 && to < 64 && free(pos,to) && !(pos.pc[id].t === 'p' && edge(to)))
  const distinct = valid.filter(([,to]) => valid.filter(x => x[1] === to).length === 1)
  return distinct.length ? relocate(pos,...distinct) : null
}
function createPawns(pos,c,cells) {
  if (!cells.length) return null
  const q = edit(pos)
  let id = Math.max(...Object.keys(q.pc).map(Number))
  for (const s of cells) {
    q.at[s] = ++id
    q.pc[id] = { c,t:'p',o:'p',home:s,last:null,moved:true,fate:null,created:true }
  }
  q.half = -1
  return q
}
const boxCells = (s,n) => CELLS.filter(t => fileOf(t)>=fileOf(s) && rankOf(t)>=rankOf(s) &&
  fileOf(t)<fileOf(s)+n && rankOf(t)<rankOf(s)+n)
const offset = (s,x,y) => inside(fileOf(s)+x,rankOf(s)+y) ? s+x+8*y : -1
const ray = (a,b) => {
  const x=fileOf(b)-fileOf(a), y=rankOf(b)-rankOf(a)
  if (a===b || (x && y && Math.abs(x)!==Math.abs(y))) return null
  const d=Math.sign(x)+8*Math.sign(y)
  return Array.from({length:gap(a,b)-1},(_,i)=>a+(i+1)*d)
}
const penalty = new Set(['weight','freeze','anchor','silence','border','order','vertical','straight','forecast'])
const openZone = f => f.cells && !f.concealed && f.kind!=='shelter' || ['gates','field'].includes(f.kind)
const zoneAt = (pos,s,kind) => pos.fx.some(f=>f.kind===kind && f.cells.includes(s))
// Позиция после снятия краткосрочной геометрии и возврата укрытых фигур.
function released(pos,c) {
  let q={...pos,fx:pos.fx.filter(f=>f.release!==c)}
  for (const f of pos.fx) if (f.kind==='shelter' && f.release===c && !q.at[f.cells[0]])
    q=revive(q,f.pid,f.cells[0])
  return q
}
function addRule(S,q,kind,of,len,data) {
  const r=mark(S,q,kind,of,len,data)
  const f=r.fx.at(-1)
  f.eid+='.'+q.fx.length
  if (['mimic','shelter','wall'].includes(kind) && len<=(of===S.pos.turn?0:1)) f.release=of
  return r
}
function extraList(S,key,i) {
  const {pos,led}=S, c=pos.turn, enemy=other(c), dir=c==='w'?8:-8
  const id=key+i, out=[], us=types=>own(pos,c,types), them=types=>own(pos,enemy,types)
  const mobile=types=>us(types).filter(a=>!stuck(pos,a.id))
  const vacant=CELLS.filter(s=>free(pos,s))
  const empty=s=>s>=0 && s<64 && free(pos,s)
  const tag=(q,kind,pid,of,len,data={})=>addRule(S,q,kind,of,len,{pid,...data})
  const zone=(s,cells,kind,len,then=false)=>{
    if (cells.length) offer([s],addRule(S,pos,kind,enemy,len,{cells,concealed:id==='web1'}),then,id==='web1'?{note:'Нить поставлена'}:{})
  }
  function offer(k,q,then=false,more={}) {
    if (!q || inCheck(q,c) || (!then && q.fx.some(f=>f.release===c) && inCheck(released(q,c),c))) return
    if (!more.undo && !allowedTransition(pos,q,c,id==='bubble2'||id==='spin2')) return
    const fits=typeof then==='function'?then:()=>true
    if (then && (inCheck(q,enemy) || !some(q,c,fits))) return
    out.push({k,pos:q,span:[k[0],k.at(-1)],note:k.map(name).join(' · '),...(then && {then:fits}),...more})
  }
  function strike(a,b,to=b.s,clean=false) {
    if (!clean && look(pos).fields.some(f=>f.of===c && inField(f,a.s))) return
    const q=edit(pos)
    if (clean) q.fx=q.fx.filter(f=>f.pid!==a.id || !penalty.has(f.kind))
    take(q,b.id)
    shiftTo(q,a.id,to)
    if (q.pc[a.id].t==='p' && edge(to)) q.pc[a.id].t='q'
    offer(to===b.s?[a.s,to]:[a.s,b.s,to],fixRights(q),false,{cap:{id:a.id,from:a.s,to,cap:b.id}})
  }
  const adjacent=s=>CELLS.filter(t=>gap(t,s)===1)
  const home=s=>c==='w'?rankOf(s)<4:rankOf(s)>3
  switch(id) {
    case 'precision0': case 'speed0': case 'spin0': case 'bubble0': case 'void1': {
      for (const a of mobile(id==='precision0'?'n':id==='void1'?'b':'p')) for (const to of vacant) {
        const d=to-a.s
        const ok=id==='void1'?Math.abs(fileOf(to)-fileOf(a.s))===Math.abs(rankOf(to)-rankOf(a.s)):
          id==='speed0'?d===dir:id==='bubble0'?d/dir>0 && d/dir<=3 && Number.isInteger(d/dir) && ray(a.s,to).every(empty):
          Math.abs(d)===1 && rankOf(to)===rankOf(a.s)
        if (ok && (pos.pc[a.id].t!=='p'||!edge(to))) offer([a.s,to],relocate(pos,[a.id,to]),
          id==='precision0'||id==='speed0'?m=>m.id!==a.id:false)
      }
      break
    }
    case 'precision1': case 'blade0': case 'pack0': case 'spin1': case 'spin2': case 'bubble2': {
      if (id==='spin1') {
        const anchors=us('p').filter(a=>rankOf(a.s)===(c==='w'?6:1))
        for (const a of mobile('nbrq')) for (const to of vacant)
          if (anchors.some(b=>gap(to,b.s)===1)) offer([a.s,to],relocate(pos,[a.id,to]))
      }
      const types=id==='pack0'||id==='spin1'?'p':id==='spin2'?'r':'b'
      for (const a of (id==='bubble2'?us(types):mobile(types))) {
        if (id==='spin1' && home(a.s)) continue
        for (const b of them('pnbrq')) {
          const x=Math.abs(fileOf(b.s)-fileOf(a.s)), y=Math.abs(rankOf(b.s)-rankOf(a.s))
          const line=ray(a.s,b.s)
          if (id==='spin2'||id==='bubble2') {
            if (!line || (id==='spin2'?x*y!==0:x!==y)) continue
            const blockers=line.filter(s=>!empty(s))
            if (blockers.length!==1 || pos.pc[pos.at[blockers[0]]]?.t==='k' || zoneAt(pos,blockers[0],'shelter')) continue
          } else if (!(id==='precision1'?x+y===1:id==='pack0'?x===1&&!y:
            id==='spin1'?x===2 && rankOf(b.s)-rankOf(a.s)===2*Math.sign(dir):!x&&y===2&&empty((a.s+b.s)/2))) continue
          strike(a,b,b.s,id==='bubble2')
        }
        if (id==='blade0') for (const d of [-8,8]) if (empty(a.s+d)&&empty(a.s+2*d)) offer([a.s,a.s+2*d],relocate(pos,[a.id,a.s+2*d]))
      }
      break
    }
    case 'precision2':
      for (const m of legal(pos,c)) if (m.cap && 'nb'.includes(m.t)) {
        const mid=doMove(pos,m)
        if (inCheck(mid,enemy)) continue
        for (const t of adjacent(m.to)) if (free(mid,t)) strike({s:m.from,id:m.id},{s:m.to,id:m.cap},t)
      }
      break
    case 'shelter0': case 'blade1':
      for (const a of mobile(id==='shelter0'?'b':'n')) for (const b of mobile('p'))
        if (gap(a.s,b.s)===1 && !edge(a.s)) offer([a.s,b.s],relocate(pos,[a.id,b.s],[b.id,a.s]))
      break
    case 'blade2': case 'pack1': case 'bloom1':
      for (const a of mobile(id==='blade2'?'r':'p')) if (!look(pos).as.has(a.id))
        offer([a.s],tag(pos,id==='blade2'?'armor':id==='pack1'?'beast':'reverse',a.id,c,i===1&&key==='bloom'?0:1),true)
      break
    case 'flame0': case 'web0': case 'web1': case 'haze0':
      for (const s of vacant) zone(s,[s],key==='flame'?'fire':key==='haze'?'spore':'web',key==='flame'?1:i+2,true)
      break
    case 'flame1':
      for (const s of CELLS) zone(s,PIECES.r.slides.map(([x,y])=>offset(s,x,y)).filter(empty),'fire',2)
      break
    case 'flame2':
      for (const s of vacant) if (fileOf(s)<=5 && empty(s+1)&&empty(s+2)) zone(s,[s,s+1,s+2],'wall',2)
      break
    case 'haze1': case 'haze2':
      for (const s of CELLS) {
        const cells=boxCells(s,i+1)
        if (cells.length===(i+1)**2) zone(s,cells,i===1?'cloud':'quarantine',i===1?3:2,i===2)
      }
      break
    case 'void0':
      for (const a of mobile('n')) {
        const q=edit(pos)
        q.at[a.s]=0
        q.pc[a.id]={...q.pc[a.id],fate:'hidden'}
        offer([a.s],addRule(S,q,'shelter',enemy,1,{pid:a.id,cells:[a.s]}))
      }
      break
    case 'void2':
      for (const a of mobile('b')) for (const b of them('r')) if (Math.abs(fileOf(a.s)-fileOf(b.s))===Math.abs(rankOf(a.s)-rankOf(b.s))) {
        const q=edit(pos)
        take(q,a.id,'sacrificed'); take(q,b.id)
        offer([a.s,b.s],fixRights(q))
      }
      break
    case 'script0': case 'script1': case 'disc0':
      for (const a of them(key==='disc'?'q':i?'pnbrq':'nb'))
        offer([a.s],tag(pos,key==='disc'?'straight':i?'border':'silence',a.id,enemy,i+1),true)
      break
    case 'script2':
      for (const a of them('pnbrq')) for (const b of adjacent(a.s)) for (const d of adjacent(a.s))
        if (b!==d) offer([a.s,b,d],tag(pos,'order',a.id,enemy,2,{points:[b,d]}),true)
      break
    case 'bloom0':
      for (const s of vacant) if (rankOf(s)===(c==='w'?1:6)) offer([s],createPawns(pos,c,[s]))
      break
    case 'bloom2':
      for (const a of us('p')) if (home(a.s))
        offer([a.s],createPawns(pos,c,[-1,1].map(x=>offset(a.s,x,0)).filter(empty)))
      break
    case 'zero0':
      for (const a of us('pnbrq')) {
        const fx=pos.fx.filter(f=>f.pid!==a.id || !penalty.has(f.kind))
        if (fx.length!==pos.fx.length) offer([a.s],{...pos,fx},true)
      }
      break
    case 'zero1': {
      const fx=pos.fx.filter(f=>!openZone(f))
      if (fx.length!==pos.fx.length) offer([kingSq(pos,c)],{...pos,fx})
      break
    }
    case 'zero2': {
      const last=S.line.at(-1)
      if (!last?.ordinary || last.c!==enemy || last.star || S.side || S.gift || pos.ban || last.pos.ban) break
      const q={...last.pos,fx:alive(last.pos.fx,led),ban:last.mv}
      if (some(q,enemy) && !inCheck(q,c) && !last.pos.fx.some(f=>f.kind==='shelter' && !q.fx.some(g=>g.eid===f.eid))) offer([parseSq(last.mv.slice(2,4))],q,false,{undo:true})
      break
    }
    case 'thread0':
      for (const a of mobile('r')) for (const [x,y] of PIECES.r.slides) {
        const behind=offset(a.s,-x,-y), to=offset(a.s,x,y)
        const pawn=mobile('p').find(b=>b.s===behind)
        if (pawn && empty(to) && !edge(a.s)) offer([a.s,to],relocate(pos,[a.id,to],[pawn.id,a.s]))
      }
      break
    case 'thread1':
      for (const a of mobile('b')) for (const b of us('r')) {
        const line=ray(a.s,b.s)
        if (line?.length && line.every(empty)) offer([a.s,b.s],relocate(pos,[a.id,line.at(-1)]))
      }
      break
    case 'thread2': {
      const team=mobile('nbr')
      for (const a of team) for (const b of team) for (const d of team)
        if (new Set([a.id,b.id,d.id]).size===3 && new Set([a,b,d].map(x=>pos.pc[x.id].t)).size>1)
          offer([a.s,b.s,d.s],relocate(pos,[a.id,b.s],[b.id,d.s],[d.id,a.s]))
      break
    }
    case 'disc1':
      for (const b of them('nb')) for (const a of mobile('p')) if (!look(pos).as.has(a.id))
        offer([b.s,a.s],tag(pos,'mimic',a.id,c,0,{as:pos.pc[b.id].t}),m=>m.id===a.id)
      break
    case 'disc2':
      for (const a of mobile('r')) for (const b of them('n')) {
        const first=tag(pos,'mimic',a.id,enemy,1,{as:'n'})
        offer([a.s,b.s],tag(first,'mimic',b.id,enemy,1,{as:'r'}),true)
      }
      break
    case 'bubble1':
      for (const b of them('r')) for (const a of mobile('p'))
        offer([b.s,a.s],tag(tag(pos,'vertical',b.id,enemy,1),'glide',a.id,c,0),m=>m.id===a.id && rankOf(m.from)===rankOf(m.to))
      break
    case 'repel0': case 'magnet0':
      for (const a of them('p')) for (const b of us('r')) {
        const line=ray(a.s,b.s)
        if (!line || !line.every(empty)) continue
        const push=id==='repel0'
        if (push?gap(a.s,b.s)!==1:rankOf(a.s)!==rankOf(b.s)||!line.length) continue
        const to=push?offset(a.s,fileOf(a.s)-fileOf(b.s),rankOf(a.s)-rankOf(b.s)):line[0]
        if (empty(to)) offer([a.s,to],batch(pos,[[a.id,to]]))
      }
      break
    case 'repel1': case 'magnet1': case 'magnet2':
      for (const s of (i===2?them('pnbrqk').map(a=>a.s):vacant)) {
        const pairs=[]
        for (const [x,y] of PIECES.k.leaps) {
          const src=offset(s,x*i,y*i), pid=pos.at[src]
          if (!pid || (i===2 && pos.pc[pid].c!==enemy)) continue
          const to=i===2?offset(s,x,y):key==='repel'?offset(s,2*x,2*y):offset(s,y,-x)
          pairs.push([pid,to])
        }
        offer([s],batch(pos,pairs))
      }
      break
    case 'repel2':
      offer([kingSq(pos,c)],batch(pos,own(pos,'w','p').map(a=>[a.id,a.s-8]).concat(own(pos,'b','p').map(a=>[a.id,a.s+8]))))
      break
    case 'speed1':
      if (!inCheck(pos,c)) offer([kingSq(pos,c)],{...pos,tempo:{...pos.tempo,[c]:2}})
      break
    case 'shelter1': {
      const claim=pos.fx.find(f=>f.kind==='claim' && f.owner===c)
      if (claim) {
        const s=pos.at.indexOf(claim.pid)
        if (s>=0 && pos.pc[claim.pid].t==='p' && pos.pc[claim.saved].fate==='captured') {
          const q=edit(pos)
          take(q,claim.pid,'sacrificed')
          offer([s],revive(q,claim.saved,s))
        }
      } else for (const a of us('nb')) for (const b of us('p'))
        offer([a.s,b.s],tag(pos,'insurance',a.id,enemy,2,{donor:b.id}),true)
      break
    }
    case 'shelter2': {
      const team=mobile('pnbrq').filter(a=>{
        const p=pos.pc[a.id]
        return !p.created && p.o===p.t && empty(p.home)
      })
      for (const a of team) for (const b of team) if (a.id!==b.id)
        offer([a.s,b.s],batch(pos,[a,b].map(x=>[x.id,pos.pc[x.id].home])))
      break
    }
    case 'calamity0': case 'calamity1':
      for (const a of us(i?'r':'pnbrq')) offer([a.s],tag(pos,i?'pursuit':'warning',a.id,enemy,i+1),true)
      break
    case 'calamity2': {
      const cap=pos.cap, last=S.line.at(-1)
      if (!cap || !last?.ordinary || pos.pc[cap.id].t!=='q' || pos.pc[cap.by].t==='k') break
      const to=last.pos.at.indexOf(cap.by)
      if (empty(to)) offer([cap.sq],batch(pos,[[cap.by,to]]),true)
      break
    }
  }
  return out
}
// Проверки одни и те же для обычного хода, переноса и перестановки.
function allowedStep(pos,c,id,from,to,cap) {
  const piece=pos.pc[id]
  if (!pos.fx.length) return true
  for (const f of pos.fx) {
    if (f.cells) {
      if (f.kind==='wall' && (f.cells.includes(to) || ray(from,to)?.some(s=>f.cells.includes(s)))) return false
      if (f.kind==='shelter' && f.cells.includes(to)) return false
      if (f.kind==='fire' && f.of===piece.c && f.cells.includes(to)) return false
      if (f.kind==='quarantine' && piece.t!=='k' && f.cells.includes(to) && !f.cells.includes(from)) return false
    }
    if (f.pid!==id) continue
    if (f.kind==='silence' && cap) return false
    if (f.kind==='border' && (rankOf(from)<4)!==(rankOf(to)<4)) return false
    if (f.kind==='order' && !f.points.some(s=>gap(s,to)<=1)) return false
    if (f.kind==='vertical' && rankOf(from)===rankOf(to)) return false
    if (f.kind==='straight' && rankOf(from)!==rankOf(to) && fileOf(from)!==fileOf(to)) return false
  }
  return true
}
function allowedTransition(pos,q,c,ignoreWall=false) {
  if (!pos.fx.length) return true
  return q.at.every((id,to)=>{
    if (!id || id===pos.at[to]) return true
    const from=pos.at.indexOf(id)
    if (from<0) return !pos.fx.some(f=>f.cells?.includes(to) && (f.kind==="quarantine" || f.kind==="fire" && f.of===c))
    const rules=ignoreWall?{...pos,fx:pos.fx.filter(f=>f.kind!=='wall' && !(pos.pc[id].t==='b' && f.pid===id && penalty.has(f.kind)))}:pos
    return allowedStep(rules,c,id,from,to,pos.at[to] && q.pc[pos.at[to]].fate)
  })
}
function attacksFrom(pos,s,target) {
  const ch=letter(pos,s)
  if (!ch) return false
  const dx=fileOf(target)-fileOf(s), dy=rankOf(target)-rankOf(s)
  const type=ch.toLowerCase(), def=PIECES[type]
  if (type==='p') return Math.abs(dx)===1 && dy===(ch==='P'?1:-1)
  if (def?.leaps?.some(([x,y])=>x===dx&&y===dy)) return true
  return !!def?.slides?.some(([x,y])=>x===Math.sign(dx)&&y===Math.sign(dy)) &&
    !!ray(s,target)?.every(t=>!pos.at[t]&&!zoneAt(pos,t,'wall'))
}
// Эффекты читают исходный снимок и результат. В историю попадают только данные.
function resolveRules(base,q,c,led,m) {
  const foe=other(c), next=q.turn
  const pending=[], gone=new Set()
  const attach=(f,pid,kind,extra={})=>{
    if (!pid || q.pc[pid].t==='k' || q.pc[pid].fate) return
    const of=q.pc[pid].c
    pending.push({kind,pid,of,owner:f.owner,until:led.played[of]+1,eid:f.eid+'-'+kind+pid,...extra})
  }
  const active=new Map(q.fx.map(f=>[f.eid,
    ['mimic','wall','shelter'].includes(f.kind) && f.until===led.played[f.of]+1 ? {...f,release:f.of} : f]))
  const update=(f,patch)=>{ if(active.has(f.eid)) active.set(f.eid,{...f,...patch}) }
  for (const f of base.fx) {
    if (f.kind==='shelter' && f.of===c && !active.has(f.eid) && !q.at[f.cells[0]])
      q=revive(q,f.pid,f.cells[0])
    if (f.kind==='armor' && f.of===c && !active.has(f.eid)) attach(f,f.pid,'freeze')
    if (f.kind==='cloud') {
      const now=f.cells.map(s=>q.at[s]).filter(id=>id && q.pc[id].c===c && q.pc[id].t!=='k')
      for (const pid of now) if (f.exposed?.[c]?.includes(pid)) gone.add(pid)
      update(f,{exposed:{...f.exposed,[c]:now}})
    }
    if (f.of!==c) continue
    if (f.kind==='spore'||f.kind==='web') {
      const cells=[]
      for (const s of f.cells) {
        const pid=q.at[s]
        if (pid && (f.kind==='spore'||pid!==base.at[s]) && q.pc[pid].c===c && q.pc[pid].t!=='k') {
          attach(f,pid,f.kind==='web'?'freeze':'silence')
          if (f.kind==='web') continue
        }
        cells.push(s)
      }
      if (!cells.length) active.delete(f.eid)
      else update(f,{cells})
    }
    if (f.kind==='warning' && q.pc[f.pid]?.fate==='captured') {
      const by=m?.cap===f.pid?m.id:q.at[base.at.indexOf(f.pid)]
      if (q.pc[by]?.c===c) attach(f,by,'freeze')
    }
    if (f.kind==='insurance' && q.pc[f.pid]?.fate==='captured' && q.pc[f.donor]?.t==='p')
      attach(f,f.donor,'claim',{saved:f.pid})
    if (f.kind==='pursuit' && !q.pc[f.pid].fate) {
      const target=q.at.indexOf(f.pid)
      const now=own(q,c,'pnbrq').filter(a=>attacksFrom(q,a.s,target)).map(a=>a.id)
      for (const pid of now) if (f.attackers?.includes(pid)) attach(f,pid,'silence')
      update(f,{attackers:now})
    }
  }
  q={...q,fx:[...active.values(),...pending]}
  if (gone.size) {
    const dead=edit(q)
    for (const id of gone) take(dead,id)
    if (!inCheck(dead,c)) q=fixRights({...dead,half:0,ep:gone.has(dead.ep?.id)?null:dead.ep})
  }
  if (q.tempo?.[next] && !inCheck(q,next)) q.tempo={...q.tempo,[next]:Math.min(3,q.tempo[next]+1)}
  if (m?.promo || (!m && Object.values(q.pc).some(p=>p.c===c&&p.o==='p'&&p.t!=='p')))
    q.evolved={...q.evolved,[c]:true}
  return q
}
export function spinAct(pos,c) {
  if (pos.evolved?.[c]) return 4
  const ranks=own(pos,c,'p').map(a=>c==='w'?rankOf(a.s):7-rankOf(a.s))
  return ranks.includes(6)?3:ranks.some(r=>r>=4)?2:1
}
const prompts={
  zero2:['Выберите конечную клетку отменяемого хода'], speed1:['Выберите своего короля, чтобы накопить темп'],
  zero1:['Выберите короля для сброса зон'],repel2:['Выберите своего короля для инверсии'],
  shelter1:['Выберите лёгкую фигуру или пешку для выплаты','Выберите пешку для страховки',OPEN.say],
  disc1:['Выберите чужого коня или слона','Выберите пешку','Сходите этой пешкой'],
  bubble1:['Выберите чужую ладью','Выберите пешку','Сдвиньте пешку вбок'],
  speed2:['Выберите первую пешку ряда',OPEN.say],thread2:['Первая фигура','Вторая фигура','Третья фигура'],
  script2:['Выберите фигуру соперника','Первое поле','Второе поле',OPEN.say],
  precision2:['Выберите коня или слона','Выберите жертву','Поле отступления'],
  haze1:['Выберите нижний левый угол облака'],haze2:['Выберите нижний левый угол карантина',OPEN.say]
}
// Последовательность выбора не влияет на результат. При двух или трёх
// жетонах игрок сам решает, сколько пешек сдвинуть до обычного хода.
function teamNode(S,k,tempo) {
  const {pos}=S, c=pos.turn, dir=c==='w'?8:-8
  const limit=tempo?pos.tempo?.[c]??0:3
  const pawns=own(pos,c,'p').filter(({id,s})=>!stuck(pos,id) && !edge(s+dir) && free(pos,s+dir))
  const max=Math.min(limit,pawns.length)
  if (!max) return null
  const choices=memo(S,'march',()=>{
    const options=[]
    function collect(start,group) {
      if (group.length) {
        const q=batch(pos,group.map(a=>[a.id,a.s+dir]))
        if (q && allowedTransition(pos,q,c) && !inCheck(q,c) &&
            (tempo ? !inCheck(q,other(c)) && some(q,c) : !inCheck(released(q,c),c))) {
          if (tempo) q.tempo={...pos.tempo,[c]:limit-group.length}
          options.push({cells:group.map(a=>a.s),q})
        }
      }
      if (group.length<max) for (let j=start;j<pawns.length;j++) collect(j+1,[...group,pawns[j]])
    }
    collect(0,[])
    return options
  })
  const chosen=k.filter(Number.isInteger)
  const rest=choices.filter(x=>chosen.every(s=>x.cells.includes(s)))
  const now=rest.find(x=>x.cells.length===chosen.length)
  const more=uniq(rest.flatMap(x=>x.cells.filter(s=>!chosen.includes(s))))
  const text=chosen.map(s=>name(s)+'–'+name(s+dir)).join(', ')
  if (tempo && now && (k.includes('n') || !more.length)) {
    const m=typeof k.at(-1)==='string' && k.at(-1)!=='n' ? find(now.q,c,k.at(-1)) : null
    if (!m) return {view:{say:'Сделайте обычный ход',pos:now.q,mv:legal(now.q,c)}}
    return {view:{say:DONE,pos:now.q,done:true},raw:{pos:doMove(now.q,m),mid:now.q,m,note:text+', '+san(now.q,m)}}
  }
  if (!more.length && !now) return null
  const view={say:'Выберите пешки · '+chosen.length+' из '+max,pos:now?.q??pos}
  if (more.length) view.sq=more
  if (tempo && now) view.opt=[{v:'n',label:'Перейти к обычному ходу'}]
  if (!tempo && now) {
    if (more.length) view.end=true
    else Object.assign(view,{say:DONE,done:true})
    return {view,raw:{pos:now.q,note:text,span:[chosen[0],chosen.at(-1)+dir]}}
  }
  return {view}
}
function webNode(S,k) {
  const c=S.pos.turn
  const sqs=CELLS.filter(s=>free(S.pos,s) && (c==='w'?rankOf(s)<6:rankOf(s)>1) && !k.includes(s))
  if (k.length<3) return sqs.length+k.length>=3 ? {view:{say:'Выберите поле сети '+(k.length+1)+' из 3',pos:S.pos,sq:sqs}} : null
  const pos=addRule(S,S.pos,'web',other(c),4,{cells:k.slice(),concealed:true})
  return {view:{pos,done:true,say:DONE},raw:{pos,note:'Нити поставлены',span:[null,null]}}
}
for (const [key,set] of Object.entries(EXTRA)) POWERS[key]=set.powers.map((spec,i)=>{
  const id=key+i
  if (id==='speed2'||id==='pack2') return {node:(S,k)=>teamNode(S,k,key==='speed'),why:S=>id==='speed2'&&!S.pos.tempo?.[S.pos.turn]?'Сначала накопите темп':null}
  if (id==='web2') return {node:webNode,calm:true}
  return {
    say:prompts[id]??['Выберите цель',spec.kind==='before'&&id!=='disc2'?OPEN.say:'Выберите второе поле',OPEN.say],
    list:S=>extraList(S,key,i),
    why:S=>id==='spin1' && spinAct(S.pos,S.pos.turn)<2?'Сначала перейдите центр':
      id==='spin2' && !S.pos.evolved?.[S.pos.turn]?'Сначала превратите пешку':null
  }
})

// До трёх шагов одной фигурой: дерево неглубокое, поэтому идём по выбранному пути, а не по полному списку.
function longPause(S, k) {
  const c = S.pos.turn, fits = m => 'nbr'.includes(m.t)
  if (!k.length) {
    const sqs = uniq(legal(S.pos, c).filter(fits).map(m => m.from))
    return sqs.length ? { view: { say: 'Выберите ладью, слона или коня', pos: S.pos, sq: sqs } } : null
  }
  let pos = S.pos, m = null
  const id = pos.at[k[0]], text = []
  for (const to of k.slice(1)) {
    m = legal(pos, c).find(x => x.id === id && x.to === to)
    text.push(san(pos, m))
    pos = doMove(pos, m)
  }
  const steps = k.length - 1, stop = steps === 3 || (m && (m.cap || inCheck(pos, other(c))))
  const sqs = stop ? [] : legal(pos, c).filter(x => x.id === id && !k.includes(x.to)).map(x => x.to)
  const view = { say: steps ? 'Ещё шаг или завершите ход' : 'Выберите поле', pos }
  if (steps) Object.assign(view, sqs.length ? { end: true } : { say: 'Проверьте и подтвердите', done: true })
  if (sqs.length) view.sq = sqs
  return { view, raw: steps ? { pos, m, span: [k[0], k.at(-1)], note: text.join(', ') } : null }
}

// Пары ходов, на которые у соперника есть общий ответ.
function fork(S, k) {
  const c = S.pos.turn, foe = other(c)
  const ways = memo(S, 'fork', () => legal(S.pos, c).flatMap(m => {
    if (!forkable(S.pos, m)) return []
    const raw = doMove(S.pos, m)
    if (inCheck(raw, foe)) return []
    const pos = closed(S, S.pos, raw, m)
    return [{ m, pos, replies: new Map(legal(pos, foe).filter(x => forkable(pos, x)).map(x => [x.str, !!x.cap])) }]
  }))
  // Общий ответ — тот же ход того же вида: на обеих досках тихий или на обеих взятие.
  const shared = (a, b) => [...a.replies].filter(([x, cap]) => b.replies.get(x) === cap).map(([x]) => x)
  const common = (a, b) => a !== b && shared(a, b).length > 0
  const way = str => ways.find(w => w.m.str === str)
  if (!k.length) {
    const mv = ways.filter(a => ways.some(b => common(a, b))).map(w => w.m)
    return mv.length ? { view: { say: 'Выберите первый ход', pos: S.pos, mv } } : null
  }
  const a = way(k[0])
  if (k.length === 1) return { view: { say: 'Выберите второй ход', pos: a.pos, mv: ways.filter(b => common(a, b)).map(w => w.m) } }
  const b = way(k[1])
  return { view: { say: 'Проверьте общие ответы соперника', pos: b.pos, done: true, replies: shared(a, b) }, raw: { fork: true } }
}

// ---------- шаги выбора ----------
const MEMO = new WeakMap()
function memo(S, key, make) {
  let box = MEMO.get(S)
  if (!box) MEMO.set(S, box = new Map())
  if (!box.has(key)) box.set(key, make())
  return box.get(key)
}

// Почему умение закрыто, не глядя на цели.
function blocked(S, c, i) {
  const { led } = S, star = i === 2, n = led.played[c] + 1
  if (S.pos.ban) return {wait:0,why:'После вето нужен другой обычный ход'}
  if (i===1 && S.sets[c]==='shelter' && S.pos.fx.some(f=>f.owner===c && f.kind==='claim') && !S.result && !S.fork && !S.needReveal.length && c===S.pos.turn) return {wait:0,why:null}
  const wait = S.unlock ? 0 : Math.max(0, led.ready[c][i] - n, led.lock[c] + 1 - n)
  if (star && led.spent[c]) return { wait: 0, why: 'Уже использовано' }
  if (star && !S.unlock && !led.open[c] && S.sets[c]!=='spin') return { wait: 0, why: `Потери ${lossOf(S.pos, c)} из ${STAR_LOSS}` }
  if (S.result) return { wait, why: 'Партия завершена' }
  if (wait) return { wait, why: `Ждать ходов: ${wait}` }
  if (S.fork) return { wait, why: 'Сначала завершите развилку' }
  if (S.pos.turn !== c) return { wait, why: 'Сейчас ход соперника' }
  if (S.needReveal.length) return { wait, why: 'Сначала раскрываются наборы' }
  if (!S.sets[c]) return { wait, why: 'Набор ещё не раскрыт' }
  const P = POWERS[S.sets[c]][i]
  if (P.past && S.side) return { wait, why: 'Недоступно, пока открыта вторая доска' }
  if (P.calm && inCheck(S.pos, c)) return { wait, why: 'Под шахом недоступно' }
  return { wait, why: P.why?.(S) || null }
}

// Узел { view: для показа, raw: для применения }. Выбор верен, если его предлагал предыдущий узел.
function step(S, i, k) {
  return memo(S, i + JSON.stringify(k), () => {
    const c = S.pos.turn
    if (!k.length) { if (blocked(S, c, i).why) return null }
    else {
      const v = step(S, i, k.slice(0, -1))?.view, x = k.at(-1)
      const ok = v && (v.sq?.includes(x) || v.mv?.some(m => m.str === x) || v.opt?.some(o => o.v === x))
      // Скрытая мина соперника: клетку не знаем, но сам ход проверяем.
      const veiled = k.length === 1 && x === null && i === 0 && S.sets[c] === 'charge' && v
      if (!ok && !veiled) return null
    }
    const P = POWERS[S.sets[c]][i]
    const node = P.node ? P.node(S, k) : plain(S, P, i, k)
    if (node?.raw && !node.raw.fork && node.view.pos) {
      node.view.pos = node.raw.undo ? node.raw.pos : P.board ? node.view.pos : closed(S, node.raw.base ?? S.pos, node.raw.pos, node.raw.m, node.raw.mid)
      if (!P.board && inCheck(node.view.pos, other(c))) node.view.check = true
    }
    return node
  })
}

const DONE = 'Проверьте и подтвердите'
function plain(S, P, i, k) {
  const list = memo(S, 'list' + i, () => {
    const all=P.list(S)
    if (!S.pos.fx.length || EXTRA[S.sets[S.pos.turn]] || P.board || P.past) return all
    return all.filter(e=>allowedTransition(S.pos,e.pos,S.pos.turn) &&
      (e.then || !inCheck(released(e.pos,S.pos.turn),S.pos.turn)))
  })
  if (!list.length) return null
  const depth = list[0].k.length
  if (k.length < depth) {
    const rest = list.filter(e => k.every((x, j) => e.k[j] === x)), view = { say: P.say[k.length], pos: rest[0].board ?? S.pos }
    if (P.board) view.board = P.board
    const next = uniq(rest.map(e => e.k[k.length]))
    if (P.mv) view.mv = rest.map(e => e.m)
    else if (typeof next[0] === 'string') view.opt = next.map(v => ({ v, label: KINDS[v] }))
    else view.sq = next
    return { view }
  }
  let e = list.find(e => e.k.every((x, j) => x === k[j]))
  if (!e) e = { ...list[0], pos: { ...list[0].pos, fx: list[0].pos.fx.map((f, j, all) => (j === all.length - 1 ? { ...f, pid: null } : f)) } }
  if (!e.then) {
    if (e.board) {
      const pos = endTurn(e.board, doMove(e.board, e.m), S.pos.turn, S.led, { m: e.m })
      return { view: { say: DONE, pos, board: 'B', done: true, ...(inCheck(pos, pos.turn) && { check: true }) }, raw: { pos: S.pos, side: pos, note: e.note } }
    }
    return { view: { say: DONE, pos: e.pos, done: true }, raw: { pos: e.pos, span: e.span, note: e.note, hit: e.cap, m: null, undo: e.undo } }
  }
  const box = memo(S, 'mid' + i + JSON.stringify(e.k) + (k[0] === null), () => ({ pos: e.pos }))
  if (k.length === depth) return { view: { say: P.say[depth], pos: box.pos, mv: legal(box.pos, S.pos.turn).filter(e.then) } }
  if (k.length > depth + 1) return null
  const m = find(box.pos, S.pos.turn, k[depth])
  return {
    view: { say: DONE, pos: box.pos, done: true },
    raw: { pos: doMove(box.pos, m), mid: box.pos, m, mv: e.quiet ? null : m.str, base: e.base, line: e.line, key: e.key, note: [e.note, san(box.pos, m)].filter(Boolean).join(', ') }
  }
}

// Кэш шагов живёт по строке выбора, поэтому внутрь пускаем только числа, строки и null, и не больше четырёх.
const sound = (i, k) => (i === 0 || i === 1 || i === 2) && Array.isArray(k) && k.length <= 4 &&
  Array.from(k).every(x => x === null || typeof x === 'string' || Number.isInteger(x))

export function next(S, i, picks = []) {
  if (!sound(i, picks)) return null
  const node = step(S, i, picks)
  return node ? { ...node.view } : null
}

export function status(S, c) {
  if (c !== 'w' && c !== 'b') return []
  return [0, 1, 2].map(i => {
    let { wait, why } = blocked(S, c, i)
    if (!why && !step(S, i, [])) why = i === 2 && POWERS[S.sets[c]][i].past && !S.line.some(x => x.c === c) ? 'Ещё нет прошлого хода' : 'Нет подходящих целей'
    return { ready: !why, wait, spent: i === 2 && S.led.spent[c], why, ...(i === 2 && { loss: lossOf(S.pos, c), need: S.sets[c]==='spin'?0:STAR_LOSS }) }
  })
}

// ---------- конец партии ----------
const hasAct = S => some(S.pos, S.pos.turn) ||
  [0, 1, 2].some(i => SETS[S.sets[S.pos.turn]].powers[i].kind !== 'reply' && step(S, i, []))

export const canRestore = (S, c) => restorable(S, c, false)
// both — считать и чужие фигуры: откат возвращает их тоже, и для ничьей по материалу это важно.
function restorable(S, c, both) {
  if (c !== 'w' && c !== 'b') return false
  if (!S.sets[c]) return null // неизвестно, пока набор не раскрыт
  const { pos, led } = S, gone = lost(pos, c), set = S.sets[c], mine = own(pos, c, 'pnbrq')
  if (S.gift?.by === c && giftable(S).length) return true
  if (S.side?.by === c && gone.some(p => 'nb'.includes(p.t) && S.side.pos.pc[p.id]?.fate === null && S.side.pos.pc[p.id].t === p.t)) return true
  const loss = lossOf(pos, c), worth = mine.map(x => PRICE[pos.pc[x.id].o])
  const star = more => !led.spent[c] && (S.unlock || led.open[c] || loss + more >= STAR_LOSS)
  if (set === 'repair') {
    if (gone.some(p => p.o === 'p' && p.t === 'p')) return true
    return gone.some(p => 'nbr'.includes(p.o)) && mine.some(x => pos.pc[x.id].t === 'p') && star(worth.reduce((a, b) => a + b, 0))
  }
  if (set==='bloom' || pos.fx.some(f=>f.owner===c && ['claim','shelter'].includes(f.kind))) return true
  if (set==='zero' && !led.spent[c] && pos.turn===c && S.line.at(-1)?.ordinary && step(S,2,[])) return true
  if (set === 'foresight') return pos.turn === c && !!step(S, 1, [])
  if (set !== 'charge' && set !== 'parallel') return false
  // Прошлое доступно только на ближайшей своей очереди; до неё соперник успеет взять не больше одной фигуры.
  const n = led.played[c] + 1
  if (S.side || !star(pos.turn === c ? 0 : Math.max(0, ...worth)) || (!S.unlock && (n < led.ready[c][2] || n <= led.lock[c]))) return false
  if (set === 'charge') {
    const i = rewind(S, c)
    return i >= 0 && Object.entries(S.line[i].pos.pc).some(([id, p]) => (both || p.c === c) && !p.fate && pos.pc[id].fate) && (pos.turn !== c || !!step(S, 2, []))
  }
  const old = S.line[lastOwn(S, c)]
  return !!old && gone.some(p => 'nb'.includes(p.t) && old.pos.pc[p.id]?.fate === null) && (pos.turn !== c || !!step(S, 2, []))
}

const place = pos => look(pos).raw.map(x => x ?? '.').join('')
// Ключ повторений: всё, от чего зависят будущие возможности. Сроки только оставшиеся, клетка мины не раскрывается.
function keyOf(S) {
  const { pos, led } = S, at = id => pos.at.indexOf(id)
  const out = [place(pos), pos.turn, pos.rights, pos.ep && some(pos, pos.turn, m => m.ep) ? name(pos.ep.sq) : '-']
  // Стоящая на старте, но уже ходившая пешка не может шагнуть на две клетки.
  out.push(pos.at.flatMap((id, s) => (id && pos.pc[id].t === 'p' && pos.pc[id].moved && rankOf(s) === (pos.pc[id].c === 'w' ? 1 : 6) ? [s] : [])).join())
  out.push(JSON.stringify([pos.tempo,pos.ban,pos.evolved,pos.fx.map(f=>[f.cells,f.points,f.donor,f.saved,f.exposed,f.attackers])]))
  out.push(pos.fx.map(f => [f.kind, f.owner, f.until - led.played[f.of], f.kind === 'gates' ? [f.a, f.b].sort().join() : f.kind === 'mine' ? '' : f.sq ?? at(f.pid), f.as ?? ''].join(':')).sort().join(' '))
  for (const c of ['w', 'b']) {
    // Скрытый набор входит в ключ только после первого умения: иначе у двух программ ключи разошлись бы.
    const n = led.played[c] + 1, set = S.hash[c] && !led.lock[c] ? null : S.sets[c]
    if (!S.unlock) out.push([...led.ready[c].map(x => Math.max(0, x - n)), Math.max(0, led.lock[c] + 1 - n), +led.open[c]].join())
    out.push(+led.spent[c])
    if ((set==='zero'||set==='calamity') && !led.spent[c] && S.line.at(-1)?.ordinary) out.push('veto'+S.line.at(-1).mv)
    if (set==='shelter' && !led.spent[c]) out.push(own(pos,c,'pnbrq').map(x=>x.s+'/'+pos.pc[x.id].home).join())
    if (set === 'repair') {
      out.push(lost(pos, c).filter(p => p.t === p.o).map(p => p.o + p.home).sort().join())
      out.push(own(pos, c, 'p').filter(x => pos.pc[x.id].last !== null).map(x => x.s + '<' + pos.pc[x.id].last).join())
    }
    if (set === 'foresight' && pos.cap && pos.pc[pos.cap.id].c === c) out.push('cap' + pos.cap.sq)
    const past = !led.spent[c] && (set === 'parallel' || (set === 'charge' && rewind(S, c) >= 0)) ? S.line[lastOwn(S, c)] : null
    if (past) out.push(place(past.pos) + past.mv)
    if (set === 'parallel') {
      const old = S.line.filter(x => x.c === c).slice(-2)
      out.push(own(pos, c, 'nb').map(x => x.s + '<' + old.map(o => o.pos.at.indexOf(x.id)).join('.')).join())
      out.push(uniq(lost(pos, c).map(p => p.t)).filter(t => 'nb'.includes(t)).sort().join(''))
    }
  }
  for (const x of [S.side, S.gift]) if (x) out.push(x.by + (x.left ?? '') + place(x.pos) + x.pos.turn + x.pos.rights + (x.pos.ep?.sq ?? ''))
  return out.join('|')
}

// Без обычных ходов судьбу стороны со скрытым набором решает её программа, до этого ничьих не объявляем.
const unclear = S => secret(S, S.pos.turn) && !some(S.pos, S.pos.turn)
const scarce = S => insufficientMaterial({ board: look(S.pos).raw }) &&
  !['w', 'b'].some(c => !secret(S, c) && restorable(S, c, true))

// Мат, пат и ничьи, видные по самой доске A.
function verdict(S) {
  const c = S.pos.turn, open = some(S.pos, c)
  if (!open && !S.sets[c]) return null
  if (!open && !hasAct(S)) return inCheck(S.pos, c) ? { winner: other(c), kind: 'checkmate' } : { winner: null, kind: 'stalemate' }
  if (unclear(S)) return null
  if (S.pos.half >= 100) return { winner: null, kind: 'fifty' }
  if (scarce(S) && !secret(S, 'w') && !secret(S, 'b')) return { winner: null, kind: 'material' }
  return null
}
function sealed(S) {
  S = { ...S, key: keyOf(S) }
  if (!S.result && !unclear(S) && S.line.filter(x => x.key === S.key).length >= 2) S = { ...S, result: { winner: null, kind: 'repetition' } }
  // Материала мало, но кто-то ещё может уметь возвращать фигуры: просим раскрыть наборы.
  const needReveal = !S.result && !unclear(S) && scarce(S) ? ['w', 'b'].filter(c => secret(S, c)) : []
  return { ...S, needReveal }
}

// ---------- партия ----------
// Набор null неизвестен этой программе. hash: {w,b} — хеши наборов, которые соперник ещё не видел.
export function newGame({ sets, hash = {}, unlock = false, fen = START_FEN, lost: gone = [] }) {
  const s = fromFen(fen), at = Array(64).fill(0), pc = {}
  let id = 0
  s.board.forEach((ch, i) => {
    if (!ch) return
    const c = ch < 'a' ? 'w' : 'b', t = ch.toLowerCase()
    at[i] = ++id
    pc[id] = { c, t, o: t, home: i, moved: t === 'p' && rankOf(i) !== (c === 'w' ? 1 : 6), last: null, fate: null }
  })
  for (const { c, t, home } of gone) pc[++id] = { c, t, o: t, home: typeof home === 'string' ? parseSq(home) : home, moved: true, last: null, fate: 'captured' }
  const rook = Object.fromEntries(Object.entries(ROOKS).map(([x, i]) => [x, s.board[i] === (x < 'a' ? 'R' : 'r') ? at[i] : 0]))
  const pusher = s.ep === null ? 0 : at[s.ep + (s.turn === 'w' ? -8 : 8)]
  const pos = fixRights({
    at, pc, turn: s.turn, rights: [...'KQkq'].filter(x => rook[x] && s.castling.includes(x)).join(''), rook,
    ep: pusher ? { sq: s.ep, id: pusher } : null, half: s.half, fx: [], cap: null
  })
  const S = {
    pos,
    led: opened({ played: { w: 0, b: 0 }, ready: { w: [FIRST, FIRST, FIRST], b: [FIRST, FIRST, FIRST] }, lock: { w: 0, b: 0 }, spent: { w: false, b: false }, open: { w: false, b: false }, burned: [] }, pos),
    line: [], sets: { w: sets.w ?? null, b: sets.b ?? null }, hash: { w: hash?.w ?? null, b: hash?.b ?? null }, shown: { w: false, b: false }, needReveal: [],
    unlock: !!unlock, side: null, gift: null, fork: null, key: '', result: null
  }
  return { ...S, key: keyOf(S) }
}
// Раз открывшись, звезда остаётся открытой: возврат фигур и откат её не закрывают.
const opened = (led, pos) => ({ ...led, open: { w: led.open.w || lossOf(pos, 'w') >= STAR_LOSS, b: led.open.b || lossOf(pos, 'b') >= STAR_LOSS } })

export const toAct = S => (S.fork && !S.fork.reply ? other(S.pos.turn) : S.pos.turn)

function giftable(S) {
  const g = S.gift, c = g?.by
  if (!g || S.pos.turn !== c) return []
  return own(g.pos, c, 'nb').flatMap(({ s, id }) => {
    const p = S.pos.pc[id], t = g.pos.pc[id].t
    if (!p || p.fate !== 'captured' || p.t !== t || !free(S.pos, s)) return []
    const r = probe(S.pos, c, [[s, make(c, t)]])
    return r.safe && !r.check ? [{ id, sq: s }] : []
  })
}
export const giftOptions = S => (S.result || S.fork ? [] : giftable(S))

// Была ли фигура пешкой в начале очереди, когда ставили мину: на готового ферзя её поставить нельзя.
function planted(line, f, id) {
  const later = line.findIndex(x => x.pos.fx.some(g => g.eid === f.eid)), pos = (later < 0 ? line.at(-1) : line[later - 1])?.pos
  return !!pos?.pc[id] && pos.pc[id].t === 'p' && !pos.pc[id].fate && pos.pc[id].c === f.owner
}
// Скрытая мина: попадание решает сам движок или, если клетка неизвестна, сообщение владельца.
function mineHit(pos, cap, act, line) {
  const p = pos.pc[cap], f = p?.o === 'p' && pos.fx.find(f => f.kind === 'mine' && f.owner === p.c)
  if (!f) return act.x ? null : {}
  if (f.pid !== null) {
    const x = +(f.pid === cap)
    if (act.x !== undefined && act.x !== x) return null
    return { x, ...(x && f.s && { v: { id: cap, s: f.s } }), f }
  }
  if (act.x === undefined) return { need: true }
  if (act.x === 0) return { x: 0, f }
  const v = act.v
  return act.x === 1 && v && v.id === cap && typeof v.s === 'string' && f.h && planted(line, f, cap) && sha256(v.s + ':' + v.id) === f.h ? { x: 1, v: { id: v.id, s: v.s }, f } : null
}

// Одна очередь без оценки конца партии. raw описывает итог шагов.
function turn(S, raw, act = {}) {
  const c = S.pos.turn, n = S.led.played[c] + 1, base = raw.base ?? S.pos, events = [], hit = raw.m?.cap ? raw.m : raw.hit
  const power = raw.power ?? -1, info = hit ? mineHit(raw.pos, hit.cap, act, raw.line ?? S.line) : act.x ? null : {}
  if (!info || info.need) return info
  let { pos } = raw, burned = S.led.burned, boom = false
  if (raw.m?.exit !== undefined) {
    burned = [...burned, pos.fx.find(f => f.kind === 'gates' && f.owner === c).eid]
    events.push('Пройдены ворота')
  }
  if (info.x) {
    burned = [...burned, info.f.eid]
    if (pos.pc[hit.id].t !== 'k') {
      const q = edit(pos)
      take(q, hit.id)
      // Взрыв раньше превращения, поэтому погибла ещё пешка.
      if (raw.m?.promo) q.pc[hit.id].t = 'p'
      if (!inCheck(q, c)) { pos = fixRights(q); boom = true }
    }
    events.push(boom ? 'Мина взорвалась' : 'Мина погасла')
  }
  let led = { ...passed(S.led, c), burned }
  if (power >= 0) {
    if (!S.shown[c]) events.unshift(unveiled(S.sets[c]))
    const cd = SETS[S.sets[c]].powers[power].cd
    if (cd && !(S.sets[c]==='shelter' && power===1 && base.fx.some(f=>f.kind==='claim' && f.owner===c))) led.ready = { ...led.ready, [c]: led.ready[c].map((x, i) => (i === power ? n + cd : x)) }
    else if (!cd) led.spent = { ...led.spent, [c]: true }
    led.lock = { ...led.lock, [c]: n + 1 }
  }
  const { m } = raw
  const plainCap = raw.plain && m.cap && !m.ep && !m.promo && !boom ? { id: m.cap, sq: m.to, by: m.id } : null
  const end = raw.undo ? pos : endTurn(base, pos, c, led, { m, cap: plainCap, mid: raw.mid })
  if (S.sets[c]==='spin' && S.shown[c] && spinAct(end,c)>spinAct(base,c)) events.push('Tusk ACT '+spinAct(end,c))
  if (raw.undo) events.push('Вето: выберите другой обычный ход')
  if (end.tempo?.[c]!==base.tempo?.[c]) events.push('Темп: '+end.tempo[c])
  if (end.fx.some(f=>f.kind==='claim' && f.owner===end.turn)) events.push('Можно получить выплату по страховке')
  if (end.fx.some(f => f.kind === 'freeze' && f.of === c && !f.eid.includes('-'))) events.push('Прогноз сбылся: фигура пропустит ход')
  led = opened(led, end)
  const line = [...(raw.undo ? S.line.slice(0,-1) : raw.line ?? S.line), { c, pos: base, ordinary:!!raw.plain && !S.side && !info.x, star: !!(raw.star || power === 2 || S.side), mv: raw.mv ?? null, key: raw.key ?? S.key }]
  return {
    S: { ...S, pos: end, led, line, gift: null, fork: null, shown: power < 0 ? S.shown : { ...S.shown, [c]: true } },
    info, events, boom, span: raw.span ?? [m?.from ?? null, m ? dest(m) : null],
    captured: Object.entries(end.pc).some(([id, p]) => p.fate === 'captured' && !base.pc[id]?.fate)
  }
}

// Ход на второй доске и её закрытие. Возвращает null, если хода нет в правилах.
function sideStep(S, str) {
  const { side } = S, c = side.pos.turn, m = find(side.pos, c, str)
  if (!m) return null
  const pos = endTurn(side.pos, doMove(side.pos, m), c, S.led, { m }), left = side.left - 1, text = san(side.pos, m)
  const next = { side: { ...side, pos, left }, gift: null }
  if (!some(pos, other(c))) next.side = null
  else if (!left) { next.side = null; if (!inCheck(pos, side.by)) next.gift = { by: side.by, pos } }
  return { ...next, text }
}

const titleOf = (S, i) => SETS[S.sets[S.pos.turn]].powers[i].name

function rawOf(S, act) {
  if (act.m !== undefined) {
    const m = find(S.pos, S.pos.turn, act.m)
    return m && { act: { m: act.m }, pos: doMove(S.pos, m), m, mv: m.str, plain: true, note: san(S.pos, m) }
  }
  if (act.t !== undefined) {
    const g = giftOptions(S).find(x => x.id === act.t)
    if (!g) return null
    const pos = relocate(S.pos, [g.id, g.sq])
    pos.half = -1
    return { act: { t: act.t }, pos, span: [g.sq, g.sq], star: true, note: `Перенос: ${spot(pos, g.sq)}` }
  }
  if (!sound(act.p, act.k) || !act.k.length || ['h', 's'].some(f => act[f] !== undefined && typeof act[f] !== 'string')) return null
  const raw = step(S, act.p, act.k)?.raw
  if (!raw) return null
  const mine = act.p === 0 && S.sets[S.pos.turn] === 'charge', veiled = act.k[0] === null
  if (veiled && typeof act.h !== 'string') return null
  // После двоеточия стоят цели, поэтому запись мины другая: иначе клетку хода приняли бы за место мины.
  const note = mine ? `Мина поставлена · ${raw.note}` : `${titleOf(S, act.p)}: ${raw.note ?? ''}`
  const out = { ...raw, power: act.p, act: { p: act.p, k: [...act.k] }, note }
  if (mine && act.h) {
    const seal = { h: act.h, ...(!veiled && act.s && { s: act.s }) }
    if (seal.s && sha256(seal.s + ':' + S.pos.at[act.k[0]]) !== seal.h) return null
    const eid = `${S.pos.turn}${S.led.played[S.pos.turn] + 1}mine`
    out.pos = { ...raw.pos, fx: raw.pos.fx.map(f => (f.eid === eid ? { ...f, ...seal } : f)) }
    Object.assign(out.act, seal)
  }
  return out
}

function applyFork(S, act) {
  const c = toAct(S), { fork } = S, rec = { act, c, cells: [], from: null, to: null, captured: false, check: false, events: [] }
  if (!fork.reply) {
    if (!fork.replies.includes(act.r)) return null
    return { S: { ...S, fork: { ...fork, reply: act.r } }, rec: { ...rec, act: { r: act.r } } }
  }
  if (act.c !== 0 && act.c !== 1) return null
  const m = find(S.pos, c, fork.moves[act.c])
  const one = turn(S, { pos: doMove(S.pos, m), m, mv: m.str, power: 2 }), foe = other(c)
  // Ключ промежуточной позиции нужен записи, хотя ничьи по ней не считаем.
  const mid = { ...one.S, key: keyOf(one.S) }, r = find(mid.pos, foe, fork.reply)
  const two = turn(mid, { pos: doMove(mid.pos, r), m: r, mv: r.str, star: true })
  const out = sealed({ ...two.S, result: verdict(two.S) })
  return {
    S: out,
    rec: { ...rec, act: { c: act.c }, from: two.span[0], to: two.span[1], captured: one.captured || two.captured, check: inCheck(out.pos, c), events: [...one.events, ...two.events],
      cells: [{ c, text: `Развилка: ${san(S.pos, m)}` }, { c: foe, text: san(mid.pos, r) + suffix(out) }] }
  }
}
const suffix = S => (!inCheck(S.pos, S.pos.turn) ? '' : S.result?.kind === 'checkmate' ? '#' : '+')

// ---------- раскрытие набора ----------
const unveiled = set => `Раскрыт набор: ${SETS[set].name}`
// S с раскрытым набором стороны c или null, если набор не сходится с хешем или с уже известным.
function unveil(S, c, reveal) {
  if (!reveal || typeof reveal !== 'object' || !isSet(reveal.set)) return null
  const { set, s } = reveal
  if (S.sets[c] ? S.sets[c] !== set : !S.hash[c]) return null
  if (S.hash[c] && (typeof s !== 'string' || sha256(s + ':' + set) !== S.hash[c])) return null
  return { ...S, sets: { ...S.sets, [c]: set }, shown: { ...S.shown, [c]: true } }
}
const proof = ({ set, s }) => ({ set, ...(typeof s === 'string' && { s }) })

// Раскрытие без хода и признание мата. Очередь не тратится, часов и сроков не касается.
function applyReveal(S, act) {
  const { reveal, mated } = act
  if (mated !== undefined && mated !== true) return null
  const turnSide = toAct(S), sides = mated ? [S.pos.turn] : [turnSide, other(turnSide)].filter(c => !S.shown[c])
  const c = sides.find(c => unveil(S, c, reveal))
  if (!c) return null
  const known = unveil(S, c, reveal), act2 = { ...(mated && { mated }), reveal: proof(reveal) }
  const rec = { act: act2, c, cells: [], from: null, to: null, captured: false, check: false, events: S.shown[c] ? [] : [unveiled(reveal.set)] }
  const over = S.result && ['checkmate', 'stalemate'].includes(S.result.kind)
  // Своя программа уже объявила мат сама, ей остаётся только открыть набор.
  if (S.result) return mated && !over ? null : { S: known, rec }
  if (S.fork) return mated ? null : { S: known, rec }
  const result = verdict(known), end = result && ['checkmate', 'stalemate'].includes(result.kind)
  if (mated && !end) return null
  return { S: sealed({ ...known, result, ...(end && { side: null, gift: null }) }), rec: { ...rec, check: !!end && inCheck(S.pos, c) } }
}

const FORMS = ['m', 'p', 't', 'r', 'c', 'mated']
export function apply(S, act) {
  if (!act || typeof act !== 'object') return null
  const forms = FORMS.filter(f => act[f] !== undefined)
  if (forms[0] === 'mated' ? forms.length === 1 : !forms.length && act.reveal !== undefined) return applyReveal(S, act)
  // Пока наборы не раскрыты для ничьей по материалу, ходить нельзя: иначе программы увидели бы разный конец.
  if (forms.length !== 1 || S.result || S.needReveal.length) return null
  const c = S.pos.turn
  let reveal = null
  if (act.p !== undefined) {
    if (act.reveal !== undefined) {
      const known = unveil(S, c, act.reveal)
      if (!known || S.fork) return null
      if (!S.shown[c]) reveal = proof(act.reveal)
      // Без нужды S не подменяем: на нём держится кэш шагов.
      if (!S.sets[c]) S = { ...known, shown: S.shown }
    }
    if (!S.sets[c]) return null
  } else if (act.reveal !== undefined) return null
  if (S.fork) return applyFork(S, act)
  if (act.r !== undefined || act.c !== undefined || (act.x !== undefined && act.x !== 0 && act.x !== 1)) return null
  if (act.b !== undefined && !S.side) return null
  const raw = rawOf(S, act)
  if (!raw) return null
  if (reveal) raw.act.reveal = reveal
  if (raw.fork) {
    const node = step(S, 2, act.k).view
    return {
      S: { ...S, shown: { ...S.shown, [c]: true }, fork: { by: c, moves: [...act.k], replies: node.replies, reply: null } },
      rec: { act: raw.act, c, cells: [], from: null, to: null, captured: false, check: false, events: [...(S.shown[c] ? [] : [unveiled(S.sets[c])]), 'Соперник выбирает общий ответ'] }
    }
  }
  const side = act.b === undefined ? null : sideStep(S, act.b)
  if (act.b !== undefined && !side) return null
  const done = turn(S, raw, act)
  if (!done || done.need) return done && { need: true }
  let out = done.S, text = raw.note
  const { info, events } = done, full = { ...raw.act }
  if (info.x !== undefined) { full.x = info.x; if (info.v) full.v = info.v }
  if (done.boom) text += ' ✸'
  if (raw.side) {
    const open = some(raw.side, other(c))
    out = { ...out, side: open ? { by: c, pos: raw.side, left: 3 } : null }
    events.push(open ? 'Открыта вторая доска' : 'Вторая доска сразу закрыта')
  }
  // Конец партии на A важнее второй доски: ответ на ней тогда уже не нужен.
  const result = verdict(out)
  // Ответ оставляем в записи: программа, не знающая набора соперника, могла ещё не видеть мата.
  if (side) full.b = act.b
  if (result) out = { ...out, side: null, result }
  else if (S.side) {
    if (!side) return null
    out = { ...out, side: side.side, gift: side.gift }
    if (!side.side) {
      events.push('Вторая доска закрыта')
      // Без второй доски надежда вернуть фигуры могла пропасть.
      out = { ...out, result: verdict(out) }
    }
  }
  out = sealed(out)
  const end = suffix(out)
  text += end + (side && !result ? ` · вторая доска: ${side.text}` : '')
  return { S: out, rec: { act: full, c, cells: [{ c, text }], from: done.span[0], to: done.span[1], captured: done.captured, check: !!end, events } }
}

export function textOf(S, act) {
  if (act?.r !== undefined && S.fork) { const m = find(closedFork(S), toAct(S), act.r); return 'Ответ: ' + (m ? san(closedFork(S), m) : act.r) }
  if (act?.reveal && act.p === undefined) return isSet(act.reveal.set) ? unveiled(act.reveal.set) : 'Раскрытие набора'
  const set = S.sets[S.pos.turn] ?? (isSet(act?.reveal?.set) ? act.reveal.set : null)
  if (act?.p === 2 && set === 'foresight' && Array.isArray(act.k)) {
    return 'Развилка: ' + act.k.slice(0, 2).map(str => { const m = find(S.pos, S.pos.turn, str); return m ? san(S.pos, m) : str }).join(' или ')
  }
  const out = apply(S, act)
  if (out?.rec) return out.rec.cells.map(x => x.text).join(' ')
  if (act?.p !== undefined) return set && [0, 1, 2].includes(act.p) ? SETS[set].powers[act.p].name : 'Умение'
  return typeof act?.m === 'string' ? act.m : ''
}
const closedFork = S => { const m = find(S.pos, S.pos.turn, S.fork.moves[0]); return closed(S, S.pos, doMove(S.pos, m), m) }

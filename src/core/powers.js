// Движок режима «С умениями». Чистые функции: состояние S — обычный JSON и после создания не меняется.
// Каждое умение — список допустимых выборов или дерево узлов: по ним работают подсказки, проверка действия и поиск мата.
// Сами умения живут в src/core/stands/<набор>.js, общий слой — в src/core/kit.js.
import { name, parseSq, other, START_FEN, fromFen, insufficientMaterial, rankOf } from './chess.js'
import { SETS } from './sets.js'
import { sha256 } from './sha256.js'
import { resolveBombs, target } from './stands/charge.js'
import { STANDS } from './stands/index.js'
import * as K from './kit.js'

const { look, edit, legal, some, find, doMove, inCheck, own, lost, uniq, dest, make, alive, fixRights, DONE, EFFECTS } = K
export { chars, kingSq, inCheck, legal } from './kit.js'

export const FIRST = 4 // первые три своих хода без умений
export const STAR_LOSS = 13 // звезда открывается, когда потери стороны достигают 13 очков, и дальше остаётся открытой
export const STAR_CD = 8 // перезарядка звезды после каждого применения
const isSet = x => typeof x === 'string' && Object.hasOwn(SETS, x)
// Набор стороны ещё не раскрыт сопернику. Обе программы судят об этом одинаково, даже если одна из них набор знает.
const secret = (S, c) => !S.shown[c] && (!!S.hash[c] || !S.sets[c])
export const lossOf = (pos, c) => Object.values(pos.pc).reduce((n, p) => n + (p.c === c && p.fate && p.fate !== 'hidden' ? K.PRICE[p.o] : 0), 0)
// Подписи эффектов для интерфейса: { kind: текст }.
export const LABELS = Object.assign({ freeze: 'Обездвижена', wall: 'Стена', gates: 'Ворота', mine: 'Мина' }, ...Object.values(STANDS).map(m => m.labels ?? {}))

// ---------- конец очереди ----------
// Хуки end(ctx, f) всех эффектов, живых в начале завершения. ctx:
//   base — позиция в начале очереди, q — текущая копия (её можно править функциями qKill/qMove/qRevive из kit),
//   c — кто сейчас сходил, next — чья очередь дальше, led — журнал уже после хода, m — последний обычный ход или null,
//   hits — взятия этой очереди [{by, id}], kill(id, cause='power', by=null), add(kind, of, len, extra) — новая метка,
//   drop(f) — снять эффект, patch(f, data) — изменить данные эффекта, events — строки для записи.
function endTurn(base, pos, c, led, { m = null } = {}, events = []) {
  let q = edit(pos)
  const n = led.played[c]
  const ctx = {
    base, get q() { return q }, set q(v) { q = v }, c, next: other(c), led, m, hits: pos.hits ?? [], events,
    kill: (id, cause = 'power', by = null) => {
      if (!q.pc[id] || q.pc[id].fate || q.pc[id].t === 'k') return
      // Удар эффекта не может открыть шах королю только что сходившей стороны: такой удар отменяется.
      const x = edit(q)
      K.qKill(x, id, cause, by)
      if (inCheck(x, c)) { events.push('Удар отменён: открылся бы шах'); return }
      q = x
    },
    add: (kind, of, len, extra = {}) => {
      const until = len >= K.FOREVER ? K.FOREVER : of === c ? n + len : led.played[of] + len
      q.fx = [...q.fx, { eid: `${c}${n}${kind}.end${q.fx.length}`, kind, owner: extra.owner ?? c, of, until, ...extra }]
    },
    drop: f => { q.fx = q.fx.filter(x => x.eid !== f.eid) },
    patch: (f, data) => { q.fx = q.fx.map(x => (x.eid === f.eid ? { ...x, ...data } : x)) }
  }
  for (const f of pos.fx) {
    const h = EFFECTS[f.kind]?.end
    if (h && q.fx.some(x => x.eid === f.eid)) h(ctx, q.fx.find(x => x.eid === f.eid))
  }
  // Хуки могли заглянуть в q через look(): дальше правим свежую копию, чтобы кэш не устарел.
  q = fixRights(edit(q))
  q.fx = alive(q.fx, led)
  q.turn = other(c)
  q.ply = (pos.ply ?? 0) + 1
  q.hits = []
  delete q.travel
  delete q.visits
  delete q.blastCheck
  q.half = pos.half + 1
  // Эффекты, которые погаснут в конце следующей очереди: по ним её ходы проверяют безопасность короля.
  q = K.markGone(q, led.played)
  q.ep = m?.dbl ? { sq: (m.from + m.to) / 2, id: m.id } : null
  delete q.ban
  return q
}
const passed = (led, c) => ({ ...led, played: { ...led.played, [c]: led.played[c] + 1 } })
const closed = (S, base, pos, m) => endTurn(base, pos, base.turn, passed(S.led, base.turn), { m })

// ---------- служебное для наборов ----------
const MEMO = new WeakMap()
function memo(S, key, make) {
  let box = MEMO.get(S)
  if (!box) MEMO.set(S, box = new Map())
  if (!box.has(key)) box.set(key, make())
  return box.get(key)
}
const lastOwn = (S, c) => S.line.findLastIndex(x => x.c === c)
// Прошлая своя запись, к которой ещё можно откатиться: после неё нет звёздных очередей.
const rewind = (S, c) => {
  const i = lastOwn(S, c)
  return i >= 0 && !S.line.slice(i).some(x => x.star) ? i : -1
}
// X — то, что ядро даёт наборам вторым аргументом list(S, X) и третьим node(S, k, X).
export const X = { closed, memo, rewind, lastOwn, alive, endTurn, passed }

// Вторая доска: только расстановка, права и очередь.
const branch = pos => ({ ...pos, fx: [], hits: [], ban: null })
// Открытие боковой линии: другой обычный ход на доске B из начала своего прошлого хода.
function sideList(S) {
  const c = S.pos.turn, old = S.line[lastOwn(S, c)]
  if (!old || inCheck(S.pos, c)) return []
  const B = branch(old.pos)
  if (inCheck(B, other(c))) return []
  return legal(B, c).filter(m => m.str !== old.mv).map(m => ({ k: [m.str], pos: S.pos, m, board: B, note: K.san(B, m), quiet: true }))
}
// Откат: начало своего прошлого хода и другой обычный ход.
function rewindList(S) {
  const c = S.pos.turn, i = rewind(S, c)
  if (i < 0) return []
  // Расходы и погасшие метки не возвращаются, сроки идут по часам настоящего.
  const old = S.line[i], base = K.markGone({ ...old.pos, fx: alive(old.pos.fx, S.led) }, S.led.played), fits = m => m.str !== old.mv
  return !inCheck(base, other(c)) && some(base, c, fits) ? [{ k: [], pos: base, base, line: S.line.slice(0, i), key: old.key, then: fits, note: '' }] : []
}
const CORE = {
  side: { list: sideList, mv: true, past: true, calm: true, board: 'B', say: ['Сделайте другой ход на доске B'] },
  rewind: { list: rewindList, past: true, say: ['Сделайте другой ход из прошлой позиции'] }
}
const POWERS = Object.fromEntries(Object.entries(STANDS).map(([key, m]) => [key, m.powers.map(P => (P.core ? { ...CORE[P.core], ...P } : P))]))
const KINDS = { n: 'Конь', b: 'Слон', r: 'Ладья', q: 'Ферзь', p: 'Пешка' }

// ---------- шаги выбора ----------
// Почему умение закрыто, не глядя на цели.
function blocked(S, c, i) {
  const { led } = S, star = i === 2, n = led.played[c] + 1
  if (S.pos.blastCheck) return { wait: 0, why: 'После взрыва ответьте на шах обычным ходом' }
  if (S.pos.ban) return { wait: 0, why: 'После вето нужен другой обычный ход' }
  const P = S.sets[c] ? POWERS[S.sets[c]][i] : null
  const free = P?.freeNow && !S.result && !S.fork && !S.needReveal.length && c === S.pos.turn && P.freeNow(S, X)
  const wait = S.unlock || free ? 0 : Math.max(0, led.ready[c][i] - n, led.lock[c] + 1 - n)
  if (S.result) return { wait, why: 'Партия завершена' }
  if (wait) return { wait, why: `Ждать ходов: ${wait}` }
  if (S.fork) return { wait, why: 'Сначала завершите развилку' }
  if (S.pos.turn !== c) return { wait, why: 'Сейчас ход соперника' }
  if (S.needReveal.length) return { wait, why: 'Сначала раскрываются наборы' }
  if (!S.sets[c]) return { wait, why: 'Набор ещё не раскрыт' }
  if (star && !S.unlock && !led.open[c] && !free) {
    const need = STAR_LOSS - lossOf(S.pos, c)
    return { wait, why: `Откроется после потери ${STAR_LOSS} очков: осталось ${need}` }
  }
  if (P.past && S.side) return { wait, why: 'Недоступно, пока открыта вторая доска' }
  if (S.gift && S.gift.by === c && giftable(S).length && !free) return { wait, why: 'Сначала решите перенос с доски B' }
  if (P.calm && inCheck(S.pos, c)) return { wait, why: 'Под шахом недоступно' }
  return { wait, why: P.why?.(S, X) || null }
}

// Узел { view: для показа, raw: для применения }. Выбор верен, если его предлагал предыдущий узел.
function step(S, i, k) {
  return memo(S, i + JSON.stringify(k), () => {
    const c = S.pos.turn
    if (!k.length) { if (blocked(S, c, i).why) return null }
    else {
      const v = step(S, i, k.slice(0, -1))?.view, x = k.at(-1)
      const ok = v && (v.sq?.includes(x) || v.mv?.some(m => m.str === x) || v.opt?.some(o => o.v === x))
      // Тайная цель соперника: клетку не знаем, но сам ход проверяем.
      const veiled = k.length === 1 && x === null && ((i === 0 && ['charge', 'foresight'].includes(S.sets[c])) || (i === 2 && S.sets[c] === 'charge')) && v && v.sq
      if (!ok && !veiled) return null
    }
    const P = POWERS[S.sets[c]][i]
    const node = P.node ? P.node(S, k, X) : plain(S, P, i, k)
    // Свой король не остаётся под ударом и после истечения эффектов в конце очереди.
    if (node?.raw && !node.raw.undo && !node.raw.side && !P.board && K.exposed(node.raw.pos, c)) return null
    if (node?.raw && node.view.pos) {
      node.view.pos = node.raw.undo ? node.raw.pos : P.board ? node.view.pos : closed(S, node.raw.base ?? S.pos, node.raw.pos, node.raw.m)
      if (node.view.pos.fx.some(f => f.kind === 'charge.bubble' || f.kind === 'mine')) {
        const preview = resolveBombs(S,node.view.pos,node.raw,{x:0}) ?? resolveBombs(S,node.view.pos,node.raw,{})
        if (preview?.end) node.view.pos = preview.end
      }
      if (!P.board && inCheck(node.view.pos, other(c))) node.view.check = true
    }
    return node
  })
}

// Список вариантов: { k: выборы, pos: позиция после них, then?: фильтр обычного хода | null, span, note, … }.
function plain(S, P, i, k) {
  const list = memo(S, 'list' + i, () => P.list(S, X).filter(e => e && (e.then || e.board || e.undo || !K.exposed(e.pos, S.pos.turn)) && (e.board || safeAll(e.pos, S.pos.turn))))
  if (!list.length) return null
  const rest = list.filter(e => k.every((x, j) => j >= e.k.length || e.k[j] === x))
  const exact = rest.find(e => e.k.length === k.length && e.k.every((x, j) => x === k[j]))
  const longer = rest.filter(e => e.k.length > k.length)
  // Вариант может закончиться раньше других: тогда он доступен кнопкой «Завершить» (end).
  if (longer.length && !exact?.then) {
    const view = { say: P.prompt?.(S, k) ?? P.say?.[k.length] ?? 'Выберите цель', pos: longer[0].board ?? S.pos }
    if (P.board) view.board = P.board
    const next = uniq(longer.map(e => e.k[k.length]))
    if (P.mv) view.mv = longer.map(e => e.m)
    else if (typeof next[0] === 'string') view.opt = next.map(v => ({ v, label: typeof P.labels === 'function' ? P.labels(S, v) : P.labels?.[v] ?? KINDS[v] ?? v }))
    else view.sq = next
    if (exact && !exact.then) { view.end = true; return { view, raw: rawEntry(S, exact) } }
    return { view }
  }
  let e = exact ?? list.find(e => e.then && e.k.length < k.length && e.k.every((x, j) => x === k[j]))
  // Тайная цель: в чужой программе клетка неизвестна, метка ставится без фигуры.
  if (!e && k[0] === null) e = { ...list[0], pos: { ...list[0].pos, fx: list[0].pos.fx.map((f, j, all) => (j === all.length - 1 ? { ...f, pid: null } : f)) } }
  if (!e) return null
  if (!e.then) {
    if (e.board) {
      const pos = endTurn(e.board, doMove(e.board, e.m), S.pos.turn, S.led, { m: e.m })
      return { view: { say: DONE, pos, board: 'B', done: true, ...(inCheck(pos, pos.turn) && { check: true }) }, raw: { pos: S.pos, side: pos, note: e.note } }
    }
    return { view: { say: DONE, pos: e.pos, done: true }, raw: rawEntry(S, e) }
  }
  const depth = e.k.length
  const box = memo(S, 'mid' + i + JSON.stringify(e.k) + (k[0] === null), () => ({ pos: e.pos }))
  if (k.length === depth) return { view: { say: P.prompt?.(S, k) ?? P.say?.[depth] ?? K.OPEN, pos: box.pos, mv: legal(box.pos, S.pos.turn).filter(e.then) } }
  if (k.length > depth + 1) return null
  const m = find(box.pos, S.pos.turn, k[depth])
  if (!m || !e.then(m)) return null
  return {
    view: { say: DONE, pos: box.pos, done: true },
    raw: { pos: doMove(box.pos, m), mid: box.pos, m, mv: e.quiet ? null : m.str, base: e.base, line: e.line, key: e.key, free: e.free, note: [e.note, K.san(box.pos, m)].filter(Boolean).join(', ') }
  }
}
// Хук safe(pos, f, c) эффектов: готовая позиция после умения стороны c допустима для эффекта f.
const safeAll = (pos, c) => pos.fx.every(f => !EFFECTS[f.kind]?.safe || EFFECTS[f.kind].safe(pos, f, c))
const rawEntry = (S, e) => ({ pos: e.pos, span: e.span, note: e.note, m: e.m ?? null, mv: e.mv ?? null, undo: e.undo, free: e.free, base: e.base, line: e.line, key: e.key })

// Кэш шагов живёт по строке выбора, поэтому внутрь пускаем только числа, строки и null, и не больше шестнадцати.
const sound = (i, k) => (i === 0 || i === 1 || i === 2) && Array.isArray(k) && k.length <= 16 &&
  Array.from(k).every(x => x === null || typeof x === 'string' || Number.isInteger(x))

export function next(S, i, picks = []) {
  if (!sound(i, picks)) return null
  const node = step(S, i, picks)
  return node ? { ...node.view } : null
}

const starInfo = (S, c) => {
  const open = !!(S.unlock || S.led.open[c]), loss = lossOf(S.pos, c)
  return { open, loss, need: open ? 0 : Math.max(0, STAR_LOSS - loss) }
}
export function status(S, c) {
  if (c !== 'w' && c !== 'b') return []
  return [0, 1, 2].map(i => {
    let { wait, why } = blocked(S, c, i)
    if (!why && !step(S, i, [])) why = POWERS[S.sets[c]][i].past && !S.line.some(x => x.c === c) ? 'Ещё нет прошлого хода' : 'Нет подходящих целей'
    const free = !why && S.sets[c] === 'foresight' && i === 0 && POWERS.foresight[0].freeNow(S)
    return { ready: !why, wait, why, ...(free && { free }), ...(i === 2 && starInfo(S, c)) }
  })
}

// ---------- конец партии ----------
const hasAct = S => some(S.pos, S.pos.turn) ||
  [0, 1, 2].some(i => SETS[S.sets[S.pos.turn]].powers[i].kind !== 'reply' && !(S.sets[S.pos.turn] === 'foresight' && i === 0) && step(S, i, []))

export const canRestore = (S, c) => restorable(S, c, false)
// both — считать и чужие фигуры: откат возвращает их тоже, и для ничьей по материалу это важно.
function restorable(S, c, both) {
  if (c !== 'w' && c !== 'b') return false
  if (!S.sets[c]) return null // неизвестно, пока набор не раскрыт
  if (S.gift?.by === c && giftable(S).length) return true
  if (S.side?.by === c && lost(S.pos, c).some(p => S.side.pos.pc[p.id] && !S.side.pos.pc[p.id].fate)) return true
  if (Object.values(S.pos.pc).some(p => p.c === c && p.fate === 'hidden')) return true
  return !!STANDS[S.sets[c]].restore?.(S, c, both, X)
}

const place = pos => look(pos).raw.map(x => x ?? '.').join('')
// Ключ повторений: всё, от чего зависят будущие возможности. Сроки только оставшиеся, клетка мины не раскрывается.
function keyOf(S) {
  const { pos, led } = S, at = id => pos.at.indexOf(id)
  const out = [place(pos), pos.turn, pos.rights, pos.ep && some(pos, pos.turn, m => m.ep) ? name(pos.ep.sq) : '-']
  if (pos.blastCheck) out.push('blastCheck')
  // Стоящая на старте, но уже ходившая пешка не может шагнуть на две клетки.
  out.push(pos.at.flatMap((id, s) => (id && pos.pc[id].t === 'p' && pos.pc[id].moved && rankOf(s) === (pos.pc[id].c === 'w' ? 1 : 6) ? [s] : [])).join())
  out.push(pos.fx.map(f => {
    const { eid, owner, of, until, pid, h, s, ...data } = f
    const hidden = f.kind === 'mine' || f.kind === 'foresight.mark'
    return [f.kind, owner, until >= K.FOREVER ? 'inf' : until - led.played[of], !hidden && pid ? at(pid) : '', hidden ? (f.dust ? 'dust' : '') : JSON.stringify(data)].join(':')
  }).sort().join(' '))
  for (const c of ['w', 'b']) {
    // Скрытый набор входит в ключ только после первого умения: иначе у двух программ ключи разошлись бы.
    const n = led.played[c] + 1, set = S.hash[c] && !led.lock[c] ? null : S.sets[c]
    if (!S.unlock) out.push([...led.ready[c].map(x => Math.max(0, x - n)), Math.max(0, led.lock[c] + 1 - n)].join())
    out.push(+led.open[c])
    if (set) out.push(STANDS[set].key?.(S, c, X) ?? '')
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
// lost: [{c, t, home, sq?, cause?}] — фигуры, взятые до начала (для тестов).
export function newGame({ sets, hash = {}, unlock = false, fen = START_FEN, lost: gone = [] }) {
  const s = fromFen(fen), at = Array(64).fill(0), pc = {}
  let id = 0
  s.board.forEach((ch, i) => {
    if (!ch) return
    const c = ch < 'a' ? 'w' : 'b', t = ch.toLowerCase()
    at[i] = ++id
    pc[id] = { c, t, o: t, home: i, moved: t === 'p' && rankOf(i) !== (c === 'w' ? 1 : 6), prev: null, fate: null }
  })
  const cell = x => (typeof x === 'string' ? parseSq(x) : x)
  for (const { c, t, home, sq, cause } of gone) {
    const h = cell(home)
    pc[++id] = { c, t, o: t, home: h, moved: true, prev: null, fate: 'captured', lost: { sq: cell(sq ?? home), cause: cause ?? 'capture', by: null, ply: -10, t } }
  }
  const rook = Object.fromEntries(Object.entries(K.ROOKS).map(([x, i]) => [x, s.board[i] === (x < 'a' ? 'R' : 'r') ? at[i] : 0]))
  const pusher = s.ep === null ? 0 : at[s.ep + (s.turn === 'w' ? -8 : 8)]
  const pos = fixRights({
    at, pc, turn: s.turn, rights: [...'KQkq'].filter(x => rook[x] && s.castling.includes(x)).join(''), rook,
    ep: pusher ? { sq: s.ep, id: pusher } : null, half: s.half, fx: [], ply: 0, hits: []
  })
  const S = {
    pos,
    led: { played: { w: 0, b: 0 }, ready: { w: [FIRST, FIRST, FIRST], b: [FIRST, FIRST, FIRST] }, lock: { w: 0, b: 0 }, open: { w: false, b: false }, burned: [] },
    line: [], sets: { w: sets.w ?? null, b: sets.b ?? null }, hash: { w: hash?.w ?? null, b: hash?.b ?? null }, shown: { w: false, b: false }, needReveal: [],
    unlock: !!unlock, side: null, gift: null, fork: null, key: '', result: null
  }
  // Потери, заданные до начала, сразу открывают звезду, если их хватает.
  S.led.open = { w: lossOf(pos, 'w') >= STAR_LOSS, b: lossOf(pos, 'b') >= STAR_LOSS }
  return { ...S, key: keyOf(S) }
}

export const toAct = S => (S.fork && !S.fork.reply ? other(S.pos.turn) : S.pos.turn)

// ---------- перенос с доски B ----------
// Кого можно перенести: ID жив на B, числится в потерях A, его клетка на A свободна.
function giftable(S) {
  const g = S.gift, c = g?.by
  if (!g || S.pos.turn !== c) return []
  return own(g.pos, c).flatMap(({ s, id }) => {
    const p = S.pos.pc[id]
    if (!p || p.fate !== 'captured' || !K.free(S.pos, s) || (p.t === 'p' && K.edge(s))) return []
    return [{ id, sq: s }]
  })
}
export const giftOptions = S => (S.result || S.fork ? [] : giftable(S))
// Позиция после переноса ids (1–2 фигуры) или null: перенос не даёт шах и снимает свой.
export function giftPos(S, ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 2 || new Set(ids).size !== ids.length) return null
  const list = giftOptions(S), c = S.pos.turn, q = edit(S.pos)
  for (const id of ids) {
    const g = list.find(x => x.id === id)
    if (!g) return null
    K.qRevive(q, id, g.sq)
  }
  return K.exposed(q, c) || inCheck(q, other(c)) || !some(q, c) ? null : fixRights(q)
}

// ---------- скрытая мина ----------
// Одна очередь без оценки конца партии. raw описывает итог шагов.
function turn(S, raw, act = {}) {
  const c = S.pos.turn, n = S.led.played[c] + 1, base = raw.base ?? S.pos, events = []
  const power = raw.power ?? -1
  let { pos } = raw, burned = S.led.burned, boom = false
  if (raw.m?.exit !== undefined) {
    const g = pos.fx.find(f => f.kind === 'gates' && f.owner === c)
    if (g) burned = [...burned, g.eid]
    events.push('Пройдены ворота')
  }
  let led = { ...passed(S.led, c), burned }
  if (power >= 0 && !raw.free) {
    if (!S.shown[c]) events.unshift(unveiled(S.sets[c]))
    const cd = SETS[S.sets[c]].powers[power].cd
    led.ready = { ...led.ready, [c]: led.ready[c].map((x, i) => (i === power ? n + cd : x)) }
    led.lock = { ...led.lock, [c]: n + 1 }
  } else if (power >= 0 && !S.shown[c]) events.unshift(unveiled(S.sets[c]))
  const { m } = raw
  const finished = raw.undo ? pos : endTurn(base, pos, c, led, { m }, events)
  const resolved = resolveBombs(S,finished,raw,act)
  if (!resolved || resolved.need) return resolved
  const { end, info, visual } = resolved
  if (resolved.burned.length) led = { ...led, burned:[...led.burned,...resolved.burned] }
  boom = !!visual?.blasts.length
  if (boom) events.push('Взрыв: ' + visual.blasts.map(b => name(b.sq)).join(', '))
  if (end.blastCheck) events.push('Взрыв открыл шах. Ответьте на него обычным ходом')
  if (visual?.rewind) {
    const index = S.line.findLastIndex(x => x.planted === visual.rewind.eid)
    const anchor = S.line[index]
    if (!anchor) return null
    events.push('Bites the Dust: время возвращено к установке бомбы')
    return {
      S:{...S,pos:anchor.pos,led:anchor.ledger,line:S.line.slice(0,index),side:null,gift:null,fork:null,
        shown:power < 0 ? S.shown : {...S.shown,[c]:true}},
      info,events,visual,span:[m?.from ?? null,m ? dest(m) : null],captured:true
    }
  }
  // Звезда открывается по сумме потерь и остаётся открытой, даже если фигуры потом вернутся.
  for (const x of ['w', 'b']) if (!led.open[x] && lossOf(end, x) >= STAR_LOSS) {
    led.open = { ...led.open, [x]: true }
    events.push(x === 'w' ? 'Звезда белых открыта' : 'Звезда чёрных открыта')
  }
  if (raw.undo) events.push('Вето: выберите другой обычный ход')
  // Учитываем и возврат на исходное поле внутри серии. Ключи обеих программ
  // должны совпадать, даже когда набор ещё не раскрыт.
  const travel = uniq([...(pos.travel ?? []), ...base.at.filter((id, i) =>
    id && base.pc[id].c === c && end.at[i] !== id && end.at.includes(id))])
  // Для Вето сохраняем исходный снимок и только открытые шаги серий, без закрытых выборов.
  const rewind = {}
  if (power === 2 && S.sets[c] === 'charge') {
    rewind.planted = raw.pos.fx.find(f => f.owner === c && f.dust).eid
    rewind.ledger = S.led
  }
  if (raw.base && raw.base !== S.pos) rewind.beforeRewrite = S.pos
  if (power >= 0 && ['pause', 'speed'].includes(S.sets[c])) {
    const steps = (act.k ?? []).filter(x => typeof x === 'string' && /^[a-h][1-8][a-h][1-8]/.test(x))
    if (steps.length > 1) rewind.series = steps
  }
  const line = [...(raw.line ?? S.line), { c, pos: base, travel, ...rewind, ordinary: !!raw.plain && !S.side && !info.x, star: !!(raw.star || (power === 2 && !raw.free) || S.side), mv: raw.mv ?? null, key: raw.key ?? S.key, power: power >= 0 && !raw.free ? power : null }]
  return {
    S: { ...S, pos: end, led, line, gift: null, fork: null, shown: power < 0 ? S.shown : { ...S.shown, [c]: true } },
    info, events, boom, visual, span: raw.span ?? [m?.from ?? null, m ? dest(m) : null],
    captured: Object.entries(end.pc).some(([id, p]) => p.fate && p.fate !== 'hidden' && !base.pc[id]?.fate)
  }
}

// Ход на второй доске и её закрытие. Возвращает null, если хода нет в правилах.
function sideStep(S, str) {
  const { side } = S, c = side.pos.turn, m = find(side.pos, c, str)
  if (!m) return null
  const pos = endTurn(side.pos, doMove(side.pos, m), c, S.led, { m }), left = side.left - 1, text = K.san(side.pos, m)
  const next = { side: { ...side, pos, left }, gift: null }
  if (!some(pos, other(c))) next.side = null
  else if (!left) { next.side = null; if (!inCheck(pos, side.by)) next.gift = { by: side.by, pos } }
  return { ...next, text }
}

const titleOf = (S, i) => SETS[S.sets[S.pos.turn]].powers[i].name

function rawOf(S, act) {
  if (act.t !== undefined) {
    const q = giftPos(S, act.t), m = q && typeof act.m === 'string' && find(q, S.pos.turn, act.m)
    if (!m) return null
    return { act: { t: [...act.t], m: act.m }, pos: doMove(q, m), mid: q, m, star: true, note: `Перенос: ${act.t.map(id => K.spot(q, q.at.indexOf(id))).join(', ')}, ${K.san(q, m)}` }
  }
  if (act.m !== undefined) {
    const m = find(S.pos, S.pos.turn, act.m)
    return m && { act: { m: act.m }, pos: doMove(S.pos, m), m, mv: m.str, plain: true, note: K.san(S.pos, m) }
  }
  if (!sound(act.p, act.k) || !act.k.length || ['h', 's'].some(f => act[f] !== undefined && typeof act[f] !== 'string')) return null
  const epitaph = act.p === 0 && S.sets[S.pos.turn] === 'foresight'
  // Ответ открывает только успешную метку. Проверяем исходную фигуру,
  // затем предлагаем те же шаги, которые видел владелец Эпитафии.
  const response = epitaph && typeof act.k[0] === 'string'
  if (response) {
    const f = S.pos.fx.find(x => x.kind === 'foresight.mark' && x.owner === S.pos.turn)
    if (!f || act.h) return null
    if (f.h) {
      const pid = Number(act.k[0].slice(1).split('x')[0]), salt = act.s ?? f.s
      if (!salt || sha256(salt + ':' + pid) !== f.h || (f.pid && pid !== f.pid)) return null
      const prior = S.line.at(-2)?.pos.pc[pid]
      if (!prior || prior.fate || prior.c === S.pos.turn || prior.t === 'k') return null
      act = { ...act, s: salt }
      if (!f.pid) S = { ...S, pos: { ...S.pos, fx: S.pos.fx.map(x => x === f ? { ...f, pid } : x) } }
    }
  }
  const raw = step(S, act.p, act.k)?.raw
  if (!raw) return null
  const P = POWERS[S.sets[S.pos.turn]][act.p]
  // Подрыв своей мины: соль известна своей программе, сопернику она нужна для проверки.
  if (P.check && !P.check(S, act, raw, X)) return null
  const mine = [0,2].includes(act.p) && S.sets[S.pos.turn] === 'charge', veiled = act.k[0] === null
  const hidden = mine ? 'mine' : epitaph && !response ? 'foresight.mark' : null
  if (act.h && !hidden) return null
  if (veiled && typeof act.h !== 'string') return null
  // После двоеточия стоят цели, поэтому запись мины другая: иначе клетку хода приняли бы за место мины.
  const title = response ? 'Эпитафия сбылась' : titleOf(S, act.p)
  const note = mine ? `${act.p === 2 ? 'Bites the Dust' : 'Мина поставлена'} · ${raw.note}` : `${title}: ${raw.note ?? ''}`
  const out = { ...raw, power: act.p, act: { p: act.p, k: [...act.k] }, note }
  if (act.s !== undefined && !hidden) out.act.s = act.s
  if (hidden && act.h) {
    const seal = { h: act.h, ...(!veiled && act.s && { s: act.s }) }
    if (seal.s && sha256(seal.s + ':' + target(S.pos,act.k[0])) !== seal.h) return null
    const eid = raw.pos.fx.findLast(f => f.kind === hidden && f.owner === S.pos.turn)?.eid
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
      cells: [{ c, text: `Развилка: ${K.san(S.pos, m)}` }, { c: foe, text: K.san(mid.pos, r) + suffix(out) }] }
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
  // Перенос с доски B идёт вместе с обычным ходом: { t: [id, …], m }.
  const gift = act.t !== undefined && forms.length === 2 && forms.includes('m')
  // Пока наборы не раскрыты для ничьей по материалу, ходить нельзя: иначе программы увидели бы разный конец.
  if ((forms.length !== 1 && !gift) || S.result || S.needReveal.length) return null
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
  const side = act.b === undefined ? null : sideStep(S, act.b)
  if (act.b !== undefined && !side) return null
  const done = turn(S, raw, act)
  if (!done || done.need) return done && { need: true, ...(done.y && {y:done.y}) }
  let out = done.S, text = raw.note
  const { info, events } = done, full = { ...raw.act }
  if (info.x !== undefined) { full.x = info.x; if (info.v) full.v = info.v }
  if (info.y) full.y = info.y
  if (done.visual?.rewind) text += ' ↶ Bites the Dust'
  if (done.boom) text += ' ✸'
  if (raw.side && !done.visual?.rewind) {
    const open = some(raw.side, other(c))
    out = { ...out, side: open ? { by: c, pos: raw.side, left: 3 } : null }
    events.push(open ? 'Открыта вторая доска' : 'Вторая доска сразу закрыта')
  }
  // Конец партии на A важнее второй доски: ответ на ней тогда уже не нужен.
  const result = verdict(out)
  // Ответ оставляем в записи: программа, не знающая набора соперника, могла ещё не видеть мата.
  if (side) full.b = act.b
  if (result) out = { ...out, side: null, result }
  else if (S.side && !done.visual?.rewind) {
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
  return { S: out, rec: { act: full, ...(done.visual && {bombs:done.visual}), c, cells: [{ c, text }], from: done.span[0], to: done.span[1], captured: done.captured, check: !!end, events } }
}

export function textOf(S, act) {
  if (act?.r !== undefined && S.fork) { const m = find(closedFork(S), toAct(S), act.r); return 'Ответ: ' + (m ? K.san(closedFork(S), m) : act.r) }
  if (act?.reveal && act.p === undefined) return isSet(act.reveal.set) ? unveiled(act.reveal.set) : 'Раскрытие набора'
  const set = S.sets[S.pos.turn] ?? (isSet(act?.reveal?.set) ? act.reveal.set : null)
  const out = apply(S, act)
  if (out?.rec) return out.rec.cells.map(x => x.text).join(' ')
  if (act?.p !== undefined) return set && [0, 1, 2].includes(act.p) ? SETS[set].powers[act.p].name : 'Умение'
  return typeof act?.m === 'string' ? act.m : ''
}
const closedFork = S => { const m = find(S.pos, S.pos.turn, S.fork.moves[0]); return closed(S, S.pos, doMove(S.pos, m), m) }

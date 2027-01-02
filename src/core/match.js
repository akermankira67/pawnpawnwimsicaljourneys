// Партия: история позиций, часы и результат. Время передаётся снаружи (now, мс), поэтому всё легко проверять.
// Без power это обычные шахматы, с power={sets, unlock?, hash?} позиции и действия ведёт движок наборов.
// hash={w,b} есть только в игре по сети: набор соперника равен null, пока он его не раскрыл.
import * as C from './chess.js'
import * as P from './powers.js'
import { SETS } from './sets.js'

export const RESULT_KINDS = ['checkmate', 'stalemate', 'repetition', 'fifty', 'material', 'agreement', 'resign', 'time', 'abandon', 'aborted']
const other = C.other
export const MAX_GRACE = 8000
export const cleanScenes = x => (x === 'pause' ? 'pause' : 'skip')

// scenes: 'pause' — часы следующего игрока стоят, пока идёт сцена хода (grace мс).
export function createMatch(tc = null, power = null, { scenes = 'skip' } = {}) {
  // open — кто раскрыл набор: { set, s, at? }, at — номер позиции, если набор открыт отдельно от умения.
  const own = power && {
    sets: { w: power.sets.w ?? null, b: power.sets.b ?? null }, unlock: power.unlock === true,
    hash: power.hash ? { w: power.hash.w, b: power.hash.b } : null, open: { w: null, b: null }
  }
  return {
    tc, scenes: cleanScenes(scenes), power: own, states: [own ? P.newGame(own) : C.initialState()], moves: [],
    clocks: tc ? { w: tc.base * 1000, b: tc.base * 1000 } : null,
    turnStart: null, held: 0, result: null // held — недоигранная часть сцены, пока часы на паузе
  }
}

export const current = m => m.states.at(-1)
export const turnOf = m => (m.power ? P.toAct(current(m)) : current(m).turn)

// --- действия режима с умениями ---
const MOVE = /^[a-h][1-8][a-h][1-8][qrbn]?@?$/
const HASH = /^[0-9a-f]{64}$/
const SALT = /^[\w-]{1,64}$/
const FIELDS = ['m', 'p', 'k', 't', 'r', 'c', 'b', 'h', 's', 'x', 'v', 'y', 'reveal']
const isMove = x => typeof x === 'string' && MOVE.test(x)
const isId = x => (Number.isInteger(x) && x > 0 && x < 1000) || (typeof x === 'string' && /^[A-Za-z0-9]{1,8}$/.test(x))
const isPick = x => (Number.isInteger(x) && x >= 0 && x < 64) || isMove(x) || (typeof x === 'string' && /^[a-z0-9]{1,8}$/.test(x))
export const validSet = k => typeof k === 'string' && Object.hasOwn(SETS, k)
const isReveal = r => plain(r) && validSet(r.set) && typeof r.s === 'string' && SALT.test(r.s)
const plain = x => !!x && typeof x === 'object' && !Array.isArray(x)

// Строгая проверка вида действия. Возвращает чистую копию только из известных полей или null.
export function cleanAct(act) {
  if (typeof act === 'string') act = { m: act }
  if (!plain(act)) return null
  const keys = Object.keys(act).filter(f => act[f] !== undefined), has = f => keys.includes(f)
  // Перенос с доски B идёт вместе с обычным ходом: { t: [id, id?], m }.
  const forms = ['m', 'p', 't', 'r', 'c'].filter(has)
  if (keys.some(f => !FIELDS.includes(f)) || (forms.length !== 1 && !(forms.length === 2 && has('t') && has('m')))) return null
  if (['m', 'r', 'b'].some(f => has(f) && !isMove(act[f]))) return null
  if (has('t') && (!has('m') || !Array.isArray(act.t) || act.t.length < 1 || act.t.length > 2 || !act.t.every(isId))) return null
  if (['c', 'x'].some(f => has(f) && act[f] !== 0 && act[f] !== 1)) return null
  if (has('p') !== has('k') || (has('h') && (![0,2].includes(act.p) || typeof act.h !== 'string' || !HASH.test(act.h)))) return null
  if (has('s') && (!has('p') || typeof act.s !== 'string' || !SALT.test(act.s))) return null
  if (has('reveal') && (!has('p') || !isReveal(act.reveal))) return null
  const out = {}
  for (const f of keys) out[f] = act[f]
  if (has('t')) out.t = [...act.t]
  if (has('p')) {
    const k = act.k
    if (![0, 1, 2].includes(act.p) || !Array.isArray(k) || k.length < 1 || k.length > 16) return null
    for (let i = 0; i < k.length; i++) {
      // Made in Heaven: два допустимых варианта получения и немедленной траты жетона.
      const speedChoice = i === 0 && act.p === 1 && (k[i] === 'gain+' || k[i] === 'refill+')
      if (!isPick(k[i]) && !speedChoice && !(i === 0 && k[0] === null && has('h'))) return null
    }
    out.k = [...k]
    if (has('reveal')) out.reveal = { set: act.reveal.set, s: act.reveal.s }
  }
  if (has('y')) {
    const v = act.y
    if (!plain(v) || Object.keys(v).length !== 2 || !isId(v.id) || typeof v.s !== 'string' || !SALT.test(v.s)) return null
    out.y = { id:v.id, s:v.s }
  }
  if (has('v')) {
    const v = act.v
    if (act.x !== 1 || !plain(v) || Object.keys(v).length !== 2 || !isId(v.id) || typeof v.s !== 'string' || !SALT.test(v.s)) return null
    out.v = { id: v.id, s: v.s }
  }
  return out
}

// Действие без секретов: у скрытой мины нет ни клетки, ни соли.
export function publicAct(act) {
  if (!act || typeof act !== 'object' || !act.h) return act
  const { s, ...rest } = act
  return { ...rest, k: [null, ...act.k.slice(1)] }
}
// Одинаковы ли действия, если не считать секретов и ответа про мину.
export const actKey = x => {
  if (x.uci) return x.uci
  const a = publicAct(x.act)
  return JSON.stringify([a.m, a.p, a.k, a.t, a.r, a.c, a.b, a.h])
}
export const isMine = (m, act) => !!m.power && [0,2].includes(act?.p) && (m.power.sets[turnOf(m)] ?? act.reveal?.set) === 'charge'

export const isPrediction = (m, act) => !!m.power && act?.p === 0 && (m.power.sets[turnOf(m)] ?? act.reveal?.set) === 'foresight'
export const isSecret = (m, act) => isMine(m, act) || (isPrediction(m, act) && typeof act.k[0] !== 'string')

// Ждём раскрытия наборов: ходить нельзя, и время не идёт.
export const needOf = m => (m.power && !m.result && current(m).needReveal) || []
// Часы идут, когда каждый сделал по первому ходу.
const ticking = m => !!m.tc && !m.result && !needOf(m).length && m.moves.length >= 2 && m.turnStart !== null

export function remaining(m, color, now) {
  if (!m.clocks) return null
  const spent = ticking(m) && turnOf(m) === color ? Math.max(0, now - m.turnStart) : 0
  return Math.max(0, m.clocks[color] - spent)
}

export function pause(m, now) {
  if (m.clocks && m.turnStart !== null) {
    const c = turnOf(m)
    m.clocks[c] = remaining(m, c, now)
  }
  m.held = sceneLeft(m, now)
  m.turnStart = null
}
// Сколько мс ещё идёт сцена последнего хода: до её конца часы стоят и ходить нельзя.
export const sceneLeft = (m, now) => (m.turnStart === null ? m.held : Math.max(0, m.turnStart - now))
function startTurn(m, now, grace = 0) { m.turnStart = now + grace; m.held = 0 }
export const bonus = m => (m.tc && m.moves.length >= 2 && !current(m).pos?.blastCheck ? m.tc.inc * 1000 : 0)
export const resume = (m, now) => { if (m.turnStart === null) startTurn(m, now, m.held) }

// То, что о ходе знают обе программы: без клетки мины, нераскрытых наборов и мата, который видит только проигравший.
function publicScene(before, after, rec) {
  if (!after.pos) return { before, after, rec }
  const pos = p => ({ ...p, fx: p.fx.map(f => { if (f.kind !== 'mine' && f.kind !== 'foresight.mark') return f; const { s, ...rest } = f; return { ...rest, pid: null } }) })
  const hide = S => {
    const secret = c => S.hash[c] && !S.shown[c], out = { ...S, pos: pos(S.pos), line: S.line.map(x => ({ ...x, pos: pos(x.pos) })) }
    out.sets = { w: secret('w') ? null : S.sets.w, b: secret('b') ? null : S.sets.b }
    if (['checkmate', 'stalemate'].includes(S.result?.kind) && secret(S.pos.turn)) out.result = null
    return out
  }
  const act = { ...publicAct(rec.act) }, end = hide(after)
  if (act.x === 0) delete act.x
  const cells = after.result && !end.result ? rec.cells.map(x => ({ ...x, text: x.text.replace('#', '+') })) : rec.cells
  return { before: hide(before), after: end, rec: { ...rec, act, cells } }
}
// grace — число или функция ({ before, after, rec }) → мс. При scenes: 'skip' всегда 0.
function graceOf(m, grace, before, after, rec) {
  if (m.scenes !== 'pause') return 0
  const ms = Math.round(typeof grace === 'function' ? grace(publicScene(before, after, rec)) : grace)
  return Number.isFinite(ms) ? Math.min(MAX_GRACE, Math.max(0, ms)) : 0
}

export function finish(m, winner, kind, now) {
  if (m.result) return false
  pause(m, now)
  m.result = { winner, kind }
  return true
}

// reported — остаток времени, который назвал сам соперник. Больше прежнего с добавкой он быть не может.
// В режиме с умениями может вернуть { need: true }: нужен ответ владельца мины, партия не изменена.
// expect — grace, который назвал соперник: при расхождении вернёт { clash: true }, партия не изменена.
export function play(m, uci, now, reported = null, { grace = 0, expect } = {}) {
  if (m.result) return null
  if (m.power) return playPower(m, uci, now, reported, grace, expect)
  const state = current(m), move = C.findMove(state, uci)
  if (!move) return null
  const color = state.turn, san = C.toSan(state, move)
  const next = C.applyMove(state, move), rec = { uci, san, from: move.from, to: move.to, piece: move.piece, captured: move.captured }
  const ms = graceOf(m, grace, state, next, rec)
  if (expect !== undefined && expect !== ms) return { clash: true }
  spend(m, color, now, reported, bonus(m))
  m.states.push(next)
  m.moves.push({ ...rec, clock: m.clocks?.[color] ?? null, grace: ms })
  startTurn(m, now, ms)
  const auto = autoResult(m)
  if (auto) finish(m, auto.winner, auto.kind, now)
  return m.moves.at(-1)
}

function spend(m, color, now, reported, inc) {
  if (!m.clocks) return
  const mine = remaining(m, color, now) + inc, cap = m.clocks[color] + inc
  m.clocks[color] = Number.isFinite(reported) ? Math.min(cap, Math.max(0, reported)) : mine
}

function openSet(m, c, open) {
  m.power.sets[c] = open.set
  m.power.open[c] = open
}

// Раскрытие набора без хода. at — позиция, на которой набор открыт: сразу после неё соперник мог успеть сходить.
// mated — признание мата или пата, движок сверяет его с раскрытым набором. false: раскрытие неверно, партия не изменена.
export function reveal(m, c, { set, s, at = m.moves.length }, now, mated = false) {
  const p = m.power, length = m.moves.length
  if (!p?.hash || p.open[c] || !isReveal({ set, s }) || !Number.isInteger(at) || at < 0 || at > length || at < length - 1) return false
  const first = P.apply(m.states[at], { ...(mated && { mated: true }), reveal: { set, s } })
  if (!first || first.rec.c !== c) return false
  const states = [...m.states.slice(0, at), first.S]
  for (const x of m.moves.slice(at)) {
    const done = P.apply(states.at(-1), x.act)
    if (!done?.S) return false
    states.push(done.S)
  }
  const blocked = needOf(m).length > 0
  m.states = states
  openSet(m, c, { set, s, at })
  if (blocked && m.turnStart !== null) m.turnStart = Math.max(m.turnStart, now)
  const { result } = current(m)
  if (result) {
    pause(m, now)
    m.result = { winner: result.winner, kind: result.kind } // исход на доске важнее объявленного
  }
  settleTime(m)
  return true
}
// Можно ли выиграть по времени, зависит от набора: после раскрытия проверяем заново.
function settleTime(m) {
  if (m.power && m.result?.kind === 'time') { const c = other(turnOf(m)); m.result = { winner: canWin(m, c) ? c : null, kind: 'time' } }
}

function playPower(m, input, now, reported, grace, expect) {
  const act = cleanAct(input), state = current(m)
  const done = act && P.apply(state, act)
  if (!done || done.need) return done ? { need: true, ...(done.y && {y:done.y}) } : null
  const { S, rec } = done, color = turnOf(m)
  // Ответ «мины не было» сохраняем всегда: сопернику он нужен, чтобы переиграть партию.
  const full = act.x === 0 && rec.act.x === undefined ? { ...rec.act, x: 0 } : rec.act
  const ms = graceOf(m, grace, state, S, rec)
  if (expect !== undefined && expect !== ms) return { clash: true }
  // Показ развилки ещё не тратит ход, поэтому и добавки за него нет.
  spend(m, color, now, reported, S.fork && !S.fork.reply ? 0 : bonus(m))
  if (full.reveal && m.power.hash) openSet(m, rec.c, full.reveal)
  m.states.push(S)
  m.moves.push({ ...rec, act: full, san: rec.cells?.map(x => x.text).join(' ') || P.textOf(state, publicAct(full)), clock: m.clocks?.[color] ?? null, grace: ms })
  startTurn(m, now, ms)
  if (S.result) finish(m, S.result.winner, S.result.kind, now)
  return m.moves.at(-1)
}

function autoResult(m) {
  const s = current(m)
  if (!C.legalMoves(s).length) return C.inCheck(s) ? { winner: other(s.turn), kind: 'checkmate' } : { winner: null, kind: 'stalemate' }
  if (C.insufficientMaterial(s)) return { winner: null, kind: 'material' }
  if (s.half >= 100) return { winner: null, kind: 'fifty' }
  const key = C.positionKey(s)
  let seen = 0
  for (let i = m.states.length - 1; i >= m.states.length - 1 - s.half && i >= 0; i -= 2) if (C.positionKey(m.states[i]) === key) seen++
  return seen >= 3 ? { winner: null, kind: 'repetition' } : null
}

// Время вышло. Если у соперника один король, мата ему не поставить: ничья.
export const flag = (m, color, now) => finish(m, canWin(m, other(color)) ? other(color) : null, 'time', now)
function canWin(m, c) {
  const s = current(m)
  if (!m.power) return !C.onlyKing(s, c)
  return !C.onlyKing({ board: P.chars(s.pos) }, c) || P.canRestore(s, c)
}

// Что показать на доске после ply полуходов.
export function view(m, ply = m.moves.length) {
  const s = m.states[ply] ?? current(m), done = m.moves[m.states.indexOf(s) - 1]
  const last = Number.isInteger(done?.from) || Number.isInteger(done?.to) ? { from: done.from ?? null, to: done.to ?? null } : null
  if (!m.power) return { board: s.board, turn: s.turn, check: C.inCheck(s) ? C.kingSquare(s) : null, last, S: null }
  const inCheck = ['w', 'b'].find(c => P.inCheck(s.pos, c))
  return { board: P.chars(s.pos), turn: P.toAct(s), check: inCheck ? P.kingSq(s.pos, inCheck) : null, last, S: s }
}

// Строки таблицы ходов. Одно действие может дать несколько записей (развилка) или ни одной.
export function rows(m) {
  const out = []
  m.moves.forEach((x, i) => {
    for (const { c, text } of m.power ? x.cells ?? [] : [{ c: m.states[i].turn, text: x.san }]) {
      const cell = { ply: i + 1, text }
      if (c === 'w') out.push([cell, null])
      else if (out.length && !out.at(-1)[1]) out.at(-1)[1] = cell
      else out.push([null, cell])
    }
  })
  return out
}

// До какой длины вернётся список, если сторона color попросит вернуть ход. null — вернуть нельзя.
// В режиме с умениями снимаются только обычные ходы: умения, ворота, взрывы и развилку не отменить.
export function undoTo(m, color) {
  if (!m || m.result) return null
  const to = m.moves.length - (turnOf(m) === color ? 2 : 1)
  if (to < 0 || !m.power) return to < 0 ? null : to
  const { fork, side, gift } = current(m)
  if (fork || side || gift || needOf(m).length) return null
  const usual = ({ act, c }, i) => c === (i ? other(color) : color) && typeof act.m === 'string' && !act.m.endsWith('@') && act.b === undefined && act.t === undefined && act.x !== 1
  return m.moves.slice(to).every(usual) ? to : null
}

export function truncate(m, length, now) {
  if (m.result || !Number.isInteger(length) || length < 0 || length >= m.moves.length) return false
  pause(m, now)
  m.moves.length = length
  m.states.length = length + 1
  // Раскрытый набор уже не спрятать: переносим раскрытие на позицию после возврата.
  for (const c of ['w', 'b']) {
    const open = m.power?.open[c]
    if (open?.at > length) { m.power.open[c] = null; reveal(m, c, { set: open.set, s: open.s }, now) }
  }
  startTurn(m, now) // сцена снятого хода уже не нужна
  return true
}

// По сети уходят только хеши и доказанные раскрытия. Раскрытие вместе с умением лежит в самом действии.
function packPower({ sets, unlock, hash, open }) {
  if (!hash) return { sets: { ...sets }, ...(unlock && { unlock: true }) }
  const own = c => (open[c]?.at === undefined ? null : { ...open[c] })
  return { hash: { ...hash }, open: { w: own('w'), b: own('b') } }
}
// open: true оставляет секреты своей мины, такой снимок годится только для своего диска.
export const snapshot = (m, now, { open = false } = {}) => ({
  tc: m.tc, ...(m.power && { power: packPower(m.power) }),
  moves: m.moves.map(x => (!m.power ? x.uci : open ? x.act : publicAct(x.act))), moveClocks: m.moves.map(x => x.clock),
  clocks: m.clocks && { w: remaining(m, 'w', now), b: remaining(m, 'b', now) }, result: m.result,
  ...(m.scenes === 'pause' && { scenes: 'pause', graces: m.moves.map(x => x.grace), held: sceneLeft(m, now) })
})

export const validTc = tc => tc === null || (Number.isFinite(tc?.base) && tc.base > 0 && tc.base <= 86400 && Number.isFinite(tc.inc) && tc.inc >= 0 && tc.inc <= 600)

const isGrace = x => Number.isInteger(x) && x >= 0 && x <= MAX_GRACE
function validScenes({ scenes, graces, held, moves }) {
  if (scenes === undefined || scenes === 'skip') return (graces === undefined || (Array.isArray(graces) && graces.length <= moves.length && graces.every(x => x === 0))) && !held
  if (scenes !== 'pause' || !Array.isArray(graces) || graces.length !== moves.length || !graces.every(isGrace)) return false
  return Number.isFinite(held) && held >= 0 && held <= (graces.at(-1) ?? 0)
}
function validHashed(p) {
  if (!plain(p) || !plain(p.hash) || !plain(p.open) || p.sets !== undefined || p.unlock !== undefined) return false
  const { w, b } = p.hash
  if (![w, b].every(h => typeof h === 'string' && HASH.test(h)) || w === b) return false
  return ['w', 'b'].every(c => p.open[c] === null || (isReveal(p.open[c]) && Number.isInteger(p.open[c].at) && p.open[c].at >= 0))
}
function validPower(p, allowUnlock) {
  if (p === undefined || p === null) return true
  if (!plain(p) || !plain(p.sets) || !validSet(p.sets.w) || !validSet(p.sets.b)) return false
  if (p.hash !== undefined) return false
  return p.unlock === undefined || p.unlock === false || (p.unlock === true && allowUnlock)
}

// Восстанавливает партию, переигрывая каждый ход по правилам. null, если снимок неверный.
// secrets = { хеш: {sq, s, c?} } возвращает свои мины; sealed — снимок от соперника: мины скрыты, вместо наборов хеши.
// known = { w?, b? } — наборы, которые эта программа знает сама.
// grace — функция длительности сцен: каждое значение снимка сверяется с ней. renew — свой диск: значения считаются заново.
// Без grace проверяются только границы.
export function restore(snap, now, secrets = {}, { allowUnlock = false, sealed = false, known = {}, grace = null, renew = false } = {}) {
  const hashed = plain(snap?.power) && snap.power.hash !== undefined
  if (!plain(snap) || !(hashed ? validHashed(snap.power) : validPower(snap.power, allowUnlock)) || (sealed && snap.power && !hashed) || !validTc(snap.tc) || !Array.isArray(snap.moves) || snap.moves.length > 2000 || !validScenes(snap)) return null
  const tc = snap.tc && { base: snap.tc.base, inc: snap.tc.inc }
  const m = createMatch(tc, hashed ? { sets: known, hash: snap.power.hash } : snap.power ?? null, { scenes: snap.scenes })
  const unveil = i => !hashed || ['w', 'b'].every(c => snap.power.open[c]?.at !== i || reveal(m, c, { ...snap.power.open[c] }, now))
  for (const [i, uci] of snap.moves.entries()) {
    if (!unveil(i)) return null
    let act = uci
    if (m.power) {
      act = cleanAct(uci)
      if (!act || (sealed && isSecret(m, act) && !isSealed(act))) return null
      const key = act.h && act.k[0] === null && Object.hasOwn(secrets, act.h) ? secrets[act.h] : null
      if (key && (!key.c || key.c === turnOf(m))) act = { ...act, k: [key.sq, ...act.k.slice(1)], s: key.s }
    }
    const ms = snap.graces?.[i] ?? 0
    const done = play(m, act, now, null, grace ? { grace, ...(!renew && { expect: ms }) } : { grace: ms })
    if (!done || done.need || done.clash) return null
    const c = snap.moveClocks?.[i]
    m.moves[i].clock = Number.isFinite(c) ? c : null
  }
  if (!unveil(snap.moves.length) || (hashed && ['w', 'b'].some(c => snap.power.open[c]?.at > snap.moves.length))) return null
  if (tc) {
    const c = snap.clocks
    if (![c?.w, c?.b].every(x => Number.isFinite(x) && x >= 0)) return null
    m.clocks = { w: c.w, b: c.b }
  }
  m.turnStart = null
  m.held = Math.min(snap.held ?? 0, m.moves.at(-1)?.grace ?? 0)
  if (snap.result && !m.result) {
    const { winner, kind } = snap.result
    if (!RESULT_KINDS.includes(kind) || ![null, 'w', 'b'].includes(winner)) return null
    // Мат, пат и другие исходы «на доске» нельзя просто объявить.
    if (['checkmate', 'stalemate', 'repetition', 'fifty', 'material'].includes(kind)) return null
    m.result = { winner, kind }
    settleTime(m)
  }
  return m
}

export const isSealed = act => !!act.h && act.k[0] === null && act.s === undefined

export function toPgn(m, names = { w: '?', b: '?' }, date = new Date()) {
  const score = !m.result || m.result.kind === 'aborted' ? '*' : m.result.winner === 'w' ? '1-0' : m.result.winner === 'b' ? '0-1' : '1/2-1/2'
  const esc = s => String(s).replace(/[\\"]/g, '\\$&')
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('.')
  const tags = [['Event', 'PawnPawn Whimsical Journeys'], ['Site', '?'], ['Date', day], ['Round', '-'], ['White', names.w], ['Black', names.b], ['Result', score]]
  if (m.tc) tags.push(['TimeControl', `${m.tc.base}+${m.tc.inc}`])
  if (m.power) {
    tags.push(['Variant', `Наборы: ${['w', 'b'].map(c => SETS[m.power.sets[c]]?.name ?? 'скрыт').join(' и ')}`])
    const text = rows(m).map(([w, b], i) => `${i + 1}. ${[w?.text ?? '...', b?.text].filter(Boolean).join(' ')}`).concat(score).join(' ')
    return tags.map(([k, v]) => `[${k} "${esc(v)}"]`).join('\n') + '\n\n' + text + '\n'
  }
  const body = m.moves.map((x, i) => (i % 2 ? '' : i / 2 + 1 + '. ') + x.san).concat(score).join(' ')
  return tags.map(([k, v]) => `[${k} "${esc(v)}"]`).join('\n') + '\n\n' + body + '\n'
}

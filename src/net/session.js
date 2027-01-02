// Протокол партии двух игроков. Не знает, как устроен канал: ему нужны send(), onMessage и onStatus.
// Создатель партии (host) хранит эталон: при расхождении он присылает снимок, гость проверяет его по правилам.
// Режим power: перед партией выбор наборов (фаза draft). Стороны меняются только хешами, партия идёт со скрытыми наборами.
// Набор раскрывается с первым умением, при нехватке материала и в конце партии; раскрытие сверяется с хешем.
// При scenes: 'pause' часы стоят, пока идёт сцена хода. Её длительность (grace) обе стороны считают сами и сверяют.
// Клетка скрытой мины не покидает компьютер владельца: соперник знает лишь хеш и спрашивает об исходе взятия.
import * as M from '../core/match.js'
import { other } from '../core/chess.js'
import { sha256 } from '../core/sha256.js'
import { SET_KEYS } from '../core/sets.js'

export const PROTOCOL = 12
export const ABANDON_MS = 60_000
const FLAG_GRACE_MS = 5_000
const cleanName = s => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 20) : '') || 'Соперник'

const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x)
const isHash = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x)
const isNo = x => Number.isSafeInteger(x) && x > 0
const newSalt = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
// Случайный набор без смещения: байты, которые не делятся поровну, отбрасываются.
export function randomSet() {
  const limit = 256 - 256 % SET_KEYS.length
  for (;;) for (const b of crypto.getRandomValues(new Uint8Array(8))) if (b < limit) return SET_KEYS[b % SET_KEYS.length]
}
const cleanPicks = x => (x === 'random' ? 'random' : 'choose')
const commit = (s, text) => sha256(s + ':' + text)
const onBoard = r => ['checkmate', 'stalemate', 'repetition', 'fifty', 'material'].includes(r?.kind)

export class Session {
  constructor({ role, transport, name, mode = 'classic', picks = 'choose', scenes = 'skip', sceneTime = () => 0, tc = null, hostColor = 'random', saved = null, now = () => performance.now(), random = Math.random }) {
    Object.assign(this, { role, transport, now, random, mode, picks: cleanPicks(picks), scenes: M.cleanScenes(scenes), sceneTime, tc, wish: hostColor, name: cleanName(name) })
    this.listeners = new Set()
    this.match = null
    this.phase = null // null до знакомства, 'draft' во время выбора наборов, 'play' в партии
    this.draft = null
    this.secrets = {} // хеш своей мины → { sq, s, c }
    this.pending = null // ход отправлен, ждём ответ владельца мины
    this.matchNo = 0
    this.hostColor = null
    this.peer = null
    this.connected = false
    this.greeted = false
    this.lostAt = null
    this.left = false
    this.error = null
    this.offers = { mine: null, theirs: null }
    this.score = { host: 0, guest: 0 }
    this.countedNo = 0 // партия, результат которой уже в счёте
    this.counted = null // сам этот результат: раскрытие набора может его уточнить
    this.seen = {} // о чьих наборах уже сообщили интерфейсу
    this.needAt = null // с какого времени ждём раскрытия соперника
    if (saved) this.load(saved)
    transport.onMessage = m => this.receive(m)
    transport.onStatus = up => this.status(up)
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  emit(type, data) { for (const fn of this.listeners) fn(type, data) }

  get color() { return this.hostColor && (this.role === 'host' ? this.hostColor : other(this.hostColor)) }
  // Сколько мс ещё идёт сцена последнего хода. Пока больше нуля, move() возвращает false.
  get sceneLeft() { return this.match && !this.match.result ? M.sceneLeft(this.match, this.now()) : 0 }
  graceField(done) { return this.scenes === 'pause' ? { grace: done.grace } : {} }
  get waiting() { return !!this.pending }
  get myTurn() { return !!this.match && !this.match.result && !this.pending && M.turnOf(this.match) === this.color }
  get canClaim() {
    if (!this.match || this.match.result) return false
    // Соперник молчит про мину или не раскрывает набор.
    if (this.connected) return [this.pending?.at, this.needAt].some(t => t != null && this.now() - t >= ABANDON_MS)
    return this.lostAt !== null && (this.left || this.now() - this.lostAt >= ABANDON_MS)
  }

  // Для своего диска: здесь есть секреты. Сопернику уходит только pack().
  save() {
    if (!this.phase) return null
    const base = { mode: this.mode, phase: this.phase, matchNo: this.matchNo, hostColor: this.hostColor, score: { ...this.score }, scenes: this.scenes, peerName: this.peer?.name ?? 'Соперник' }
    if (this.mode === 'power') Object.assign(base, { picks: this.picks, draft: structuredClone(this.draft), secrets: structuredClone(this.secrets) })
    return this.match ? { snap: M.snapshot(this.match, this.now()), ...base } : { tc: this.tc, ...base }
  }
  load(saved) {
    const mode = saved.mode === 'power' ? 'power' : 'classic', secrets = isObj(saved.secrets) ? saved.secrets : {}
    const base = { mode, picks: cleanPicks(saved.picks), scenes: M.cleanScenes(saved.scenes), secrets, draft: saved.draft ?? null, matchNo: saved.matchNo, hostColor: saved.hostColor, score: saved.score, peer: { name: cleanName(saved.peerName) }, lostAt: this.now() }
    if (mode === 'power' && saved.phase === 'draft') {
      if (saved.draft && M.validTc(saved.tc)) Object.assign(this, base, { phase: 'draft', tc: saved.tc })
      return
    }
    const c = this.role === 'host' ? saved.hostColor : other(saved.hostColor), own = saved.draft?.mine
    const match = M.restore(saved.snap, this.now(), secrets, { known: own ? { [c]: own.set } : {}, grace: this.sceneTime, renew: true })
    if (!match || match.scenes !== base.scenes || (match.power && (!own || match.power.hash?.[c] !== own.h)) || !!match.power !== (mode === 'power')) return
    Object.assign(this, base, { phase: 'play', match, tc: saved.snap.tc, countedNo: saved.snap.result ? saved.matchNo : 0, counted: saved.snap.result ?? null, seen: { ...match.power?.open } })
  }
  send(t, data = {}) { if (this.connected) this.transport.send({ t, n: this.match?.moves.length ?? 0, no: this.matchNo, ...data }) }
  pack() {
    if (!this.phase) return null
    const base = { mode: this.mode, phase: this.phase, matchNo: this.matchNo, hostColor: this.hostColor, score: this.score, scenes: this.scenes, ...(this.mode === 'power' && { picks: this.picks }) }
    const { mine, theirs } = this.draft ?? {}
    if (this.phase === 'draft') return { ...base, tc: this.tc, draft: { mine: mine?.h ?? null, theirs: theirs?.h ?? null } }
    if (this.pending) base.pending = { act: M.publicAct(this.pending.act), clock: this.pending.clock }
    const snap = M.snapshot(this.match, this.now())
    // Мат, который видим только мы, без раскрытия не доказать: соперник узнает о нём вместе с набором.
    if (this.match.power && onBoard(snap.result) && !this.match.power.open[this.color]) snap.result = null
    return { snap, ...base }
  }

  status(up) {
    if (up === this.connected) return
    this.connected = up
    this.greeted = false
    if (up) {
      this.lostAt = null
      this.left = false
      this.send('hello', { v: PROTOCOL, role: this.role, name: this.name, scenes: true, state: this.pack(), ...(this.role === 'host' && { params: { mode: this.mode, tc: this.tc, picks: this.picks, scenes: this.scenes } }) })
    } else {
      this.lostAt = this.now()
      this.offers = { mine: null, theirs: null }
      if (this.match && !this.match.result) M.pause(this.match, this.now())
    }
    this.emit('status')
  }

  receive(m) {
    if (!m || typeof m !== 'object' || !this.connected) return
    if (m.t === 'hello') return this.hello(m)
    if (m.t === 'bye') { this.left = true; return this.emit('left') }
    if (m.t === 'sync') return this.role === 'guest' && this.adopt(m.state, m.fresh === true)
    if (m.t === 'resync') {
      if (this.role !== 'host' || !this.phase) return
      if (this.match && !this.match.result) M.resume(this.match, this.now())
      return this.sendSync()
    }
    if (m.t === 'pick') return this.drafted(m)
    if (m.t === 'reveal') return this.revealed(m)
    if (!this.match) return this.phase === 'draft' ? this.repair() : undefined
    // Сообщение про другую партию или другую позицию значит, что стороны разошлись.
    if (m.no !== this.matchNo || m.n !== this.match.moves.length) return this.repair()
    const foe = other(this.color), now = this.now()
    switch (m.t) {
      case 'move': {
        if (this.match.result || M.turnOf(this.match) !== foe) return this.repair()
        const wait = m.wait === true, done = this.playFoe(this.match.power ? m.act : m.uci, m.clock, wait, wait ? undefined : m.grace ?? null)
        if (!done) return this.repair()
        if (done.clash) return this.fail('state')
        this.offers = { mine: null, theirs: null }
        return this.changed('move')
      }
      case 'mine': return this.answered(m)
      case 'resign': return this.end(foe === 'w' ? 'b' : 'w', 'resign')
      case 'flag':
        if (!this.match.tc || !['w', 'b'].includes(m.color)) return
        if (this.match.power && m.color !== M.turnOf(this.match)) return this.repair()
        if (m.color === this.color && M.remaining(this.match, m.color, now) > 2 * FLAG_GRACE_MS) return this.repair()
        if (M.flag(this.match, m.color, now)) this.changed('end')
        return
      case 'abandon': return this.end(foe, 'abandon')
      case 'offer': return this.offered(m)
      case 'accept': return this.accepted(m)
      case 'decline':
        if (this.offers.mine?.kind === m.kind) { this.offers.mine = null; this.emit('declined', m.kind) }
    }
  }

  hello(m) {
    if (m.v !== PROTOCOL) return this.fail('version')
    if (m.role === this.role) return this.fail('role')
    // Прежние версии не умеют ставить часы на паузу во время сцен.
    if (this.scenes === 'pause' && this.role === 'host' && m.scenes !== true) return this.fail('version')
    this.peer = { name: cleanName(m.name) }
    if (this.role === 'guest') {
      // Условия создателя видны гостю ещё до начала; решает всё равно эталон.
      const p = m.params
      if (!this.phase && isObj(p) && M.validTc(p.tc)) Object.assign(this, { mode: p.mode === 'power' ? 'power' : 'classic', tc: p.tc, picks: cleanPicks(p.picks), scenes: M.cleanScenes(p.scenes) })
      // Повторное приветствие: обрыв заметил только создатель партии, просим эталон заново.
      if (this.greeted) this.send('resync')
      this.greeted = true
      return this.emit('peer')
    }
    if (!this.phase && !(m.state && this.take(m.state))) return this.startMatch()
    if (this.phase === 'draft') this.meetDraft(m.state)
    else if (m.state) this.reconcile(m.state)
    if (this.connected && this.match && !this.match.result) M.resume(this.match, this.now())
    this.tally() // счёт должен попасть в снимок
    const dealt = this.deal()
    this.sendSync()
    this.changed(this.phase === 'draft' ? 'draft' : 'sync', dealt)
    if (this.phase === 'draft') this.settleDraft()
  }

  // Гость мог сделать ход или завершить партию в тот миг, когда пропала связь. Не теряем этого.
  reconcile(state) {
    if (state.matchNo !== this.matchNo || this.match.result?.kind === 'checkmate') return
    const theirs = this.read(state.snap, this.color)
    if (!theirs || theirs.scenes !== this.scenes || !this.sameSets(theirs.power)) return
    const mine = this.match, guest = other(this.hostColor)
    const same = mine.moves.every((x, i) => theirs.moves[i] && M.actKey(theirs.moves[i]) === M.actKey(x))
    // Гость ответил про мину, но ответ пропал при обрыве: берём исход из его записи.
    const p = this.pending, answer = same && p && !mine.result && theirs.moves[mine.moves.length]
    if (answer && M.actKey(answer) === M.actKey(p) && this.finishPending({ ...answer.act, grace: answer.grace })?.act) {
      const c = theirs.clocks?.[guest]
      if (mine.clocks && Number.isFinite(c)) mine.clocks[guest] = Math.min(mine.clocks[guest], c)
      if (p.resign) this.resign()
    }
    const extra = theirs.moves.length - mine.moves.length
    if (!same || extra < 0 || extra > 1) return
    if (mine.result?.kind === 'abandon' && theirs.result?.kind === 'abandon' && mine.result.winner !== theirs.result.winner) {
      // Оба засчитали победу себе: справедливого победителя нет.
      mine.result = { winner: null, kind: 'aborted' }
      return
    }
    if (mine.result) return
    if (M.turnOf(mine) === guest) {
      if (extra === 1) {
        const last = theirs.moves.at(-1)
        this.playFoe(mine.power ? { ...M.publicAct(last.act), x: undefined, v: undefined } : last.uci, theirs.clocks?.[guest])
      } else if (mine.power && isObj(state.pending)) this.playFoe(state.pending.act, state.pending.clock, true)
    }
    const r = theirs.result
    if (!mine.result && r && ((r.kind === 'resign' && r.winner === this.hostColor) || (r.kind === 'abandon' && r.winner === guest))) this.end(r.winner, r.kind)
  }

  // Чужой снимок: свои мины и свой набор подставляем сами.
  read(snap, color) {
    const mine = this.draft?.mine
    return M.restore(snap, this.now(), this.secrets, { sealed: true, known: mine ? { [color]: mine.set } : {}, grace: this.sceneTime })
  }
  sameSets(power) {
    const own = this.match?.power?.hash
    return own ? own.w === power?.hash?.w && own.b === power?.hash?.b : !power
  }

  // Принимает чужое состояние: выбор наборов или партию, которая проходит проверку правилами.
  take(state) {
    if (!isObj(state) || !['w', 'b'].includes(state.hostColor) || !isNo(state.matchNo)) return false
    const { score, matchNo, hostColor } = state, known = !!this.phase
    if (![score?.host, score?.guest].every(Number.isFinite)) return false
    const mode = state.mode === 'power' ? 'power' : 'classic'
    if (known && mode !== this.mode) return false
    // Настройку наборов задаёт создатель один раз, реванш её сохраняет.
    const picks = mode === 'power' ? state.picks : 'choose'
    if (!['choose', 'random'].includes(picks) || (known && picks !== this.picks)) return false
    const scenes = state.scenes ?? 'skip'
    if (!['skip', 'pause'].includes(scenes) || (known && scenes !== this.scenes)) return false
    const base = { mode, picks, scenes, matchNo, hostColor, score: { host: score.host, guest: score.guest } }
    return state.phase === 'draft' ? this.takeDraft(state, base) : this.takeMatch(state, base)
  }
  takeMatch(state, base) {
    const color = this.role === 'host' ? base.hostColor : other(base.hostColor), power = base.mode === 'power'
    let draft = this.draft
    if (power) {
      // Партия обязана продолжать наш выбор: без своего набора и с чужими хешами её не принимаем.
      const hash = state.snap?.power?.hash, { mine, theirs } = draft ?? {}, foe = other(color)
      if (!this.phase || !mine || base.matchNo !== this.matchNo || base.hostColor !== this.hostColor) return false
      if (hash?.[color] !== mine.h || (theirs && hash[foe] !== theirs.h)) return false
      draft = { mine, theirs: theirs ?? { h: hash[foe] } }
    }
    const match = this.read(state.snap, color)
    if (!match || match.scenes !== base.scenes || !!match.power !== power) return false
    const { result } = state.snap
    Object.assign(this, base, { phase: 'play', draft, pending: null, match, tc: match.tc, countedNo: result ? base.matchNo : 0, counted: result ? { winner: result.winner, kind: result.kind } : null })
    return true
  }
  takeDraft(state, base) {
    const d = state.draft
    if (base.mode !== 'power' || !M.validTc(state.tc) || !isObj(d) || ![d.mine, d.theirs].every(h => h === null || isHash(h))) return false
    // Начатую партию нельзя вернуть к выбору наборов, а новый выбор идёт только после итога прошлой.
    if (this.phase && base.matchNo < this.matchNo) return false
    if (this.phase === 'play' && (base.matchNo === this.matchNo || !this.match.result)) return false
    const same = this.phase === 'draft' && base.matchNo === this.matchNo
    if (same && base.hostColor !== this.hostColor) return false
    const tc = state.tc && { base: state.tc.base, inc: state.tc.inc }
    Object.assign(this, base, { phase: 'draft', match: null, pending: null, tc, ...(!same && { draft: { mine: null, theirs: null }, secrets: {}, seen: {} }) })
    return this.noteHash(d.mine)
  }
  adopt(state, fresh) {
    const resign = this.pending?.resign
    if (!this.take(state)) return this.fail('state')
    this.greeted = true // дальше любое приветствие создателя — признак обрыва на его стороне
    this.offers = { mine: null, theirs: null }
    if (this.match && !this.match.result) M.resume(this.match, this.now())
    if (this.phase === 'draft') {
      const dealt = this.deal()
      if (this.draft.mine && state.draft.theirs !== this.draft.mine.h) this.send('pick', { h: this.draft.mine.h })
      this.changed('draft', dealt)
      return this.settleDraft()
    }
    this.changed(fresh ? 'start' : 'sync')
    if (resign) this.resign()
  }
  // После эталона создатель один раз повторяет ход, на который ещё не ответили.
  sendSync(fresh = false) {
    this.send('sync', { state: this.pack(), fresh })
    const p = this.pending
    if (!p || !this.connected) return
    if (p.again) { this.pending = null; M.resume(this.match, this.now()); return this.emit('change') }
    this.pending = null
    M.resume(this.match, this.now())
    p.resign ? this.resign() : this.move(p.act, true)
  }
  repair() { this.role === 'host' ? this.sendSync() : this.send('resync') }
  fail(error) { this.error = error; this.emit('error', error) }
  changed(type, data) {
    this.tally()
    this.news()
    if (type) this.emit(type, data)
    this.emit('change')
  }
  tally() {
    this.showSet()
    this.needAt = M.needOf(this.match ?? {}).includes(other(this.color)) ? this.needAt ?? this.now() : null
    const result = this.match?.result
    if (!result) return
    this.pending = null
    if (this.countedNo !== this.matchNo) this.count(result)
    else if (this.counted && (this.counted.winner !== result.winner || this.counted.kind !== result.kind)) { this.count(this.counted, -1); this.count(result) }
  }
  // Свой набор открывается сам: в конце партии и когда без него не решить, ничья ли по материалу.
  showSet() {
    const m = this.match, mine = this.draft?.mine, c = this.color
    if (!m?.power || !mine || !this.connected || m.power.open[c] || !(m.result || M.needOf(m).includes(c))) return
    const mated = ['checkmate', 'stalemate'].includes(m.result?.kind) && M.turnOf(m) === c
    if (M.reveal(m, c, mine, this.now(), mated)) this.send('reveal', { set: mine.set, s: mine.s, ...(mated && { mated }) })
  }
  revealed(m) {
    const foe = other(this.color), match = this.match
    if (this.phase !== 'play' || !match.power || m.no !== this.matchNo || match.power.open[foe]) return
    if (m.n !== match.moves.length && m.n !== match.moves.length - 1) return this.repair()
    const over = !!match.result
    if (!M.reveal(match, foe, { set: m.set, s: m.s, at: m.n }, this.now(), m.mated === true)) return this.fail('state')
    this.changed(match.result && !over ? 'end' : null)
  }
  // Событие 'reveal' { color, set } — ровно один раз на каждый набор в партии.
  news() {
    const open = this.match?.power?.open
    for (const c of ['w', 'b']) {
      if (!open?.[c] || this.seen[c]) continue
      this.seen[c] = true
      if (c !== this.color) this.draft.theirs.set = open[c].set
      this.emit('reveal', { color: c, set: open[c].set })
    }
  }

  startMatch() {
    this.hostColor = this.matchNo ? other(this.hostColor) : this.wish === 'random' ? (this.random() < 0.5 ? 'w' : 'b') : this.wish
    this.matchNo++
    this.offers = { mine: null, theirs: null }
    this.pending = null
    if (this.mode === 'power') {
      Object.assign(this, { phase: 'draft', match: null, draft: { mine: null, theirs: null }, secrets: {}, seen: {} })
      const dealt = this.deal()
      this.sendSync(true)
      return this.changed('draft', dealt)
    }
    this.begin(M.createMatch(this.tc, null, { scenes: this.scenes }))
  }
  begin(match) {
    this.phase = 'play'
    this.match = match
    M.resume(this.match, this.now())
    this.sendSync(true)
    this.changed('start')
  }

  // --- выбор наборов ---
  pick(set) {
    if (this.phase !== 'draft' || this.picks === 'random' || this.draft.mine || !M.validSet(set)) return false
    this.commitSet(set)
    this.send('pick', { h: this.draft.mine.h })
    this.changed('draft')
    this.settleDraft()
    return true
  }
  commitSet(set) {
    const s = newSalt()
    this.draft.mine = { set, s, h: commit(s, set) }
  }
  // Случайные наборы: свой выпадает сам. Возвращает данные события 'draft' или undefined, если выдавать нечего.
  deal() {
    if (this.phase !== 'draft' || this.picks !== 'random' || this.draft.mine) return
    const set = randomSet()
    this.commitSet(set)
    return { dealt: set }
  }
  // Копия нашего хеша — попытка повторить наш выбор, когда мы его раскроем.
  noteHash(h) {
    if (h === null) return true
    if (!isHash(h) || h === this.draft.mine?.h) return false
    if (this.draft.theirs?.h !== h) this.draft.theirs = { h }
    return true
  }
  drafted(m) {
    if (this.phase !== 'draft' || m.no !== this.matchNo) return
    if (m.h === null || !this.noteHash(m.h)) return this.fail('state')
    this.changed('draft')
    this.settleDraft()
  }
  // Когда у создателя есть оба хеша, он начинает партию. Набор гостя ему неизвестен.
  settleDraft() {
    const { mine, theirs } = this.draft
    if (this.phase !== 'draft' || !mine || !theirs || this.role !== 'host' || !this.connected) return
    const c = this.color, foe = other(c)
    this.begin(M.createMatch(this.tc, { sets: { [c]: mine.set, [foe]: null }, hash: { [c]: mine.h, [foe]: theirs.h } }, { scenes: this.scenes }))
  }
  // Гость вернулся, когда у создателя ещё идёт выбор.
  meetDraft(state) {
    if (!isObj(state) || state.matchNo !== this.matchNo) return
    if (state.phase === 'draft') { if (isHash(state.draft?.mine) && !this.noteHash(state.draft.mine)) this.fail('state') }
    else this.take(state)
  }

  end(winner, kind) {
    if (M.finish(this.match, winner, kind, this.now())) { this.offers = { mine: null, theirs: null }; this.changed('end') }
  }
  count(result, sign = 1) {
    this.countedNo = this.matchNo
    this.counted = { ...result }
    const { winner, kind } = result
    if (kind === 'aborted') return
    if (winner === null) { this.score.host += 0.5 * sign; this.score.guest += 0.5 * sign }
    else this.score[winner === this.hostColor ? 'host' : 'guest'] += sign
  }

  // --- действия игрока ---
  move(input, again = false) {
    if (!this.connected || !this.myTurn) return false
    const m = this.match, n = m.moves.length
    if (!again && this.sceneLeft > 0) return false
    let act = input
    if (m.power) {
      act = M.cleanAct(input)
      if (!act) return false
      // Первое умение раскрывает набор.
      delete act.reveal
      const mine = this.draft?.mine
      if (act.p !== undefined && mine && !m.power.open[this.color]) act.reveal = { set: mine.set, s: mine.s }
      if (M.isPrediction(m, act) && typeof act.k[0] === 'string') {
        act.s = M.current(m).pos.fx.find(f => f.owner === this.color && f.kind === 'foresight.mark')?.s
      }
      if (M.isSecret(m, act) && !(act.h && act.s)) act = this.hideTarget(act)
      if (!act) return false
    }
    const done = M.play(m, act, this.now(), null, { grace: this.sceneTime })
    if (!done) return false
    if (act.h && act.s) this.secrets[act.h] = { sq: act.k[0], s: act.s, c: this.color }
    this.offers = { mine: null, theirs: null }
    if (done.need) {
      if (done.y) act = { ...act, y:done.y }
      // Часы останавливаются сейчас: ожидание ответа не должно тратить наше время.
      M.pause(m, this.now())
      const clock = m.clocks ? m.clocks[this.color] + M.bonus(m) : null
      this.pending = { act, clock, at: this.now(), resign: false, again }
      this.send('move', { n, act: M.publicAct(act), clock, wait: true })
      this.emit('change')
      return true
    }
    this.send('move', { n, ...(m.power ? { act: M.publicAct(done.act) } : { uci: act }), clock: m.clocks?.[this.color] ?? null, ...this.graceField(done) })
    this.changed('move')
    return true
  }
  hideTarget(act) {
    const id = M.current(this.match).pos.at[act.k[0]] || (M.isMine(this.match,act) && act.p === 0 ? 'q'+act.k[0] : null)
    if (!id) return null
    const s = newSalt()
    return { ...act, s, h: commit(s, id) }
  }
  // Ход соперника. Если он взял бывшую пешку при нашей мине, отвечаем, сработала ли она.
  // expect — grace из сообщения; { clash: true } — он не совпал с нашим расчётом.
  playFoe(raw, clock, wait = false, expect) {
    const m = this.match, n = m.moves.length, opts = { grace: this.sceneTime, ...(this.scenes === 'pause' && expect !== undefined && { expect }) }
    if (!m.power) return M.play(m, raw, this.now(), clock, opts)
    const act = M.cleanAct(raw)
    // Исход взятия решает владелец мины, поэтому чужие x, v и открытая мина не принимаются.
    if (!act || act.x !== undefined || (act.s && !M.isPrediction(m, act)) || (M.isSecret(m, act) && !M.isSealed(act))) return null
    let done = M.play(m, act, this.now(), clock, opts)
    // Своя мина без сохранённой клетки уже не может сработать.
    if (done?.need) done = M.play(m, { ...act, x: 0 }, this.now(), clock, opts)
    if (!done || done.need) return null
    if (done.clash) return done
    if (wait || done.act.x !== undefined) {
      done.act = { ...done.act, x: done.act.x ?? 0 }
      this.send('mine', { n, x: done.act.x, v: done.act.v ?? null, ...this.graceField(done) })
    }
    return done
  }
  finishPending({ x, v, grace }) {
    const p = this.pending
    this.pending = null
    if (x !== 0 && x !== 1) return null
    const done = M.play(this.match, { ...p.act, x, ...(x === 1 && { v }) }, this.now(), p.clock, { grace: this.sceneTime, ...(this.scenes === 'pause' && { expect: grace ?? null }) })
    return done && !done.need ? done : null
  }
  answered(m) {
    const p = this.pending
    const done = p && this.finishPending(m)
    if (!done) return this.repair()
    if (done.clash) return this.fail('state')
    this.offers = { mine: null, theirs: null }
    this.changed('move')
    if (p.resign) this.resign()
  }
  resign() {
    if (!this.match || this.match.result) return
    // Соперник уже видит наш ход: сдаёмся сразу после его ответа.
    if (this.pending && this.connected) { this.pending.resign = true; return }
    this.send('resign')
    this.end(other(this.color), 'resign')
  }
  claim() { if (this.canClaim) this.end(this.color, 'abandon') }

  canTakeback() {
    return this.pending ? null : M.undoTo(this.match, this.color)
  }
  offer(kind) {
    if (!this.connected || !this.match || this.offers.mine || this.pending) return false
    if (this.offers.theirs?.kind === kind) return this.accept()
    if (kind === 'rematch' ? !this.match.result : this.match.result) return false
    const to = kind === 'takeback' ? this.canTakeback() : undefined
    if (to === null) return false
    this.offers.mine = { kind, to }
    this.send('offer', { kind, to })
    this.emit('change')
    return true
  }
  offered({ kind, to }) {
    const m = this.match, over = !!m.result
    if (kind === 'rematch' ? !over : over || !['draw', 'takeback'].includes(kind)) return
    if (kind === 'takeback') {
      const real = this.pending ? null : M.undoTo(m, other(this.color))
      if (real === null || to !== real) return
    }
    if (this.offers.mine?.kind === kind && kind !== 'takeback') return this.settle(kind)
    this.offers.theirs = { kind, to }
    this.emit('offer', kind)
    this.emit('change')
  }
  accept() {
    const o = this.offers.theirs
    if (!o || !this.connected || this.pending) return false
    // Позиция могла измениться: сверяемся с правилами ещё раз.
    if (o.kind === 'takeback' && M.undoTo(this.match, other(this.color)) !== o.to) {
      this.offers.theirs = null
      this.emit('change')
      return false
    }
    this.send('accept', { kind: o.kind })
    this.settle(o.kind, o.to)
    return true
  }
  accepted({ kind }) {
    const o = this.offers.mine
    if (o?.kind !== kind) return
    if (kind === 'takeback' && this.canTakeback() !== o.to) return this.repair()
    this.settle(kind, o.to)
  }
  decline() {
    const o = this.offers.theirs
    if (!o) return
    this.offers.theirs = null
    this.send('decline', { kind: o.kind })
    this.emit('change')
  }
  settle(kind, to) {
    this.offers = { mine: null, theirs: null }
    if (kind === 'draw') this.end(null, 'agreement')
    else if (kind === 'takeback') { M.truncate(this.match, to, this.now()); this.changed('takeback') }
    else if (this.role === 'host') this.startMatch()
  }

  // Вызывается часто: следит за флажками обеих сторон.
  tick() {
    const m = this.match
    if (!m?.tc || m.result || !this.connected || this.pending) return
    const now = this.now(), c = M.turnOf(m)
    if (M.remaining(m, c, now) > 0) return
    if (c !== this.color && now - m.turnStart < m.clocks[c] + FLAG_GRACE_MS) return
    this.send('flag', { color: c })
    if (M.flag(m, c, now)) this.changed('end')
  }

  leave() {
    this.send('bye')
    this.listeners.clear()
    this.transport.close?.()
  }
}

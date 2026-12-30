// Канал WebRTC между двумя игроками и поиск случайного соперника. Ретрансляторы нужны только для знакомства.
import { joinRoom, getRelaySockets, createUserIdentity, exportUserIdentity, importUserIdentity } from 'trystero'
import { APP_ID, RELAYS, turnServers } from './config.js'
import { parseCandidate, maskIp } from './diag.js'

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // без похожих 0/O, 1/I/L
const BEAT_MS = 2500
const SILENCE_MS = 9000

export const normalizeCode = s => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
export const validCode = s => s.length === 8 && [...s].every(c => ALPHABET.includes(c))
export const prettyCode = c => c.slice(0, 4) + '-' + c.slice(4)
export function newCode() {
  let out = ''
  while (out.length < 8) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && out.length < 8) out += ALPHABET[b % 31]
  return out
}
export const newIdentity = async () => exportUserIdentity(await createUserIdentity())

// Для проверок на одном компьютере ретранслятор можно подменить: ?relay=ws://127.0.0.1:7777
const localRelay = new URLSearchParams(location.search).get('relay')
const relays = localRelay && /^ws:\/\/127\.0\.0\.1:\d+$/.test(localRelay) ? [localRelay] : RELAYS
const config = (kind, extra) => {
  const turn = turnServers(), Watched = watchedPc(kind)
  return {
    appId: APP_ID,
    ...(turn.length && { turnConfig: turn }),
    ...(Watched && { rtcPolyfill: Watched }),
    relayConfig: { warnOnRelayFailure: false, ...(relays.length && { urls: relays }) },
    ...extra
  }
}
export const relaysOnline = () => Object.values(getRelaySockets()).some(s => s?.readyState === 1)

// Журнал ICE: что происходило с последними соединениями. Только наблюдает, само соединение не трогает.
const ICE_KEEP = 8, ICE_EVENTS = 80
const iceLog = []
export const getIceLog = () => iceLog.map(({ seen, ...r }) => structuredClone(r))
const count = () => ({ host: 0, srflx: 0, prflx: 0, relay: 0 })
function watchedPc(kind) {
  const Base = globalThis.RTCPeerConnection
  if (typeof Base !== 'function') return null
  return class extends Base {
    constructor(cfg, ...rest) {
      super(cfg, ...rest)
      const t0 = performance.now(), rec = {
        kind, at: new Date().toISOString(), turn: (cfg?.iceServers ?? []).some(s => [s.urls].flat().some(u => /^turns?:/i.test(u))),
        local: count(), remote: count(), seen: {}, events: [], pair: null, pairs: null, result: 'идёт'
      }
      iceLog.push(rec); if (iceLog.length > ICE_KEEP) iceLog.shift()
      const note = (type, value) => { if (rec.events.length < ICE_EVENTS) rec.events.push({ ms: Math.round(performance.now() - t0), type, value }) }
      const add = (side, line) => {
        const c = parseCandidate(line)
        if (!c || rec.seen[side + c.key]) return
        rec.seen[side + c.key] = 1
        rec[side][c.type] = (rec[side][c.type] ?? 0) + 1
        note(side === 'local' ? 'свой кандидат' : 'кандидат соперника', `${c.type} ${c.protocol} ${maskIp(c.address)}`)
      }
      this._iceAdd = add
      const stats = async final => {
        try {
          const r = await this.getStats(), all = new Map([...r.values()].map(x => [x.id, x]))
          const pairs = [...all.values()].filter(x => x.type === 'candidate-pair')
          rec.pairs = { tried: pairs.length, ok: pairs.filter(p => p.state === 'succeeded').length, failed: pairs.filter(p => p.state === 'failed').length }
          const tr = [...all.values()].find(x => x.type === 'transport' && x.selectedCandidatePairId)
          const sel = all.get(tr?.selectedCandidatePairId) ?? pairs.find(p => p.nominated && p.state === 'succeeded')
          if (sel) {
            const l = all.get(sel.localCandidateId), rm = all.get(sel.remoteCandidateId)
            rec.pair = { local: l?.candidateType ?? '?', remote: rm?.candidateType ?? '?', protocol: l?.protocol ?? '?', relayProtocol: l?.relayProtocol ?? null, rtt: sel.currentRoundTripTime != null ? Math.round(sel.currentRoundTripTime * 1000) : null }
          } else if (final) rec.pair = null
        } catch {}
      }
      let was = false
      const up = () => { if (!was) { was = true; rec.connectedMs = Math.round(performance.now() - t0); stats() } rec.result = 'соединились' }
      const down = () => { rec.result = was ? 'связь оборвалась' : 'ни одна пара не прошла'; if (!was) stats(true) }
      this.addEventListener('icecandidate', e => { if (e.candidate?.candidate) add('local', e.candidate.candidate) })
      this.addEventListener('icecandidateerror', e => note('ошибка сервера', `${e.errorCode} ${String(e.url ?? '').replace(/\?.*/, '')} ${e.errorText ?? ''}`.trim()))
      this.addEventListener('icegatheringstatechange', () => note('сбор кандидатов', this.iceGatheringState))
      this.addEventListener('iceconnectionstatechange', () => {
        const st = this.iceConnectionState
        note('ICE', st)
        if (st === 'connected' || st === 'completed') up()
        if (st === 'failed') down()
      })
      this.addEventListener('connectionstatechange', () => {
        const st = this.connectionState
        note('соединение', st)
        if (st === 'connected') up()
        if (st === 'failed') down()
        if (st === 'closed' && rec.result === 'идёт') rec.result = 'закрыто до соединения'
      })
      const close = this.close
      this.close = (...a) => { if (rec.result === 'идёт') rec.result = 'закрыто до соединения'; note('соединение', 'закрыто'); return close.apply(this, a) }
    }
    setRemoteDescription(d, ...rest) {
      for (const line of String(d?.sdp ?? '').split(/\r?\n/)) if (line.startsWith('a=candidate:')) this._iceAdd?.('remote', line.slice(2))
      return super.setRemoteDescription(d, ...rest)
    }
    addIceCandidate(c, ...rest) {
      const line = typeof c === 'string' ? c : c?.candidate
      if (line) this._iceAdd?.('remote', line)
      return super.addIceCandidate(c, ...rest)
    }
  }
}

export class Channel {
  onMessage = () => {}
  onStatus = () => {}
  onProblem = () => {}

  // Место за столом закреплено за ключом игрока: посторонний с тем же кодом не сядет вместо соперника.
  constructor({ code, identity, peerId = null }) {
    this.peerId = peerId
    this.up = false
    this.closed = false
    this.seen = 0
    this.room = joinRoom(config('table', { password: code, maxUsers: 2, identity: async () => importUserIdentity(identity) }), 'table-' + code)
    this.data = this.room.makeAction('game')
    this.beat = this.room.makeAction('beat')
    this.data.onMessage((m, { userId }) => { if (this.accepts(userId)) { this.alive(); this.onMessage(m) } })
    this.beat.onMessage((_, { userId }) => { if (this.accepts(userId)) this.alive() })
    this.room.onUserJoin(({ userId }) => { if (this.accepts(userId)) this.alive() }, { replay: true })
    this.room.onUserLeave(({ userId }) => { if (userId === this.peerId) this.set(false) })
    this.room.onError(e => {
      if (this.closed || this.up) return
      if (e.code !== 'room-full' || !Object.keys(this.room.getPeers()).length) this.onProblem(e.code)
    })
    this.timer = setInterval(() => {
      if (!this.peerId || !(this.peerId in this.room.getUsers())) return
      this.beat.send(1, { target: this.peerId }).catch(() => {})
      if (this.up && performance.now() - this.seen > SILENCE_MS) this.set(false)
    }, BEAT_MS)
  }
  accepts(userId) {
    if (this.closed) return false
    this.peerId ??= userId
    return userId === this.peerId
  }
  alive() { this.seen = performance.now(); this.set(true) }
  set(up) { if (up !== this.up && !this.closed) { this.up = up; this.onStatus(up) } }
  send(m) { this.data.send(m, { target: this.peerId }).catch(() => {}) }
  close() {
    if (this.closed) return
    this.closed = true
    clearInterval(this.timer)
    // Даём прощальному сообщению уйти до закрытия канала.
    this.done = new Promise(r => setTimeout(r, 300)).then(() => this.room.leave()).catch(() => {})
  }
}

// Комната ожидания для одного контроля времени. Из каждой пары предлагает тот, чей номер меньше.
export class Lobby {
  constructor({ key, onPair, onCount = () => {} }) {
    Object.assign(this, { onPair, onCount, state: 'free', self: null, closed: false, tried: new Map() })
    this.room = joinRoom(config('lobby', { identity: 'none' }), 'lobby-' + key)
    this.act = this.room.makeAction('pair')
    this.act.onMessage((m, { peerId }) => this.receive(m, peerId))
    this.room.onPeerJoin(() => this.look(), { replay: true })
    this.room.onPeerLeave(({ peerId }) => { if (this.target === peerId) this.free(); this.look() })
    this.room.getSelf().then(s => { this.self = s.peerId; this.look() }).catch(() => {})
    this.timer = setInterval(() => this.look(), 1500)
  }
  look() {
    if (this.closed) return
    const peers = Object.keys(this.room.getPeers()), now = performance.now()
    this.onCount(peers.length)
    if (this.state !== 'free' || !this.self) return
    const target = peers.filter(p => p > this.self && !(this.tried.get(p) > now)).sort()[0]
    if (!target) return
    Object.assign(this, { state: 'asking', target, code: newCode() })
    this.send({ t: 'ask', code: this.code }, target)
    this.wait = setTimeout(() => { this.tried.set(target, performance.now() + 5000); this.free() }, 5000)
  }
  free() { clearTimeout(this.wait); this.target = null; if (this.state === 'asking') this.state = 'free' }
  receive(m, from) {
    if (this.closed) return
    if (m?.t === 'ask' && typeof m.code === 'string' && validCode(m.code)) {
      if (this.state !== 'free') return this.send({ t: 'busy' }, from)
      this.state = 'paired'
      this.send({ t: 'yes', code: m.code }, from)
      return this.finish('guest', m.code)
    }
    if (from !== this.target) return
    if (m?.t === 'yes' && m.code === this.code) { clearTimeout(this.wait); this.state = 'paired'; this.finish('host', m.code) }
    else if (m?.t === 'busy') { this.tried.set(from, performance.now() + 3000); this.free() }
  }
  send(m, target) { this.act.send(m, { target }).catch(() => {}) }
  finish(role, code) { this.onPair({ role, code }); this.close() }
  close() {
    if (this.closed) return
    this.closed = true
    clearInterval(this.timer)
    clearTimeout(this.wait)
    setTimeout(() => this.room.leave().catch(() => {}), 500)
  }
}

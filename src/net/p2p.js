// Канал WebRTC между двумя игроками и поиск случайного соперника. Ретрансляторы нужны только для знакомства.
import { joinRoom, getRelaySockets, createUserIdentity, exportUserIdentity, importUserIdentity } from 'trystero'
import { APP_ID, TURN, RELAYS } from './config.js'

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
const config = extra => ({
  appId: APP_ID,
  ...(TURN.length && { turnConfig: TURN }),
  relayConfig: { warnOnRelayFailure: false, ...(relays.length && { urls: relays }) },
  ...extra
})
export const relaysOnline = () => Object.values(getRelaySockets()).some(s => s?.readyState === 1)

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
    this.room = joinRoom(config({ password: code, maxUsers: 2, identity: async () => importUserIdentity(identity) }), 'table-' + code)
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
    this.room = joinRoom(config({ identity: 'none' }), 'lobby-' + key)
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

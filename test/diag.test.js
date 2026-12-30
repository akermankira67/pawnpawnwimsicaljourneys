import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parseCandidate, maskIp, maskText, hostKind, natType, judgeWebrtc, judgeRelays, judgeStun, judgeNat, judgeUdp, judgeTurn, judgeLan,
  conclude, formatReport, describePair, STUN
} from '../src/net/diag.js'
import { setTurn, getTurn, turnServers, cleanTurn } from '../src/net/config.js'

const cand = (type, addr, port, extra = '') => parseCandidate(`candidate:1 1 udp 100 ${addr} ${port} typ ${type}${extra}`)
const [A, B] = STUN

test('разбор кандидатов', () => {
  const c = parseCandidate('a=candidate:842163049 1 udp 1677729535 203.0.113.7 61234 typ srflx raddr 192.168.1.5 rport 54321 generation 0 network-cost 999')
  assert.equal(c.type, 'srflx'); assert.equal(c.address, '203.0.113.7'); assert.equal(c.port, 61234)
  assert.equal(c.raddr, '192.168.1.5'); assert.equal(c.rport, 54321); assert.equal(c.family, 'ipv4'); assert.equal(c.protocol, 'udp')
  const m = parseCandidate('candidate:1 1 udp 2122260223 4b1f3c2e-aaaa-bbbb-cccc-123456789abc.local 50000 typ host generation 0')
  assert.equal(m.family, 'mdns'); assert.equal(m.type, 'host')
  const t = parseCandidate('candidate:3 1 tcp 1518280447 192.168.1.5 9 typ host tcptype active')
  assert.equal(t.protocol, 'tcp'); assert.equal(t.tcptype, 'active')
  assert.equal(parseCandidate('candidate:1 1 udp 1 2a00:1450:4010:c05::64 3478 typ relay raddr 1.2.3.4 rport 5').family, 'ipv6')
  assert.equal(parseCandidate('мусор'), null); assert.equal(parseCandidate(''), null)
})

test('маскировка адресов', () => {
  assert.equal(maskIp('203.0.113.77'), '203.0.x.x')
  assert.equal(maskIp('2a00:1450:4010:c05::64'), '2a00:1450:…')
  assert.equal(maskIp('abc.local'), 'скрыт браузером')
  const t = maskText('адрес 26.17.200.3 и 2a02:6b8:0:1::5, время 08:31:22, ход 12:34')
  assert.ok(!t.includes('200.3') && !t.includes('::5'))
  assert.ok(t.includes('26.17.x.x') && t.includes('08:31:22') && t.includes('12:34'))
})

test('виды локальных адресов', () => {
  assert.equal(hostKind('26.12.3.4'), 'radmin'); assert.equal(hostKind('25.1.2.3'), 'hamachi'); assert.equal(hostKind('100.101.1.1'), 'cgnat')
  assert.equal(hostKind('192.168.0.2'), 'lan'); assert.equal(hostKind('172.20.0.1'), 'lan'); assert.equal(hostKind('8.8.8.8'), 'public')
  assert.equal(hostKind('x.local'), 'hidden'); assert.equal(hostKind('2a00::1'), 'public6'); assert.equal(hostKind('fe80::1'), 'link')
})

test('NAT: обычный, симметричный, неизвестный, нет ответа', () => {
  const host = cand('host', '192.168.1.5', 50000)
  const s1 = cand('srflx', '203.0.113.7', 61000, ' raddr 192.168.1.5 rport 50000')
  const s2 = cand('srflx', '203.0.113.7', 61999, ' raddr 192.168.1.5 rport 50000')
  const per = { [A]: [cand('srflx', '203.0.113.7', 1)], [B]: [cand('srflx', '203.0.113.7', 2)] }
  assert.equal(natType({ combined: [host, s1], perServer: per }).type, 'cone')
  assert.deepEqual(natType({ combined: [host, s1, s2], perServer: per }), { type: 'symmetric', sure: true })
  // Внутренние адреса скрыты: два внешних порта при одной сети — похоже на симметричный.
  const hid = x => ({ ...x, raddr: '0.0.0.0', rport: 0 })
  assert.deepEqual(natType({ combined: [cand('host', 'a.local', 1), hid(s1), hid(s2)], perServer: per }), { type: 'symmetric', sure: false })
  assert.equal(natType({ combined: [cand('host', 'a.local', 1), cand('host', 'b.local', 2), hid(s1), hid(s2)], perServer: per }).type, 'unknown')
  // Разные внешние адреса у разных серверов — пул адресов провайдера.
  assert.equal(natType({ combined: [host, s1], perServer: { [A]: [cand('srflx', '203.0.113.7', 1)], [B]: [cand('srflx', '198.51.100.9', 2)] } }).why, 'pool')
  assert.equal(natType({ combined: [host, s1], perServer: { [A]: per[A], [B]: [] } }).type, 'unknown')
  assert.equal(natType({ combined: [host], perServer: { [A]: [], [B]: [] } }).type, 'none')
})

const relaysOk = judgeRelays([{ url: 'wss://a', ok: true, ms: 120 }, { url: 'wss://b', ok: true, ms: 90 }, { url: 'wss://c', ok: false, error: 'нет ответа' }])
const base = (over = {}) => {
  const steps = {
    webrtc: judgeWebrtc({ ok: true }), relays: relaysOk,
    stun: judgeStun({ perServer: { [A]: [cand('srflx', '203.0.113.7', 1)], [B]: [cand('srflx', '203.0.113.7', 2)] }, combined: [] }),
    nat: judgeNat({ type: 'cone' }), udp: judgeUdp({ stunOk: true, relaysOk: true }), turn: judgeTurn({ configured: false }, false),
    lan: judgeLan([cand('host', '192.168.1.5', 1)]), ...over
  }
  return Object.values(steps)
}

test('вывод: всё в порядке', () => {
  const v = conclude(base())
  assert.equal(v.status, 'ok'); assert.match(v.cause, /помех не видно/)
  assert.match(relaysOk.text, /2 из 3/)
})

test('вывод: симметричный NAT без TURN и с работающим TURN', () => {
  const nat = judgeNat({ type: 'symmetric', sure: true })
  assert.equal(nat.status, 'fail')
  const v = conclude(base({ nat, turn: judgeTurn({ configured: false }, true) }))
  assert.equal(v.status, 'fail'); assert.match(v.cause, /симметричный NAT/); assert.match(v.advice, /TURN/)
  assert.equal(judgeTurn({ configured: false }, true).status, 'warn')
  assert.equal(conclude(base({ nat, turn: judgeTurn({ configured: true, ok: true, ms: 300, details: [] }) })).status, 'ok')
})

test('вывод: UDP заблокирован', () => {
  const stun = judgeStun({ perServer: { [A]: [], [B]: [] }, combined: [cand('host', '192.168.1.5', 1)] })
  assert.equal(stun.status, 'fail')
  const udp = judgeUdp({ stunOk: false, relaysOk: true })
  assert.equal(udp.status, 'fail')
  const v = conclude(base({ stun, nat: judgeNat({ type: 'none' }), udp }))
  assert.equal(v.status, 'fail'); assert.match(v.cause, /блокирует UDP/)
  // Нет интернета вовсе — причина в ретрансляторах, а не в UDP.
  const off = conclude(base({ relays: judgeRelays([{ url: 'wss://a', ok: false, error: 'x' }]), stun, udp: judgeUdp({ stunOk: false, relaysOk: false }) }))
  assert.match(off.cause, /серверами знакомства/)
})

test('вывод: TURN не работает', () => {
  const bad = judgeTurn({ configured: true, ok: false, errors: [{ code: 401, url: 'turn:x', text: 'Unauthorized' }], details: [] })
  assert.equal(bad.status, 'fail'); assert.match(bad.text, /неверное имя или пароль/)
  assert.match(judgeTurn({ configured: true, ok: false, errors: [{ code: 701 }], details: [] }).text, /не отвечает/)
  const v = conclude(base({ turn: bad }))
  assert.equal(v.status, 'fail'); assert.match(v.cause, /TURN/)
})

test('вывод: VPN найден, журнал попытки', () => {
  const lan = judgeLan([cand('host', '26.11.22.33', 1), cand('host', '192.168.1.5', 2)])
  assert.equal(lan.status, 'info'); assert.match(lan.text, /Radmin VPN/)
  assert.ok(lan.details.every(d => !/22\.33|1\.5\b/.test(d)))
  assert.equal(judgeLan([cand('host', 'a.local', 1)]).status, 'skip')
  const failed = [{ kind: 'table', at: '2026-12-29T10:00:00.000Z', result: 'ни одна пара не прошла', pair: null, local: { host: 1, srflx: 1 }, remote: { host: 1, srflx: 1 }, events: [] }]
  const v = conclude(base({ lan }), failed)
  assert.equal(v.status, 'warn'); assert.match(v.cause, /ни одна пара/)
  assert.match(describePair({ local: 'host', remote: 'host', protocol: 'udp', rtt: 4 }), /локальной сети или VPN/)
  assert.match(describePair({ local: 'relay', remote: 'srflx', protocol: 'udp' }), /TURN/)
})

test('отчёт без полных адресов', () => {
  const steps = base({ lan: judgeLan([cand('host', '26.11.22.33', 1)]) })
  const log = [{ kind: 'table', at: '2026-12-29T10:00:00.000Z', result: 'соединились', connectedMs: 1500, pair: { local: 'host', remote: 'host', protocol: 'udp', rtt: 3 }, pairs: { tried: 4, ok: 1, failed: 0 }, local: { host: 2 }, remote: { host: 1 },
    events: [{ ms: 10, type: 'свой кандидат', value: 'host udp 26.11.22.33' }, { ms: 900, type: 'ICE', value: 'connected' }] }]
  const text = formatReport({ at: '2026-12-29T10:00:00.000Z', steps, verdict: conclude(steps), iceLog: log })
  assert.ok(!text.includes('22.33')); assert.ok(text.includes('26.11.x.x'))
  assert.match(text, /Скорее всего, причина:/); assert.match(text, /Партия, 10:00:00 UTC: соединились за 1\.5 с/)
  assert.ok(!/undefined|false|null/.test(text))
})

test('свой TURN: проверка ввода и подстановка в iceServers', () => {
  assert.deepEqual(turnServers(), [])
  assert.deepEqual(cleanTurn({ urls: 'http://x' }), [])
  assert.deepEqual(setTurn({ urls: ' turn:t.example.com:3478  turns:t.example.com:443 ', username: ' u ', credential: 'p' }),
    [{ urls: ['turn:t.example.com:3478', 'turns:t.example.com:443'], username: 'u', credential: 'p' }])
  assert.equal(turnServers()[0].urls.length, 2)
  getTurn()[0].urls.push('turn:evil'); assert.equal(turnServers()[0].urls.length, 2)
  setTurn(null); assert.deepEqual(turnServers(), [])
})

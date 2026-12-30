// Проверка сети: почему два компьютера не соединяются. Выводы по-русски, адреса в отчёте замаскированы.
// Разбор кандидатов и вывод причин — чистые функции (их проверяют тесты), сбор данных — в runDiagnostics.
import { defaultRelayUrls } from 'trystero'
import { getRelays } from '@trystero-p2p/core'
import { APP_ID, RELAYS, getTurn, cleanTurn } from './config.js'

// Те же серверы STUN, что библиотека использует в игре.
export const STUN = ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478']
const T = { webrtc: 4000, relay: 6000, stun: 7000, turn: 9000 }

// ---------- адреса ----------
const V4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
export const familyOf = ip => (V4.test(ip) ? 'ipv4' : /\.local$/i.test(ip) ? 'mdns' : ip.includes(':') ? 'ipv6' : 'other')
export function maskIp(ip) {
  ip = String(ip ?? '')
  const m = ip.match(V4)
  if (m) return `${m[1]}.${m[2]}.x.x`
  if (/\.local$/i.test(ip)) return 'скрыт браузером'
  if (ip.includes(':')) return ip.split('::')[0].split(':').filter(Boolean).slice(0, 2).join(':') + ':…'
  return ip
}
// На случай, если адрес попал в текст: IPv4 целиком и IPv6 из нескольких групп.
export const maskText = s => String(s)
  .replace(/\b(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}\b/g, '$1.$2.x.x')
  .replace(/[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}/gi, m => (/^\d{1,2}:\d{2}:\d{2}$/.test(m) || !(m.includes('::') || m.split(':').length >= 5) ? m : maskIp(m)))

export function hostKind(ip) {
  const fam = familyOf(ip)
  if (fam === 'mdns') return 'hidden'
  if (fam === 'ipv6') return /^f[cd]/i.test(ip) ? 'lan' : /^fe[89ab]/i.test(ip) ? 'link' : ip === '::1' ? 'loop' : 'public6'
  if (fam !== 'ipv4') return 'other'
  const [a, b] = ip.split('.').map(Number)
  if (a === 26) return 'radmin'
  if (a === 25) return 'hamachi'
  if (a === 100 && b >= 64 && b < 128) return 'cgnat' // Tailscale или общий адрес провайдера
  if (a === 10 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168)) return 'lan'
  if (a === 169 && b === 254) return 'link'
  if (a === 127) return 'loop'
  return 'public'
}
const KIND_NAME = {
  radmin: 'Radmin VPN', hamachi: 'Hamachi', cgnat: 'Tailscale или общий адрес провайдера (CGNAT)', lan: 'домашняя сеть или VPN',
  public: 'внешний адрес прямо на компьютере', public6: 'IPv6 из интернета', link: 'служебный адрес', loop: 'сам компьютер', hidden: 'скрыт браузером', other: 'другой'
}

// ---------- кандидаты ----------
// «candidate:1 1 udp 2122260223 192.168.1.5 54321 typ host raddr 0.0.0.0 rport 0 generation 0»
export function parseCandidate(line) {
  const s = String(line ?? '').trim().replace(/^a=/, '')
  const m = s.match(/^candidate:(\S+) (\d+) (\S+) (\d+) (\S+) (\d+) typ (\S+)(.*)$/i)
  if (!m) return null
  const [, foundation, component, protocol, priority, address, port, type, rest] = m
  const kv = {}
  const parts = rest.trim().split(/\s+/)
  for (let i = 0; i + 1 < parts.length; i += 2) kv[parts[i]] = parts[i + 1]
  const c = {
    foundation, component: +component, protocol: protocol.toLowerCase(), priority: +priority, address, port: +port, type: type.toLowerCase(),
    raddr: kv.raddr ?? null, rport: kv.rport != null ? +kv.rport : null, tcptype: kv.tcptype ?? null, family: familyOf(address)
  }
  c.key = `${c.type}|${c.protocol}|${c.address}|${c.port}`
  return c
}

// Тип NAT по кандидатам одного соединения с двумя серверами STUN.
// Обычный NAT отдаёт один и тот же внешний порт всем серверам — браузер оставляет один кандидат.
// Симметричный отдаёт каждому свой порт — у одного внутреннего адреса появляется несколько внешних.
export function natType({ combined = [], perServer = {} }) {
  const answered = Object.values(perServer).filter(list => list.some(c => c.type === 'srflx')).length
  const srflx = combined.filter(c => c.type === 'srflx' && c.protocol === 'udp' && c.family === 'ipv4')
  const hosts = combined.filter(c => c.type === 'host' && c.protocol === 'udp' && c.family !== 'ipv6')
  if (!srflx.length && answered === 0) return { type: 'none' }
  const groups = new Map()
  const hidden = srflx.every(c => !c.raddr || c.raddr === '0.0.0.0')
  for (const c of srflx) {
    const k = hidden ? 'base' : `${c.raddr}:${c.rport}`
    if (!groups.has(k)) groups.set(k, new Set())
    groups.get(k).add(`${c.address}:${c.port}`)
  }
  const most = Math.max(0, ...[...groups.values()].map(g => g.size))
  if (most > 1) {
    // Если внутренние адреса скрыты, несколько внешних могут быть от разных сетей (Wi-Fi и кабель).
    if (!hidden) return { type: 'symmetric', sure: true }
    const v4hosts = hosts.filter(c => c.family === 'ipv4' || c.family === 'mdns').length
    return most > Math.max(1, v4hosts) ? { type: 'symmetric', sure: false } : { type: 'unknown', why: 'several' }
  }
  // Разные внешние адреса у разных серверов в отдельных соединениях — провайдер раздаёт адреса из общего пула.
  const ips = Object.values(perServer).map(list => new Set(list.filter(c => c.type === 'srflx' && c.family === 'ipv4').map(c => c.address))).filter(s => s.size === 1).map(s => [...s][0])
  if (ips.length >= 2 && new Set(ips).size > 1) return { type: 'symmetric', sure: false, why: 'pool' }
  if (answered >= 2 && most === 1) return { type: 'cone' }
  return { type: 'unknown', why: 'one' }
}

// ---------- вывод ----------
const step = (id, title, status, text, advice = '', details = []) => ({ id, title, status, text, advice, details })
export const TITLES = {
  webrtc: 'Прямые соединения (WebRTC)', relays: 'Серверы знакомства', stun: 'Внешний адрес (STUN)', nat: 'Тип NAT',
  udp: 'Пропускает ли сеть UDP', turn: 'Свой TURN-сервер', lan: 'Локальная сеть и VPN'
}

export function judgeWebrtc(r) {
  return r.ok
    ? step('webrtc', TITLES.webrtc, 'ok', 'Программа умеет соединяться напрямую.')
    : step('webrtc', TITLES.webrtc, 'fail', 'Прямые соединения недоступны: ' + (r.error || 'браузер их не поддерживает') + '.', 'Обновите программу или браузер. В браузере проверьте, не отключает ли WebRTC расширение для приватности.')
}
export function judgeRelays(list) {
  const ok = list.filter(r => r.ok), ms = ok.map(r => r.ms).sort((a, b) => a - b)
  const details = list.map(r => `${r.url.replace(/^wss?:\/\//, '')} — ${r.ok ? r.ms + ' мс' : r.error || 'нет ответа'}`)
  const med = ms.length ? ms[ms.length >> 1] : 0
  if (!list.length) return step('relays', TITLES.relays, 'fail', 'Список серверов пуст.', '', details)
  if (!ok.length) return step('relays', TITLES.relays, 'fail', `Ни один из ${list.length} серверов знакомства не ответил (через них игроки находят друг друга).`,
    'Проверьте интернет. Разрешите игре доступ в сеть в брандмауэре и антивирусе. Если сеть рабочая или школьная, там могут быть закрыты такие серверы — попробуйте другую сеть или раздачу с телефона.', details)
  if (ok.length === 1 && list.length > 1) return step('relays', TITLES.relays, 'warn', `Ответил только 1 сервер знакомства из ${list.length}. Найти друг друга можно, но ненадёжно.`, 'Если соперник не находится, попробуйте другую сеть.', details)
  return step('relays', TITLES.relays, 'ok', `Ответили ${ok.length} из ${list.length}, обычно за ${med} мс.`, '', details)
}
export function judgeStun({ perServer, combined }) {
  const all = [...combined, ...Object.values(perServer).flat()]
  const srflx = all.filter(c => c.type === 'srflx')
  const v4 = srflx.some(c => c.family === 'ipv4'), v6 = srflx.some(c => c.family === 'ipv6') || all.some(c => c.type === 'host' && hostKind(c.address) === 'public6')
  const details = Object.entries(perServer).map(([url, list]) => {
    const s = [...new Set(list.filter(c => c.type === 'srflx').map(c => `${maskIp(c.address)}:${c.port}`))]
    return `${url.replace(/^stun:/, '')} — ${s.length ? 'внешний адрес ' + s.join(', ') : 'не ответил'}`
  })
  const answered = Object.values(perServer).filter(l => l.some(c => c.type === 'srflx')).length
  const fam = [v4 && 'IPv4', v6 && 'IPv6'].filter(Boolean).join(' и ')
  if (!answered && !srflx.length) return step('stun', TITLES.stun, 'fail', 'Не удалось узнать свой внешний адрес: серверы STUN не ответили (они говорят компьютеру, как он виден из интернета).', 'Похоже, сеть не пропускает UDP — см. пункт ниже.', details)
  if (answered < Object.keys(perServer).length) return step('stun', TITLES.stun, 'warn', `Внешний адрес получен (${fam}), но ответил только ${answered} сервер из ${Object.keys(perServer).length}.`, '', details)
  return step('stun', TITLES.stun, 'ok', `Внешний адрес получен от обоих серверов (${fam}).` + (v6 ? ' Есть IPv6 — если он есть и у соперника, напрямую соединиться проще.' : ''), '', details)
}
export function judgeNat(nat) {
  if (nat.type === 'cone') return step('nat', TITLES.nat, 'ok', 'Обычный NAT: внешний порт один для всех серверов. Прямое соединение, как правило, проходит.')
  if (nat.type === 'symmetric') return step('nat', TITLES.nat, nat.sure ? 'fail' : 'warn',
    (nat.sure ? 'Симметричный NAT' : 'Похоже на симметричный NAT') + ': для каждого собеседника провайдер или роутер выдаёт новый внешний порт' + (nat.why === 'pool' ? ' и даже разные внешние адреса' : '') + '. Прямое соединение через такой NAT почти невозможно, особенно если у соперника то же самое.',
    'Нужен TURN-сервер (посредник, через который идёт трафик, когда напрямую не выходит) или общая VPN-сеть вроде Radmin VPN. Ещё помогает «белый» внешний IP у провайдера или раздача интернета с телефона у одного из игроков.')
  if (nat.type === 'none') return step('nat', TITLES.nat, 'skip', 'Определить нельзя: внешний адрес не получен.')
  return step('nat', TITLES.nat, 'skip', nat.why === 'several' ? 'Точно определить нельзя: у компьютера несколько сетей, а браузер скрывает внутренние адреса.' : 'Точно определить нельзя: ответил только один сервер STUN.')
}
export function judgeUdp({ stunOk, relaysOk }) {
  if (stunOk) return step('udp', TITLES.udp, 'ok', 'UDP проходит: серверы STUN ответили.')
  if (!relaysOk) return step('udp', TITLES.udp, 'skip', 'Проверить нельзя: интернета для игры, похоже, нет совсем.')
  return step('udp', TITLES.udp, 'fail', 'Обычный интернет есть (серверы знакомства ответили), а ответов по UDP нет — сеть или брандмауэр блокирует UDP. Без него прямое соединение не работает.',
    'Разрешите игре доступ в брандмауэре и антивирусе. В рабочих и школьных сетях UDP часто закрыт — нужен TURN через TCP/TLS (адрес вида turns:сервер:443) или другая сеть.')
}
export function judgeTurn(t, needed) {
  if (!t.configured) return needed
    ? step('turn', TITLES.turn, 'warn', 'Не задан. При вашей сети он, скорее всего, нужен (TURN — сервер-посредник: когда напрямую не выходит, данные идут через него).', 'Впишите адрес, имя и пароль своего TURN ниже и нажмите «Проверить TURN». Достаточно, чтобы TURN был у одного из игроков.')
    : step('turn', TITLES.turn, 'skip', 'Не задан. Обычно и не нужен (TURN — сервер-посредник на случай, когда напрямую не выходит).')
  if (t.ok) return step('turn', TITLES.turn, 'ok', `Работает: сервер выдал адрес-посредник${t.ms ? ` за ${t.ms} мс` : ''}. Если напрямую не выйдет, игра пойдёт через него.`, '', t.details)
  const e = t.errors ?? [], code = c => e.some(x => x.code === c)
  const why = code(401) ? 'сервер отказал: неверное имя или пароль' : code(701) ? 'сервер не отвечает по этому адресу' : e.length ? `сервер вернул ошибку ${e[0].code}` : 'адрес-посредник не получен'
  return step('turn', TITLES.turn, 'fail', 'Не работает: ' + why + '.', 'Проверьте адрес (turn:сервер:3478 или turns:сервер:443), имя и пароль. Временные пароли некоторых сервисов действуют всего несколько часов.', t.details)
}
export function judgeLan(hosts) {
  const kinds = hosts.map(c => hostKind(c.address)), seen = [...new Set(kinds)]
  const details = [...new Map(hosts.map(c => [c.address, c])).values()].map(c => `${maskIp(c.address)} — ${KIND_NAME[hostKind(c.address)]}`)
  if (!hosts.length) return step('lan', TITLES.lan, 'skip', 'Браузер не показал ни одного своего адреса.')
  if (seen.every(k => k === 'hidden')) return step('lan', TITLES.lan, 'skip', 'Браузер скрывает внутренние адреса, поэтому VPN отсюда не видно. Это не мешает игре.', '', details)
  const vpn = seen.find(k => k === 'radmin' || k === 'hamachi' || k === 'cgnat')
  if (vpn) return step('lan', TITLES.lan, 'info', `Найдена виртуальная сеть: ${KIND_NAME[vpn]}. Если она включена и у соперника, игра соединяется через неё напрямую (VPN создаёт общую сеть, будто компьютеры стоят рядом, и ограничения провайдера не мешают).`, '', details)
  return step('lan', TITLES.lan, 'info', 'Виртуальных сетей (Radmin, Hamachi, Tailscale) не найдено. ' + (seen.includes('public') ? 'На компьютере есть внешний адрес — это хорошо для прямого соединения.' : 'Компьютер выходит в интернет через роутер.'), '', details)
}

// Последняя попытка партии по журналу ICE.
export function lastAttempt(iceLog = []) {
  const list = iceLog.filter(r => r.kind === 'table')
  return list[list.length - 1] ?? iceLog[iceLog.length - 1] ?? null
}
const PAIR_NAME = { host: 'напрямую по локальной сети или VPN', srflx: 'напрямую через интернет', prflx: 'напрямую через интернет', relay: 'через TURN-посредник' }
export function describePair(p) {
  if (!p) return 'ни одна пара адресов не прошла'
  const via = p.local === 'relay' || p.remote === 'relay' ? PAIR_NAME.relay : p.local === 'host' && p.remote === 'host' ? PAIR_NAME.host : PAIR_NAME.srflx
  return `${via} (${p.local} ↔ ${p.remote}, ${p.protocol}${p.rtt != null ? `, задержка ${p.rtt} мс` : ''})`
}

// Итог: самая вероятная причина и что сделать.
export function conclude(steps, iceLog = []) {
  const by = Object.fromEntries(steps.map(s => [s.id, s]))
  const st = id => by[id]?.status
  const turnOk = st('turn') === 'ok'
  const last = lastAttempt(iceLog)
  const lastFailed = last && /ни одна пара/.test(last.result)
  const v = (status, cause, advice) => ({ status, cause, advice })
  if (st('webrtc') === 'fail') return v('fail', 'программа не умеет соединяться напрямую (WebRTC недоступен).', by.webrtc.advice)
  if (st('relays') === 'fail') return v('fail', 'нет связи с серверами знакомства — их блокирует брандмауэр, антивирус или сеть, либо нет интернета.', by.relays.advice)
  if (st('turn') === 'fail') return v('fail', 'ваш TURN-сервер не работает, а он нужен, когда напрямую не выходит.', by.turn.advice)
  if (st('udp') === 'fail') return turnOk
    ? v('warn', 'сеть закрывает UDP, но ваш TURN работает — игра должна соединяться через него (если сервер принимает TCP/TLS).', 'Если всё равно не соединяется, укажите TURN с адресом turns:сервер:443.')
    : v('fail', 'ваша сеть блокирует UDP, поэтому прямое соединение невозможно.', by.udp.advice + ' Пока можно играть через Radmin VPN.')
  if (st('nat') === 'fail' || st('nat') === 'warn') return turnOk
    ? v('ok', 'у вас симметричный NAT, но ваш TURN работает — игра пойдёт через него.', '')
    : v(st('nat'), 'провайдер ставит вас за симметричный NAT (часто это общий адрес на много абонентов, CGNAT). Напрямую такие сети почти не соединяются, а TURN-сервер не задан. Radmin VPN помогает, потому что даёт обоим компьютерам общую виртуальную сеть.', by.nat.advice)
  if (lastFailed) return v('warn', 'с вашей стороны помех не видно, но в последней попытке ни одна пара адресов не прошла — вероятно, симметричный NAT или закрытый UDP у соперника.', 'Попросите соперника открыть эту проверку и прислать отчёт. Если у него симметричный NAT, поможет TURN-сервер у любого из вас или VPN.')
  if (st('relays') === 'warn' || st('stun') === 'warn') return v('warn', 'сеть работает с перебоями: ответили не все серверы.', 'Попробуйте ещё раз или другую сеть. Если не поможет, пусть проверку пройдёт и соперник.')
  return v('ok', 'с вашей стороны помех не видно. Если соединения нет, причина, скорее всего, у соперника.', 'Попросите соперника открыть эту проверку. Если у обоих всё в порядке, а соединения нет, задайте TURN-сервер.')
}

// ---------- сбор данных в браузере ----------
const withTimeout = (p, ms, error) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(error)), ms)
  p.then(v => { clearTimeout(timer); resolve(v) }, e => { clearTimeout(timer); reject(e) })
})

async function probeWebrtc() {
  if (typeof RTCPeerConnection !== 'function') return { ok: false, error: 'нет RTCPeerConnection' }
  let pc
  try {
    pc = new RTCPeerConnection()
    pc.createDataChannel('probe')
    await withTimeout(pc.createOffer(), T.webrtc, 'нет ответа')
    return { ok: true }
  } catch (e) { return { ok: false, error: e?.message || String(e) } } finally { try { pc?.close() } catch {} }
}

function probeRelay(url) {
  return new Promise(resolve => {
    const t0 = performance.now()
    let ws, done = false
    const end = r => { if (done) return; done = true; clearTimeout(timer); try { ws?.close() } catch {} resolve({ url, ...r }) }
    const timer = setTimeout(() => end({ ok: false, error: 'нет ответа за ' + T.relay / 1000 + ' с' }), T.relay)
    try { ws = new WebSocket(url) } catch (e) { return end({ ok: false, error: 'адрес не подходит' }) }
    ws.onopen = () => end({ ok: true, ms: Math.round(performance.now() - t0) })
    ws.onerror = () => end({ ok: false, error: 'не подключается' })
    ws.onclose = () => end({ ok: false, error: 'закрыл соединение' })
  })
}

export function relayList(extra = {}) {
  const local = new URLSearchParams(globalThis.location?.search ?? '').get('relay')
  const urls = local && /^ws:\/\/127\.0\.0\.1:\d+$/.test(local) ? [local] : RELAYS
  return getRelays({ appId: APP_ID, relayConfig: urls.length ? { urls } : {}, ...extra }, defaultRelayUrls, 5, true)
}

// Собрать кандидаты одного соединения. Ничего никуда не отправляется, кроме запросов к указанным серверам.
export function gather(iceServers, { policy = 'all', timeout = T.stun } = {}) {
  return new Promise(resolve => {
    const out = { candidates: [], errors: [], complete: false, ms: null }, t0 = performance.now()
    let pc, done = false
    const end = complete => {
      if (done) return
      done = true; clearTimeout(timer); out.complete = complete
      try { pc?.close() } catch {}
      resolve(out)
    }
    const timer = setTimeout(() => end(false), timeout)
    try {
      pc = new RTCPeerConnection({ iceServers, iceTransportPolicy: policy })
      pc.onicecandidate = e => {
        if (!e.candidate) return end(true)
        const c = parseCandidate(e.candidate.candidate)
        if (c) {
          c.url = e.candidate.url ?? e.url ?? null
          if (out.ms == null && c.type !== 'host') out.ms = Math.round(performance.now() - t0)
          out.candidates.push(c)
          if (policy === 'relay' && c.type === 'relay') setTimeout(() => end(true), 300)
        }
      }
      pc.onicecandidateerror = e => out.errors.push({ code: e.errorCode, url: String(e.url ?? '').replace(/\?.*/, ''), text: e.errorText ?? '' })
      pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') end(true) }
      pc.createDataChannel('probe')
      pc.createOffer().then(o => pc.setLocalDescription(o)).catch(e => { out.errors.push({ code: 0, url: '', text: e?.message ?? '' }); end(false) })
    } catch (e) { out.errors.push({ code: 0, url: '', text: e?.message ?? String(e) }); end(false) }
  })
}

export async function checkTurn(turn) {
  const list = cleanTurn(turn)
  if (!list.length) return { configured: false }
  const g = await gather(list, { policy: 'relay', timeout: T.turn })
  const relay = g.candidates.filter(c => c.type === 'relay')
  const details = [
    ...list.flatMap(t => t.urls).map(u => 'адрес: ' + maskText(u)),
    relay.length ? `получен адрес-посредник ${maskIp(relay[0].address)}:${relay[0].port}` : 'адрес-посредник не получен',
    ...g.errors.map(e => `ошибка ${e.code}${e.text ? ': ' + e.text : ''}`)
  ]
  return { configured: true, ok: relay.length > 0, ms: g.ms, errors: g.errors, details }
}

// onStep(step) вызывается сначала со статусом 'run', затем с итогом пункта.
export async function runDiagnostics({ onStep = () => {}, turn = getTurn(), relays, iceLog = [] } = {}) {
  const steps = [], t0 = Date.now()
  const put = s => { steps.push(s); onStep(s) }
  const run = id => onStep(step(id, TITLES[id], 'run', 'Проверяю…'))

  run('webrtc')
  const rtc = await probeWebrtc()
  put(judgeWebrtc(rtc))

  // Серверы знакомства и STUN проверяем одновременно, показываем по порядку.
  run('relays')
  const relaysP = Promise.all((relays ?? relayList()).map(probeRelay))
  const stunP = rtc.ok
    ? Promise.all([gather(STUN.map(urls => ({ urls }))), ...STUN.map(u => gather([{ urls: u }]))])
    : Promise.resolve(null)
  const relayRes = await relaysP
  put(judgeRelays(relayRes))
  const relaysOk = relayRes.some(r => r.ok)

  run('stun')
  const g = await stunP
  const combined = g?.[0].candidates ?? [], perServer = Object.fromEntries(STUN.map((u, i) => [u, g?.[i + 1].candidates ?? []]))
  if (!g) put(step('stun', TITLES.stun, 'skip', 'Пропущено: WebRTC недоступен.'))
  else put(judgeStun({ perServer, combined }))
  const stunOk = [...combined, ...Object.values(perServer).flat()].some(c => c.type === 'srflx')

  run('nat')
  const nat = g ? natType({ combined, perServer }) : { type: 'none' }
  put(judgeNat(nat))
  put(g ? judgeUdp({ stunOk, relaysOk }) : step('udp', TITLES.udp, 'skip', 'Пропущено: WebRTC недоступен.'))

  run('turn')
  const t = rtc.ok ? await checkTurn(turn) : { configured: false }
  const needed = nat.type === 'symmetric' || (!stunOk && relaysOk)
  put(judgeTurn(t, needed))

  const hosts = [...combined, ...Object.values(perServer).flat()].filter(c => c.type === 'host')
  put(g ? judgeLan(hosts) : step('lan', TITLES.lan, 'skip', 'Пропущено: WebRTC недоступен.'))

  return { at: new Date(t0).toISOString(), ms: Date.now() - t0, steps, verdict: conclude(steps, iceLog), nat: nat.type, iceLog }
}

// ---------- текст отчёта ----------
const MARK = { ok: '[OK]', warn: '[!]', fail: '[X]', skip: '[–]', info: '[i]', run: '[…]' }
const dur = ms => (ms < 1000 ? ms + ' мс' : (ms / 1000).toFixed(1) + ' с')
export function formatIceLog(iceLog = []) {
  if (!iceLog.length) return ['Попыток соединения с соперником в этом запуске ещё не было.']
  return iceLog.map(r => {
    const c = x => Object.entries(x).filter(([, n]) => n).map(([k, n]) => `${k}×${n}`).join(' ') || 'нет'
    const head = `${r.kind === 'table' ? 'Партия' : 'Поиск соперника'}, ${r.at.slice(11, 19)} UTC: ${r.result}` + (r.connectedMs != null ? ` за ${dur(r.connectedMs)}` : '')
    return [head,
      `  свои кандидаты: ${c(r.local)}; кандидаты соперника: ${c(r.remote)}${r.turn ? '; TURN задан' : ''}`,
      `  пара: ${r.result === 'идёт' ? '—' : describePair(r.pair)}${r.pairs ? ` (пробовалось пар: ${r.pairs.tried}, не прошло: ${r.pairs.failed})` : ''}`,
      ...r.events.map(e => `  ${dur(e.ms).padStart(7)}  ${e.type}: ${e.value}`)].join('\n')
  })
}
export function formatReport(report, { app = '' } = {}) {
  const lines = [
    'Проверка сети' + (app ? ' — ' + app : ''), `Время: ${report.at}`,
    `Скорее всего, причина: ${report.verdict.cause}`, report.verdict.advice ? `Что сделать: ${report.verdict.advice}` : null, '',
    ...report.steps.flatMap(s => [`${MARK[s.status] ?? ''} ${s.title}: ${s.text}`, s.advice ? `    Что сделать: ${s.advice}` : null, ...s.details.map(d => '    ' + d)]),
    '', 'Журнал попыток соединения:', ...formatIceLog(report.iceLog)
  ]
  return maskText(lines.filter(x => typeof x === 'string').join('\n'))
}

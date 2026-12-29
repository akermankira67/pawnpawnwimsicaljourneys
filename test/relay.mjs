// Крошечный ретранслятор Nostr для проверок на одном компьютере.
import { WebSocketServer } from 'ws'
export function startRelay(port = 0) {
  const wss = new WebSocketServer({ host: '127.0.0.1', port }), recent = []
  const match = (f, e) => (!f.kinds || f.kinds.includes(e.kind)) && (!f.since || e.created_at >= f.since) && (!f.authors || f.authors.includes(e.pubkey)) &&
    Object.entries(f).every(([k, v]) => k[0] !== '#' || e.tags.some(t => t[0] === k[1] && v.includes(t[1])))
  wss.on('connection', ws => {
    ws.subs = new Map()
    ws.on('message', raw => {
      const [t, a, ...rest] = JSON.parse(raw)
      if (t === 'REQ') { ws.subs.set(a, rest); for (const e of recent) if (rest.some(f => match(f, e))) ws.send(JSON.stringify(['EVENT', a, e])); ws.send(JSON.stringify(['EOSE', a])) }
      else if (t === 'CLOSE') ws.subs.delete(a)
      else if (t === 'EVENT') {
        recent.push(a); if (recent.length > 300) recent.shift()
        ws.send(JSON.stringify(['OK', a.id, true, '']))
        for (const c of wss.clients) for (const [id, fs] of c.subs ?? []) if (fs.some(f => match(f, a))) c.send(JSON.stringify(['EVENT', id, a]))
      }
    })
  })
  return new Promise(r => wss.on('listening', () => r({ url: 'ws://127.0.0.1:' + wss.address().port, close: () => { wss.clients.forEach(c => c.terminate()); wss.close() } })))
}

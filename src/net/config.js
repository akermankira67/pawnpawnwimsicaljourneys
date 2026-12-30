// Настройки сети. У обоих игроков они должны совпадать.
export const APP_ID = 'rokada-chess/v1'

// Примерно 10–15% пар сетей не соединяются напрямую. Помогает TURN-сервер, например Cloudflare Realtime или свой coturn:
// { urls: ['turn:turn.example.com:3478'], username: '...', credential: '...' }
export const TURN = []

// Пусто — публичные ретрансляторы Nostr из библиотеки. Можно указать свои: ['wss://relay.example.com']
export const RELAYS = []

// Свой TURN из настроек игрока (prefs.turn). Пустой список — как без него: работает TURN из списка выше, если он задан.
const TURN_URL = /^turns?:[^\s]+$/i
export function cleanTurn(x) {
  const list = (Array.isArray(x) ? x : x ? [x] : []).map(t => {
    if (!t || typeof t !== 'object') return null
    const urls = (Array.isArray(t.urls) ? t.urls : String(t.urls ?? '').split(/[\s,]+/)).map(u => String(u).trim()).filter(u => TURN_URL.test(u))
    if (!urls.length) return null
    return { urls, username: String(t.username ?? '').trim(), credential: String(t.credential ?? '') }
  })
  return list.filter(Boolean)
}
let custom = []
export function setTurn(list) { custom = cleanTurn(list); return custom }
export const getTurn = () => custom.map(t => ({ ...t, urls: [...t.urls] }))
// Что уходит в iceServers при создании соединения.
export const turnServers = () => (custom.length ? custom : TURN)

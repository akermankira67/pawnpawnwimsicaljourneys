// Настройки сети. У обоих игроков они должны совпадать.
export const APP_ID = 'rokada-chess/v1'

// Примерно 10–15% пар сетей не соединяются напрямую. Помогает TURN-сервер, например Cloudflare Realtime или свой coturn:
// { urls: ['turn:turn.example.com:3478'], username: '...', credential: '...' }
export const TURN = []

// Пусто — публичные ретрансляторы Nostr из библиотеки. Можно указать свои: ['wss://relay.example.com']
export const RELAYS = []

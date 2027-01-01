import './style.css'
import { h, icon } from './dom.js'
import { stopsBetween } from './history.js'
import { Board } from './board.js'
import { pieceSvg } from './pieces.js'
import { packSettings } from './pack-settings.js'
import { play as beep, sound } from './sound.js'
import * as C from '../core/chess.js'
import * as M from '../core/match.js'
import * as P from '../core/powers.js'
import { SETS } from '../core/sets.js'
import { openingName } from '../core/openings.js'
import { Session, ABANDON_MS, randomSet } from '../net/session.js'
import { Channel, Lobby, newCode, newIdentity, normalizeCode, validCode, prettyCode, relaysOnline } from '../net/p2p.js'
import { Flow, veil, mask, eventsOf, recentEvents, effectsFor, pastFor, differ, dest, starsOf } from './power-flow.js'
import { setPicker, setBadge, powerBar, draftBar, effectsList, ribbon, curtain, setsDialog, plural, KIND, STAR } from './power-view.js'
import { powerIcon } from './power-icons.js'
import { plan, sceneTime } from './vfx-plan.js'
import { createBot } from '../core/bot.js'
import { openDiagnostics } from './diag-view.js'
import { setTurn } from '../net/config.js'
import { App } from '@capacitor/app'
import * as vfx from './vfx.js'

// ---------- настройки и сохранённая партия ----------
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('rokada.' + k)) ?? d } catch { return d } },
  set(k, v) { try { v === null ? localStorage.removeItem('rokada.' + k) : localStorage.setItem('rokada.' + k, JSON.stringify(v)) } catch { /* диск недоступен */ } }
}
const prefs = { name: '', theme: 'mist', sound: true, calm: false, dots: true, coords: true, tc: '5+3', mode: 'classic', picks: 'choose', scenes: 'skip', level: 'normal', volume: 0.8, turn: null, ...store.get('prefs', {}) }
prefs.fx ??= prefs.calm ? 'calm' : 'loud' // раньше был только выключатель «Спокойные эффекты»
const THEMES = { mist: 'Туман', clay: 'Глина', plum: 'Слива', slate: 'Графит' }
const TIMES = { '1+0': 'Пуля', '3+2': 'Блиц', '5+3': 'Блиц', '10+0': 'Рапид', '15+10': 'Рапид', 'none': 'Без часов' }
const MODES = { classic: 'Классика', power: 'С умениями' }
const FX = { loud: 'Яркие', full: 'Обычные', calm: 'Спокойные' }
const SCENES = { skip: 'Можно пропустить', pause: 'Ставят игру на паузу' }
const LEVELS = { easy: 'Лёгкий', normal: 'Средний', hard: 'Сильный' }
const PICKS = { choose: 'На выбор', random: 'Случайно' }
// Проверочный запуск с открытыми умениями, только для игры за одним экраном.
const UNLOCK = new URLSearchParams(location.search).get('unlock') === '1'
const parseTc = k => (k === 'none' ? null : { base: +k.split('+')[0] * 60, inc: +k.split('+')[1] })
const tcLabel = tc => (tc ? `${tc.base / 60}+${tc.inc}` : 'Без часов')
const still = matchMedia('(prefers-reduced-motion: reduce)')
still.addEventListener('change', () => applyPrefs())
function applyPrefs() {
  prefs.calm = prefs.fx === 'calm'
  vfx.setMode(still.matches ? 'calm' : prefs.fx)
  sound.volume = prefs.volume
  vfx.sfx.setVolume(prefs.sound ? prefs.volume : 0)
  document.documentElement.dataset.board = prefs.theme
  document.documentElement.classList.toggle('no-dots', !prefs.dots)
  document.documentElement.classList.toggle('no-coords', !prefs.coords)
  sound.on = prefs.sound
  store.set('prefs', prefs)
}
const now = () => performance.now()
const myName = () => prefs.name.trim() || 'Игрок'

// ---------- общие части экрана ----------
let game = null // { kind, match(), color, session?, names }
let viewPly = null // null — последняя позиция
let premove = null
let cleanup = () => {}
let armed = null // кнопка, ждущая подтверждения

const classicCtl = {
  canPick(s) {
    if (!game || viewPly !== null) return false
    const m = game.match(), c = C.colorOf(M.current(m).board[s])
    if (!c || m.result) return false
    if (game.kind === 'local') return c === M.turnOf(m)
    return c === game.color && (!game.session || game.session.connected)
  },
  targets(s) {
    const st = M.current(game.match())
    if (st.turn === C.colorOf(st.board[s])) return [...new Set(C.legalMoves(st, s).map(m => m.to))]
    return C.premoveTargets(st, s)
  },
  tryMove(from, to) {
    const m = game.match(), st = M.current(m), color = C.colorOf(st.board[from])
    if (st.turn !== color) { premove = { from, to }; refresh(false); return true }
    const options = C.legalMoves(st, from).filter(x => x.to === to)
    if (!options.length) return false
    if (options[0].promotion) {
      const ply = m.moves.length
      board.promote(to, color).then(t => { if (t && game?.match() === m && m.moves.length === ply) commit(C.name(from) + C.name(to) + t) })
      return false
    }
    commit(C.toUci(options[0]))
    return true
  },
  cancel() { if (premove) { premove = null; refresh(false) } }
}
const board = new Board(classicCtl)
const boardB = new Board(powerCtl('B')) // вторая доска: прошлое или второй вариант развилки

const strips = { top: h('div', { class: 'strip' }), bottom: h('div', { class: 'strip' }) }
const panel = h('aside', { class: 'panel' })
const boards = h('div', { class: 'boards' }, board.el)
// Телефон: из двух досок крупная одна, вторая — миниатюра только для просмотра. Местами их меняет кнопка. Условие то же, что в style.css.
const phone = matchMedia('(max-width: 820px) and (orientation: portrait), (max-height: 500px) and (orientation: landscape)')
document.querySelector('meta[name=viewport]').content += ', viewport-fit=cover' // иначе отступы под вырез равны нулю
const swapName = h('span'), swapHint = h('p', { class: 'swap-hint', role: 'status' })
const swapBtn = h('button', { type: 'button', class: 'btn swap-btn', onclick: () => { setBig(board.el.classList.contains('big') ? boardB : board); drawSwap() } }, h('span', { 'aria-hidden': 'true' }, '⇄'), swapName)
const swap = h('div', { class: 'swap' }, swapHint, swapBtn)
function setBig(b) { for (const x of [board, boardB]) x.el.classList.toggle('big', x === b) }
// Подпись ведёт к доске, которая сейчас маленькая. Если выбирать надо на ней, кнопка пульсирует, а подсказка говорит, где выбор.
let need = null // { on: 'A' | 'B' | 'AB', text }
function drawSwap() {
  const to = board.el.classList.contains('big') ? 'B' : 'A', call = !!need?.on.includes(to), text = need?.text ?? ''
  swapName.textContent = 'Доска ' + to
  swapBtn.setAttribute('aria-label', `Доска ${to}: показать крупно`)
  swapBtn.classList.toggle('call', call)
  if (swapHint.textContent !== text) swapHint.textContent = text
}
boards.addEventListener('pointerdown', e => {
  const el = e.target.closest('.board')
  if (!phone.matches || !app.classList.contains('split') || !el || el.classList.contains('big')) return
  e.stopPropagation()
}, true)
const stage = h('main', { class: 'stage' }, strips.top, boards, strips.bottom, board.say, boardB.say)
const app = document.getElementById('app')
app.append(stage, panel)

function screen(...kids) {
  cleanup()
  cleanup = () => {}
  armed = null
  panel.replaceChildren(...kids.flat().filter(Boolean))
}
const head = (title, back) => h('header', { class: 'head' },
  back && h('button', { class: 'round', type: 'button', 'aria-label': 'Назад', onclick: back }, icon('back')),
  h('h1', {}, title),
  h('button', { class: 'round', type: 'button', 'aria-label': 'Настройки', title: 'Настройки', onclick: openSettings }, icon('gear')))
const button = (label, onclick, { cls = '', ic, ...rest } = {}) => h('button', { type: 'button', class: 'btn ' + cls, onclick, ...rest }, ic && icon(ic), h('span', {}, label))

// ---------- главный экран: на доске сама играется «оперная партия» Морфи ----------
const OPERA = 'e2e4 e7e5 g1f3 d7d6 d2d4 c8g4 d4e5 g4f3 d1f3 d6e5 f1c4 g8f6 f3b3 d8e7 b1c3 c7c6 c1g5 b7b5 c3b5 c6b5 c4b5 b8d7 e1c1 a8d8 d1d7 d8d7 h1d1 e7e6 b5d7 f6d7 b3b8 d7b8 d1d8'.split(' ')
function showcase() {
  const m = M.createMatch()
  OPERA.forEach(u => M.play(m, u, 0))
  let i = 0
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const draw = () => {
    const last = m.moves[i - 1]
    board.set(m.states[i].board, { last })
  }
  if (calm) i = m.moves.length
  draw()
  if (calm) return () => {}
  const t = setInterval(() => { i = i >= m.moves.length + 4 ? 0 : i + 1; if (i <= m.moves.length) draw() }, 1300)
  return () => clearInterval(t)
}
// Доска, на которой нечего нажимать: картинка с подписью, без остановки клавиши Tab.
function picture(label) {
  board.el.tabIndex = -1
  board.el.setAttribute('role', 'img')
  board.el.setAttribute('aria-label', label)
}
function idleBoard() {
  game = null; viewPly = null; premove = null
  plainBoard()
  picture('Показательная партия: ходы идут сами')
  board.clear()
  board.flip(false)
  strips.top.replaceChildren(h('p', { class: 'caption' }, 'Пол Морфи против герцога Брауншвейгского и графа Изуара'))
  strips.bottom.replaceChildren(h('p', { class: 'caption' }, 'Париж, 1858'))
  return showcase()
}

function home() {
  const saved = store.get('session', null), local = store.get('local', null), versus = store.get('bot', null)
  const stop = idleBoard()
  const nameInput = h('input', { id: 'name', maxlength: '20', placeholder: 'Игрок', value: prefs.name, autocomplete: 'off', oninput: e => { prefs.name = e.target.value; store.set('prefs', prefs) } })
  const item = (ic, title, note, go, cls = '') => h('button', { type: 'button', class: 'item ' + cls, onclick: go }, icon(ic), h('span', {}, h('b', {}, title), h('small', {}, note)))
  screen(
    head('PawnPawn Whimsical Journeys'),
    h('div', { class: 'body' },
      saved && h('div', { class: 'note' },
        h('p', {}, 'Незаконченная партия: ', h('b', {}, saved.peerName)),
        h('div', { class: 'row' }, button('Вернуться', () => resumeSaved(saved), { cls: 'main' }), confirmButton('Удалить', 'Точно удалить?', () => { store.set('session', null); home() }))),
      local && h('div', { class: 'note' },
        h('p', {}, 'Незаконченная партия: ', h('b', {}, 'вдвоём за экраном')),
        h('div', { class: 'row' }, button('Продолжить', () => resumeLocal(local), { cls: 'main' }), confirmButton('Удалить', 'Точно удалить?', () => { store.set('local', null); home() }))),
      versus && h('div', { class: 'note' },
        h('p', {}, 'Незаконченная партия: ', h('b', {}, 'с ботом')),
        h('div', { class: 'row' }, button('Играть дальше', () => resumeBot(versus), { cls: 'main' }), confirmButton('Удалить', 'Точно удалить?', () => { store.set('bot', null); home() }))),
      h('label', { class: 'field', for: 'name' }, h('span', {}, 'Ваше имя'), nameInput),
      h('nav', { class: 'menu' },
        item('plus', 'Создать партию', 'Получить код и отправить другу', () => setup('create'), 'lead'),
        item('code', 'Войти по коду', 'Если код прислали вам', join),
        item('dice', 'Случайный соперник', 'Кто сейчас тоже ищет игру', () => setup('random')),
        item('half', 'Играть с ботом', 'Без интернета, три уровня', () => setup('bot')),
        item('two', 'Вдвоём за одним экраном', 'По очереди, без интернета', () => setup('local')))))
  cleanup = stop
}

function choice(label, options, value, onpick, cls = '') {
  const group = 'g' + Math.random().toString(36).slice(2)
  return h('fieldset', { class: 'choice ' + cls }, h('legend', {}, label), h('div', { class: 'opts' }, Object.entries(options).map(([k, v]) =>
    h('label', {}, h('input', { type: 'radio', name: group, value: k, checked: k === value, onchange: () => onpick(k) }), h('span', {}, v)))))
}
const TITLES = { create: ['Новая партия', 'Создать и получить код'], random: ['Случайный соперник', 'Искать соперника'], local: ['Вдвоём за экраном', 'Начать'], bot: ['Партия с ботом', 'Начать партию'] }
function setup(kind) {
  let color = 'random', turn = false
  const stop = idleBoard()
  const times = Object.fromEntries(Object.entries(TIMES).map(([k, v]) => [k, k === 'none' ? v : [h('b', {}, k), ' ', v]]))
  const rotate = kind === 'local' && toggle('Поворачивать доску после хода', turn, v => { turn = v })
  const about = h('p', { class: 'hint' })
  const sets = choice('Наборы', PICKS, prefs.picks === 'random' ? 'random' : 'choose', k => { prefs.picks = k; store.set('prefs', prefs); showMode() }, 'half')
  const scenes = choice('Эффекты в партии', SCENES, prefs.scenes === 'pause' ? 'pause' : 'skip', k => { prefs.scenes = k; store.set('prefs', prefs); showMode() }, 'half')
  const showMode = () => {
    scenes.hidden = about.hidden = sets.hidden = prefs.mode !== 'power'
    about.textContent = (prefs.picks === 'random' ? 'Каждому выпадет один из 27 наборов по три умения.' : 'Каждый выбирает один из 27 наборов по три умения.') + ' Умения открываются с четвёртого хода.' + (kind === 'random' ? ' Если соперник выбрал другое, решает тот, чей стол откроется.' : '') + (prefs.scenes === 'pause' ? ' Пока идёт эффект, часы стоят и ходить нельзя.' : '')
    if (rotate) rotate.hidden = prefs.mode === 'power'
  }
  showMode()
  screen(
    head(TITLES[kind][0], home),
    h('div', { class: 'body' },
      choice('Правила', MODES, prefs.mode, k => { prefs.mode = k; store.set('prefs', prefs); showMode() }, 'half'),
      kind === 'bot' && choice('Уровень', LEVELS, LEVELS[prefs.level] ? prefs.level : 'normal', k => { prefs.level = k; store.set('prefs', prefs) }),
      sets, scenes, about,
      choice('Минуты на партию + секунды за ход', times, prefs.tc, k => { prefs.tc = k; store.set('prefs', prefs) }),
      (kind === 'create' || kind === 'bot') && choice('Ваш цвет', { w: 'Белые', random: 'Случайно', b: 'Чёрные' }, color, k => { color = k }),
      rotate,
      kind === 'random' && h('p', { class: 'hint' }, 'Сервера у игры нет, поэтому соперник найдётся, только если кто-то прямо сейчас ищет партию с теми же правилами и временем. Соединение прямое: соперник технически может увидеть ваш IP-адрес.')),
    h('footer', { class: 'foot' }, button(TITLES[kind][1], () => {
      const tc = parseTc(prefs.tc)
      const mode = prefs.mode === 'power' ? 'power' : 'classic', picks = prefs.picks === 'random' ? 'random' : 'choose', scenes = mode === 'power' && prefs.scenes === 'pause' ? 'pause' : 'skip'
      if (kind === 'local') mode === 'power' ? draftLocal(tc, newDraft(picks === 'random', scenes)) : startLocal(tc, turn)
      else if (kind === 'create') connect({ role: 'host', code: newCode(), tc, mode, picks, scenes, hostColor: color })
      else if (kind === 'bot') newBot({ tc, mode, picks, scenes, level: LEVELS[prefs.level] ? prefs.level : 'normal', color: color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : color })
      else search(tc, mode, picks, scenes)
    }, { cls: 'main wide' })))
  cleanup = stop
}
const toggle = (label, value, onpick) => h('label', { class: 'toggle' }, h('span', {}, label), h('input', { type: 'checkbox', role: 'switch', checked: value, onchange: e => onpick(e.target.checked) }))

function join() {
  const stop = idleBoard()
  const err = h('p', { class: 'err', role: 'alert' })
  const input = h('input', { id: 'code', class: 'code', autocomplete: 'off', spellcheck: 'false', placeholder: 'XXXX-XXXX', oninput: () => {
    const c = normalizeCode(input.value)
    input.value = c.length > 4 ? prettyCode(c) : c
    err.textContent = ''
  } })
  const go = e => {
    e.preventDefault()
    const code = normalizeCode(input.value)
    if (!validCode(code)) { err.textContent = code.length < 8 ? 'В коде 8 знаков.' : 'Такого кода не бывает: в нём нет букв I, L, O и цифр 0, 1.'; return input.focus() }
    connect({ role: 'guest', code })
  }
  screen(head('Войти по коду', home), h('form', { class: 'form', onsubmit: go },
    h('div', { class: 'body' }, h('label', { class: 'field', for: 'code' }, h('span', {}, 'Код от соперника'), input), err),
    h('footer', { class: 'foot' }, h('button', { class: 'btn main wide' }, h('span', {}, 'Подключиться')))))
  cleanup = stop
  input.focus()
}

function search(tc, mode, picks, scenes) {
  const stop = idleBoard()
  const status = h('p', { class: 'status', role: 'status' }, 'Подключаемся к сети…')
  let peers = 0
  const lobby = new Lobby({ key: tcLabel(tc) + (mode === 'power' ? ' power' : ''), onCount: n => { peers = n }, onPair: ({ role, code }) => connect({ role, code, tc, mode, picks, scenes, hostColor: 'random', random: true }) })
  const t = setInterval(() => { status.textContent = !relaysOnline() ? 'Подключаемся к сети…' : peers ? 'Кто-то есть, договариваемся о партии…' : 'Ждём, когда кто-нибудь начнёт поиск…' }, 700)
  const quit = () => home()
  screen(head('Поиск соперника', quit), h('div', { class: 'body wait' }, h('div', { class: 'pulse' }), h('p', { class: 'big' }, tcLabel(tc)), mode === 'power' && h('p', { class: 'hint' }, 'Правила: с умениями, ' + PICKS[picks].toLowerCase()), status),
    h('footer', { class: 'foot' }, checkNet(), button('Отменить', quit, { cls: 'wide' })))
  cleanup = () => { stop(); clearInterval(t); lobby.close() }
}

// ---------- соединение ----------
const openNet = () => openDiagnostics(document.body, { getTurn: () => prefs.turn, setTurn: t => { prefs.turn = t; store.set('prefs', prefs) } })
const checkNet = () => button('Не соединяется? Проверить', openNet, { cls: 'wide' })
const PROBLEMS = {
  'room-full': 'За этим столом уже двое.',
  'peer-connect-failed': 'Соперник найден, но сети не дают соединиться напрямую. Попробуйте другую сеть, например раздать интернет с телефона, или отключить VPN.',
  version: 'У соперника другая версия игры. Обновите её у обоих.',
  role: 'По этому коду нет создателя партии. Попросите новый код.',
  state: 'Данные партии повреждены, продолжить её нельзя.'
}
async function connect({ role, code, tc = null, mode = 'classic', picks = 'choose', scenes = 'skip', hostColor, random = false }) {
  const stop = idleBoard()
  const status = h('p', { class: 'status', role: 'status' }, 'Подключаемся к сети…')
  const err = h('p', { class: 'err', role: 'alert' }), rules = h('p', { class: 'hint' })
  let session, alive = true, handed = false
  const started = now()
  const copy = button('Скопировать код', async () => { await copyText(prettyCode(code)); copy.lastChild.textContent = 'Скопировано'; setTimeout(() => { copy.lastChild.textContent = 'Скопировать код' }, readMs('Скопировано')) }, { ic: 'copy', cls: 'main wide' })
  screen(head(role === 'host' && !random ? 'Ждём соперника' : 'Подключение', home),
    h('div', { class: 'body wait' }, h('div', { class: 'pulse' }),
      !random && h('p', { class: 'big code', 'data-code': code }, prettyCode(code)),
      role === 'host' && !random && h('p', { class: 'hint' }, 'Отправьте код другу. Он нажмёт «Войти по коду», и партия начнётся сама. Не закрывайте игру.'),
      rules, status, err),
    h('footer', { class: 'foot' }, role === 'host' && !random && copy, checkNet(), button('Отменить', home, { cls: 'wide' })))
  const t = setInterval(() => {
    const s = (now() - started) / 1000
    status.textContent = relaysOnline() ? (role === 'host' && !random ? 'Стол открыт, соперник ещё не вошёл' : s < 25 ? 'Ищем стол соперника…' : 'Пока не находим. Проверьте код и то, что у соперника открыта игра. Поиск продолжается.')
      : s < 12 ? 'Подключаемся к сети…' : 'Нет связи с ретрансляторами. Проверьте интернет.'
  }, 700)
  cleanup = () => { alive = false; stop(); clearInterval(t); if (!handed) session?.leave() }
  const identity = await newIdentity()
  if (!alive) return
  const channel = new Channel({ code, identity })
  session = new Session({ role, transport: channel, name: myName(), tc, mode, picks, scenes, sceneTime, hostColor })
  channel.onProblem = p => { if (PROBLEMS[p]) err.textContent = PROBLEMS[p] }
  const off = session.on(type => {
    // Правила задаёт создатель, гость видит их до начала партии.
    if (type === 'peer') rules.textContent = `Правила: ${MODES[session.mode].toLowerCase()}${session.mode === 'power' ? `, ${PICKS[session.picks].toLowerCase()}` : ''}, ${tcLabel(session.tc)}${session.scenes === 'pause' ? '. Эффекты ставят игру на паузу' : ''}`
    if (type === 'error') err.textContent = PROBLEMS[session.error] ?? 'Не удалось начать партию.'
    if (type === 'start' || type === 'sync' || type === 'draft') { off(); handed = true; startOnline(session, channel, { role, code, identity }) }
  })
}
function resumeSaved(s) {
  const channel = new Channel({ code: s.code, identity: s.identity, peerId: s.peerId })
  let session = null
  try { session = new Session({ role: s.role, transport: channel, name: myName(), saved: s, sceneTime }) } catch (e) { console.warn('Сохранение не открылось', e) }
  if (!session || (!session.match && session.phase !== 'draft')) {
    session ? session.leave() : channel.close()
    store.set('session', null)
    home()
    return toast('Сохранённая партия от прежней версии, начните новую')
  }
  startOnline(session, channel, s)
}

function startOnline(session, channel, seat) {
  premove = null; viewPly = null; flow.n = null
  const power = session.mode === 'power'
  const persist = () => {
    if (!session.match && session.phase !== 'draft') return
    if (session.match) flow.bind(session.match.moves.length)
    const over = session.phase !== 'draft' && session.match?.result
    store.set('session', over ? null : {
      role: seat.role, code: seat.code, identity: seat.identity, peerId: channel.peerId, ...session.save(),
      ...(power && { flow: flow.save(), flowNo: session.matchNo, choice: game?.choice ?? null })
    })
  }
  let problem = null
  channel.onProblem = p => { problem = PROBLEMS[p] ?? null; refresh(false) }
  game = {
    kind: 'online', power, session, match: () => session.match, problem: () => session.error ? PROBLEMS[session.error] : problem,
    choice: seat.choice ?? null, persist,
    get color() { return session.color },
    nameOf: c => (c === session.color ? myName() : session.peer?.name ?? 'Соперник'),
    scoreOf: c => session.score[(c === session.hostColor) ? 'host' : 'guest'],
    leave() { persist(); session.leave(); home() },
    close() { persist(); session.listeners.clear(); channel.close() }
  }
  const enter = () => {
    viewPly = null; premove = null
    if (session.phase === 'draft') return pickScreen()
    gameScreen()
    turnTo(session.color)
    game.seen = null
    if (power) starCheck()
  }
  enter()
  if (power && session.phase !== 'draft' && seat.flowNo === session.matchNo) { flow.bind(session.match.moves.length); flow.load(seat.flow, M.current(session.match)) }
  session.on((type, data) => {
    holdShow()
    if (type === 'status') problem = null
    if (type === 'draft') { if (game.screen !== 'pick') { game.choice = null; enter() } else refresh(false) }
    if (type === 'start') { flow.n = null; enter(); beep('start'); if (power) showSets(true) }
    if (type === 'sync' && game.screen !== (session.phase === 'draft' ? 'pick' : 'game')) enter()
    if (['start', 'sync', 'takeback', 'draft'].includes(type)) dropShow()
    if (type === 'reveal') remember(data)
    if (type === 'reveal' && data.color !== session.color && !session.match.result) toast(`Соперник раскрыл набор: ${SETS[data.set].name}`)
    if (type === 'move') { if (power) perform(session.color); viewPly = null; moveSound(session.match); starCheck() }
    if (type === 'end') { premove = null; beep('end') }
    if (type === 'offer') beep('ask')
    if (type === 'takeback' || type === 'sync') { premove = null; viewPly = null }
    if (type === 'takeback') flow.clear()
    if (type === 'declined') toast('Соперник отказался')
    if (['change', 'status', 'left', 'declined', 'error', 'peer', 'draft'].includes(type)) { armed = null; persist(); refresh(); if (type === 'change' && !power) firePremove() }
  })
  beep('start')
  if (power && session.phase !== 'draft' && !session.match.moves.length) showSets(true)
  refresh(false)
}
function firePremove() {
  if (!premove || !game || (game.session ? !game.session.myTurn : M.turnOf(game.match()) !== game.color)) return
  const { from, to } = premove
  premove = null
  const options = C.legalMoves(M.current(game.match()), from).filter(x => x.to === to)
  // Предход пешкой на последнюю линию всегда ставит ферзя.
  const m = options.find(x => x.promotion === 'q') ?? options[0]
  if (m) commit(C.toUci(m)); else refresh(false)
}

function startLocal(tc, turn) {
  const names = { w: 'Белые', b: 'Чёрные' }
  let match = M.createMatch(tc)
  M.resume(match, now())
  premove = null; viewPly = null
  game = {
    kind: 'local', match: () => match, turn, color: 'w', problem: () => null,
    nameOf: c => names[c], scoreOf: () => null,
    restart() { match = M.createMatch(tc); M.resume(match, now()); viewPly = null; board.clear(); board.flip(false); beep('start'); refresh(false) },
    leave: home, close() {}
  }
  gameScreen()
  beep('start')
  refresh(false)
}

// ---------- режим «С умениями» за одним экраном ----------
// Сначала по очереди выбираются наборы, между игроками всегда шторка.
// При случайной раздаче каждый под своей шторкой только видит, что ему выпало.
const newDraft = (random, scenes = 'skip') => ({ scenes, picks: random ? { w: randomSet(), b: randomSet() } : { w: null, b: null }, at: 'w', choice: null, random })
function draftLocal(tc, state) {
  cleanup(); cleanup = () => {}
  game = {
    kind: 'local', power: true, drafting: state, match: () => null, color: null, problem: () => null, screen: 'pick',
    choice: state.choice, nameOf: c => SIDE[c], scoreOf: () => null, leave: home, close() {},
    persist() { store.set('local', { phase: 'draft', tc, ...state, choice: game.choice }) },
    pick(key) {
      state.picks[state.at] = key
      game.choice = null
      if (state.at === 'w') { state.at = 'b'; game.persist(); return handOver() }
      playLocal(M.createMatch(tc, { sets: state.picks, unlock: UNLOCK }, { scenes: state.scenes }), { fresh: true, random: state.random })
    }
  }
  const handOver = () => {
    const c = state.at
    raise({ title: state.random ? `Набор для ${OF[c]}` : `${SIDE[c]} выбирают набор`, text: `${SIDE[C.other(c)]}, отвернитесь: набор соперника скрыт до его первого умения.`, button: `Я играю ${BY[c]}` })
    pickScreen()
  }
  game.persist()
  handOver()
}
const SIDE = { w: 'Белые', b: 'Чёрные' }, BY = { w: 'белыми', b: 'чёрными' }, OF = { w: 'белых', b: 'чёрных' }

function playLocal(match, { fresh = false, draft = null, seen = null, random = false } = {}) {
  premove = null; viewPly = null
  const tc = match.tc
  game = {
    kind: 'local', power: true, match: () => match, color: null, problem: () => null,
    nameOf: c => SIDE[c], scoreOf: () => null, seen: seen ?? starsOf(M.current(match)),
    persist() { flow.bind(match.moves.length); store.set('local', match.result ? null : { phase: 'play', snap: M.snapshot(match, now(), { open: true }), flow: flow.save(), seen: game.seen, random }) },
    restart() { game.persist(); draftLocal(tc, newDraft(random, match.scenes)) },
    leave: home, close() { game.persist() }
  }
  flow.n = null
  gameScreen()
  turnTo(M.turnOf(match))
  if (fresh) beep('start')
  flow.bind(match.moves.length); flow.load(draft, M.current(match))
  passDevice()
  game.persist()
  refresh(false)
}
function resumeLocal(s) {
  const bad = () => { store.set('local', null); home(); toast('Сохранение повреждено') }
  if (s.phase === 'draft') {
    const random = s.random === true, dealt = [s.picks?.w, s.picks?.b].every(k => M.validSet(k) || (!random && k === null))
    return dealt && ['w', 'b'].includes(s.at) && (s.at === 'w' || s.picks.w) ? draftLocal(s.tc ?? null, { picks: s.picks, at: s.at, choice: s.choice ?? null, random, scenes: s.scenes === 'pause' ? 'pause' : 'skip' }) : bad()
  }
  const match = M.restore(s.snap, now(), {}, { allowUnlock: true, grace: sceneTime, renew: true })
  if (!match || !match.power) return bad()
  playLocal(match, { draft: s.flow, seen: s.seen, random: s.random === true })
}

// ---------- партия с ботом ----------
// Запасной ход: если бот не ответил или ошибся, партия не должна встать.
function anyMove(m, c) {
  const some = list => list[Math.floor(Math.random() * list.length)]
  if (!m.power) return C.toUci(some(Array.from({ length: 64 }, (_, s) => C.legalMoves(M.current(m), s)).flat()))
  const f = new Flow(), S = M.current(m)
  f.bind(m.moves.length)
  for (let step = 0; step < 6; step++) {
    const x = f.scene(S, c), pool = x.options?.length ? x.options.map(o => o.v) : x.moves.map(o => o.str)
    if (x.act) return x.act
    if (!pool.length) return null
    const act = f.take(some(pool), x)
    if (act) return act
  }
  return null
}
function newBot(o) {
  const foe = C.other(o.color), random = o.picks === 'random'
  if (o.mode !== 'power') return playBot(M.createMatch(o.tc), o, { fresh: true })
  cleanup(); cleanup = () => {}
  const picks = { [o.color]: random ? randomSet() : null, [foe]: randomSet() }
  game = {
    kind: 'bot', power: true, drafting: { picks, at: o.color, random }, match: () => null, color: o.color, problem: () => null, screen: 'pick', choice: null,
    nameOf: c => (c === o.color ? myName() : 'Бот'), scoreOf: () => null, leave: home, close() {}, persist() {},
    pick(key) { playBot(M.createMatch(o.tc, { sets: { ...picks, [o.color]: key }, unlock: UNLOCK }, { scenes: o.scenes }), o, { fresh: true }) }
  }
  pickScreen()
}
function playBot(match, o, { fresh = false, draft = null, seen = null } = {}) {
  const power = !!match.power, engine = createBot({ level: o.level })
  premove = null; viewPly = null
  const own = {
    kind: 'bot', power, color: o.color, engine, level: o.level, thinking: false, turnNo: 0, match: () => match, problem: () => null,
    nameOf: c => (c === o.color ? myName() : 'Бот'), scoreOf: () => null, seen,
    persist() { if (power) flow.bind(match.moves.length); store.set('bot', match.result ? null : { o, snap: M.snapshot(match, now(), { open: true }), flow: power ? flow.save() : null, seen: own.seen }) },
    restart() { newBot({ ...o, color: C.other(o.color) }) },
    leave: home, close() { stopBot(own); own.engine.close?.(); own.persist() }
  }
  game = own
  M.resume(match, now())
  flow.n = null
  gameScreen()
  turnTo(o.color)
  if (power) { flow.bind(match.moves.length); flow.load(draft, M.current(match)); starCheck() }
  if (fresh) beep('start')
  own.persist()
  refresh(false)
  botTurn()
}
function resumeBot(s) {
  const o = s?.o, m = ['w', 'b'].includes(o?.color) && M.restore(s.snap, now(), {}, { allowUnlock: true, grace: sceneTime, renew: true })
  if (!m || !!m.power !== (o.mode === 'power')) { store.set('bot', null); home(); return toast('Сохранение повреждено') }
  playBot(m, o, { draft: s.flow, seen: s.seen })
}
// Ответ, которого бот ждёт сейчас, больше не нужен.
function stopBot(own = game) { own.turnNo++; own.thinking = false; own.engine?.stop() }
const sleep = ms => new Promise(done => setTimeout(done, ms))
// shown — конец сцены моего хода: бот думает во время неё, а отвечает после. В режиме паузы ждёт и с раздумьем.
async function botTurn(shown = null) {
  const own = game, m = own.match(), c = C.other(own.color), id = ++own.turnNo
  const live = () => game === own && own.turnNo === id && !m.result
  if (m.result || M.turnOf(m) !== c) return
  own.thinking = true
  refresh(false)
  if (m.scenes === 'pause') while (live() && (show?.lock || left() > 0)) await sleep(60)
  if (!live()) return
  const usual = { easy: 400, normal: 1000, hard: 2000 }[own.level] ?? 1000, budgetMs = m.tc ? Math.min(usual, M.remaining(m, c, now()) / 20) : usual
  let done = null
  try { [done] = await Promise.all([own.engine?.think({ kind: own.power ? 'power' : 'classic', match: m, color: c, budgetMs }), shown, sleep(350)]) } catch (e) { console.warn('Бот не ответил', e) }
  if (!live()) return
  own.thinking = false
  const a = own.power ? done?.act : done?.uci
  if (a && botPlay(a)) return
  if (done) console.warn('Ход бота не принят', JSON.stringify(done))
  for (let i = 0; i < 20; i++) if (botPlay(anyMove(m, c))) return
}
// Ход любой стороны в партии с ботом.
function botPlay(a) {
  const own = game, m = own.match()
  if (!a || left() > 0) return false
  const rec = M.play(m, a, now(), null, own.power ? { grace: sceneTime } : {})
  if (!rec || rec.need) return false
  const shown = own.power ? perform(own.color) : null
  viewPly = null
  moveSound(m)
  if (m.result) { premove = null; setTimeout(() => beep('end'), 180) }
  if (own.power) starCheck()
  own.persist()
  refresh(!own.power)
  if (m.result) return true
  if (M.turnOf(m) !== own.color) botTurn(shown)
  else if (!own.power) firePremove()
  return true
}
// Возврат снимает ответ бота вместе со своим ходом.
const botUndo = () => M.undoTo(game.match(), game.color)
// Бот соглашается на ничью, только если он не впереди по материалу на доске
const WORTH = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
function offerBotDraw() {
  const m = game.match(), sum = c => board.position.reduce((a, p) => a + (p && C.colorOf(p) === c ? WORTH[p.toLowerCase()] ?? 0 : 0), 0)
  const bot = C.other(game.color)
  if (sum(bot) > sum(game.color)) return toast('Бот отказался от ничьей')
  stopBot(); M.finish(m, null, 'agreement', now()); beep('end'); game.persist(); refresh()
  toast('Бот согласился на ничью')
}
function undoBot() {
  const m = game.match(), to = botUndo()
  if (to === null || !M.truncate(m, to, now())) return
  stopBot()
  premove = null; viewPly = null
  dropShow()
  flow.clear()
  game.persist()
  refresh(false)
  botTurn()
}

const turnTo = c => { board.flip(c === 'b'); boardB.flip(c === 'b') }

// Шторка передачи устройства: под ней нет ни мин, ни черновика, часы стоят.
let shade = null
function raise(text, scene = false) {
  shade?.remove()
  // Личные сообщения предыдущего игрока убираем, общие ждут под шторкой: их время не идёт.
  const next = game.drafting?.at ?? M.turnOf(game.match())
  dropToasts(t => t.to && t.to !== next)
  shade = curtain({ ...text, onReady: () => {
    shade?.remove(); shade = null
    app.inert = false
    if (game.screen === 'game') { M.resume(game.match(), now()); starCheck() }
    if (scene) { unveiled(); replay(game.match().moves.length, true) } else refresh(false)
    if (game.screen === 'game') board.el.focus({ preventScroll: true })
  } })
  app.inert = true
  document.body.append(shade)
  shade.querySelector('button')?.focus()
}
// scene: получивший устройство сначала видит сцену хода соперника.
function passDevice(scene = false) {
  const m = game.match(), c = M.turnOf(m)
  game.handing = null
  M.pause(m, now())
  raise({ title: `Ход ${OF[c]}`, text: `Передайте устройство. ${SIDE[C.other(c)]}, отвернитесь.${m.moves.length ? '' : ' Набор соперника скрыт до его первого умения.'}`, button: `Я играю ${BY[c]}` }, scene)
  // Доску поворачиваем и сцену убираем, когда их уже не видно.
  dropShow()
  turnTo(c)
}
// Соперник только что раскрыл набор: метка переворачивается уже на глазах у получившего устройство.
function unveiled() {
  const m = game.match(), rec = m.moves.at(-1)
  if (rec.c === viewer() || m.states.at(-2).shown[rec.c] || !M.current(m).shown[rec.c]) return
  ui.badges[rec.c] = setBadge(null, { onClick: () => showSets() })
  toast(`${SIDE[rec.c]} раскрыли набор: ${SETS[M.current(m).sets[rec.c]].name}`)
}
// Звезда открывается навсегда, сообщаем владельцу один раз.
function starCheck() {
  const me = viewer(), S = M.current(game.match()), open = S.led && starsOf(S)
  if (!open || !me) return
  game.seen ??= { ...open }
  if (open[me] && !game.seen[me]) toast('Звезда открыта', me)
  game.seen[me] = open[me]
}

function commit(uci) {
  if (game.power) return act(uci)
  if (game.kind === 'bot') return botPlay(uci)
  if (game.kind === 'online') return game.session.move(uci)
  const m = game.match()
  if (!M.play(m, uci, now())) return false
  viewPly = null
  moveSound(m)
  if (m.result) setTimeout(() => beep('end'), 180)
  if (game.turn && !m.result) setTimeout(() => { if (game?.match() === m && !m.result) board.flip(M.turnOf(m) === 'b') }, 350)
  refresh()
  return true
}
const moveSound = m => { const x = m.moves.at(-1); beep(x.check || /[+#]/.test(x.san) ? 'check' : x.captured ? 'capture' : 'move') }

// ---------- экран партии ----------
const ui = {}
// Уход с экрана партии закрывает её, а смена экрана внутри той же партии (выбор набора ↔ игра) нет.
function leaving(extra = () => {}) {
  const own = game
  // home() обнуляет game раньше уборки, поэтому паузу сцены сверяем всегда.
  return () => { extra(); dropShow(); if (game === own && !own.swap) { own.close(); game = null; dropShade() } holdShow() }
}
function within(make) { const own = game; own.swap = true; make(); own.swap = false }
function dropShade() { shade?.remove(); shade = null; app.inert = false }

function gameScreen() {
  board.ctl = game.power ? powerCtl('A') : classicCtl
  plainBoard()
  game.screen = 'game'
  ui.badges = { w: null, b: null }
  board.clear()
  board.flip(false)
  ui.title = h('p', { class: 'opening' })
  ui.moves = h('ol', { class: 'moves', 'aria-label': 'Ходы' })
  ui.notice = h('div', { class: 'notice', 'aria-live': 'polite' })
  ui.actions = h('div', { class: 'actions' })
  ui.nav = h('div', { class: 'nav' }, [['first', 'В начало', () => go(0)], ['back', 'Ход назад', () => step(-1)], ['next', 'Ход вперёд', () => step(1)], ['last', 'К текущей позиции', () => go(Infinity)]]
    .map(([ic, l, f]) => h('button', { type: 'button', 'aria-label': l, title: l, onclick: f }, icon(ic))),
    game.power && (ui.again = h('button', { type: 'button', 'aria-label': 'Повторить сцену', onclick: again }, h('span', { class: 'ic', html: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4M19.5 3.5v4.2h-4.2M10 9l5 3l-5 3z"/></svg>' }))),
    h('button', { type: 'button', 'aria-label': 'Повернуть доску', title: 'Повернуть доску (F)', onclick: turnBoard }, icon('flip')))
  ui.power = game.power ? h('div', { class: 'power' }) : null
  within(() => screen(head(game.kind === 'online' ? 'Партия' : game.kind === 'bot' ? 'Партия с ботом' : 'Вдвоём за экраном'), h('div', { class: 'info' }, ui.title, game.power && h('button', { type: 'button', class: 'link-btn', onclick: () => showSets() }, 'Наборы'),
    h('button', { type: 'button', class: 'round gear', 'aria-label': 'Настройки', title: 'Настройки', onclick: openSettings }, icon('gear'))), ...(game.power ? [ui.nav, ui.moves] : [ui.moves, ui.nav]), ui.power, ui.notice, ui.actions))
  const t = setInterval(tick, 100)
  const save = setInterval(() => {
    if (game?.power || game?.kind === 'bot') game.match().result || game.persist()
    else if (game?.session && !game.match().result) store.set('session', { ...store.get('session', {}), ...game.session.save() })
  }, 3000)
  cleanup = leaving(() => { clearInterval(t); clearInterval(save) })
}
const turnBoard = () => { if (locked()) return; finishShow(); board.flip(); boardB.flip(board.flipped); refresh(false) }

function tick() {
  if (!game) return
  const m = game.match()
  if (!m) return
  if (game.kind === 'online') game.session.tick()
  else if (m.tc && !m.result && M.remaining(m, M.turnOf(m), now()) <= 0) { M.flag(m, M.turnOf(m), now()); board.clear(); beep('end'); refresh() }
  if (game) { clocks(); if (ui.wait) ui.wait(); holding() }
}
// Режим «эффекты ставят игру на паузу»: сколько мс ещё стоят часы и ждут ходы.
function left() {
  const m = game?.match()
  return !m || m.result || m.scenes !== 'pause' ? 0 : M.sceneLeft(m, now())
}
const locked = () => !!show?.lock && left() > 0
const holdText = () => `Пауза: эффект · ${(left() / 1000).toFixed(1).replace('.', ',')} с`
function holding() {
  if (!game.power) return
  const on = left() > 0 && !shade
  if (on) ui.title.textContent = holdText() + (game.session && !game.session.connected ? ' · нет связи' : '')
  if (on === !!game.held) return
  game.held = on
  if (!on) refresh(false)
}
function go(p) {
  if (locked()) return
  finishShow()
  const n = game.match().moves.length, from = viewPly ?? n, to = Math.max(0, Math.min(p, n))
  const stops = game.power && !still.matches ? stopsBetween(game.match(), from, to) : []
  const distance = Math.abs(to - from), reverse = to < from
  if (game.power && distance === 1 && hasScene(Math.max(from, to))) {
    // План всегда строится в прямом порядке. Назад проигрываем готовую шкалу.
    return replay(Math.max(from, to), false, { historyStops: reverse ? stops.reverse() : stops, reverse })
  }
  viewPly = to === n ? null : to
  board.selected = null
  if (distance > 1 && !still.matches && !prefs.calm) {
    const count = reverse ? Math.min(distance, 6) : 1
    const jump = Array.from({ length: count + 1 }, (_, i) => game.match().states[Math.round(from + (to - from) * i / count)])
    run({}, null, false, false, { jump, reverse })
    return refresh(false)
  }
  if (stops.length) {
    // Если открыт черновик, начинаем с записанного положения, не затрагивая выбор игрока.
    if (scene?.mode !== 'idle') {
      const pos = game.match().states[from].pos
      board.set(P.chars(pos), { ids: pos.at, animate: false })
      board.el.getBoundingClientRect()
    }
    return playSteps(stops)
  }
  // Через несколько очередей прямой путь между позициями не соответствует ходу.
  refresh(distance === 1)
}
const step = d => go((viewPly ?? game.match().moves.length) + d)

// Панель сразу показывает выбранную очередь. Любой ввод завершает показ, как и для сцен.
function playSteps(stops) {
  const mark = show = { settle }
  let timer
  function settle(animate = false) {
    if (show !== mark) return
    clearTimeout(timer)
    const rest = held
    show = held = null
    if (rest) drawBoards(...rest, animate)
  }
  function advance() {
    if (show !== mark) return
    const pos = stops.shift()
    if (!pos) return settle(true)
    const to = pos.at.findIndex((id, s) => id && board.ids?.[s] !== id && board.ids?.includes(id))
    const last = to < 0 ? null : { from: board.ids.indexOf(pos.at[to]), to }
    board.set(P.chars(pos), { ids: pos.at, last })
    timer = setTimeout(advance, 220) // переход фигуры 170 мс и короткая остановка
  }
  refresh(false)
  advance()
}
function again() {
  if (locked()) return
  const ply = viewPly ?? game.match().moves.length
  if (hasScene(ply)) { finishShow(); replay(ply) }
}

function fmt(ms) {
  const s = ms / 1000
  if (s < 10) return '0:0' + (Math.floor(s * 10) / 10).toFixed(1)
  const t = Math.ceil(s), hr = Math.floor(t / 3600), mm = Math.floor((t % 3600) / 60), ss = String(t % 60).padStart(2, '0')
  return hr ? `${hr}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`
}
function clocks() {
  const m = game.match()
  if (!m.tc) return
  for (const c of ['w', 'b']) {
    const el = ui['clock_' + c], rest = M.remaining(m, c, now())
    if (!el) continue
    if (left() > 0 && !shade && M.turnOf(m) === c) el.dataset.hold = holdText(); else delete el.dataset.hold
    const text = fmt(rest)
    if (el.textContent !== text) el.textContent = text
    el.classList.toggle('on', !m.result && M.turnOf(m) === c)
    el.classList.toggle('low', rest < 20000)
  }
}
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
function material(state) {
  const count = { w: {}, b: {} }
  let diff = 0
  for (const p of state.board) if (p) { const c = C.colorOf(p), t = C.typeOf(p); count[c][t] = (count[c][t] ?? 0) + 1; diff += VALUE[t] * (c === 'w' ? 1 : -1) }
  const extra = c => [...'qrbnp'].map(t => (count[c][t] ?? 0) - (count[C.other(c)][t] ?? 0)).flatMap((n, i) => Array(Math.max(0, n)).fill('qrbnp'[i]))
  return { w: { list: extra('w'), plus: Math.max(0, diff) }, b: { list: extra('b'), plus: Math.max(0, -diff) } }
}
// Метка набора живёт всю партию: перерисовка не должна обрывать её переворот и щелчок.
function badgeOf(c) {
  const key = shownSet(c), old = ui.badges[c]
  // Своя метка за одним экраном открывается и закрывается без переворота: это не раскрытие.
  const opened = key && old && !old.key && M.current(game.match()).shown[c]
  if (!old || (old.key !== key && !opened)) return ui.badges[c] = setBadge(key, { onClick: () => showSets() })
  if (opened) old.reveal(key, { calm: prefs.calm || undefined })
  return old
}
// Набор стороны c, который можно показать на экране, или null.
function shownSet(c) {
  const m = game.match(), S = M.current(m)
  return game.kind === 'online' || m.result || S.shown[c] || c === viewer() ? S.sets[c] ?? null : null
}
function strip(el, c, mat) {
  const focused = el.querySelector('.sb-box')?.contains(document.activeElement)
  const s = game.scoreOf(c), online = game.kind === 'online', foe = online && c !== game.session.color
  ui['clock_' + c] = game.match().tc ? h('time', { class: 'clock' }) : null
  el.replaceChildren(
    h('span', { class: 'who who-' + c, 'aria-hidden': 'true', html: pieceSvg(c === 'w' ? 'K' : 'k') }),
    h('div', { class: 'pl' },
      h('p', { class: 'nm' }, h('span', { class: 'nt' }, game.nameOf(c)), game.power && badgeOf(c), online && game.session.matchNo > 1 && h('b', { class: 'pts', title: 'Счёт серии' }, String(s).replace('.5', '½').replace(/^0½/, '½')), foe && h('i', { class: 'link' + (game.session.connected ? '' : ' off'), title: game.session.connected ? 'На связи' : 'Нет связи' })),
      // Фигуры соперника, которых у него меньше: чистый перевес игрока.
      h('p', { class: 'mat', 'aria-hidden': 'true' }, mat[c].list.map(t => h('span', { html: pieceSvg(c === 'w' ? t : t.toUpperCase()) })), mat[c].plus > 0 && h('b', {}, '+' + mat[c].plus))),
    ...(ui['clock_' + c] ? [ui['clock_' + c]] : []))
  if (focused) el.querySelector('button.sb')?.focus({ preventScroll: true })
}

const RU = { K: 'Кр', Q: 'Ф', R: 'Л', B: 'С', N: 'К' }
const ruSan = s => s.replace(/[KQRBN]/g, x => RU[x]).replace(/O/g, '0').replace(/-/g, '–')

function refresh(animate = true) {
  if (!game) return
  if (game.screen === 'pick') return refreshPick()
  if (game.power) return refreshPower(animate)
  const m = game.match(), n = m.moves.length, ply = viewPly ?? n, st = m.states[ply], last = m.moves[ply - 1]
  board.set(st.board, { animate, last, check: C.inCheck(st) ? C.kingSquare(st) : null, premove: viewPly === null ? premove : null })
  const mat = material(st)
  const bottom = board.flipped ? 'b' : 'w'
  strip(strips.bottom, bottom, mat)
  strip(strips.top, C.other(bottom), mat)
  clocks()
  ui.title.textContent = game.thinking ? 'Бот думает…' : openingName(m.moves) ?? (n ? 'Дебют не из справочника' : 'Начальная позиция')
  const cell = i => m.moves[i] && h('button', { type: 'button', class: i + 1 === ply ? 'now' : '', 'aria-current': i + 1 === ply ? 'true' : null, onclick: () => go(i + 1) }, ruSan(m.moves[i].san))
  ui.moves.replaceChildren(...Array.from({ length: Math.ceil(n / 2) }, (_, i) => h('li', {}, h('span', {}, i + 1 + '.'), cell(2 * i), cell(2 * i + 1))))
  ui.moves.querySelector('.now')?.scrollIntoView({ block: 'nearest' })
  if (last && animate && viewPly === null) board.say.textContent = `${ply % 2 ? 'Белые' : 'Чёрные'}: ${ruSan(last.san)}`
  notice()
  actions()
}

// ---------- экран партии с умениями ----------
const flow = new Flow() // черновик текущей очереди
let scene = null // что сейчас показано и что можно выбрать

// Чьими глазами смотрим. За шторкой и после партии за одним экраном — ничьими.
function viewer() {
  if (game.kind !== 'local') return game.color
  const m = game.match()
  return shade || !m || m.result ? null : game.handing ?? M.turnOf(m)
}
const canAct = m => viewPly === null && !m.result && viewer() === M.turnOf(m) && !M.current(m).needReveal?.length && !(left() > 0) && (!game.session || (game.session.connected && !game.session.waiting))
function plainBoard() {
  app.classList.remove('split')
  boards.replaceChildren(board.el)
  board.el.tabIndex = 0
  board.el.setAttribute('role', 'application')
  for (const b of [board, boardB]) { b.setPick(null); b.setBadges([]); b.setZones([]); b.setDiff([]); b.setTag(null) }
}
function powerCtl(tag) {
  const on = () => scene && (scene.on === tag || scene.on === 'AB') && !scene.squares && !scene.act
  return {
    canPick: s => on() && scene.moves.some(m => m.from === s),
    targets: s => (on() ? [...new Set(scene.moves.filter(m => m.from === s).map(dest))] : []),
    tryMove: (from, to) => { if (scene.on === 'AB') for (const b of [board, boardB]) { b.selected = null; b.paint() } return chooseMove(scene.moves.filter(m => m.from === from && dest(m) === to), to, tag === 'B' ? boardB : board) },
    cancel() {}
  }
}
// Развилка: выбор фигуры и клетки виден сразу на обеих досках.
for (const [one, two] of [[board, boardB], [boardB, board]]) for (const type of ['pointerdown', 'pointerup', 'keydown']) {
  one.el.addEventListener(type, () => {
    if (scene?.on !== 'AB') return
    two.selected = one.selected
    two.paint()
    markMovable()
  })
}
function markMovable() {
  const from = scene.on === 'AB' && board.selected === null ? scene.moves.map(m => m.from) : []
  for (const b of [board, boardB]) b.cells.forEach((el, s) => el.classList.toggle('may', from.includes(s)))
}
// Одной паре клеток могут отвечать превращение и проход через ворота: тогда спрашиваем.
function chooseMove(list, to, b) {
  if (!list.length) return false
  if (list.length === 1) return take(list[0].str) !== false
  const own = scene
  ;(async () => {
    if (list.some(m => m.promo)) {
      const t = await b.promote(to, M.turnOf(game.match()))
      list = list.filter(m => m.promo === t)
    }
    const str = list.length > 1 ? await ask('Как сходить?', list.map(m => [m.str, m.exit != null ? `Через ворота: вход ${C.name(m.to)}` : 'Обычным ходом'])) : list[0]?.str
    if (str && scene === own) take(str)
  })()
  return false
}
// Выбор клетки, хода или варианта попадает в черновик либо сразу становится ходом.
function take(v) {
  const ready = flow.take(v, scene)
  if (ready) return act(ready)
  touch()
}
function touch() { finishShow(); game.persist(); refresh() }

// ---------- сцены ----------
// Пока идёт сцена, доски держат прежнее положение, а панель уже показывает новое. show — метка текущей сцены.
let show = null, held = null // held — что нарисовать на досках после сцены
// Запись номер ply глазами me: положения до и после неё и список сцен.
function castOf(ply, me) {
  const m = game.match(), rec = m.moves[ply - 1]
  if (!rec) return { list: [] }
  const [before, after] = [m.states[ply - 1], m.states[ply]].map(S => (game.session ? S : mask(veil(S, me), me)))
  try { return { ply, before, after, rec, list: plan({ before, after, rec, viewer: me }) } } catch (e) { console.warn('Сцена не построена', e); return { list: [] } }
}
const hasScene = ply => castOf(ply, viewer()).list.length > 0
function drawBefore({ before, ply }, me) { scene = flow.scene(before, null); drawBoards(before, M.view(game.match(), ply - 1), me, false, false) }
// Разыгрывает последнюю запись глазами me. Обещание исполняется, когда доска встала в новое положение.
// null, если показывать нечего и доска рисуется как обычно.
function perform(me) {
  const cut = !!show
  if (cut) dropShow() // прошлая сцена не успела закончиться
  const cast = castOf(game.match().moves.length, me)
  if (!cast.list.length) return null
  // На досках мог остаться черновик или просмотр истории: сцена начинается с положения до очереди.
  if (cut || viewPly !== null || scene?.mode !== 'idle') { viewPly = null; flow.clear(); drawBefore(cast, me) }
  return run(cast, me, true, game.match().scenes === 'pause')
}
// Повтор записи номер ply: черновик текущей очереди при этом не теряется.
function replay(ply, lock = false, history) {
  const me = viewer(), cast = castOf(ply, me)
  const target = history?.reverse ? ply - 1 : ply
  viewPly = target >= game.match().moves.length ? null : target
  board.selected = null
  // После шторки режим паузы доигрывает ход соперника целиком, повтор из истории можно пропустить.
  if (cast.list.length) { drawBefore(cast, me); run(cast, me, false, lock && left() > 0, history) }
  refresh(false)
}
function run({ before, after, rec }, me, live, lock = false, history) {
  // Повтор из истории без связи не ждёт её: он ничего не решает в партии.
  if (!live) vfx.default.resume()
  const own = game, mark = show = { live, lock }, shown = new Promise(done => {
    mark.settle = () => {
      if (show !== mark) return
      const rest = held
      show = held = null
      // Панель уже показывает новое. Пересобирать её нельзя: нажатие, которое прервало сцену, потеряло бы свою кнопку.
      if (game === own) { if (rest) { drawBoards(...rest, false); if (live && own.match().result) notice() } else if (own.power) refresh(false) }
      done()
    }
  })
  Promise.resolve().then(() => show === mark && vfx.play({ before, after, rec, ...history, viewer: me, board, boardB, badge: rec && ui.badges[rec.c]?.isConnected ? ui.badges[rec.c] : null, settle: mark.settle, lock }))
    .catch(e => console.warn('Сцена прервана', e)).then(mark.settle)
  return shown
}
// Обрыв связи замораживает сцену с табличкой и звуком, связь вернулась — идут дальше с того же места.
// Партия кончилась или соперник ушёл насовсем — ждать нечего, сцена доигрывает.
function holdShow() {
  const s = game?.session, off = !!s && !s.connected && !s.left && !s.match?.result
  if (off) vfx.default.pause(); else vfx.default.resume()
}
function finishShow() { const own = show; if (own && !locked()) { vfx.skip(); own.settle() } }
function dropShow() { show = held = null; vfx.clear() }
// Любое нажатие сразу завершает сцену и попадает уже в готовое положение.
addEventListener('pointerdown', finishShow, true)
addEventListener('keydown', finishShow, true)

function act(a) {
  const m = game.match(), n = m.moves.length
  if (left() > 0) return false
  if (game.kind === 'bot') { const ok = botPlay(a); if (!ok) { toast('Так сходить нельзя'); refresh(false) } return ok }
  if (game.kind === 'online') {
    const ok = game.session.move(a)
    if (!ok && !game.session.waiting) toast('Так сходить нельзя', game.session.color)
    refresh(false)
    return !!ok
  }
  const before = M.turnOf(m), rec = M.play(m, a, now(), null, { grace: sceneTime })
  if (!rec || rec.need) { toast('Так сходить нельзя', before); refresh(false); return false }
  const shown = perform(before), own = game
  viewPly = null
  flow.bind(n + 1)
  moveSound(m)
  if (m.result) setTimeout(() => beep('end'), 180)
  else if (M.turnOf(m) !== before) {
    // До шторки экран ещё принадлежит тому, кто ходил, но часы уже стоят.
    M.pause(m, now())
    if (shown) { game.handing = before; shown.then(() => { if (game === own && own.handing) { passDevice(true); refresh(false) } }) } else passDevice()
  }
  game.persist()
  refresh(false)
  return true
}

// За одним экраном снимается одна последняя запись, если это обычный ход.
const lastPlain = m => M.undoTo(m, C.other(M.turnOf(m)))
const undoTitle = (m, to) => (m.power && to === null && m.moves.length ? 'В последних ходах было умение' : null)
function undoLocal() {
  const m = game.match(), to = lastPlain(m)
  if (to === null || !M.truncate(m, to, now())) return
  viewPly = null
  flow.clear()
  passDevice()
  game.persist()
  refresh(false)
}

function ask(title, options) {
  return new Promise(done => {
    let v = null
    const dlg = h('dialog', { class: 'dlg', 'aria-label': title, onclose: () => { dlg.remove(); done(v) }, onclick: e => { if (e.target === dlg) dlg.close() } },
      h('div', { class: 'dlg-in ask-in' }, h('h2', {}, title), options.map(([k, label]) => button(label, () => { v = k; dlg.close() }, { cls: 'wide' }))))
    document.body.append(dlg)
    dlg.showModal()
  })
}

const sideWord = c => (game.kind === 'local' ? SIDE[c] : c === game.color ? 'Вы' : game.kind === 'bot' ? 'Бот' : 'Соперник')
function turnText(m, S) {
  if (m.result) return 'Партия окончена'
  if (viewPly !== null) return 'Просмотр прошлой позиции'
  if (left() > 0) return holdText()
  if (game.session && !game.session.connected) return 'Нет связи'
  if (game.thinking) return 'Бот думает…'
  const c = M.turnOf(m), who = sideWord(c), you = who === 'Вы', many = game.kind === 'local' || you
  if (game.session?.waiting) return 'Соперник проверяет мину…'
  // Есть ли у него спасение и может ли он вернуть фигуры, знает только программа соперника: его набор ещё скрыт.
  if (S.needReveal?.length || (!S.fork && !S.sets[c] && !P.legal(S.pos, c).length)) return 'Соперник проверяет позицию…'
  if (S.fork) return S.fork.reply ? `${who} ${many ? (you ? 'выбираете' : 'выбирают') : 'выбирает'} доску` : `${who} ${many ? (you ? 'отвечаете' : 'отвечают') : 'отвечает'} на развилку`
  const turn = game.kind === 'local' ? `Ход ${OF[c]}` : you ? 'Ваш ход' : 'Ход соперника'
  return turn + (S.side ? ': доски A и B' : '')
}

function refreshPower(animate) {
  const m = game.match(), n = m.moves.length, ply = viewPly ?? n, v = M.view(m, ply), me = viewer(), can = canAct(m)
  // За одним экраном движок знает чужую мину, поэтому черновик строим без неё.
  const S = game.session ? v.S : veil(v.S, me)
  flow.bind(n)
  scene = flow.scene(S, can ? me : null)
  if (scene.broken) { flow.clear(); scene = flow.scene(S, can ? me : null) }
  if (show) held = [S, v, me, can]; else drawBoards(S, v, me, can, animate)

  const mat = material(v), bottom = board.flipped ? 'b' : 'w'
  strip(strips.bottom, bottom, mat)
  strip(strips.top, C.other(bottom), mat)
  clocks()
  ui.title.textContent = turnText(m, S)
  const cell = x => (x ? h('button', { type: 'button', class: x.ply === ply ? 'now' : '', 'aria-current': x.ply === ply ? 'true' : null, title: [x.text, ...newsAt(x.ply).map(e => `${sideWord(e.c)}: ${e.text}`)].join('\n'), 'aria-label': x.text, onclick: () => go(x.ply) }, moveText(m, x)) : h('span', {}))
  ui.moves.replaceChildren(...M.rows(m).map((r, i) => h('li', {}, h('span', {}, i + 1 + '.'), r.map(cell))))
  const done = m.moves[ply - 1]
  if (done && animate && viewPly === null && scene.mode === 'idle') board.say.textContent = `${SIDE[done.c]}: ${done.san}`
  powerPanel(m, S, me, can, effectsFor({ ...S, pos: scene.pos, led: scene.led }, me).list)
  ui.again.disabled = !hasScene(ply)
  ui.again.title = ui.again.disabled ? 'В этой очереди сцены нет' : 'Повторить сцену (R)'
  notice()
  actions()
  showNow() // после остальных частей панели: от них зависит высота списка
}
// Прокручивает только сам список, а не страницу.
function showNow() {
  const list = ui.moves, now = list?.querySelector('.now')
  if (!now) return
  const a = list.getBoundingClientRect(), b = now.getBoundingClientRect()
  if (b.bottom > a.bottom - 6) list.scrollTop += b.bottom - a.bottom + 6
  else if (b.top < a.top + 6) list.scrollTop -= a.top - b.top + 6
}
addEventListener('resize', () => { if (game?.power && game.screen === 'game') showNow() })
function abilityAt(m, ply) {
  const rec = m.moves[ply - 1]
  if (!rec) return null
  const { act, c } = rec, S = m.states[ply]
  const i = act.p ?? (act.c !== undefined ? 2 : null), set = S.sets[c]
  return i !== null && set && S.shown[c] ? { c, set, i, power: SETS[set].powers[i] } : null
}

// Запись умения: в узком списке вместо названия виден значок.
function moveText(m, x) {
  const text = x.text.replace(' · вторая доска: ', ' · B: '), ability = abilityAt(m, x.ply)
  if (!ability) return text
  const { set, i, power: { name } } = ability
  const head = text.startsWith(name) && text.slice(name.length).match(/^(?:: | · | (?=поставлена))/)?.[0]
  if (!head) return text
  const at = name.length + head.length
  return [h('span', { class: 'mv-ic', html: powerIcon(set, i) }), h('span', { class: 'mv-nm' }, text.slice(0, at)), text.slice(at).replaceAll(' · ', '\u00a0·\u00a0')]
}

function drawBoards(S, v, me, can, animate) {
  const { A, B } = scene, draft = scene.mode !== 'idle', two = !!B
  // Доски меняются местами только по кнопке, сначала крупная A.
  if (!two) setBig(board)
  need = !two || !can || scene.act ? null
    : scene.on === 'AB' ? { on: 'AB', text: 'Ответ на любой доске' }
    : S.gift && !flow.active && P.giftOptions(S).length ? { on: 'B', text: 'Перенос с доски B' }
    : ['A', 'B'].includes(scene.on) ? { on: scene.on, text: `Выбор на доске ${scene.on}` } : null
  drawSwap()
  if (app.classList.contains('split') !== two) {
    animate = false
    app.classList.toggle('split', two)
    boards.replaceChildren(...(two ? [board.el, boardB.el, swap] : [board.el]))
    placeToasts()
  }
  board.set(A, { animate, ids: draft ? null : scene.pos.at, last: draft ? scene.last : v.last, check: draft ? scene.check : v.check })
  board.setTag(two ? 'A' : null)
  const fx = effectsFor({ ...S, pos: scene.pos, led: scene.led }, me)
  board.setBadges(fx.badges)
  board.setZones(fx.zones)
  const picking = tag => (scene.squares && scene.on === tag ? { squares: scene.squares, chosen: scene.chosen, onPick: take, preview: scene.area } : null)
  board.setPick(picking('A'))
  if (two) {
    const second = S.side ?? S.gift, diff = differ(A, B)
    boardB.set(B, { animate, ids: draft ? null : second.pos.at, last: scene.lastB, check: scene.checkB ?? (second && !scene.lastB && P.inCheck(second.pos, second.pos.turn) ? P.kingSq(second.pos, second.pos.turn) : null) })
    boardB.setTag('B')
    boardB.setPick(picking('B'))
    board.setDiff(diff); boardB.setDiff(diff)
  } else board.setDiff([])
  // Рамка показывает, на какой доске сейчас выбирать.
  board.el.classList.toggle('live', two && can && !scene.act && scene.on !== 'B')
  boardB.el.classList.toggle('live', two && can && !scene.act && scene.on !== 'A')
  markMovable()
}

function newsAt(ply) {
  const m = game.match(), rec = m.moves[ply - 1]
  return rec ? [...eventsOf(m.states[ply - 1], m.states[ply], rec), ...(game.notes?.get(rec) ?? [])] : []
}
// Набор может открыться и без хода: такую новость держим при последней записи.
function remember({ color, set }) {
  const rec = game.match().moves.at(-1), text = `Раскрыт набор: ${SETS[set].name}`
  if (!rec || game.match().moves.some(x => x.c === color && x.events?.includes(text))) return
  game.notes ??= new WeakMap()
  game.notes.set(rec, [...(game.notes.get(rec) ?? []), { c: color, text }])
}
function powerPanel(m, S, me, can, effects) {
  const box = [], live = viewPly === null && !m.result
  // Кнопки умений появились под неподвижным указателем: описание ждёт настоящего движения.
  if (!ui.power.querySelector('.pw')) ui.power.classList.remove('aimed')
  ui.power.classList.toggle('busy', scene.mode !== 'idle')
  if (live && me && S.fork) box.push(forkBar(S, can))
  else if (live && can && flow.active) box.push(...draftPanel(S, me))
  else if (live && me) {
    if (can && !scene.moves.length) box.push(h('p', { class: 'hint' }, 'Обычных ходов нет, выручит только умение.'))
    if (can && S.gift && P.giftOptions(S).length) box.push(button('Перенести фигуры с доски B', () => { flow.transfer(); touch() }, { cls: 'main', ic: 'next' }))
    box.push(powerBar({ set: S.sets[me], status: P.status(S, me), active: null, disabled: !can, onStart: i => { flow.start(i); touch(); (scene.on === 'B' ? boardB : board).el.focus({ preventScroll: true }) } }))
  }
  if (!live) {
    const ability = abilityAt(m, viewPly ?? m.moves.length)
    if (ability) {
      const { c, set, i, power } = ability
      box.push(h('ul', { class: 'pw-list', 'aria-label': 'Использованное умение' },
        h('li', {}, h('span', { class: 'pw-ic', html: powerIcon(set, i) }),
          h('div', {}, h('p', { class: 'pw-t' }, h('b', {}, power.name), h('span', {}, KIND[power.kind])),
            h('p', { class: 'pw-cd' }, SIDE[c] + ' · ' + SETS[set].name),
            h('p', {}, power.text)))))
    }
  }
  // Событие видно до следующего хода того же игрока, в том числе во время черновика.
  const news = recentEvents(m.moves, viewPly ?? m.moves.length, newsAt)
  if (news.length) box.push(h('ul', { class: 'events', 'aria-label': 'События последних ходов' }, news.map(e => h('li', {}, h('b', {}, `${sideWord(e.c)}:`), ' ', e.text))))
  if ((scene.mode === 'idle' || S.fork) && effects.length) box.push(effectsList(effects))
  ui.power.replaceChildren(...box)
}
function draftPanel(S, me) {
  const ready = !!scene.act, named = flow.i !== null
  const past = named && !ready && pastFor(S, me, flow.i)
  const bar = draftBar({
    title: named ? SETS[S.sets[me]].powers[flow.i].name : flow.gift ? 'Перенос с доски B' : 'Ход на двух досках',
    step: ready ? null : flow.steps + (flow.m ? 2 : 1), say: ready ? 'Проверьте позицию и подтвердите' : scene.area ? `Выберите ${board.flipped ? 'правый верхний' : 'левый нижний'} угол квадрата 2×2` : scene.say,
    options: (scene.options ?? []).map(o => ({ v: o.v, label: o.label })), onOption: take,
    onEnd: scene.end ? () => { if (flow.gift) flow.done = true; else flow.end = true; touch() } : null, endLabel: flow.gift ? 'Завершить выбор' : 'Завершить',
    onBack: flow.steps ? () => { flow.back(); touch() } : null,
    onCancel: () => { flow.clear(); touch() },
    onConfirm: ready ? () => act(scene.act) : null,
    note: scene.warn ? scene.warn : scene.replies ? `Общие ответы соперника: ${scene.replies.join(', ')}` : ''
  })
  return [past?.length && ribbon(past.map(x => ({ ...x, flipped: board.flipped }))), bar].filter(Boolean)
}
function forkBar(S, can) {
  const picking = !!S.fork.reply, [a, b] = scene.names, many = scene.options?.length > 8
  return h('section', { class: 'card fork' },
    h('header', {}, h('h3', {}, 'Развилка'), h('p', {}, `A: ${a} · B: ${b}`, picking && ` · ответ: ${scene.answer}`)),
    h('p', { class: 'hint' }, can ? (picking ? 'Выберите доску, которая останется в партии.' : many ? 'Сходите на любой доске, ход повторится на обеих.' : 'Сходите на любой доске или выберите общий ответ.')
      : picking ? 'Соперник выбирает, какая доска останется.' : 'Соперник выбирает один ответ на оба хода.'),
    can && h('div', { class: picking ? 'row' : 'replies' + (many ? ' many' : '') }, scene.options.map(o => button(o.label, () => take(o.v), { cls: picking ? 'main' : '' }))))
}

// Описание обоих наборов, доступное в любой момент партии, и когда у каждого откроется звезда.
let setsDlg = null
function showSets(fresh = false) {
  const m = game.match(), S = M.current(m), me = viewer() ?? (board.flipped ? 'b' : 'w'), online = game.kind !== 'local', pair = [me, C.other(me)]
  setsDlg?.close()
  const from = document.activeElement, row = from?.closest?.('.strip')
  const dlg = setsDlg = setsDialog({ mine: shownSet(pair[0]), foe: shownSet(pair[1]), names: online ? ['Ваш набор', 'Набор соперника'] : pair.map(c => 'Набор ' + OF[c]) }), dealt = game.session?.picks === 'random'
  if (fresh) {
    dlg.querySelector('h1').textContent = dealt ? `Ваш набор: ${SETS[S.sets[me]].name}` : 'Партия начинается'
    dlg.classList.add('fresh')
    if (dealt) dlg.querySelector('.sd h2').remove()
    if (dealt) dlg.querySelector('.head').after(h('p', { class: 'hint' }, game.session.role === 'guest' ? 'Создатель партии выбрал случайные наборы.' : 'Наборы выпали случайно.'))
    dlg.querySelector('.dlg-in').append(button('Играть', () => dlg.close(), { cls: 'main wide', autofocus: true }))
  }
  dlg.querySelectorAll('.sd').forEach((el, i) => {
    const shut = !shownSet(pair[i]) && el.querySelector('.hint')
    if (shut) shut.textContent = fresh ? 'Скрыт до его первого умения.' : 'Ещё не раскрыт: откроется с первым умением.'
    if (!fresh) (shut || el.querySelector('.sd-h'))?.after(h('p', { class: 'sd-loss' }, starText(S, pair[i])))
  })
  dlg.addEventListener('close', () => {
    if (setsDlg === dlg) setsDlg = null
    // Метки игроков пересобираются, поэтому ищем такую же кнопку на том же месте.
    const back = from?.isConnected && from.matches('button') ? from : row?.querySelector('button.sb') ?? board.el
    if (!shade && game?.screen === 'game') back.focus({ preventScroll: true })
  })
}
function starText(S, c) {
  if (starsOf(S)[c]) return 'Звезда открыта.'
  const loss = P.lossOf(S.pos, c)
  return `Звезда откроется после потери ${P.STAR_LOSS} очков: потеряно ${loss} из ${P.STAR_LOSS}.`
}

// ---------- выбор набора ----------
function pickScreen() {
  game.screen = 'pick'
  board.ctl = powerCtl('A')
  scene = null
  plainBoard()
  picture('Начальная позиция')
  board.clear()
  const c = game.session?.color ?? game.drafting.at
  board.flip(c === 'b')
  board.set(C.initialState().board, { animate: false })
  Object.assign(ui, { picked: null, notice: h('div', { class: 'notice', 'aria-live': 'polite' }), foot: h('footer', { class: 'foot' }), about: h('div', { class: 'body' }) })
  within(() => screen(head(game.session ? (game.session.picks === 'random' ? 'Случайный набор' : 'Выбор набора') : game.kind === 'bot' ? (game.drafting.random ? 'Случайный набор' : 'Выбор набора') : `Набор для ${OF[c]}`, () => game.leave()), ui.about, ui.notice, ui.foot))
  const t = setInterval(() => ui.wait?.(), 300)
  cleanup = leaving(() => clearInterval(t))
  refresh(false)
}
function refreshPick() {
  const s = game.session, bot = game.kind === 'bot', random = s ? s.picks === 'random' : game.drafting.random, mine = s?.draft?.mine?.set ?? null, c = s ? s.color : game.drafting.at
  const line = (name, text) => h('p', { class: 'caption' }, h('b', {}, name), ' · ' + text)
  strips.top.replaceChildren(line(game.nameOf(C.other(c)), s ? (s.draft?.theirs ? 'набор готов' : random ? 'получает набор' : 'выбирает набор') : random || bot ? 'набор скрыт' : game.drafting.picks[C.other(c)] ? 'выбор сделан' : 'выбирают после вас'))
  strips.bottom.replaceChildren(line(game.nameOf(c), mine ? 'набор готов' : random ? 'набор выпал случайно' : s || bot ? 'выбираете набор' : 'выбирают набор'))
  // Список не пересобираем без нужды, чтобы не сбивать прокрутку.
  const state = shade ? 'shade' : mine ?? 'open'
  if (ui.picked !== state) {
    ui.picked = state
    ui.about.classList.toggle('wait', !!mine)
    ui.about.replaceChildren(...(shade ? [] : mine
      ? [h('div', { class: 'pulse' }), h('p', { class: 'big' }, SETS[mine].name), h('p', { class: 'status', role: 'status' }, random ? 'Набор выпал случайно. Ждём соперника' : 'Ждём выбор соперника')]
      : random ? (s ? [h('p', { class: 'status', role: 'status' }, 'Раздаём наборы…')] : setCard(game.drafting.picks[c]))
      : [h('p', { class: 'hint' }, `${s || bot ? 'Вы играете ' + BY[c] + '. ' : ''}Соперник не увидит ваш набор, пока вы не примените умение.`), ...pickCards()]))
  }
  ui.foot.replaceChildren(...(shade || mine || (random && s) ? [] : random ? [button('Играть', () => game.pick(game.drafting.picks[c]), { cls: 'main wide' })] : [button(game.choice ? `Выбрать «${SETS[game.choice].name}»` : 'Выберите набор', () => {
    if (s) s.pick(game.choice); else game.pick(game.choice)
  }, { cls: 'main wide', disabled: !game.choice })]))
  notice()
}

// Случайная карточка сразу показывает, что выпало: подтверждать или нет, решает игрок.
function pickCards() {
  const cards = setPicker({ value: game.choice, onPick: k => { game.choice = k; game.persist(); refresh(false) } })
  const note = h('small', { role: 'status' }, 'Выпадет один из 27, до начала можно передумать')
  return [h('button', { type: 'button', class: 'item dice', onclick: () => {
    const k = randomSet()
    cards.querySelector(`[data-set=${k}]`).click()
    note.textContent = `Выпал набор «${SETS[k].name}»`
  } }, icon('dice'), h('span', {}, h('b', {}, 'Случайный набор'), note)), cards]
}
// Набор, который выпал игроку: название и три умения.
function setCard(key) {
  return [h('p', { class: 'big' }, `Ваш набор: ${SETS[key].name}`), h('p', { class: 'hint' }, SETS[key].about),
    h('ul', { class: 'pw-list' }, SETS[key].powers.map((p, i) => h('li', {}, h('span', { class: 'pw-ic', html: powerIcon(key, i) }), h('div', {},
      h('p', { class: 'pw-t' }, h('b', {}, p.name), h('span', {}, KIND[p.kind])),
      h('p', { class: 'pw-cd' }, p.star ? STAR : 'снова через ' + plural(p.cd, 'ход', 'хода', 'ходов')),
      h('p', {}, p.text)))))]
}

const REASONS = {
  checkmate: 'Мат', stalemate: 'Пат', repetition: 'Троекратное повторение', fifty: '50 ходов без взятий и ходов пешками', material: 'Мата поставить нечем',
  agreement: 'По соглашению', resign: 'Соперник сдался', time: 'Время вышло', abandon: 'Соперник ушёл', aborted: 'Связь пропала у обоих'
}
function outcome(m) {
  const { winner, kind } = m.result
  if (kind === 'aborted') return ['Партия не закончена', REASONS[kind]]
  const mine = game.kind === 'local' ? null : game.color
  const title = !winner ? 'Ничья' : mine ? (winner === mine ? 'Победа' : 'Поражение') : winner === 'w' ? 'Победили белые' : 'Победили чёрные'
  let why = REASONS[kind]
  if (kind === 'resign' && winner !== mine) why = mine ? 'Вы сдались' : `${winner === 'w' ? 'Чёрные' : 'Белые'} сдались`
  if (kind === 'abandon' && winner !== mine) why = 'Вас слишком долго не было'
  return [title, why]
}
const OFFER = { draw: 'Соперник предлагает ничью', takeback: 'Соперник просит вернуть ход', rematch: 'Соперник зовёт на реванш' }
function notice() {
  const m = game.match(), s = game.session, box = []
  ui.wait = null
  if (m?.result && !show?.live) { const [a, b] = outcome(m); box.push(h('div', { class: 'card result' }, h('h2', {}, a), h('p', {}, b), game.power && h('p', { class: 'both' }, 'Наборы: ' + ['w', 'b'].map(c => `${game.nameOf(c)} — ${SETS[shownSet(c)]?.name ?? 'не раскрыт'}`).join(', ')))) }
  if (s && !s.connected) {
    const gone = m?.result || s.left
    const text = h('p', {})
    const claim = m && !m.result && button('Засчитать победу', () => s.claim(), { cls: 'main' })
    ui.wait = () => {
      const left = Math.ceil((ABANDON_MS - (now() - s.lostAt)) / 1000)
      const t = gone ? 'Соперник вышел.' : s.canClaim ? 'Соперник не возвращается. Можно ждать дальше.' : `Нет связи с соперником, часы стоят.${m ? ` Через ${left} с можно будет засчитать победу.` : ''}`
      if (text.textContent !== t) text.textContent = t
      if (claim) claim.hidden = !s.canClaim
    }
    ui.wait()
    box.push(h('div', { class: 'card' }, text, game.problem() && h('p', { class: 'err' }, game.problem()), !m?.result && h('div', { class: 'row' }, claim, button('В меню', () => game.leave())), !m?.result && h('div', { class: 'row' }, checkNet())))
  } else if (game.power && s?.error) {
    box.push(h('div', { class: 'card' }, h('p', { class: 'err' }, game.problem()), h('div', { class: 'row' }, button('В меню', () => game.leave()))))
  } else if (s?.canClaim) {
    box.push(h('div', { class: 'card' }, h('p', {}, s.waiting ? 'Соперник не отвечает, сработала ли мина.' : 'Соперник не раскрывает набор.'), h('div', { class: 'row' }, button('Засчитать победу', () => s.claim(), { cls: 'main' }))))
  } else if (s?.offers.theirs) {
    box.push(h('div', { class: 'card ask' }, h('p', {}, OFFER[s.offers.theirs.kind]), h('div', { class: 'row' }, button('Согласиться', () => s.accept(), { cls: 'main' }), button('Отказаться', () => s.decline()))))
  } else if (s?.waiting || s?.needAt != null) ui.wait = () => { if (s.canClaim) notice() }
  else if (s?.offers.mine) box.push(h('p', { class: 'hint' }, 'Предложение отправлено, ждём ответа…'))
  ui.notice.replaceChildren(...box)
}

// Необратимое действие: первое нажатие спрашивает, второе выполняет.
function confirmButton(label, ask, run, opt = {}) {
  const b = button(label, () => {
    if (armed === b) { armed = null; return run() }
    armed = b
    b.classList.add('armed')
    b.lastChild.textContent = ask
    setTimeout(() => { if (armed === b) armed = null; b.classList.remove('armed'); b.lastChild.textContent = label }, 4000)
  }, opt)
  return b
}
function actions() {
  if (armed && ui.actions.contains(armed)) return
  const m = game.match(), s = game.session
  let list
  if (m.result) {
    list = [
      s ? s.connected && button('Реванш', () => s.offer('rematch'), { cls: 'main', disabled: !!s.offers.mine || !!s.offers.theirs }) : button(game.kind === 'bot' ? 'Реванш' : 'Ещё партия', () => game.restart(), { cls: 'main' }),
      game.power ? button('Скопировать запись', async () => { await copyText(M.toPgn(m, { w: game.nameOf('w'), b: game.nameOf('b') })); toast('Партия скопирована') }, { ic: 'copy' }) : button('Скопировать PGN', async () => { await copyText(M.toPgn(m, { w: game.nameOf('w'), b: game.nameOf('b') })); toast('Партия скопирована') }, { ic: 'copy' }),
      button('В меню', () => game.leave(), { ic: 'exit' })]
  } else if (s) {
    const off = !s.connected || !!s.offers.mine || !!s.offers.theirs
    list = [
      confirmButton('Сдаться', 'Точно?', () => s.resign(), { ic: 'flag', disabled: !s.connected }),
      button('Ничья', () => s.offer('draw'), { ic: 'half', disabled: off || m.moves.length < 2 }),
      button('Вернуть ход', () => s.offer('takeback'), { ic: 'undo', disabled: off || s.canTakeback() === null, title: undoTitle(m, s.canTakeback()) })]
  } else if (game.kind === 'bot') {
    list = [
      button('Вернуть ход', undoBot, { ic: 'undo', disabled: flow.active || botUndo() === null, title: flow.active ? 'Сначала закончите или отмените умение' : undoTitle(m, botUndo()) }),
      confirmButton('Сдаться', 'Точно?', () => { stopBot(); M.finish(m, C.other(game.color), 'resign', now()); beep('end'); game.persist(); refresh() }, { ic: 'flag' }),
      button('Ничья', offerBotDraw, { ic: 'half', disabled: flow.active || m.moves.length < 2 }),
      button('В меню', () => game.leave(), { ic: 'exit' })]
  } else {
    list = [
      game.power ? button('Вернуть ход', undoLocal, { ic: 'undo', disabled: !!game.handing || flow.active || lastPlain(m) === null, title: flow.active ? 'Сначала закончите или отмените умение' : undoTitle(m, lastPlain(m)) }) : button('Вернуть ход', () => { M.truncate(m, m.moves.length - 1, now()); viewPly = null; if (game.turn) board.flip(M.turnOf(m) === 'b'); refresh() }, { ic: 'undo', disabled: !m.moves.length }),
      confirmButton('Сдаться', 'Точно?', () => { M.finish(m, C.other(M.turnOf(m)), 'resign', now()); beep('end'); if (game.power) game.persist(); refresh() }, { ic: 'flag', disabled: !!game.handing }),
      // За одним экраном оба игрока рядом: второе нажатие и есть согласие
      confirmButton('Ничья', 'Согласны?', () => { M.finish(m, null, 'agreement', now()); beep('end'); if (game.power) game.persist(); refresh() }, { ic: 'half', disabled: !!game.handing || m.moves.length < 2 }),
      game.power ? button('В меню', () => game.leave(), { ic: 'exit' }) : confirmButton('В меню', 'Бросить партию?', () => game.leave(), { ic: 'exit' })]
  }
  ui.actions.replaceChildren(...list.filter(Boolean))
}

// ---------- мелочи ----------
async function copyText(t) {
  try { await navigator.clipboard.writeText(t) } catch {
    const a = h('textarea', { class: 'sr' }, t)
    document.body.append(a); a.select(); document.execCommand('copy'); a.remove()
  }
}
const toasts = h('div', { class: 'toasts', role: 'status' })
document.body.append(toasts)
// Сообщения встают поверх заголовка панели: там они не закрывают ни часы, ни имена, ни доску.
// Видны до трёх, остальные ждут очереди. to — сторона, если сообщение личное. Нажатие закрывает.
const readMs = text => Math.max(3000, 1000 + 70 * text.length)
let queue = []
function toast(text, to = null) {
  const same = queue.find(t => t.text === text && t.to === to)
  if (same) same.left = readMs(text)
  else {
    const t = { text, to, left: readMs(text) }
    t.el = h('p', { tabindex: '0', title: 'Нажмите, чтобы закрыть', onclick: () => dropToasts(x => x === t) }, text)
    queue.push(t)
  }
  showToasts()
}
function dropToasts(test) { queue = queue.filter(t => { if (test(t)) t.el.remove(); return !test(t) }); showToasts() }
function showToasts() {
  for (const t of queue.slice(0, 3)) if (!t.el.isConnected) toasts.append(t.el)
  placeToasts()
}
// Время идёт, только пока сообщение можно прочитать: не под указателем, не под шторкой и не за открытым окном.
let beat = now()
setInterval(() => {
  const d = Math.min(500, now() - beat)
  beat = now()
  if (!queue.length || shade || document.hidden || document.querySelector('dialog[open]') || toasts.matches(':hover, :focus-within')) return
  for (const t of queue.slice(0, 3)) t.left -= d
  if (queue.some(t => t.left <= 0)) dropToasts(t => t.left <= 0)
}, 100)
function placeToasts() {
  // Миниатюру второй доски не закрываем: по ней переключают доски.
  const r = panel.getBoundingClientRect(), left = phone.matches && innerHeight > innerWidth && app.classList.contains('split') ? 102 : 10
  Object.assign(toasts.style, { left: r.left + left + 'px', top: Math.min(r.top + (phone.matches ? 0 : 10), innerHeight - 70) + 'px', width: Math.min(r.width - left - 10, 352) + 'px' })
}
addEventListener('resize', placeToasts)
// Браузер шлёт события и тогда, когда под неподвижным указателем сменилась страница, поэтому сравниваем координаты.
let mouse = ''
addEventListener('pointerdown', e => { mouse = e.clientX + ' ' + e.clientY }, true)
// Касание не наводит: описание умения открывает долгое нажатие, а закрывает касание в другом месте.
let press = 0, pressed = false, pressAt = [0, 0]
addEventListener('pointerdown', e => {
  pressed = false
  clearTimeout(press)
  const slot = e.target.closest?.('.pw-slot')
  for (const x of document.querySelectorAll('.pw-slot.show')) if (x !== slot) x.classList.remove('show')
  if (e.pointerType === 'mouse') return
  ui.power?.classList.remove('aimed')
  if (!slot) return
  const a = panel.getBoundingClientRect(), b = slot.getBoundingClientRect()
  for (const [k, v] of [['l', a.left + 8], ['r', innerWidth - a.right + 8], ['b', innerHeight - b.top + 8]]) slot.style.setProperty('--tip-' + k, v + 'px')
  pressAt = [e.clientX, e.clientY]
  press = setTimeout(() => { pressed = true; slot.classList.add('show') }, 420)
}, true)
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => clearTimeout(press), true)
addEventListener('click', e => { if (pressed) { pressed = false; e.stopPropagation(); e.preventDefault() } }, true)
addEventListener('contextmenu', e => { if (e.target.closest?.('.pw')) e.preventDefault() })
addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse') { if (Math.hypot(e.clientX - pressAt[0], e.clientY - pressAt[1]) > 10) clearTimeout(press); return }
  const at = e.clientX + ' ' + e.clientY
  if (at !== mouse) { mouse = at; ui.power?.classList.add('aimed') }
}, true)

function openSettings() {
  const packs = packSettings(vfx.sfx.kinds)
  const set = (k, v) => { packs.stop(); prefs[k] = v; applyPrefs() }
  const range = h('input', { type: 'range', class: 'range', min: '0', max: '100', step: '5', value: String(Math.round(prefs.volume * 100)), disabled: !prefs.sound, oninput: e => set('volume', e.target.value / 100), onchange: () => beep('move') })
  const dlg = h('dialog', { class: 'dlg', 'aria-labelledby': 'dlg-title', onclose: () => { packs.close(); dlg.remove() }, onclick: e => { if (e.target === dlg) dlg.close() } },
    h('div', { class: 'dlg-in' },
      h('header', { class: 'head' }, h('h1', { id: 'dlg-title' }, 'Настройки'), h('button', { class: 'round', type: 'button', 'aria-label': 'Закрыть', onclick: () => dlg.close() }, icon('close'))),
      h('fieldset', { class: 'choice themes' }, h('legend', {}, 'Доска'), h('div', { class: 'opts' }, Object.entries(THEMES).map(([k, v]) =>
        h('label', {}, h('input', { type: 'radio', name: 'theme', checked: prefs.theme === k, onchange: () => set('theme', k) }), h('span', {}, h('i', { class: 'sw', 'data-board': k }), v))))),
      choice('Эффекты', FX, prefs.fx, k => set('fx', k)),
      toggle('Звуки', prefs.sound, v => { set('sound', v); range.disabled = !v; beep('move') }),
      h('label', { class: 'toggle' }, h('span', {}, 'Громкость'), range),
      packs.root,
      toggle('Показывать возможные ходы', prefs.dots, v => set('dots', v)),
      toggle('Координаты на доске', prefs.coords, v => set('coords', v)),
      button('Проверка подключения', () => { dlg.close(); openNet() }, { cls: 'wide' }),
      h('p', { class: 'hint' }, 'Лицензия GPL-3.0-or-later. Бот использует Stockfish (GPLv3).')))
  document.body.append(dlg)
  dlg.showModal()
}

addEventListener('keydown', e => {
  if (!game || shade || game.screen === 'pick' || e.target.closest?.('input, dialog') || e.ctrlKey || e.metaKey || e.altKey) return
  if (e.key === 'ArrowLeft') step(-1)
  else if (e.key === 'ArrowRight') step(1)
  else if (e.code === 'KeyF') turnBoard()
  else if (e.code === 'KeyR' && game.power) again()
  else return
  e.preventDefault()
})
// Escape в черновике — шаг назад. Перехватываем раньше доски, но не мешаем ей снять выделение или закрыть превращение.
addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !game?.power || !flow.active || viewPly !== null || shade || !scene || scene.mode === 'idle' || document.querySelector('dialog[open]')) return
  if ([board, boardB].some(b => b.selected !== null || b.over.classList.contains('on'))) return
  e.preventDefault()
  e.stopPropagation()
  flow.back()
  touch()
}, true)
// Кнопка «Назад» телефона: закрыть окно, отменить выбор, выйти в меню. false — закрывать нечего, приложение можно свернуть.
export function back() {
  finishShow()
  const dlg = [...document.querySelectorAll('dialog[open]')].at(-1), tip = document.querySelector('.pw-slot.show')
  if (dlg) { dlg.close(); return true }
  if (tip) { tip.classList.remove('show'); return true }
  const up = [board, boardB].find(b => b.over.classList.contains('on'))
  if (up) { up.closePromotion(); return true }
  if (game?.screen === 'game' || shade) {
    const m = game.match()
    if (!shade && game.power && flow.active && viewPly === null) { flow.clear(); touch(); return true }
    if (m?.result) { game.leave(); return true }
    const own = game, lost = game.kind === 'local' && !game.power
    ask(lost ? 'Бросить партию?' : 'Выйти в меню?', [['go', 'Выйти в меню'], ['stay', 'Остаться']]).then(v => { if (v === 'go' && game === own) own.leave() })
    return true
  }
  const out = panel.querySelector('.head [aria-label="Назад"]')
  out?.click()
  return !!out
}
window.__onBack = back
if (window.Capacitor?.isNativePlatform?.()) App.addListener('backButton', () => { if (!back()) App.minimizeApp() })

addEventListener('beforeunload', () => { if (game?.power || game?.kind === 'bot') game.persist(); else if (game?.session?.match && !game.match().result) store.set('session', { ...store.get('session', {}), ...game.session.save() }) })

applyPrefs()
setTurn(prefs.turn)
home()

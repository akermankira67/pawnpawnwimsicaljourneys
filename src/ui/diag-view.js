// Окно «Проверка сети»: пункты по мере проверки, вероятная причина, журнал последней попытки, свой TURN, копирование отчёта.
import { h, icon } from './dom.js'
import { runDiagnostics, checkTurn, judgeTurn, formatReport, formatIceLog, lastAttempt, describePair, conclude, TITLES } from '../net/diag.js'
import { setTurn as applyTurn, getTurn as currentTurn, cleanTurn } from '../net/config.js'
import { getIceLog } from '../net/p2p.js'

const ORDER = ['webrtc', 'relays', 'stun', 'nat', 'udp', 'turn', 'lan']
const MARK = {
  ok: ['M5 12.5l4.5 4.5L19 7.5', 'Порядок'], warn: ['M12 5v9M12 18.5v.5', 'Внимание'], fail: ['M7 7l10 10M17 7L7 17', 'Проблема'],
  skip: ['M7 12h10', 'Не проверялось'], info: ['M12 10.5V18M12 6v.5', 'Сведения'], run: ['M12 4a8 8 0 1 0 8 8', 'Проверяю'], wait: ['', 'Ждёт']
}
const mark = st => h('span', { class: 'dg-mark', 'data-st': st, role: 'img', 'aria-label': MARK[st][1], html: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${MARK[st][0]}"/></svg>` })

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true } catch {
    const a = h('textarea', { value: t, style: 'position:fixed;opacity:0' })
    document.body.append(a); a.select()
    const ok = document.execCommand('copy'); a.remove(); return ok
  }
}

export function openDiagnostics(root = document.body, { getTurn = currentTurn, setTurn = () => {}, app = 'PawnPawn Whimsical Journeys' } = {}) {
  let report = null, busy = false
  const saved = () => cleanTurn(getTurn?.() ?? [])[0] ?? null

  // ---- пункты проверки ----
  const rows = Object.fromEntries(ORDER.map(id => {
    const li = h('li', { class: 'dg-step', 'data-st': 'wait' }, mark('wait'), h('div', { class: 'dg-body' }, h('b', {}, TITLES[id]), h('p', { class: 'dg-text' }, 'Ещё не проверялось.')))
    return [id, li]
  }))
  const show = s => {
    const li = rows[s.id]
    if (!li) return
    li.dataset.st = s.status
    li.replaceChildren(mark(s.status), h('div', { class: 'dg-body' },
      h('b', {}, s.title), h('p', { class: 'dg-text' }, s.text),
      !!s.advice && h('p', { class: 'dg-advice' }, h('span', {}, 'Что сделать: '), s.advice),
      s.details?.length > 0 && h('details', { class: 'dg-more' }, h('summary', {}, 'Подробнее'), h('ul', {}, s.details.map(d => h('li', {}, d))))))
  }
  const list = h('ol', { class: 'dg-steps', 'aria-live': 'polite' }, ORDER.map(id => rows[id]))
  const verdict = h('div', { class: 'note dg-verdict', hidden: true, 'aria-live': 'polite' })
  const showVerdict = v => {
    verdict.hidden = false
    verdict.dataset.st = v.status
    verdict.replaceChildren(h('p', { class: 'dg-cause' }, h('b', {}, 'Скорее всего, причина: '), v.cause), !!v.advice && h('p', { class: 'dg-advice' }, h('span', {}, 'Что сделать: '), v.advice))
  }

  // ---- журнал последней попытки ----
  const logBox = h('div', { class: 'dg-log' })
  const showLog = () => {
    const log = getIceLog(), last = lastAttempt(log)
    logBox.replaceChildren(
      h('p', {}, !last ? 'В этом запуске игра ещё не пыталась соединиться с соперником. Попробуйте начать партию по сети, затем вернитесь сюда.'
        : `${last.kind === 'table' ? 'Партия' : 'Поиск соперника'}: ${last.result}` + (last.result === 'идёт' ? '.' : ' — ' + describePair(last.pair) + '.')),
      log.length > 0 ? h('details', { class: 'dg-more' }, h('summary', {}, 'Весь журнал'), h('pre', {}, formatIceLog(log).join('\n\n'))) : null)
  }

  // ---- свой TURN ----
  const cur = saved()
  const field = (label, props) => h('label', { class: 'field' }, h('span', {}, label), h('input', { autocomplete: 'off', spellcheck: false, ...props }))
  const fUrl = field('Адрес', { placeholder: 'turn:сервер:3478', value: cur?.urls.join(' ') ?? '' })
  const fUser = field('Имя', { value: cur?.username ?? '' })
  const fPass = field('Пароль', { type: 'password', value: cur?.credential ?? '' })
  const turnMsg = h('p', { class: 'hint dg-turn-msg', 'aria-live': 'polite' }, cur ? 'Свой TURN сохранён и используется в новых соединениях.' : '')
  const entered = () => cleanTurn({ urls: fUrl.lastChild.value, username: fUser.lastChild.value, credential: fPass.lastChild.value })[0] ?? null
  const testTurn = h('button', { class: 'btn', type: 'button', onclick: async () => {
    const t = entered()
    if (!t) { turnMsg.textContent = fUrl.lastChild.value.trim() ? 'Адрес должен начинаться с turn: или turns:' : 'Сначала впишите адрес TURN-сервера.'; return }
    testTurn.disabled = true; turnMsg.textContent = 'Проверяю TURN… (до 10 секунд)'
    const s = judgeTurn(await checkTurn([t]), false)
    testTurn.disabled = false
    turnMsg.textContent = s.text + (s.advice ? ' ' + s.advice : '')
    turnMsg.dataset.st = s.status
    if (report) { report.steps = report.steps.map(x => (x.id === 'turn' ? s : x)); show(s); report.verdict = conclude(report.steps, getIceLog()); showVerdict(report.verdict) }
  } }, 'Проверить TURN')
  const save = h('button', { class: 'btn', type: 'button', onclick: () => {
    const t = entered()
    if (!t && fUrl.lastChild.value.trim()) { turnMsg.textContent = 'Адрес должен начинаться с turn: или turns:'; return }
    applyTurn(t ? [t] : [])
    setTurn(t)
    turnMsg.dataset.st = ''
    turnMsg.textContent = t ? 'Сохранено. Действует для новых соединений.' : 'Свой TURN убран.'
  } }, 'Сохранить')

  // ---- запуск и отчёт ----
  const start = h('button', { class: 'btn main wide', type: 'button', onclick: async () => {
    if (busy) return
    busy = true; start.disabled = true; start.textContent = 'Проверяю…'; verdict.hidden = true
    for (const id of ORDER) { rows[id].dataset.st = 'wait'; rows[id].replaceChildren(mark('wait'), h('div', { class: 'dg-body' }, h('b', {}, TITLES[id]), h('p', { class: 'dg-text' }, 'Ждёт очереди.'))) }
    try {
      report = await runDiagnostics({ onStep: show, turn: entered() ?? saved() ?? [], iceLog: getIceLog() })
      showVerdict(report.verdict)
    } catch (e) {
      showVerdict({ status: 'fail', cause: 'проверка прервалась с ошибкой: ' + (e?.message ?? e), advice: 'Скопируйте отчёт и пришлите разработчику.' })
    }
    showLog()
    busy = false; start.disabled = false; start.textContent = 'Проверить ещё раз'
  } }, 'Проверить')
  const copy = h('button', { class: 'btn wide', type: 'button', onclick: async () => {
    const r = report ? { ...report, iceLog: getIceLog() } : { at: new Date().toISOString(), steps: [], verdict: { cause: 'проверка ещё не запускалась.', advice: '' }, iceLog: getIceLog() }
    const ok = await copyText(formatReport(r, { app }) + '\n\n' + navigator.userAgent.replace(/\s*\([^)]*\)/, ''))
    copy.lastChild.textContent = ok ? 'Отчёт скопирован' : 'Не удалось скопировать'
    setTimeout(() => { copy.lastChild.textContent = 'Скопировать отчёт' }, 2500)
  } }, icon('copy'), h('span', {}, 'Скопировать отчёт'))

  const dlg = h('dialog', { class: 'dlg dg', 'aria-labelledby': 'dg-title', onclose: () => dlg.remove(), onclick: e => { if (e.target === dlg) dlg.close() } },
    h('div', { class: 'dlg-in' },
      h('header', { class: 'head' }, h('h1', { id: 'dg-title' }, 'Проверка сети'), h('button', { class: 'round', type: 'button', 'aria-label': 'Закрыть', onclick: () => dlg.close() }, icon('close'))),
      h('p', { class: 'hint' }, 'Найдёт, что мешает соединиться с соперником. Займёт до полуминуты. Ваши адреса уходят только на серверы, которые игра и так использует, а в отчёте они скрыты.'),
      start, verdict, list,
      h('section', { class: 'dg-sec' }, h('h2', {}, 'Последняя попытка соединения'), logBox),
      h('section', { class: 'dg-sec' }, h('h2', {}, 'Свой TURN-сервер'),
        h('p', { class: 'hint' }, 'TURN — сервер-посредник: если компьютеры не могут соединиться напрямую, данные идут через него. Достаточно, чтобы он был задан у одного из игроков.'),
        h('p', { class: 'hint' }, 'Почему с Radmin VPN всё работает: он объединяет компьютеры в общую виртуальную сеть, и они соединяются, будто стоят рядом. Без VPN соединение идёт через интернет, а некоторые провайдеры (общий NAT на много абонентов) и брандмауэры его не пропускают — тогда и нужен TURN.'),
        fUrl, h('div', { class: 'dg-pair' }, fUser, fPass), h('div', { class: 'row' }, testTurn, save), turnMsg),
      copy))
  root.append(dlg)
  showLog()
  dlg.showModal()
  return dlg
}

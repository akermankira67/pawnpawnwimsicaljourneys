// Панели режима «С наборами»: получают данные и обратные вызовы, движка не знают, каждая функция возвращает элемент.
//   setPicker({ value, onPick(key) })            карточки наборов; выбор переключает сама и сообщает ключ
//   setBadge(key | null, { onClick? })           метка набора у игрока; null — закрытая карточка «Набор скрыт». У элемента есть:
//       .key; .card — карточка внутри; .reveal(key, { calm? }) → Promise — раскрыть с переворотом 350 мс, calm — сменой кадра
//       Сам элемент (обёртка) при раскрытии не меняется: на нём эффекты играют щелчок. Хранить его между перерисовками, а не создавать заново
//   powerBar({ set, status, active, disabled, onStart(i) })   status[i] = { ready, wait, why } (+ у звезды open, loss, need)
//   draftBar({ title, step, say, options:[{v,label}], onOption(v), onEnd, endLabel?, onBack, onCancel, onConfirm, note })   null — кнопки нет
//   effectsList([{ kind, text } | { kind, title, at, count }])   at: null — «клетка скрыта»; пустой список → пустой скрытый элемент
//   ribbon([{ chars, flipped, last, caption, marked, onClick? }])
//   curtain({ title, text, button, onReady })    поверх всего окна, убирает её тот, кто показал
//   choiceCards([{ tag, title, chars, flipped, last, diff, button, onClick, disabled? }])
//   setsDialog({ mine, foe, names? })            <dialog>, открывается сам; names = [заголовок, заголовок]
//   Ещё: plural(n, один, два, пять) → «3 хода»; KIND — подписи видов умений; STAR — когда доступна звезда
import { h, icon } from './dom.js'
import { SETS, SET_KEYS } from '../core/sets.js'
import { setIcon, powerIcon, effectIcon, hiddenIcon } from './power-icons.js'
import { mini } from './mini.js'

export const KIND = { before: 'до хода', instead: 'вместо хода', move: 'особый ход', reply: 'в начале хода' }
export const STAR = 'после потери фигур на 13 очков, затем снова через 8 ходов'
export const plural = (n, one, few, many) => n + ' ' + (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? few : many)
const turns = n => plural(n, 'ход', 'хода', 'ходов')
const pic = (html, cls = '') => h('span', { class: 'pw-ic ' + cls, html })
const mark = d => h('span', { class: 'pw-mark', html: `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="${d}"/></svg>` })
const starIcon = () => h('i', { class: 'pw-star', role: 'img', 'aria-label': 'Звёздное умение',
  html: '<svg viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M10 1l2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4L.8 7.7l6.4-.9Z"/></svg>' })
export const powerName = p => h('b', {}, p.star && starIcon(), p.name)
const LOCK = 'M2.5 5.5h7V11h-7zM4 5.5V3.5a2 2 0 0 1 4 0v2', CHECK = 'M2 6.5L5 9.5L10 3', CLOCK = 'M6 1.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9M6 3.5V6l1.7 1.2', CROSS = 'M3 3l6 6M9 3l-6 6'
const text = (label, onclick, cls = '') => h('button', { type: 'button', class: 'btn ' + cls, onclick }, h('span', {}, label))

// Умения набора с типом, ожиданием и правилом.
function powersOf(key) {
  return h('ul', { class: 'pw-list' }, SETS[key].powers.map((p, i) => h('li', {},
    pic(powerIcon(key, i)),
    h('div', {},
      h('p', { class: 'pw-t' }, powerName(p), h('span', {}, KIND[p.kind])),
      h('p', { class: 'pw-cd' }, p.star ? STAR : 'снова через ' + turns(p.cd)),
      h('p', {}, p.text)))))
}

export function setPicker({ value = null, onPick }) {
  const cards = SET_KEYS.map(k => h('button', { type: 'button', class: 'sp-card', 'data-set': k, onclick: () => { show(k); onPick?.(k) } },
    pic(setIcon(k)), h('b', {}, SETS[k].name), h('small', {}, SETS[k].about)))
  const el = h('div', { class: 'sp', role: 'group', 'aria-label': 'Выбор набора' })
  function show(key) {
    const at = SET_KEYS.indexOf(key), kids = [...cards]
    cards.forEach((c, i) => { c.classList.toggle('on', i === at); c.setAttribute('aria-pressed', String(i === at)) })
    el.querySelector('.sp-more')?.remove()
    if (at < 0) return
    // Подробности встают под строкой с выбранной карточкой, сами карточки не переезжают.
    const more = h('section', { class: 'sp-more' + (at % 2 ? ' r' : ''), 'aria-label': 'Умения набора ' + SETS[key].name }, powersOf(key))
    kids[Math.min(at | 1, kids.length - 1)].after(more)
    if (el.isConnected) requestAnimationFrame(() => { more.scrollIntoView({ block: 'nearest' }); cards[at].scrollIntoView({ block: 'nearest' }) })
  }
  el.append(...cards)
  show(value)
  return el
}

const FLIP = 350
export function setBadge(key, { onClick = null } = {}) {
  const face = k => {
    const kids = k ? [pic(setIcon(k)), h('span', {}, SETS[k].name)] : [pic(hiddenIcon()), h('span', {}, 'Набор скрыт')]
    const tip = k ? SETS[k].about : 'Откроется, когда игрок применит умение', cls = 'sb' + (k ? '' : ' none')
    return onClick
      ? h('button', { type: 'button', class: cls, title: tip, 'aria-label': k ? `Набор «${SETS[k].name}», показать умения` : 'Набор скрыт, показать наборы', onclick: onClick }, kids)
      : h('span', { class: cls, title: tip }, kids)
  }
  const card = h('span', { class: 'sb-card' }, face(key))
  const el = h('span', { class: 'sb-box' }, card)
  const swap = () => { const focused = card.contains(document.activeElement); card.replaceChildren(face(el.key)); if (focused) card.querySelector('button')?.focus() }
  let turn = null
  Object.assign(el, {
    key, card,
    reveal(next, { calm = matchMedia('(prefers-reduced-motion: reduce)').matches } = {}) {
      if (!next || next === el.key) return turn ?? Promise.resolve()
      el.key = next
      if (calm) { swap(); return Promise.resolve() }
      // Половина оборота до ребра, смена стороны, вторая половина. Таймер важнее анимации: в свёрнутом окне карточка всё равно раскроется.
      const flip = card.animate([{ transform: 'rotateY(0)' }, { transform: 'rotateY(90deg)', offset: .5 }, { transform: 'rotateY(-90deg)', offset: .5 }, { transform: 'rotateY(0)' }], { duration: FLIP, easing: 'ease-in-out' })
      turn = new Promise(done => { setTimeout(swap, FLIP / 2); setTimeout(() => { flip.cancel(); turn = null; done() }, FLIP) })
      return turn
    }
  })
  return el
}

// Состояние одного умения: короткая подпись для кнопки и полная для подсказки.
function stateOf(p, s) {
  if (!s) return { k: 'off', short: '', long: '' }
  if (s.free) return { k: 'ready', short: 'бесплатно', long: 'Можно применить без новой перезарядки.', ic: CHECK }
  if (s.ready) return p.star ? { k: 'open', short: 'открыто', long: 'Открыто: после применения снова через 8 ходов.', ic: CHECK } : { k: 'ready', short: 'готово', long: 'Готово.', ic: CHECK }
  // Звезда закрыта, пока потери не достигли 13 очков: замок с потерянным материалом.
  if (p.star && s.open === false) return { k: 'shut', short: `${s.loss} из 13`, long: `Звезда откроется после потери фигур на 13 очков: потеряно ${s.loss}.`, ic: LOCK }
  if (s.wait > 0) return { k: 'wait', short: `ждать ${turns(s.wait)}`, long: `Будет доступно через ${turns(s.wait)}.`, ic: CLOCK }
  return { k: 'no', short: s.why ?? 'недоступно', long: (s.why ?? 'Сейчас недоступно').replace(/\.?$/, '.'), ic: CROSS }
}

export function powerBar({ set, status = [], active = null, disabled = false, onStart }) {
  const bar = h('div', { class: 'pw', role: 'group', 'aria-label': `Умения набора «${SETS[set].name}»` })
  // Подсказка раскрывается туда, где в панели есть место.
  const aim = () => { const top = bar.closest('.panel')?.getBoundingClientRect().top ?? 0; bar.classList.toggle('down', bar.getBoundingClientRect().top - top < 150) }
  bar.addEventListener('pointerover', aim)
  bar.addEventListener('focusin', aim)
  bar.append(...SETS[set].powers.map((p, i) => {
    const st = stateOf(p, status[i]), on = active === i, can = on || (!disabled && !!status[i]?.ready)
    const tip = h('div', { class: 'pw-tip' + (i ? i === 2 ? ' at3' : ' at2' : ''), 'aria-hidden': 'true' },
      h('p', { class: 'pw-t' }, powerName(p), h('span', {}, KIND[p.kind])),
      h('p', {}, p.text),
      st.long && h('p', { class: 'pw-why' }, st.long))
    const slot = h('div', { class: 'pw-slot' })
    const b = h('button', {
      type: 'button', class: `pw-b is-${st.k}${on ? ' on' : ''}`, 'data-state': st.k, 'aria-pressed': String(on), 'aria-disabled': can ? null : 'true',
      'aria-label': `${p.name}${p.star ? ', звёздное умение' : ''}${st.short ? ', ' + (st.k === 'shut' ? 'закрыто, откроется ' : '') + st.short : ''}`, 'aria-description': `${p.text} ${st.long}`,
      // Недоступная кнопка остаётся в обходе с клавиатуры и по нажатию объясняет причину.
      onclick: () => { if (can) onStart?.(i); else slot.classList.toggle('show') },
      onblur: () => slot.classList.remove('show')
    },
      h('span', { class: 'pw-top' }, pic(powerIcon(set, i)), p.star && starIcon(), st.ic && mark(st.ic)),
      h('b', { class: p.name.length > 12 && !p.name.includes(' ') ? 'long' : '' }, p.name),
      h('span', { class: 'pw-st' }, h('span', {}, st.short), st.part !== undefined && h('span', { class: 'pw-bar' }, h('i', { style: `width:${Math.min(100, st.part * 100)}%` }))))
    slot.append(b, tip)
    return slot
  }))
  return bar
}

export function draftBar({ title, step = null, say = '', options = null, onOption, onEnd = null, endLabel = 'Завершить', onBack = null, onCancel, onConfirm = null, note = '' }) {
  return h('section', { class: 'dr', 'aria-label': title },
    h('header', {}, h('b', {}, title), step !== null && step !== '' && h('span', {}, typeof step === 'number' ? 'шаг ' + step : step)),
    say && h('p', { class: 'dr-say', role: 'status' }, say),
    options?.length > 0 && h('div', { class: 'dr-opts' + (options.length > 6 ? ' lots' : '') }, options.map(o => text(o.label, () => onOption?.(o.v)))),
    note && h('p', { class: 'dr-note' }, note),
    h('div', { class: 'dr-go' },
      onCancel && text('Отмена', onCancel),
      onBack && text('Шаг назад', onBack),
      onEnd && text(endLabel, onEnd, onConfirm ? '' : 'main'),
      onConfirm && text('Подтвердить', onConfirm, 'main')))
}

export function effectsList(items) {
  const row = x => {
    if (x.text !== undefined) return h('li', {}, pic(effectIcon(x.kind)), h('span', {}, x.text))
    const rest = [x.at ?? 'клетка скрыта', x.count !== undefined && x.count !== null && 'ещё ' + turns(x.count).replace(' ', '\u00a0')].filter(Boolean)
    return h('li', { class: x.at ? '' : 'off' }, pic(effectIcon(x.kind)), h('span', {}, h('b', {}, x.title), ' · ' + rest.join(' · ')))
  }
  return h('ul', { class: 'ef', 'aria-label': 'Действующие эффекты', hidden: !items.length }, items.map(row))
}

export function ribbon(items) {
  const el = h('div', { class: 'rb', role: 'group', 'aria-label': 'Последние позиции', tabindex: '0' }, items.map(x => mini(x.chars, x)))
  // Свежие позиции справа: лента открывается с конца.
  requestAnimationFrame(() => { el.scrollLeft = el.scrollWidth })
  return el
}

export function curtain({ title, text: body = '', button = 'Готово', onReady }) {
  const go = h('button', { type: 'button', class: 'btn main wide', onclick: () => onReady?.() }, h('span', {}, button))
  const el = h('div', { class: 'curtain', role: 'dialog', 'aria-modal': 'true', 'aria-label': title,
    onkeydown: e => {
      // Клавиши не доходят до игры под шторкой, фокус остаётся на кнопке.
      e.stopPropagation()
      if (e.key === 'Tab' || e.repeat) { e.preventDefault(); go.focus() }
    } },
    h('div', { class: 'curtain-in' }, h('div', { class: 'curtain-art', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('h2', {}, title), body && h('p', {}, body), go))
  el.addEventListener('pointerdown', e => { if (!go.contains(e.target)) e.preventDefault() })
  queueMicrotask(() => go.focus())
  requestAnimationFrame(() => { if (el.isConnected && document.activeElement !== go) go.focus() })
  return el
}

export function choiceCards(items) {
  return h('div', { class: 'cc' }, items.map(x => h('article', { class: 'cc-card' },
    x.title && h('h3', {}, x.title),
    mini(x.chars, { flipped: x.flipped, last: x.last, tag: x.tag, marked: x.diff ?? null }),
    x.diff?.length > 0 && h('p', { class: 'cc-diff' }, 'Отличия: ' + plural(x.diff.length, 'клетка', 'клетки', 'клеток')),
    x.button && h('button', { type: 'button', class: 'btn main', disabled: !!x.disabled, 'aria-label': x.title ? `${x.button}: ${x.title}` : null, onclick: x.onClick }, h('span', {}, x.button)))))
}

export function setsDialog({ mine, foe = null, names = ['Ваш набор', 'Набор соперника'] }) {
  const part = (key, title) => h('section', { class: 'sd' }, h('h2', {}, title),
    key ? [h('p', { class: 'sd-h' }, pic(setIcon(key)), h('b', {}, SETS[key].name), h('span', {}, SETS[key].about)), powersOf(key)] : h('p', { class: 'hint' }, 'Пока скрыт'))
  const dlg = h('dialog', { class: 'dlg sets', 'aria-label': 'Наборы игроков', onclose: () => dlg.remove(), onclick: e => { if (e.target === dlg) dlg.close() } },
    h('div', { class: 'dlg-in' },
      h('header', { class: 'head' }, h('h1', {}, 'Наборы'), h('button', { class: 'round', type: 'button', 'aria-label': 'Закрыть', onclick: () => dlg.close() }, icon('close'))),
      part(mine, names[0]), part(foe, names[1])))
  // Можно не открывать вручную: через миг диалог сам встанет в документ.
  queueMicrotask(() => { if (dlg.open) return; if (!dlg.isConnected) document.body.append(dlg); dlg.showModal() })
  return dlg
}


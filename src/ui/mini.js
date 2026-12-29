// Маленькая доска только для показа: ленты позиций, сравнения, предпросмотр.
// mini(chars, { flipped, last:{from,to}, tag:'A'|'B', caption, marked, onClick }) → элемент
// marked: true — выделить всю карточку; массив клеток — обвести их пунктиром.
import { h } from './dom.js'
import { pieceSvg } from './pieces.js'
import { fileOf, rankOf } from '../core/chess.js'

export function mini(chars, { flipped = false, last = null, tag = null, caption = '', marked = null, onClick = null } = {}) {
  const at = s => { const x = flipped ? 7 - fileOf(s) : fileOf(s), y = flipped ? rankOf(s) : 7 - rankOf(s); return `left:${x * 12.5}%;top:${y * 12.5}%` }
  const squares = Array.isArray(marked) ? marked : []
  const on = marked === true
  const board = h('div', { class: 'mb-board', 'aria-hidden': 'true' },
    last && [last.from, last.to].filter(s => Number.isInteger(s)).map(s => h('i', { class: 'mb-last', style: at(s) })),
    [...chars].map((p, s) => p && h('div', { class: 'mb-pc', style: at(s), html: pieceSvg(p) })),
    squares.map(s => h('i', { class: 'mb-diff', style: at(s) })),
    tag && h('b', { class: 'mb-tag' }, tag))
  const label = [tag && `Доска ${tag}`, caption || 'Позиция', on && 'отмечена'].filter(Boolean).join(', ')
  const kids = [board, caption && h('span', { class: 'mb-cap', title: caption }, caption)]
  const cls = 'mb' + (on ? ' mb-on' : '') + (tag ? ' mb-' + tag.toLowerCase() : '')
  return onClick
    ? h('button', { type: 'button', class: cls, 'aria-label': label, 'aria-pressed': String(on), onclick: onClick }, kids)
    : h('div', { class: cls, role: 'img', 'aria-label': label }, kids)
}

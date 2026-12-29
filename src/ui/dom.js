export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (k === 'class') el.className = v
    else if (k === 'html') el.innerHTML = v // только собственная разметка, никогда не текст соперника
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v
    else el.setAttribute(k, v === true ? '' : v)
  }
  el.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false))
  return el
}
const I = {
  flag: 'M5 21V4M5 5c5-3 8 3 14 0v9c-6 3-9-3-14 0',
  half: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 3v18M12 7h5M12 11h8M12 15h7',
  undo: 'M9 6L4 11l5 5M4 11h10a5 5 0 0 1 5 5v3',
  flip: 'M7 4v15M3.5 8L7 4l3.5 4M17 20V5M13.5 16l3.5 4l3.5-4',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  exit: 'M14 4h5v16h-5M4 12h11M11 8l4 4l-4 4',
  back: 'M15 5l-7 7l7 7', next: 'M9 5l7 7l-7 7', first: 'M18 5l-7 7l7 7M6 5v14', last: 'M6 5l7 7l-7 7M18 5v14',
  code: 'M4 6h16v12H4zM8 10v4M12 10v4M16 10v4', dice: 'M4 4h16v16H4zM8.5 8.5h.01M15.5 15.5h.01M12 12h.01',
  two: 'M8 11a3 3 0 1 0 0-6a3 3 0 1 0 0 6M16 11a3 3 0 1 0 0-6a3 3 0 1 0 0 6M2.5 19c.5-7 10.5-7 11 0M15 14.2c3.5-.4 6 1.3 6.5 4.800',
  plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18'
}
export const icon = n => h('span', { class: 'ic', html: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${I[n]}"/></svg>` })

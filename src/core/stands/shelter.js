// Набор shelter · D4C Love Train: заслон, страховка, перенаправление.
import {
  edit, qKill, qRevive, fixRights, entry, own, foes, lost, diedLastTurn, canStand, adjacent, addFx, inCheck, some,
  edge, spot, name, other
} from '../kit.js'
import { series, byType, tag, KIND } from './repair.js'

// 1. Заслон (ответ): после потери своей фигуры в прошлую очередь соперника своя живая пешка уходит в потери (жертва),
// погибшая встаёт на её клетку. Выборы: [пешка] и тип, если погибли фигуры разных типов. Затем обычный ход.
const screen = {
  say: ['Выберите пешку', 'Выберите погибшую фигуру'],
  list(S) {
    const pos = S.pos, c = pos.turn, out = []
    const dead = {}
    for (const p of diedLastTurn(pos, c)) dead[p.t] ??= p.id
    const types = Object.entries(dead)
    if (!types.length) return out
    for (const { s, id } of own(pos, c, 'p')) {
      for (const [t, did] of types) {
        const q = edit(pos)
        qKill(q, id, 'sacrifice', null)
        if (!canStand(q, did, s)) continue
        qRevive(q, did, s)
        out.push(entry(S, types.length > 1 ? [s, t] : [s], fixRights(q), { then: true, span: [s, s], note: `${spot(pos, s)}→${tag(t, s)}` }))
      }
    }
    return out
  }
}

// 2. Страховка: на два хода соперника защитить свою фигуру. Выборы: [фигура, запасное поле рядом со стартовым,
// 'h' — сначала стартовое | 'r' — сначала запасное], затем обычный ход. Метка без pid (protect: id), чтобы пережить гибель.
const GUARD = 'shelter.guard'
const insure = {
  say: ['Выберите фигуру', 'Выберите запасное поле рядом со стартовым', 'Какое поле первым'],
  labels: { h: 'Сначала стартовое', r: 'Сначала запасное' },
  list(S) {
    const pos = S.pos, c = pos.turn, out = []
    // Метка доску не меняет: проверки подготовки одни на все варианты.
    if (inCheck(pos, c) || !some(pos, c)) return out
    for (const { s, id } of own(pos, c)) {
      const p = pos.pc[id]
      for (const r of adjacent(p.home)) {
        if (p.t === 'p' && edge(r)) continue
        for (const first of ['h', 'r']) {
          const spots = first === 'h' ? [p.home, r] : [r, p.home]
          out.push({
            k: [s, r, first], pos: addFx(S, pos, GUARD, other(c), 2, { protect: id, spots }), then: () => true, span: [s, spots[0]],
            note: `${spot(pos, s)}, поля ${spots.map(name).join(' → ')}`
          })
        }
      }
    }
    return out
  }
}
// При первой гибели — на первое доступное поле из двух; если оба заняты, защита сгорает впустую.
const guard = {
  end(ctx, f) {
    const id = f.protect, p = ctx.q.pc[id]
    if (!p || p.fate !== 'captured' || ctx.base.pc[id]?.fate === 'captured') return
    ctx.drop(f)
    // Копии: кэш look привязан к объекту позиции, править уже осмотренную нельзя.
    // Поле годится, если фигура встанет на него, не оставив короля только что сходившей стороны под шахом.
    const view = edit(ctx.q), back = s => { const q = edit(ctx.q); qRevive(q, id, s); return q }
    const s = f.spots.find(s => canStand(view, id, s) && !inCheck(back(s), ctx.c))
    if (s === undefined) { ctx.events.push('Страховка не спасла'); return }
    const q = back(s)
    ctx.q = q
    ctx.events.push(`Страховка: ${tag(q.pc[id].t, s)}`)
  }
}

// 3. Перенаправление: до двух своих потерь; за каждую — отдельный враг того же типа уничтожается, своя фигура встаёт
// на его поле. Одно несовпадение типов допустимо. Выборы: враг, затем тип своей потери (если вариантов больше одного).
const redirect = series({
  key: 'shelter.redirect',
  root: S => (lost(S.pos, S.pos.turn).length ? { q: S.pos, used: [], hit: [], pend: null, odd: false, notes: [] } : null),
  say: (S, st) => (st.pend !== null ? 'Выберите свою потерю' : st.hit.length ? 'Второй враг или «Завершить»' : 'Выберите врага'),
  kids(S, st) {
    const pos = S.pos, c = pos.turn
    const opts = e => {
      const ft = pos.pc[pos.at[e]].t
      return Object.entries(byType(pos, c, p => !st.used.includes(p.id) && (p.t === ft || !st.odd) && !(p.t === 'p' && edge(e)))).map(([t, id]) => {
        const q = edit(st.q)
        qKill(q, q.at[e], 'power', null)
        qRevive(q, id, e)
        return { x: t, label: KIND[t], st: { ...st, q: fixRights(q), used: [...st.used, id], hit: [...st.hit, e], pend: null, odd: st.odd || t !== ft, notes: [...st.notes, `${spot(pos, e)}→${tag(t, e)}`] } }
      })
    }
    if (st.pend !== null) return opts(st.pend)
    if (st.hit.length >= 2) return []
    return foes(pos, c).filter(({ s }) => !st.hit.includes(s)).flatMap(({ s }) => {
      const list = opts(s)
      return list.length === 1 ? [{ x: s, st: list[0].st }] : list.length ? [{ x: s, st: { ...st, pend: s } }] : []
    })
  },
  fin: (S, st) => (st.pend === null && st.hit.length ? { q: st.q, note: st.notes.join(', '), span: [st.hit[0], st.hit.at(-1)] } : null)
})

export default {
  powers: [screen, insure, redirect],
  effects: { [GUARD]: guard },
  labels: { [GUARD]: 'Страховка' },
  key: (S, c) => lost(S.pos, c).map(p => p.t + (p.lost.ply === (S.pos.ply ?? 0) - 1 ? '!' : '')).sort().join(''),
  // Вернуть можно по страховке, заслоном (нужна живая пешка) или перенаправлением (нужен враг).
  restore: (S, c) => {
    const pos = S.pos, gone = lost(pos, c).length > 0
    return pos.fx.some(f => f.kind === GUARD && f.owner === c) || (gone && own(pos, c, 'p').length > 0) ||
      (gone && !S.led.spent[c] && foes(pos, c).length > 0)
  }
}

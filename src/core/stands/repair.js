// Набор repair · Crazy Diamond: возврат на прошлое поле, восстановление потерь, сборка.
// Здесь же помощники, общие для наборов с выбором потерь: series (дерево выборов) и byType (потери по типам).
import { exposed,
  edit, qMove, qKill, qRevive, fixRights, entry, own, lost, canStand, stuck, allowedStep, adjacent, inCheck, some,
  legal, find, doMove, san, spot, name, other, uniq, edge, free, LETTER, DONE, OPEN, EFFECTS
} from '../kit.js'

export const KIND = { n: 'Конь', b: 'Слон', r: 'Ладья', q: 'Ферзь', p: 'Пешка' }
// Потери стороны c, прошедшие фильтр, по типам: { тип: id с наименьшим номером }. Одинаковые по типу потери взаимозаменяемы.
export function byType(pos, c, fits = () => true) {
  const out = {}
  for (const p of lost(pos, c)) if (!(p.t in out) && fits(p)) out[p.t] = p.id
  return out
}
// Подпись восстановленной фигуры: «Кb1», «e2».
export const tag = (t, s) => LETTER[t] + name(s)

// Дерево выборов для node(). spec:
//   key — имя для кэша, root(S) → состояние | null, kids(S, st) → [{ x: клетка|опция, label?, st }],
//   fin(S, st) → { q, note, span?, then? } | null — можно ли закончить здесь (then — дальше обычный ход), say(S, st) → подсказка.
// Каждый предложенный выбор ведёт к допустимому завершению: свой король не под шахом, подготовка не даёт шаха.
export function series(spec) {
  const id = st => spec.key + JSON.stringify(st.path)
  const end = (S, X, st) => X.memo(S, id(st) + '#', () => {
    const f = spec.fin(S, st), c = S.pos.turn
    if (!f || exposed(f.q, c)) return null
    // Хуки safe эффектов — как у вариантов списка в ядре.
    if (!f.q.fx.every(e => !EFFECTS[e.kind]?.safe || EFFECTS[e.kind].safe(f.q, e, c))) return null
    if (f.then && (inCheck(f.q, other(c)) || !some(f.q, c))) return null
    return f
  })
  const grow = (S, st) => spec.kids(S, st).map(ch => ({ ...ch, st: { ...ch.st, path: [...st.path, ch.x] } }))
  const live = (S, X, st) => X.memo(S, id(st) + '?', () => !!end(S, X, st) || (!end0(S, st) && grow(S, st).some(ch => live(S, X, ch.st))))
  // Состояние перед обычным ходом дальше не ветвится.
  const end0 = (S, st) => !!spec.fin(S, st)?.then
  const kids = (S, X, st) => X.memo(S, id(st) + '>', () => (end0(S, st) ? [] : grow(S, st).filter(ch => live(S, X, ch.st))))
  return {
    node(S, k, X) {
      const r = spec.root(S)
      if (!r) return null
      let st = { ...r, path: [] }
      if (!live(S, X, st)) return null
      const c = S.pos.turn
      for (let i = 0; i < k.length; i++) {
        const f = end(S, X, st)
        if (f?.then) {
          if (i !== k.length - 1) return null
          const m = find(f.q, c, k[i])
          if (!m) return null
          return { view: { say: DONE, pos: f.q, done: true }, raw: { pos: doMove(f.q, m), mid: f.q, m, mv: m.str, note: [f.note, san(f.q, m)].filter(Boolean).join(', ') } }
        }
        const ch = kids(S, X, st).find(ch => ch.x === k[i])
        if (!ch) return null
        st = ch.st
      }
      const f = end(S, X, st)
      if (f?.then) return { view: { say: OPEN, pos: f.q, mv: legal(f.q, c) } }
      const list = kids(S, X, st), view = { say: spec.say?.(S, st) ?? 'Выберите цель', pos: f?.q ?? st.q ?? S.pos }
      if (list.length) {
        if (typeof list[0].x === 'string') view.opt = list.map(ch => ({ v: ch.x, label: ch.label ?? KIND[ch.x] ?? ch.x }))
        else view.sq = uniq(list.map(ch => ch.x))
      }
      if (!f) return list.length ? { view } : null
      if (list.length) view.end = true
      else { view.done = true; view.say = DONE }
      return { view, raw: { pos: f.q, m: null, note: f.note, span: f.span ?? [null, null] } }
    }
  }
}

// 1. Возврат: живая фигура на поле, с которого ушла в последний раз; враг там уходит в потери. Затем обычный ход.
const back = {
  say: ['Выберите фигуру для возврата'],
  list(S) {
    const pos = S.pos, c = pos.turn, out = []
    for (const { s, id } of own(pos, c)) {
      const t = pos.pc[id].prev
      if (t === null || t === undefined || t === s || stuck(pos, id)) continue
      const there = pos.at[t]
      if (there && (pos.pc[there].c === c || pos.pc[there].t === 'k')) continue
      if (!allowedStep(pos, c, id, s, t, there)) continue
      const q = edit(pos)
      if (there) qKill(q, there, 'power', id)
      if (!canStand(q, id, t)) continue
      qMove(q, id, t)
      out.push(entry(S, [s], fixRights(q), { then: true, span: [s, t], note: `${spot(pos, s)}→${name(t)}${there ? ` (${spot(pos, t)} в потери)` : ''}` }))
    }
    return out
  }
}

// 2. Восстановление: потеря на стартовое поле или на свободное поле рядом с местом гибели. Затем обычный ход.
const heal = {
  say: ['Выберите клетку для восстановленной фигуры', 'Выберите фигуру'],
  list(S) {
    const pos = S.pos, c = pos.turn, cells = new Map()
    for (const p of lost(pos, c)) {
      for (const s of uniq([p.home, ...adjacent(p.lost.sq)])) {
        if (!canStand(pos, p.id, s)) continue
        if (!cells.has(s)) cells.set(s, {})
        cells.get(s)[p.t] ??= p.id
      }
    }
    const out = []
    for (const [s, types] of cells) {
      const list = Object.entries(types)
      for (const [t, id] of list) {
        const q = edit(pos)
        qRevive(q, id, s)
        out.push(entry(S, list.length > 1 ? [s, t] : [s], fixRights(q), { then: true, span: [s, s], note: tag(t, s) }))
      }
    }
    return out
  }
}

// 3. Сборка: до трёх потерь сразу, каждая на стартовое поле или место гибели; враги на этих клетках погибают.
// Выборы: клетка, а если на неё годятся потери разных типов — тип. «Завершить» после первой и второй.
const target = (pos, c, s) => {
  if (!pos.at[s]) return free(pos, s)
  const p = pos.pc[pos.at[s]]
  return p.c !== c && p.t !== 'k'
}
const assembly = series({
  key: 'repair.assembly',
  root: S => (lost(S.pos, S.pos.turn).length ? { q: S.pos, used: [], cells: [], pend: null, notes: [] } : null),
  say: (S, st) => (st.pend !== null ? 'Выберите фигуру' : st.cells.length ? 'Следующая клетка или «Завершить»' : 'Выберите клетку для сборки'),
  kids(S, st) {
    const pos = S.pos, c = pos.turn
    const place = (s, t, id) => {
      const q = edit(st.q)
      if (q.at[s]) qKill(q, q.at[s], 'power', null)
      qRevive(q, id, s)
      return { ...st, q: fixRights(q), used: [...st.used, id], cells: [...st.cells, s], pend: null, notes: [...st.notes, tag(t, s)] }
    }
    const fits = s => p => !st.used.includes(p.id) && (p.home === s || p.lost.sq === s) && !(p.t === 'p' && edge(s))
    if (st.pend !== null) return Object.entries(byType(pos, c, fits(st.pend))).map(([t, id]) => ({ x: t, st: place(st.pend, t, id) }))
    if (st.cells.length >= 3) return []
    const out = []
    for (let s = 0; s < 64; s++) {
      if (st.cells.includes(s) || !target(pos, c, s)) continue
      const types = Object.entries(byType(pos, c, fits(s)))
      if (types.length === 1) out.push({ x: s, st: place(s, ...types[0]) })
      else if (types.length > 1) out.push({ x: s, st: { ...st, pend: s } })
    }
    return out
  },
  fin: (S, st) => (st.pend === null && st.cells.length ? { q: st.q, note: st.notes.join(', '), span: [st.cells[0], st.cells.at(-1)] } : null)
})

export default {
  powers: [back, heal, assembly],
  // Возврат зависит от поля ухода, восстановление — от стартовых полей и мест гибели: этого не видно на доске.
  key: (S, c) => {
    const pos = S.pos
    return own(pos, c).map(({ s, id }) => s + ':' + (pos.pc[id].prev ?? '-')).join() + '/' +
      lost(pos, c).map(p => p.t + p.home + ':' + p.lost.sq).sort().join()
  },
  restore: (S, c) => lost(S.pos, c).length > 0
}

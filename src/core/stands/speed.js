// Набор speed (Made in Heaven): Разгон, Запас, Рывок. Жетоны темпа — эффект speed.tokens на владельце.
import { edit, legal, some, find, doMove, inCheck, other, san, addFx, dest, FOREVER, DONE, OPEN } from '../kit.js'

const MAX = 3
const KIND = 'speed.tokens'
// Жетоны стороны c: эффект или null.
const pile = (pos, c) => pos.fx.find(f => f.kind === KIND && f.owner === c) ?? null
const count = (pos, c) => pile(pos, c)?.n ?? 0
// Позиция с n жетонами у c (эффект создаётся, если его нет).
function setTokens(S, pos, c, n) {
  const f = pile(pos, c)
  if (!f) return addFx(S, pos, KIND, c, FOREVER, { n })
  return { ...pos, fx: pos.fx.map(x => (x === f ? { ...x, n } : x)) }
}

// Дополнительный ход серии: обычный ход без взятия (и без взятия на проходе и превращения со взятием),
// не королём, без рокировки и без прохода через ворота (ворота гаснут только по последнему ходу очереди).
const quiet = m => !m.cap && !m.ep && !m.castle && m.t !== 'k' && m.exit === undefined
const quietMoves = (pos, c) => legal(pos, c).filter(quiet)
// Шаг серии: право взятия на проходе у соперника живёт до конца очереди, поэтому сохраняем его.
const stepQ = (pos, m) => ({ ...doMove(pos, m), ep: pos.ep })

// Подготовка «до»: d тихих шагов, ни один не даёт шаха, затем обязателен обычный ход.
function canPrep(pos, c, d) {
  if (!d) return some(pos, c)
  return quietMoves(pos, c).some(m => { const q = stepQ(pos, m); return !inCheck(q, other(c)) && canPrep(q, c, d - 1) })
}
const prepMoves = (pos, c, d) => quietMoves(pos, c).filter(m => { const q = stepQ(pos, m); return !inCheck(q, other(c)) && canPrep(q, c, d - 1) })

// Общий узел подготовки: steps тихих шагов из k (строки ходов), затем обычный ход. pos0 — позиция до шагов.
// Возвращает узел для оставшейся части k.
function prepNode(S, X, tag, pos0, k, steps, head, { free = false } = {}) {
  const c = S.pos.turn
  let pos = pos0
  const notes = [...head]
  let first = null
  for (let j = 0; j < steps; j++) {
    const left = steps - j
    if (k.length === j) {
      const mv = X.memo(S, 'speedprep' + tag + JSON.stringify(k.slice(0, j)), () => prepMoves(pos, c, left))
      return mv.length ? { view: { say: steps > 1 ? `Дополнительный ход без взятия · ${j + 1} из ${steps}` : 'Дополнительный ход без взятия', pos, mv } } : null
    }
    const m = find(pos, c, k[j])
    if (!m || !quiet(m)) return null
    first ??= m.from
    notes.push(san(pos, m))
    pos = stepQ(pos, m)
    if (inCheck(pos, other(c))) return null
  }
  if (k.length === steps) return { view: { say: OPEN, pos, mv: legal(pos, c) } }
  if (k.length > steps + 1) return null
  const m = find(pos, c, k[steps])
  if (!m) return null
  notes.push(san(pos, m))
  return {
    view: { say: DONE, pos, done: true },
    raw: { pos: doMove(pos, m), mid: pos, m, mv: m.str, span: [first ?? m.from, dest(m)], note: notes.join(', '), ...(free && { free: true }) }
  }
}

// ---------- Разгон ----------
// k: ['x1'|'x2' (если есть жетоны), тихий ход, (второй тихий ход), обычный ход].
const boost = {
  node(S, k, X) {
    const c = S.pos.turn, have = count(S.pos, c)
    if (!have) return k.length || canPrep(S.pos, c, 1) ? prepNode(S, X, 'b1', S.pos, k, 1, []) : null
    if (!k.length) {
      const opt = []
      if (canPrep(S.pos, c, 1)) opt.push({ v: 'x1', label: 'Один шаг без взятия' })
      if (canPrep(S.pos, c, 2)) opt.push({ v: 'x2', label: 'Потратить жетон: два шага' })
      return opt.length ? { view: { say: 'Сколько дополнительных ходов', pos: S.pos, opt } } : null
    }
    if (k[0] === 'x1') return prepNode(S, X, 'b1', S.pos, k.slice(1), 1, [])
    if (k[0] === 'x2') return prepNode(S, X, 'b2', setTokens(S, S.pos, c, have - 1), k.slice(1), 2, ['за жетон'])
    return null
  },
  labels: { x1: 'Один шаг без взятия', x2: 'Потратить жетон: два шага' }
}

// ---------- Запас ----------
// Готова ли обычная активация «Запаса» (freeNow снимает проверку ожидания в ядре, поэтому проверяем сами).
function canActivate(S) {
  const c = S.pos.turn, n = S.led.played[c] + 1
  if (S.gift?.by === c) return false
  return S.unlock || Math.max(0, S.led.ready[c][1] - n, S.led.lock[c] + 1 - n) === 0
}
const LABELS = {
  gain: 'Получить жетоны', 'gain+': 'Получить жетоны и сразу потратить один',
  refill: 'Пополнить до трёх', 'refill+': 'Пополнить до трёх и сразу потратить один',
  spend: 'Потратить жетон (без активации)'
}
// k: [опция, (тихий ход), обычный ход]. 'spend' — бесплатная трата без активации.
const store = {
  freeNow: S => count(S.pos, S.pos.turn) > 0,
  node(S, k, X) {
    const c = S.pos.turn, f = pile(S.pos, c), have = f?.n ?? 0
    const fill = f ? MAX : 2, word = f ? 'refill' : 'gain'
    const choices = X.memo(S, 'speedstore', () => {
      const out = []
      if (canActivate(S) && some(S.pos, c)) {
        out.push(word)
        if (canPrep(S.pos, c, 1)) out.push(word + '+')
      }
      if (have > 0 && canPrep(S.pos, c, 1)) out.push('spend')
      return out
    })
    if (!k.length) return choices.length ? { view: { say: 'Выберите действие', pos: S.pos, opt: choices.map(v => ({ v, label: LABELS[v] })) } } : null
    const v = k[0]
    if (!choices.includes(v)) return null
    if (v === 'spend') return prepNode(S, X, 's1', setTokens(S, S.pos, c, have - 1), k.slice(1), 1, ['за жетон'], { free: true })
    const pos = setTokens(S, S.pos, c, fill)
    const head = [f ? 'жетоны: 3' : 'жетоны: 2']
    if (v === word + '+') return prepNode(S, X, 'g1', setTokens(S, pos, c, fill - 1), k.slice(1), 1, [...head, 'за жетон'])
    return prepNode(S, X, 'g0', pos, k.slice(1), 0, head)
  },
  labels: LABELS
}

// ---------- Рывок ----------
// Серия из двух тихих ходов и ещё по одному за каждый жетон. Шах сопернику завершает серию.
const dash = {
  node(S, k, X) {
    const c = S.pos.turn, have = count(S.pos, c), most = 2 + have
    let pos = S.pos, first = null, last = null
    const notes = []
    for (let j = 0; j < k.length; j++) {
      // После шаха серия обрывается: дальнейших выборов быть не должно.
      if (last && inCheck(pos, other(c))) return null
      const m = find(pos, c, k[j])
      if (!m || !quiet(m)) return null
      first ??= m.from
      notes.push(san(pos, m))
      pos = stepQ(pos, m)
      last = m
    }
    const n = k.length, check = n > 0 && inCheck(pos, other(c))
    const mv = n < most && !check ? quietMoves(pos, c) : []
    // Первый шаг годится, только если после него есть второй или он сразу дал шах.
    const usable = n === 0 ? X.memo(S, 'speeddash0', () => mv.filter(m => { const q = stepQ(pos, m); return inCheck(q, other(c)) || quietMoves(q, c).length > 0 })) : mv
    if (!check && n < 2) return usable.length ? { view: { say: `Ход серии ${n + 1}`, pos, mv: usable } } : null
    const spent = Math.max(0, n - 2)
    const out = spent ? setTokens(S, pos, c, have - spent) : pos
    const raw = { pos: out, m: last, mv: null, span: [first, dest(last)], note: notes.join(', ') + (spent ? ` (жетонов: ${spent})` : '') }
    if (!usable.length) return { view: { say: DONE, pos: out, done: true }, raw }
    return { view: { say: `Ещё ход за жетон (осталось ${have - spent})`, pos: out, mv: usable, end: true }, raw }
  }
}

export default {
  powers: [boost, store, dash],
  effects: {
    [KIND]: {
      // В начале своей очереди вне шаха владелец получает жетон, максимум до трёх.
      end(ctx, f) {
        if (ctx.next !== f.owner || ctx.c === f.owner || f.n >= MAX) return
        // look() кэширует позицию по объекту, а ctx.q ядро правит на месте: проверяем на свежей копии.
        if (!inCheck(edit(ctx.q), f.owner)) ctx.patch(f, { n: f.n + 1 })
      }
    }
  },
  labels: { [KIND]: 'Жетоны темпа' },
  key: (S, c) => String(count(S.pos, c))
}
export { count as tokens }

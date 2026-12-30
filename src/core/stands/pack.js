// Набор pack (Scary Monsters): Коготь, Охота, Стая.
import { exposed, edit, qCapture, qMove, qRevive, qCreate, fixRights, entry, own, lost, adjacent, isFoe, isOwn, free, edge, wall,
  source, allowedStep, legal, find, doMove, inCheck, other, name, san, addFx, dest, gap, DONE, OPEN } from '../kit.js'

const HUNT = 'pack.hunt'

// Шаг пешки id с s на соседнее поле to: пусто или враг (взятие). Пешка не попадает на крайние горизонтали.
function canStep(pos, c, id, s, to, capOnly = false) {
  if (edge(to)) return false
  const cap = isFoe(pos, c, to) ? pos.at[to] : 0
  if (capOnly && !cap) return false
  if (!cap && !free(pos, to)) return false
  if (cap && wall(pos, to)) return false
  return allowedStep(pos, c, id, s, to, cap)
}
function stepPos(pos, id, to) {
  const q = edit(pos), cap = pos.at[to]
  if (cap) qCapture(q, id, cap)
  qMove(q, id, to)
  return fixRights(q)
}

// ---------- Коготь ----------
// Пешка берёт соседнего врага. Если до взятия рядом с жертвой стояла ещё одна своя пешка, атакующая может
// сразу взять второго соседнего врага (кнопка «Завершить» — без второго взятия). Шах после первого взятия обрывает серию.
const claw = {
  say: ['Выберите пешку', 'Выберите соседнего врага', 'Можно взять второго соседнего врага'],
  list(S) {
    const pos = S.pos, c = pos.turn, out = []
    for (const { s, id } of own(pos, c, 'p')) {
      if (!source(pos, id)) continue
      for (const v of adjacent(s)) {
        if (!canStep(pos, c, id, s, v, true)) continue
        const q = stepPos(pos, id, v), note = name(s) + '×' + name(v)
        const one = entry(S, [s, v], q, { note })
        if (!one) continue
        out.push(one)
        const pair = adjacent(v).some(t => t !== s && isOwn(pos, c, t) && pos.pc[pos.at[t]].t === 'p')
        if (!pair || inCheck(q, other(c))) continue
        for (const w of adjacent(v)) {
          if (!canStep(q, c, id, v, w, true)) continue
          out.push(entry(S, [s, v, w], stepPos(q, id, w), { note: note + '×' + name(w) }))
        }
      }
    }
    return out
  }
}

// ---------- Охота ----------
// Выбор до трёх пешек (сначала клетки, затем «К обычному ходу»), затем обычный ход. До конца следующей своей
// очереди выбранные пешки дополнительно ходят и берут как король (без рокировки, не на крайние горизонтали).
// После каждого их взятия ранее потерянная пешка возвращается на освободившееся поле охотника (хук end).
const hunt = {
  labels: { go: 'К обычному ходу' },
  node(S, k, X) {
    const pos = S.pos, c = pos.turn
    const pawns = own(pos, c, 'p').filter(p => source(pos, p.id)).map(p => p.s)
    const picked = []
    let j = 0
    for (; j < k.length && Number.isInteger(k[j]); j++) {
      if (!pawns.includes(k[j]) || picked.includes(k[j]) || picked.length >= 3) return null
      picked.push(k[j])
    }
    const ready = k[j] === 'go' || picked.length === 3
    if (k[j] === 'go') j++
    if (!picked.length && j) return null
    const huntPos = set => addFx(S, pos, HUNT, c, 1, { ids: set.map(s => pos.at[s]) })
    const q = picked.length ? huntPos(picked) : null
    const ok = q && legal(q, c).length > 0
    // Набор пешек ведёт к завершению, если он сам или одно из его расширений (до трёх) даёт обычный ход.
    const memo = new Map()
    const reach = set => {
      const key = [...set].sort((a, b) => a - b).join(',')
      if (memo.has(key)) return memo.get(key)
      let r = legal(huntPos(set), c).length > 0
      if (!r && set.length < 3) r = pawns.some(s => !set.includes(s) && reach([...set, s]))
      memo.set(key, r)
      return r
    }
    if (!ready) {
      const more = pawns.filter(s => !picked.includes(s) && reach([...picked, s]))
      const view = { say: `Выберите пешку-охотника · ${picked.length} из 3`, pos: q ?? pos }
      if (more.length) view.sq = more
      if (ok) view.opt = [{ v: 'go', label: 'К обычному ходу' }]
      if (!more.length && !ok) return null
      if (!picked.length && !more.length) return null
      return { view }
    }
    if (!ok) return null
    if (j === k.length) return { view: { say: OPEN, pos: q, mv: legal(q, c) } }
    if (j !== k.length - 1) return null
    const m = find(q, c, k[j])
    if (!m) return null
    return {
      view: { say: DONE, pos: q, done: true },
      raw: { pos: doMove(q, m), mid: q, m, mv: m.str, span: [picked[0], dest(m)], note: 'охотники ' + picked.map(name).join(' ') + ', ' + san(q, m) }
    }
  }
}

// Возврат потерянной пешки: последняя по времени гибели, при равенстве — с меньшим ID.
const pick = list => list.filter(p => p.lost?.t === 'p').sort((a, b) => (b.lost.ply - a.lost.ply) || (a.id - b.id))[0] ?? null

// ---------- Стая ----------
// k: [пешка, поле, ('y'|'n' после взятия), пешка, поле, …] — до четырёх разных пешек, новорождённые не участвуют.
const SWARM = { y: 'Создать пешку на покинутом поле', n: 'Без новой пешки' }
const swarm = {
  labels: SWARM,
  node(S, k) {
    const c = S.pos.turn
    let pos = S.pos
    const used = [], born = [], notes = []
    let first = null, lastTo = null, wait = null, check = false
    const options = p => own(p, c, 'p').filter(({ s, id }) => !used.includes(id) && !born.includes(id) && source(p, id) &&
      adjacent(s).some(t => canStep(p, c, id, s, t) && !exposed(stepPos(p, id, t), c)))
    for (let j = 0; j < k.length; j++) {
      const x = k[j]
      if (check) return null
      if (wait) {
        if (x !== 'y' && x !== 'n') return null
        if (x === 'y') { const q = edit(pos); born.push(qCreate(q, c, wait)); pos = fixRights(q); notes[notes.length - 1] += ' +п' }
        wait = null
      } else {
        if (used.length >= 4 || !Number.isInteger(x) || !Number.isInteger(k[j + 1]) && j + 1 < k.length) return null
        const id = pos.at[x]
        if (!id || !options(pos).some(o => o.s === x)) return null
        if (j + 1 === k.length) {
          const sq = adjacent(x).filter(t => canStep(pos, c, id, x, t) && !exposed(stepPos(pos, id, t), c))
          return { view: { say: 'Выберите соседнее поле', pos, sq } }
        }
        const to = k[++j]
        if (!canStep(pos, c, id, x, to) || gap(x, to) !== 1) return null
        const cap = pos.at[to]
        notes.push(name(x) + (cap ? '×' : '–') + name(to))
        pos = stepPos(pos, id, to)
        if (exposed(pos, c)) return null
        used.push(id)
        first ??= x
        lastTo = to
        if (cap) wait = x
      }
      // Шаг вместе с созданием пешки — одно целое: шах проверяем после решения о новой пешке.
      if (!wait) check = inCheck(pos, other(c))
    }
    if (wait) return { view: { say: 'Создать новую пешку на покинутом поле?', pos, opt: Object.entries(SWARM).map(([v, label]) => ({ v, label })) } }
    const more = !check && used.length < 4 ? options(pos).map(o => o.s) : []
    if (!used.length) return more.length ? { view: { say: 'Выберите пешку стаи · 1 из 4', pos, sq: more } } : null
    const raw = { pos, m: null, span: [first, lastTo], note: notes.join(', ') }
    if (!more.length) return { view: { say: DONE, pos, done: true }, raw }
    return { view: { say: `Выберите пешку стаи · ${used.length + 1} из 4`, pos, sq: more, end: true }, raw }
  }
}

export default {
  powers: [claw, hunt, swarm],
  effects: {
    [HUNT]: {
      geo: (f, id, pos) => (f.ids.includes(id) && pos.pc[id].t === 'p' && !pos.pc[id].fate ? { add: ['k'] } : null),
      // После каждого взятия охотником (даже погибшим на мине) вернуть потерянную пешку на поле, откуда он ушёл.
      end(ctx, f) {
        const spots = {}
        for (const h of ctx.hits) {
          if (!f.ids.includes(h.by) || ctx.q.pc[h.by]?.c !== f.owner) continue
          const from = spots[h.by] ?? ctx.base.at.indexOf(h.by)
          spots[h.by] = ctx.q.pc[h.id]?.lost?.sq ?? -1
          // look() кэширует позицию по объекту, а ctx.q правится на месте: проверяем на свежей копии.
          if (from < 0 || !free(edit(ctx.q), from) || edge(from)) continue
          const p = pick(lost(ctx.q, f.owner))
          if (!p) continue
          qRevive(ctx.q, p.id, from)
          ctx.events.push('Охота: возвращена пешка на ' + name(from))
        }
      }
    }
  },
  labels: { [HUNT]: 'Охотник' }
}

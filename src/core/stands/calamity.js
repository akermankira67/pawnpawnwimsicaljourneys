// Набор calamity · Wonder of U: предупреждение, преследование, расплата.
import { edit, qKill, own, foes, attacks, probe, gap, fileOf, rankOf, diedLastTurn, entry, addFx, fixRights, name, OPEN } from '../kit.js'

const other = c => (c === 'w' ? 'b' : 'w')
// Уничтожить фигуру id в конце очереди, если её гибель не оставит короля её стороны под ударом.
// Копию правим заново: на старой ctx.q мог остаться кэш look().
function smite(ctx, id, by) {
  const p = ctx.q.pc[id], s = ctx.q.at.indexOf(id)
  if (!p || p.fate || p.t === 'k' || s < 0 || !probe(ctx.q, p.c, [[s, null]]).safe) return false
  const q = edit(ctx.q)
  qKill(q, id, 'power', by)
  ctx.q = fixRights(q)
  return true
}

// Метка на свою фигуру на n ходов соперника, затем обычный ход.
const tag = (kind, n) => S => {
  const c = S.pos.turn
  return own(S.pos, c).map(({ s, id }) => entry(S, [s], addFx(S, S.pos, kind, other(c), n, { pid: id }), { then: true }))
}

const warn = { say: ['Пометьте свою фигуру', OPEN], list: tag('calamity.warn', 2) }
const chase = { say: ['Пометьте свою фигуру', OPEN], list: tag('calamity.chase', 2) }

// Упорядоченные выборки ровно из n элементов.
const picks = (list, n) => n ? list.flatMap(a => picks(list.filter(b => b !== a), n - 1).map(r => [a, ...r])) : [[]]

// Расплата: если в прошлую очередь соперника погибла своя фигура, уничтожь до трёх врагов, которые брали твои фигуры
// в ту очередь или сейчас атакуют хотя бы одну твою фигуру. Затем обычный ход (уничтожение не может дать шах).
// Первый выбор — сколько врагов уничтожить ('1'…'3'): после выбора целей сразу идёт обычный ход.
const payback = {
  say: ['Сколько врагов уничтожить', 'Выберите врага', 'Выберите второго врага', 'Выберите третьего врага'],
  labels: { 1: 'Одного', 2: 'Двух', 3: 'Трёх' },
  list: S => {
    const c = S.pos.turn, pos = S.pos, died = diedLastTurn(pos, c)
    if (!died.length) return []
    const takers = new Set(died.filter(p => p.lost.cause === 'capture').map(p => p.lost.by))
    const mine = own(pos, c)
    const aims = foes(pos, c).filter(({ s, id }) => takers.has(id) || mine.some(x => attacks(pos, s, x.s))).map(x => x.s)
    const done = new Map()
    return [1, 2, 3].flatMap(n => picks(aims, n).map(k => {
      const key = [...k].sort((a, b) => a - b).join()
      if (!done.has(key)) {
        const q = edit(pos)
        for (const s of k) qKill(q, pos.at[s], 'power', null)
        done.set(key, fixRights(q))
      }
      return entry(S, [String(n), ...k], done.get(key), { then: true, span: [k[0], k.at(-1)], note: k.map(name).join(' · ') })
    }))
  }
}

export default {
  powers: [warn, chase, payback],
  effects: {
    // Взявший помеченную фигуру враг погибает сразу после взятия (в конце той же очереди), даже издалека.
    'calamity.warn': {
      sticky: true,
      zone: true,
      end: (ctx, f) => {
        for (const h of ctx.hits) if (h.id === f.pid && h.by && ctx.q.pc[h.by]?.c !== f.owner) smite(ctx, h.by, f.pid)
        if (ctx.q.pc[f.pid]?.fate) ctx.drop(f)
      }
    },
    // В конце каждого хода соперника уничтожь ближайшего врага, атакующего помеченную фигуру.
    'calamity.chase': {
      end: (ctx, f) => {
        if (ctx.c !== f.of) return
        const t = ctx.q.at.indexOf(f.pid)
        if (t < 0 || ctx.q.pc[f.pid].fate) return
        const near = own(ctx.q, ctx.c).filter(x => attacks(ctx.q, x.s, t))
          .sort((a, b) => gap(a.s, t) - gap(b.s, t) || fileOf(a.s) - fileOf(b.s) || rankOf(a.s) - rankOf(b.s))
        for (const x of near) if (smite(ctx, x.id, f.pid)) {
          ctx.events.push(`Преследование: атака на ${name(t)} — потеря на ${name(x.s)}`)
          break
        }
      }
    }
  },
  labels: { 'calamity.warn': 'Предупреждение', 'calamity.chase': 'Преследование' },
  // Расплата зависит от погибших в прошлую очередь соперника и от того, кто их брал.
  key: (S, c) => (S.pos.turn === c ? diedLastTurn(S.pos, c).map(p => p.id + '<' + p.lost.by).join() : '')
}

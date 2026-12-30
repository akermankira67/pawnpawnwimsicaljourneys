// Набор haze · Purple Haze: заражение и облако вируса (каталог, раздел 16).
import { exposed, edit, qKill, fixRights, own, foes, source, isFoe, isKing, adjacent, box, fileOf, rankOf, CELLS, name, spot, other, inCheck, entry, addFx, DONE } from '../kit.js'

// Гибель от вируса в конце очереди. Сторона, которая только что сходила (ctx.c), не может остаться под шахом:
// если массовое снятие открыло бы её короля, этот удар вируса отменяется целиком (как в прежней версии).
function wipe(ctx, ids, text) {
  ids = ids.filter(id => ctx.q.pc[id] && !ctx.q.pc[id].fate && ctx.q.pc[id].t !== 'k')
  if (!ids.length) return
  const q = edit(ctx.q)
  for (const id of ids) qKill(q, id, 'power', null)
  if (inCheck(q, ctx.c)) { ctx.events.push(`${text}: удар отменён, открылся бы шах`); return }
  ctx.q = fixRights(q)
  ctx.events.push(text)
}

const effects = {
  // Спора на враге: если к концу следующей очереди соперника он всё ещё на той же клетке (f.sq), он погибает.
  'haze.spore': {
    penalty: true,
    end(ctx, f) {
      if (ctx.c !== f.of || ctx.q.at[f.sq] !== f.pid) return
      wipe(ctx, [f.pid], 'Спора сработала')
    }
  },
  // Облако на клетках f.cells: удары в конце следующей очереди соперника, в конце следующей своей и в конце второй
  // очереди соперника; затем срок выходит. Конец очереди активации (f.n — её номер у владельца) пропускается.
  'haze.cloud': {
    zone: true,
    end(ctx, f) {
      if (ctx.c === f.owner && ctx.led.played[f.owner] === f.n) return
      wipe(ctx, f.cells.map(s => ctx.q.at[s]).filter(Boolean), 'Облако поразило фигуры')
    }
  }
}

// 1. Спора: [враг]. Затем обычный ход.
const spore = {
  say: ['Выберите врага', 'Сделайте обычный ход'],
  list: S => {
    const { pos } = S, c = pos.turn
    return foes(pos, c).map(({ s, id }) => entry(S, [s], addFx(S, pos, 'haze.spore', other(c), 1, { pid: id, sq: s }), { then: true, note: `${spot(pos, s)} заражён` }))
  }
}

// 2. Облако: [нижний левый угол 2×2, фигура в нём]. Выбранная фигура (любого цвета, не король) погибает сразу,
// без фигуры в квадрате облако не ставится. Дальше удары по всем фигурам внутри, кроме королей.
const cloud = {
  say: ['Выберите нижний левый угол квадрата 2×2', 'Выберите фигуру в облаке'],
  list: S => {
    const { pos } = S, c = pos.turn, n = S.led.played[c] + 1
    return CELLS.filter(z => fileOf(z) < 7 && rankOf(z) < 7).flatMap(z => {
      const cells = box(z, 2)
      return cells.filter(s => pos.at[s] && !isKing(pos, s)).map(s => {
        const q = edit(pos)
        qKill(q, q.at[s], 'power', null)
        return entry(S, [z, s], addFx(S, fixRights(q), 'haze.cloud', other(c), 2, { cells, n }), { note: `облако ${name(z)}, ${spot(pos, s)} уничтожен` })
      })
    })
  }
}

// 3. Разбитая капсула: [своя фигура-носитель, затем вторичные цели]. Носитель и все фигуры на соседних клетках (кроме
// королей) погибают одновременно. Затем по одной выбранной вражеской фигуре рядом с каждой погибшей вражеской:
// выбранные цели должны распределяться по разным погибшим врагам. Выбирать, пока такое распределение можно расширить
// (все полные наборы одного размера); дальше не распространяется. Свой король в итоге не под шахом.
function capsule(S, s) {
  const { pos } = S, c = pos.turn, q = edit(pos)
  const dead = [s, ...adjacent(s).filter(t => pos.at[t] && !isKing(pos, t))]
  const fallen = dead.filter(t => isFoe(pos, c, t))
  for (const t of dead) qKill(q, pos.at[t], 'power', pos.at[s])
  fixRights(q)
  const near = fallen.map(d => adjacent(d).filter(t => isFoe(q, c, t)))
  const cand = [...new Set(near.flat())].sort((a, b) => a - b)
  // Можно ли раздать цели pick разным погибшим врагам.
  const fits = (pick, used = []) => !pick.length || near.some((list, i) => !used.includes(i) && list.includes(pick[0]) && fits(pick.slice(1), [...used, i]))
  const sets = [], seen = new Set()
  const grow = pick => {
    const key = pick.join()
    if (seen.has(key)) return
    seen.add(key)
    const more = cand.filter(t => t > (pick.at(-1) ?? -1) && fits([...pick, t]))
    const wider = cand.filter(t => !pick.includes(t) && fits([...pick, t]))
    if (!wider.length) sets.push(pick)
    for (const t of more) grow([...pick, t])
  }
  grow([])
  const finish = pick => {
    const r = edit(q)
    for (const t of pick) qKill(r, r.at[t], 'power', pos.at[s])
    return fixRights(r)
  }
  const ok = sets.filter(pick => !exposed(finish(pick), c))
  return { q, cand, ok, finish, dead }
}
const burst = {
  node(S, k, X) {
    const { pos } = S, c = pos.turn, at = s => X.memo(S, 'haze.capsule' + s, () => capsule(S, s))
    const carriers = own(pos, c).filter(x => source(pos, x.id)).map(x => x.s)
    if (!k.length) {
      const sq = carriers.filter(s => at(s).ok.length)
      return sq.length ? { view: { say: 'Выберите свою фигуру носителем', pos, sq } } : null
    }
    const [s, ...pick] = k
    if (!carriers.includes(s)) return null
    const C = at(s)
    if (new Set(pick).size !== pick.length || pick.some(t => !C.cand.includes(t))) return null
    const sq = C.cand.filter(t => !pick.includes(t) && C.ok.some(o => o.includes(t) && pick.every(x => o.includes(x))))
    const done = C.ok.some(o => o.length === pick.length && pick.every(x => o.includes(x)))
    if (!done) return sq.length ? { view: { say: 'Выберите вражескую фигуру рядом с погибшим врагом', pos: C.q, sq } } : null
    const fin = C.finish(pick)
    const note = `${spot(pos, s)}: погибли ${C.dead.slice(1).map(t => spot(pos, t)).concat(pick.map(t => spot(C.q, t))).join(', ') || 'только носитель'}`
    return { view: { say: DONE, pos: fin, done: true }, raw: { pos: fin, m: null, span: [s, pick.at(-1) ?? s], note } }
  }
}

export default { powers: [spore, cloud, burst], effects, labels: { 'haze.spore': 'Спора', 'haze.cloud': 'Облако' } }

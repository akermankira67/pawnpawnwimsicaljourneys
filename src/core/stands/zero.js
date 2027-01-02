// Набор zero · Gold Experience Requiem: очистка, сброс, вето.
import { markGone, edit, qRevive, lost, diedLastTurn, canStand, entry, kingSq, inCheck, EFFECTS, alive, fixRights, name, LETTER, OPEN } from '../kit.js'

const hook = kind => EFFECTS[kind] ?? {}
// Метка, которую снимает «Очистка»: на своей живой фигуре, ограничение (penalty) или чужая метка.
const foul = (pos, c) => f => {
  // Тайная цель Эпитафии неизвестна, очистка снимает метку целиком.
  if (f.kind === 'foresight.mark') return f.owner !== c
  const p = f.pid && pos.pc[f.pid]
  return !!p && p.c === c && !p.fate && f.kind !== 'mine' && (hook(f.kind).penalty || f.owner !== c)
}
// Зоны, ловушки и порталы для «Сброса»: всё с хуком zone, всё на клетках, мины, ворота и стены.
const open = f => !!hook(f.kind).zone || !!f.cells || ['mine', 'gates', 'wall'].includes(f.kind)

const back = (pos, id, s) => { const q = edit(pos); qRevive(q, id, s); return q }

// Очистка: сними со своих фигур ограничения и вражеские метки; можно вернуть одну свою пешку или лёгкую фигуру,
// погибшую в прошлую очередь соперника, на свободное стартовое поле. Затем обычный ход.
// Первый выбор — стартовое поле возврата или свой король (без возврата).
const cleanse = {
  say: ['Выберите стартовое поле для возврата или своего короля', OPEN],
  list: S => {
    const c = S.pos.turn, bad = foul(S.pos, c), fx = S.pos.fx.filter(f => !bad(f))
    const base = { ...S.pos, fx }, out = []
    if (fx.length !== S.pos.fx.length) out.push(entry(S, [kingSq(S.pos, c)], base, { then: true, note: 'метки сняты' }))
    const seen = new Set()
    for (const p of diedLastTurn(S.pos, c)) {
      if (!'pnb'.includes(p.t) || seen.has(p.home) || !canStand(S.pos, p.id, p.home)) continue
      seen.add(p.home)
      out.push(entry(S, [p.home], fixRights(back(base, p.id, p.home)), { then: true, note: LETTER[p.t] + name(p.home) }))
    }
    return out
  }
}

// Сброс: удали все зоны, ловушки и порталы; верни до двух своих потерь, погибших от способности, на стартовые поля.
// Выборы — стартовые поля возврата; без возврата — свой король.
const reset = {
  say: ['Выберите стартовое поле или своего короля', 'Выберите второе стартовое поле'],
  list: S => {
    const c = S.pos.turn, fx = S.pos.fx.filter(f => !open(f)), base = { ...S.pos, fx }, out = []
    if (fx.length !== S.pos.fx.length) out.push(entry(S, [kingSq(S.pos, c)], base, { note: 'зоны сняты' }))
    const gone = lost(S.pos, c).filter(p => p.lost?.cause === 'power' && canStand(S.pos, p.id, p.home))
    for (const a of gone) {
      const q = back(base, a.id, a.home)
      out.push(entry(S, [a.home], fixRights(q), { note: LETTER[a.t] + name(a.home) }))
      for (const b of gone) {
        if (b.home === a.home) continue
        out.push(entry(S, [a.home, b.home], fixRights(back(q, b.id, b.home)), { note: LETTER[a.t] + name(a.home) + ', ' + LETTER[b.t] + name(b.home) }))
      }
    }
    // Одинаковые стартовые поля (созданные пешки) дали бы одинаковые выборы: оставляем первый вариант.
    const keys = new Set()
    return out.filter(e => e && !keys.has(e.k.join()) && keys.add(e.k.join()))
  }
}

// Вето: обнули последнюю очередь соперника (включая звёздную). Позиция — как в её начале, эффекты по нынешнему журналу,
// расходы не возвращаются, его ход пропущен, сразу свой обычный ход. Выбор — свой король.
// Перезапись истории (например, «Взрыв из прошлого») меняет базу хода.
function vetoTarget(S) {
  const last = S.line.at(-1)
  return last?.beforeRewrite ? { ...last, pos: last.beforeRewrite } : last
}

const veto = {
  say: ['Выберите своего короля, чтобы отменить ход соперника', OPEN],
  past: true,
  list: S => {
    const c = S.pos.turn, last = vetoTarget(S)
    if (!last || last.c === c) return []
    const q = markGone({ ...last.pos, fx: alive(last.pos.fx, S.led), turn: c, ply: S.pos.ply, ep: null, hits: [] }, S.led.played)
    delete q.ban
    if (inCheck(q, c)) return []
    const k = kingSq(q, c)
    return [entry(S, [k], q, { then: true, base: q, line: S.line.slice(0, -1), note: 'ход соперника отменён' })]
  }
}

const timer = (S, c, i) => S.unlock || (S.led.ready[c][i] <= S.led.played[c] + 1 && S.led.lock[c] < S.led.played[c] + 1)

export default {
  powers: [cleanse, reset, veto],
  // Не видно в позиции: кто погиб в прошлую очередь соперника (Очистка) и какую очередь можно отменить (Вето).
  key: (S, c) => {
    const out = []
    if (S.pos.turn === c) out.push(diedLastTurn(S.pos, c).map(p => p.id + '@' + p.home).join())
    const last = vetoTarget(S)
    if ((S.unlock || S.led.open[c]) && last && last.c !== c) out.push(last.pos.at.join('.') + '/' + last.pos.fx.map(f => f.eid).join('.'))
    return out.join('|')
  },
  restore: (S, c, both) => {
    const { pos } = S
    // Сброс вернёт потери от способностей.
    if (lost(pos, c).some(p => p.lost?.cause === 'power')) return true
    if (pos.turn !== c) return false
    if (timer(S, c, 0) && diedLastTurn(pos, c).some(p => 'pnb'.includes(p.t))) return true
    // Вето возвращает всё, что погибло в отменённой очереди.
    const last = vetoTarget(S)
    if ((!S.unlock && !S.led.open[c]) || S.side || !last || last.c === c) return false
    return Object.entries(last.pos.pc).some(([id, p]) => (both || p.c === c) && !p.fate && pos.pc[id]?.fate && pos.pc[id].fate !== 'hidden')
  }
}


// Набор disc · Whitesnake: Изъятие, Копия, Подмена.
import {
  OPEN, edit, entry, qKill, qRevive, fixRights, addFx, own, foes, lost, legal, doMove, attacks, canStandType,
  source, other, name, spot, LETTER
} from '../kit.js'

const effects = {
  // Диск извлечён: фигура не ходит и не берёт.
  'disc.out': { still: true, penalty: true },
  // Чужой диск на эту очередь: любая своя фигура, кроме короля, может сходить и по геометрии жертвы.
  'disc.geo': { geo: (f, id, pos) => (pos.pc[id].c === f.owner && pos.pc[id].t !== 'k' ? { add: [f.t] } : null) },
  // Диск «Копии» во время выбора хода: пешка ходит только как фигура диска (в позиции не остаётся).
  'disc.copy': { geo: (f, id) => (id === f.pid ? { as: f.t } : null) },
  // Новый диск «Подмены»: возвращённая фигура дополнительно ходит как жертва.
  'disc.gift': { geo: (f, id) => (id === f.pid ? { add: [f.t] } : null) }
}

// Изъятие: враг без диска на два хода соперника; в эту очередь одна своя фигура может сходить по геометрии жертвы.
const take = {
  say: ['Выберите врага', OPEN],
  list(S) {
    const { pos } = S, c = pos.turn
    return foes(pos, c).map(({ s, id }) => {
      const q = addFx(S, addFx(S, pos, 'disc.out', other(c), 2, { pid: id }), 'disc.geo', c, 0, { t: pos.pc[id].t })
      return entry(S, [s], q, { then: true, span: [s, s], note: `диск ${spot(pos, s)}` })
    })
  }
}

// Копия: своей пешке диск живого чужого коня, слона, ладьи или ферзя; ход ею как этой фигурой (не на крайние ряды).
// При взятии по выбору пешка уходит в потери (жертва), а на её месте встаёт своя потеря того же типа, что и диск.
const copy = {
  say: ['Выберите чужую фигуру — донора диска', 'Выберите свою пешку', 'Выберите поле', 'Заменить пешку?'],
  labels: { y: 'Заменить пешку потерей' },
  list(S) {
    const { pos } = S, c = pos.turn, gone = lost(pos, c), pawns = own(pos, c, 'p').filter(x => source(pos, x.id))
    // Варианты зависят только от типа диска: считаем их один раз на тип, доноры лишь добавляют первую клетку.
    const tails = {}
    const tailsOf = t => tails[t] ??= pawns.flatMap(({ s, id }) => {
      const spare = gone.find(p => p.t === t), out = []
      const tmp = { ...pos, fx: [...pos.fx, { eid: 'disc.copy', kind: 'disc.copy', owner: c, of: c, until: Infinity, pid: id, t }] }
      for (const m of legal(tmp, c)) {
        if (m.id !== id || m.exit !== undefined) continue
        const q = doMove(tmp, m)
        q.fx = q.fx.filter(f => f.kind !== 'disc.copy')
        const note = `${LETTER[t]}-диск: ${name(s)}${m.cap ? '×' : '→'}${name(m.to)}`
        out.push({ k: [s, m.to], q, note, span: [s, m.to] })
        if (!m.cap || !spare) continue
        const r = edit(q)
        qKill(r, id, 'sacrifice', null)
        qRevive(r, spare.id, m.to)
        out.push({ k: [s, m.to, 'y'], q: fixRights(r), note: `${note}, ${LETTER[t]}${name(m.to)} вместо пешки`, span: [s, m.to] })
      }
      return out
    })
    return foes(pos, c, 'nbrq').flatMap(d => tailsOf(pos.pc[d.id].t).map(x => entry(S, [d.s, ...x.k], x.q, { span: x.span, note: x.note })))
  }
}

// Подмена: враг под ударом своей фигуры погибает; на его поле — своя потеря с дополнительной геометрией жертвы
// на два своих следующих хода. Без потерь умение недоступно: каталог требует возврата.
const replace = {
  say: ['Выберите врага под ударом', 'Выберите потерю'],
  list(S) {
    const { pos } = S, c = pos.turn, gone = lost(pos, c), mine = own(pos, c).filter(x => source(pos, x.id))
    if (!gone.length) return []
    return foes(pos, c).filter(({ s }) => mine.some(x => attacks(pos, x.s, s))).flatMap(({ s, id }) => {
      const base = edit(pos), t = pos.pc[id].t
      qKill(base, id, 'power', null)
      return [...'qrbnp'].flatMap(u => {
        const p = gone.find(x => x.t === u)
        if (!p || !canStandType(base, u, s)) return []
        const q = edit(base)
        qRevive(q, p.id, s)
        const done = addFx(S, fixRights(q), 'disc.gift', c, 2, { pid: p.id, t })
        return [entry(S, [s, u], done, { span: [s, s], note: `${spot(pos, s)} погибает, ${LETTER[u]}${name(s)} с диском: ${LETTER[t] || 'пешка'}` })]
      })
    })
  }
}

export default {
  powers: [take, copy, replace],
  effects,
  labels: { 'disc.out': 'Без диска', 'disc.geo': 'Чужой диск', 'disc.copy': 'Диск копии', 'disc.gift': 'Новый диск' }
}

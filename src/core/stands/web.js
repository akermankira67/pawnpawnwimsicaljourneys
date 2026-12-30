// Набор web · Hierophant Green: Нить, Кукловод, Изумрудный всплеск.
import {
  CELLS, OPEN, EFFECTS, edit, entry, qKill, qMove, qCapture, fixRights, addFx, foes, free, isKing, legal, attacks,
  allowedStep, probe, edge, box, fileOf, rankOf, other, name, spot
} from '../kit.js'

// Сеть владельца c, накрывающая клетку s.
const netAt = (pos, c, s) => pos.fx.some(f => f.kind === 'web.net' && f.owner === c && f.cells.includes(s))
const enemyOf = (q, owner, id) => { const p = q.pc[id]; return !!p && !p.fate && p.c !== owner && p.t !== 'k' }

const effects = {
  // Нить: первый вошедший враг запутывается до конца следующего хода соперника, нить исчезает.
  'web.thread': {
    zone: true,
    end(ctx, f) {
      const s = f.cells[0], id = ctx.q.at[s]
      if (!id || !enemyOf(ctx.q, f.owner, id) || ctx.base.at[s] === id) return
      ctx.drop(f)
      ctx.add('web.tangle', other(f.owner), 1, { pid: id, owner: f.owner })
    }
  },
  // Запутавшийся враг: обездвижен и отмечен (для «Изумрудного всплеска»).
  'web.tangle': { still: true, penalty: true },
  // Сеть: враг, закончивший шаг на её клетке, погибает. Свои и короли в безопасности.
  'web.net': {
    zone: true,
    // Шаг врага в сеть, после которого гибель шагнувшего открыла бы его короля, недопустим: сначала сеть, потом безопасность.
    blocks(pos, f, { c, id, from, to, cap }) {
      if (c === f.owner || !f.cells.includes(to) || pos.pc[id]?.t === 'k') return false
      // Клетка, где фигура стоит сейчас (у прохода через ворота from — это вход), тоже освобождается.
      const edits = [[from, null], [to, null], [pos.at.indexOf(id), null]]
      if (cap) { const s = pos.at.indexOf(cap); if (s >= 0) edits.push([s, null]) }
      return !probe(pos, c, edits).safe
    },
    end(ctx, f) {
      for (const s of f.cells) { const id = ctx.q.at[s]; if (id && enemyOf(ctx.q, f.owner, id)) ctx.kill(id, 'power', null) }
    }
  }
}

// Нить: пустое поле на два хода соперника. Затем обычный ход.
const thread = {
  say: ['Выберите пустое поле', OPEN],
  list(S) {
    const { pos } = S, c = pos.turn
    return CELLS.filter(s => free(pos, s)).map(s => entry(S, [s], addFx(S, pos, 'web.thread', other(c), 2, { cells: [s] }), { then: true, span: [s, s], note: `нить на ${name(s)}` }))
  }
}

// Может ли владелец c управлять фигурой id: она не обездвижена, или её держат только его же «Нити».
function holds(pos, c, id) {
  const still = pos.fx.filter(f => f.pid === id && EFFECTS[f.kind]?.still)
  return still.every(f => f.kind === 'web.tangle' && f.owner === c) ? still : null
}

// Кукловод: один шаг вражеской фигурой по обычным правилам на свободное поле или со взятием фигуры её же цвета.
// Нельзя брать фигуры владельца, брать на проходе, превращать пешку, открывать шах её королю. Затем обычный ход.
const puppet = {
  say: ['Выберите вражескую фигуру', 'Выберите поле', OPEN],
  list(S) {
    const { pos } = S, c = pos.turn, foe = other(c), out = []
    for (const { s, id } of foes(pos, c)) {
      const still = holds(pos, c, id)
      if (!still) continue
      const p = pos.pc[id], free2 = still.length ? { ...pos, fx: pos.fx.filter(f => !still.includes(f)) } : pos
      const steps = legal(free2, foe).filter(m => m.id === id && !m.cap && !m.ep && !m.promo && !m.castle && m.exit === undefined).map(m => [m.to, 0])
      // Взятие фигуры своего цвета — по обычной геометрии (у пешки — вперёд по её цвету).
      for (const t of CELLS) {
        const v = pos.at[t]
        if (!v || pos.pc[v].c !== foe || isKing(pos, t) || !attacks(pos, s, t) || (p.t === 'p' && edge(t))) continue
        if (allowedStep(free2, foe, id, s, t, v)) steps.push([t, v])
      }
      for (const [to, v] of steps) {
        const q = edit(pos)
        if (v) qCapture(q, id, v)
        qMove(q, id, to)
        // Сначала взятие, затем сеть, затем проверка королей (её делает entry).
        if (netAt(pos, c, to)) qKill(q, id, 'power', null)
        out.push(entry(S, [s, to], fixRights(q), { then: true, note: `${spot(pos, s)}${v ? '×' : '→'}${name(to)}` }))
      }
    }
    return out
  }
}

// Изумрудный всплеск: сеть 3×3 на три хода соперника; сразу гибнут враги внутри и все запутавшиеся в своих «Нитях».
const splash = {
  say: ['Выберите угол квадрата 3×3'],
  list(S) {
    const { pos } = S, c = pos.turn
    const tangled = pos.fx.filter(f => f.kind === 'web.tangle' && f.owner === c).map(f => f.pid)
    return CELLS.filter(s => fileOf(s) <= 5 && rankOf(s) <= 5).map(s => {
      const cells = box(s, 3), q = edit(pos)
      const hit = [...cells.map(t => pos.at[t]).filter(id => id && enemyOf(pos, c, id)), ...tangled.filter(id => enemyOf(pos, c, id))]
      for (const id of new Set(hit)) qKill(q, id, 'power', null)
      const note = `${name(cells[0])}–${name(cells[8])}${hit.length ? ': гибнут ' + [...new Set(hit)].map(id => spot(pos, pos.at.indexOf(id))).join(', ') : ''}`
      return entry(S, [s], addFx(S, fixRights(q), 'web.net', other(c), 3, { cells }), { span: [cells[0], cells[8]], note })
    })
  }
}

export default {
  powers: [thread, puppet, splash],
  effects,
  labels: { 'web.thread': 'Нить', 'web.tangle': 'Запутан в нити', 'web.net': 'Изумрудная сеть' }
}

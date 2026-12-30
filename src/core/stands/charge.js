// Набор charge · Killer Queen: мина, подрыв, откат.
// Мину (подрыв при взятии, гашение королём и при вскрытом шахе) обрабатывает ядро; клетка мины скрыта от соперника.
import { edit, qKill, own, adjacent, isFoe, entry, addFx, source, name, fixRights, OPEN } from '../kit.js'
import { sha256 } from '../sha256.js'

// Своя активная мина (в чужой программе pid === null).
const mineOf = (pos, c) => pos.fx.find(f => f.kind === 'mine' && f.owner === c)

// Мина: тайно заряди любую свою фигуру на три хода соперника. Новая мина заменяет прежнюю.
// Эффект мины обязан быть последним в fx: в чужой программе ядро обнулит у него pid.
const mine = {
  say: ['Выберите свою фигуру для мины', OPEN],
  calm: true,
  list: S => {
    const c = S.pos.turn, foe = c === 'w' ? 'b' : 'w'
    const base = { ...S.pos, fx: S.pos.fx.filter(f => !(f.kind === 'mine' && f.owner === c)) }
    // Клетка не попадает в запись: note пустой, span берётся из обычного хода.
    return own(S.pos, c).map(({ s, id }) => entry(S, [s], addFx(S, base, 'mine', foe, 3, { pid: id }), { then: true, note: '' }))
  }
}

// Взрыв фигуры id вместе с врагами на клетках cells.
function blast(pos, id, cells) {
  const q = edit(pos)
  for (const t of cells) qKill(q, q.at[t], 'power', id)
  qKill(q, id, 'sacrifice', id)
  return fixRights(q)
}
// Все упорядоченные выборки до n элементов (без пустой).
const picks = (list, n) => n ? list.flatMap(a => [[a], ...picks(list.filter(b => b !== a), n - 1).map(r => [a, ...r])]) : []

// Подрыв: пешка без подготовки (до двух соседних врагов на выбор) или фигура с миной (все соседние враги).
// Первый выбор — режим: 'p' — пешка, 'm' — мина. Чужая программа не знает, где мина, поэтому предлагает любую
// свою фигуру, а действие проверяет по ответу владельца act.s: sha256(s + ':' + id) === h.
const detonate = {
  say: ['Что взорвать', 'Выберите фигуру', 'Выберите соседнего врага', 'Выберите второго соседнего врага'],
  labels: { p: 'Пешку', m: 'Мину' },
  list: S => {
    const c = S.pos.turn, pos = S.pos, out = []
    for (const { s, id } of own(pos, c, 'p')) {
      if (!source(pos, id)) continue
      const near = adjacent(s).filter(t => isFoe(pos, c, t))
      out.push(entry(S, ['p', s], blast(pos, id, []), { note: name(s) }))
      // Одна и та же пара в любом порядке даёт один результат: позицию считаем по набору клеток.
      const done = new Map()
      for (const k of picks(near, 2)) {
        const key = [...k].sort((a, b) => a - b).join()
        if (!done.has(key)) done.set(key, blast(pos, id, k))
        out.push(entry(S, ['p', s, ...k], done.get(key), { note: [s, ...k].map(name).join(' · ') }))
      }
    }
    const f = mineOf(pos, c)
    if (f) {
      const list = f.pid === null ? own(pos, c) : own(pos, c).filter(x => x.id === f.pid)
      for (const { s, id } of list) {
        if (!source(pos, id)) continue
        const q = blast(pos, id, adjacent(s).filter(t => isFoe(pos, c, t)))
        q.fx = q.fx.filter(x => x.eid !== f.eid)
        out.push(entry(S, ['m', s], q, { note: name(s) + ' ✸' }))
      }
    }
    return out
  },
  // Мину подтверждает соль: так обе программы видят одно и то же действие.
  check: (S, act) => {
    if (act.k[0] !== 'm') return true
    const f = mineOf(S.pos, S.pos.turn), id = S.pos.at[act.k[1]]
    if (!f) return false
    if (f.h) return typeof act.s === 'string' && sha256(act.s + ':' + id) === f.h
    return f.pid === id
  }
}

// Откат — готовое умение ядра: начало своего прошлого хода (с погибшими с того момента) и другой обычный ход.
const rewind = { core: 'rewind' }

export default {
  powers: [mine, detonate, rewind],
  // Откат возвращает фигуры, погибшие после начала своего прошлого хода (обеих сторон).
  restore: (S, c, both, X) => {
    if ((!S.unlock && !S.led.open[c]) || S.side) return false
    const n = S.led.played[c] + 1
    if (!S.unlock && (n < S.led.ready[c][2] || n <= S.led.lock[c])) return false
    const i = X.rewind(S, c)
    const died = i >= 0 && Object.entries(S.line[i].pos.pc).some(([id, p]) => (both || p.c === c) && !p.fate && S.pos.pc[id]?.fate && S.pos.pc[id].fate !== 'hidden')
    if (died) return true
    // До своей очереди соперник ещё может взять фигуру, и откат её вернёт.
    return S.pos.turn !== c && i >= 0 && own(S.pos, c).length > 0
  }
}

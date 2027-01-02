// Что показать после записи хода: чистое сравнение двух состояний движка, без DOM и без расчёта правил.
// Клетки 0..63, фигуры { id, ch, sq }. Клетка мины попадает в план только её владельцу.
import { giftOptions, inCheck } from '../core/powers.js'
import { fileOf, rankOf, sq, parseSq, other } from '../core/chess.js'
import { offset, wall } from '../core/kit.js'
import { SETS } from '../core/sets.js'
import { vetoTiming } from './scenes/veto.js'
import { DURS } from './scenes/index.js'

const make = (c, t) => (c === 'w' ? t.toUpperCase() : t)
// Строка обычного хода среди выборов умения: 'e2e4', 'e7e8q', 'c3e5@'.
const MOVE = /^[a-h][1-8][a-h][1-8]/

// Копия расстановки, по которой ходы проигрываются шаг за шагом.
class Sim {
  constructor(pos, gates = pos.fx.filter(f => f.kind === 'gates')) {
    this.at = [...pos.at]
    this.pc = pos.pc
    this.ep = pos.ep
    this.ch = {}
    this.gates = gates
  }
  char(id) { return this.ch[id] ?? make(this.pc[id].c, this.pc[id].t) }
  man(id, s = this.at.indexOf(id)) { return { id, ch: this.char(id), sq: s } }
  on(s) { return this.at[s] ? this.man(this.at[s], s) : null }
  put(id, to) {
    const from = this.at.indexOf(id)
    if (from >= 0) this.at[from] = 0
    this.at[to] = id
  }
  // Ход строкой. Проход ворот даёт вход в to и выход в exit; взятие при проходе — на выходе.
  move(str) {
    const from = parseSq(str.slice(0, 2)), to = parseSq(str.slice(2, 4)), id = this.at[from]
    if (!id) return null
    const { c } = this.pc[id], man = this.man(id, from), t = man.ch.toLowerCase(), df = fileOf(to) - fileOf(from)
    const gate = str.endsWith('@') ? this.gates.find(g => (g.owner ?? c) === c && g.a === to) : null
    const land = gate ? gate.b : to
    const out = { id, ch: man.ch, from, to, cap: this.on(land), castle: null, promo: null }
    if (gate) out.exit = land
    if (t === 'p' && !gate && df && !out.cap && this.ep?.sq === to) out.cap = this.on(sq(fileOf(to), rankOf(from)))
    if (t === 'k' && Math.abs(df) === 2) {
      const row = rankOf(from), rook = this.on(sq(df > 0 ? 7 : 0, row))
      if (rook) out.castle = { id: rook.id, ch: rook.ch, from: rook.sq, to: sq(df > 0 ? 5 : 3, row) }
    }
    if (out.cap) this.at[out.cap.sq] = 0
    this.put(id, land)
    if (out.castle) this.put(out.castle.id, out.castle.to)
    if (/[qrbn]/.test(str[4] ?? '')) this.ch[id] = out.promo = make(c, str[4])
    return out
  }
}

// Чем позиция b отличается от a: кто переехал, вернулся, исчез.
export function diff(a, b) {
  const A = new Sim(a), B = new Sim(b), out = { moved: [], back: [], gone: [] }
  a.at.forEach((id, s) => {
    if (!id) return
    const to = b.at.indexOf(id)
    if (to < 0) out.gone.push(A.man(id, s))
    else if (to !== s || A.char(id) !== B.char(id)) out.moved.push({ id, ch: A.char(id), as: B.char(id), from: s, to })
  })
  b.at.forEach((id, s) => { if (id && !a.at.includes(id)) out.back.push(B.man(id, s)) })
  return out
}

// Фигуры на доске board ('A'|'B') такими, какими их видно в состоянии S. Для развилки — два варианта.
export function menOf(S, board = 'A') {
  let pos = board === 'A' || S.fork ? S.pos : (S.side ?? S.gift)?.pos
  if (!pos) return null
  const sim = new Sim(pos)
  if (S.fork) {
    sim.move(S.fork.moves[board === 'A' ? 0 : 1])
    if (S.fork.reply) sim.move(S.fork.reply)
  }
  return sim.at.flatMap((id, s) => (id ? [sim.man(id, s)] : []))
}

// Набор стороны c ещё закрыт для соперника: неизвестен программе или известен, но не раскрыт.
const hidden = (S, c) => !S.sets[c] || (!!S.hash?.[c] && !S.shown?.[c])
const CENTER = [27, 28, 35, 36]
// Погибла в эту очередь: в начале очереди была жива.
const freshly = (B, A, id) => !!A.pc[id]?.fate && !B.pc[id]?.fate && A.pc[id].lost?.ply === B.ply

// Позиция перед последним обычным ходом очереди, восстановленная по итогу: кто ушёл с from и кого взял этим ходом.
// Только по открытым данным (prev, lost), поэтому у обеих программ она одна и та же. null — восстановить не вышло.
function unplay(B, A, str, c) {
  const from = parseSq(str.slice(0, 2)), to = parseSq(str.slice(2, 4)), ids = Object.keys(A.pc).map(Number)
  const went = id => !!A.pc[id] && A.pc[id].c === c && A.pc[id].prev === from &&
    (A.at.includes(id) ? (A.at[to] === id || A.at.indexOf(id) !== B.at.indexOf(id)) : freshly(B, A, id))
  const id = went(A.at[to]) ? A.at[to] : ids.find(went)
  if (!id) return null
  const at = [...A.at], pc = { ...A.pc }, s = at.indexOf(id), land = s >= 0 ? s : A.pc[id].lost.sq
  if (s >= 0) at[s] = 0
  if (at[from]) return null
  at[from] = id
  pc[id] = { ...pc[id], fate: null, ...(/[qrbn]/.test(str[4] ?? '') && { t: 'p' }) }
  const df = fileOf(to) - fileOf(from), row = rankOf(from)
  if (pc[id].t === 'k' && Math.abs(df) === 2) {
    const r = sq(df > 0 ? 5 : 3, row), corner = sq(df > 0 ? 7 : 0, row)
    if (at[r] && !at[corner]) { at[corner] = at[r]; at[r] = 0 }
  }
  // Взятая этим ходом фигура: на поле прихода или, при взятии на проходе, рядом с ним.
  for (const v of ids) {
    const l = A.pc[v].lost
    if (A.pc[v].c !== c && freshly(B, A, v) && l.cause === 'capture' && l.by === id && !at[l.sq] && (l.sq === land || l.sq === sq(fileOf(to), row))) {
      at[l.sq] = v
      pc[v] = { ...pc[v], fate: null }
    }
  }
  return { pos: { ...A, at, pc, ep: B.ep }, land }
}

// Сцена самого умения — общая для всех наборов: кто сдвинулся, вернулся, исчез, какие клетки затронуты.
// Обычный ход после умения (последний выбор — строка хода) возвращается отдельно: его покажет та же сцена.
function vetoPaths(S, delta, restored) {
  const last = S.line.at(-1), paths = new Map()
  if (last?.series) {
    const sim = new Sim(last.pos)
    const moves = last.series.map(str => sim.move(str)).reverse()
    for (const [order,m] of moves.entries()) {
      if (!m || !S.pos.at.includes(m.id) || !restored.at.includes(m.id)) continue
      if (!paths.has(m.id)) paths.set(m.id, [])
      paths.get(m.id).push({ order, id:m.id, ch:m.promo ?? m.ch, as:m.ch, from:m.exit ?? m.to, to:m.from })
    }
    for (const [id,path] of paths) {
      if (path[0].from !== S.pos.at.indexOf(id) || path.at(-1).to !== restored.at.indexOf(id)) paths.delete(id)
    }
  }
  for (const m of delta.moved) if (!paths.has(m.id)) paths.set(m.id,[m])
  return [...paths.values()]
}

function power(S, after, act, c, viewer) {
  const key = after.sets[c] ?? S.sets[c], k = act.k, id = key + act.p, own = viewer === c
  // Серии ходов (несколько строк-ходов в выборах) показываем целиком по разнице: обычный ход отделяем,
  // только когда строка хода в выборах одна и стоит последней.
  const moves = k.filter(x => typeof x === 'string' && MOVE.test(x))
  const last = moves.length === 1 && k.at(-1) === moves[0] ? moves[0] : null
  const restored = id === 'zero2' && after.line?.at(-1)?.pos
  const mid = restored && last ? { pos: restored } : last ? unplay(S.pos, after.pos, last, c) : null
  const pos = mid?.pos ?? after.pos
  const delta = diff(S.pos, pos)
  const gates = restored ? undefined : mid && last.endsWith('@') ? [{ a: parseSq(last.slice(2, 4)), b: mid.land, owner: c }] : []
  const move = mid ? new Sim(pos, gates).move(last) : null
  // Взятие умением, по которому могла сработать мина соперника.
  const taken = delta.gone.find(m => { const l = after.pos.pc[m.id].lost; return after.pos.pc[m.id].c !== c && l?.cause === 'capture' && after.pos.pc[l.by]?.c === c })
  const by = taken && after.pos.pc[taken.id].lost.by
  const hit = taken ? { id: by, ch: make(c, (S.pos.pc[by] ?? after.pos.pc[by]).t), from: S.pos.at.indexOf(by), to: taken.sq, cap: taken } : null
  const head = { id, c, own, delta }
  if (id === 'foresight0' && typeof k[0] === 'string') head.predicted = true
  // Чужая мина: ни клетки, ни метки — только сам ход.
  if ((id === 'charge0' || id === 'charge2') && !own) return { scene: head, move, hit }
  if (id === 'foresight0' && !own && typeof k[0] !== 'string') return { scene: { ...head, squares: CENTER }, move, hit }
  const fresh = after.pos.fx.filter(f => f.kind !== 'mine' && !S.pos.fx.some(o => o.eid === f.eid))
  const squares = !own && fresh.some(f => f.concealed) ? CENTER : [...new Set([
    ...k.filter(Number.isInteger),
    ...fresh.flatMap(f => f.cells ?? (f.pid ? [pos.at.indexOf(f.pid)] : [])),
    ...delta.moved.map(m => m.to), ...delta.back.map(m => m.sq), ...delta.gone.map(m => m.sq)
  ])].filter(s => s >= 0 && s < 64)
  // Снятые умением с доски (укрытые не в счёт): по ним идёт град ударов.
  const kill = delta.gone.filter(m => ['captured', 'erased'].includes(after.pos.pc[m.id].fate)).map(m => m.id)
  const scene = { ...head, squares, ...(kill.length && { kill }) }
  if (id === 'zero2') {
    scene.paths = vetoPaths(S,delta,pos)
    scene.simultaneous = S.sets[S.line.at(-1)?.c] === 'pause'
    delete scene.kill
    return { scene, move, hit }
  }
  if (key === 'gravity') scene.frozen = fresh.filter(f => f.kind === 'freeze').map(f => f.pid)
  // Made in Heaven: промежуточные тихие шаги записаны в act.k даже в живой игре.
  // Воссоздаём их по идентификаторам фигур, не по разнице начала и конца.
  if (key === 'speed' && !move && moves.length > 1) {
    const sim = new Sim(S.pos), path = [S.pos]
    for (const str of moves.slice(0, -1)) {
      if (!sim.move(str)) break
      const pc = { ...S.pos.pc }
      for (const [id, ch] of Object.entries(sim.ch)) pc[id] = { ...pc[id], t: ch.toLowerCase() }
      path.push({ ...S.pos, at: [...sim.at], pc })
    }
    // Последний обычный ход может пройти через ворота. Вход — отдельная остановка.
    const final = moves.at(-1)
    if (final.endsWith('@')) {
      const from = parseSq(final.slice(0, 2)), to = parseSq(final.slice(2, 4))
      const prev = path.at(-1), at = [...prev.at]
      if (at[from] && !at[to]) { at[to] = at[from]; at[from] = 0; path.push({ ...prev, at }) }
    }
    path.push(pos)
    scene.steps = path.slice(1).map((next, i) => diff(path[i], next))
    // Последняя фигура могла погибнуть от реакции, но её ход всё равно был.
    const lastMove = sim.move(final), frame = scene.steps.at(-1), prev = path.at(-2)
    if (lastMove && frame.gone.some(m => m.id === lastMove.id)) {
      const from = prev.at.indexOf(lastMove.id), to = lastMove.exit ?? lastMove.to
      if (from >= 0 && from !== to) frame.moved.push({ id: lastMove.id, ch: lastMove.ch, as: lastMove.promo ?? lastMove.ch, from, to })
      if (act.x === 1 && lastMove.cap) {
        // При взрыве обе фигуры остаются видимыми до постановки самой мины.
        scene.speedBurst = { ...lastMove, from, to, hold: true }
        frame.gone = frame.gone.filter(m => m.id !== lastMove.id && m.id !== lastMove.cap.id)
      }
    }

  }

  // Гибель по смыслу умения: у всех, кроме «hit», вместо града ударов — своя постановка (scenes/deaths.js).
  const death = DEATH[id]
  if (kill.length && death && death !== 'hit') {
    scene.death = death
    scene.doom = delta.gone.filter(m => kill.includes(m.id)).map(m => doomOf(S.pos, id, death, k, c, delta, m))
  }
  return { scene, move, hit }
}

// ---------- как гибнут фигуры ----------
// Таблица «умение → стиль гибели». Только по открытым данным (позиция до хода и выборы act.k), без случайности:
// у обоих зрителей одна и та же постановка и одна длительность. Стиль записан у всех 78 умений общей сцены: у тех,
// что фигур не снимают, — про запас, по смыслу набора. Стили рисует scenes/deaths.js:
//   hit      — град ударов (vfx-loud.js barrage): удары, пока время стоит;
//   crash    — фигура отлетает по лучу, врезается в фигуру, стену или край доски и раскалывается;
//   crush    — сплющивание сверху вниз с трещинами по полу;     blast  — вспышка и разлёт осколков от центра;
//   erase    — срез пустотой без ударов, место затягивается;    vortex — втягивание в воронку с вращением;
//   burn     — языки пламени, обугливание и пепел;              dissolve — пятна вируса, фигура оплывает лужей;
//   strangle — нити обвивают и сдавливают, фигура лопается;     slice  — один разрез, половины съезжают и падают;
//   bite     — челюсти смыкаются, фигура рвётся на куски;       strike — один тяжёлый удар, фигура отлетает и бьётся;
//   cross    — вычёркивание тушью крест-накрест, фигура расплывается кляксой;
//   bolt     — молния сверху, фигура чернеет и осыпается;       fade   — тихое угасание (жертва, обмен, отмена);
//   sink     — доска расстёгивается под фигурой, она проваливается;   bubble — пузырь накрывает фигуру и лопается;
//   double   — рядом проявляется копия жертвы из соседнего мира, они касаются и взаимно исчезают.
// pause0–2 hit · repair0–2 hit · charge1 blast (Мина — взрыв boom, Откат — своя сцена charge2) ·
// shift0, shift2 erase · gates0 hit, gates2 sink · gravity0–2 crush · parallel1 double ·
// precision0–2 hit · blade0–2 slice · flame0–2 burn · web1 strike, web2 strangle ·
// void1–2 vortex · script1–2 cross · bloom1 fade · haze0–1 dissolve, haze2 blast (+ dissolve у вторичных целей) ·
// zero2 fade · thread0–1 strangle · disc1 fade, disc2 fade · repel0–2 crash · speed0–2 strike · spin0 strike,
// spin1 vortex, spin2 erase · shelter0 fade, shelter2 fade · pack0–2 bite · bubble0–1 hit, bubble2 bubble ·
// calamity2 bolt (calamity0–1 — после хода, сцена aftermath) · magnet0–1 crush, magnet2 crash (+ crush центра).
// Остальные умения фигуры не снимают. Гибель от меток после хода (aftermath) — по набору метки, см. AFTER.
export const DEATH = {
  pause0: 'hit', pause1: 'hit', pause2: 'hit',
  repair0: 'hit', repair1: 'hit', repair2: 'hit', // Crazy Diamond: град ударов «Дора-ра-ра»
  charge0: 'blast', charge1: 'blast',
  shift0: 'erase', shift1: 'erase', shift2: 'erase',
  foresight0: 'erase', foresight1: 'erase',
  gates0: 'hit', gates1: 'sink', gates2: 'sink', // Sticky Fingers: «Ари-ари» в «Туннеле», «Обмен» — разрез на молнии
  gravity0: 'crush', gravity1: 'crush', gravity2: 'crush',
  parallel0: 'fade', parallel1: 'double',
  precision0: 'hit', precision1: 'hit', precision2: 'hit', // Star Platinum: град ударов «Ора-ра-ра»
  blade0: 'slice', blade1: 'slice', blade2: 'slice',
  flame0: 'burn', flame1: 'burn', flame2: 'burn',
  web0: 'strangle', web1: 'strike', web2: 'strangle',
  void0: 'vortex', void1: 'vortex', void2: 'vortex',
  script0: 'cross', script1: 'cross', script2: 'cross',
  bloom0: 'fade', bloom1: 'fade', bloom2: 'fade',
  haze0: 'dissolve', haze1: 'dissolve', haze2: 'blast',
  zero0: 'fade', zero1: 'fade', zero2: 'fade',
  thread0: 'strangle', thread1: 'strangle', thread2: 'strangle',
  disc0: 'fade', disc1: 'fade', disc2: 'fade',
  repel0: 'crash', repel1: 'crash', repel2: 'crash',
  speed0: 'strike', speed1: 'strike', speed2: 'strike',
  spin0: 'strike', spin1: 'vortex', spin2: 'erase',
  shelter0: 'fade', shelter1: 'fade', shelter2: 'fade',
  pack0: 'bite', pack1: 'bite', pack2: 'bite',
  bubble0: 'hit', bubble1: 'hit', bubble2: 'bubble', // Soft & Wet: град вблизи, «Сквозной удар» — пузырь
  calamity0: 'bolt', calamity1: 'bolt', calamity2: 'bolt',
  magnet0: 'crush', magnet1: 'crush', magnet2: 'crash'
}
// Гибель от метки после хода: по набору метки на жертве, на её убийце или на её клетке.
const AFTER = { haze: 'dissolve', calamity: 'bolt', web: 'strangle', thread: 'strangle', flame: 'burn', wall: 'burn', gravity: 'crush', script: 'cross', void: 'vortex', magnet: 'crush', repel: 'crash' }
const sign = v => Math.sign(v)
// Одна жертва: стиль, откуда пришёл удар (from — клетка источника) и для crash — полёт: направление dir [по вертикалям,
// по горизонталям], run — сколько свободных клеток пролетела, stop — во что врезалась ('edge', 'wall' или id фигуры).
function doomOf(B, key, death, k, c, delta, m) {
  const out = { id: m.id, style: death }, k0 = Number.isInteger(k[0]) ? k[0] : null
  // Источник удара: своя фигура, пришедшая на клетку жертвы, иначе первая выбранная клетка.
  const mover = delta.moved.find(x => B.pc[x.id]?.c === c && x.to === m.sq) ?? delta.moved.find(x => B.pc[x.id]?.c === c)
  const from = mover && death !== 'crash' && death !== 'blast' ? mover.from : k0
  if (from !== null && from !== m.sq) out.from = from
  // Двойник: копия жертвы встаёт на выбранную пустую клетку k[1].
  if (death === 'double') { delete out.from; if (Number.isInteger(k[1])) out.twin = k[1] }
  if (key === 'haze2' && k0 !== null && k0 !== m.sq && Math.max(Math.abs(fileOf(k0) - fileOf(m.sq)), Math.abs(rankOf(k0) - rankOf(m.sq))) > 1) out.style = 'dissolve'
  if (death === 'crash' && k0 !== null) {
    if (key === 'magnet2' && k0 === m.sq) { out.style = 'crush'; return out }
    // Толчок — от источника, притяжение — к центру.
    const to = key === 'magnet2', a = to ? m.sq : k0, b = to ? k0 : m.sq
    const dir = [sign(fileOf(b) - fileOf(a)), sign(rankOf(b) - rankOf(a))], N = key === 'repel2' ? 3 : to ? 8 : 2
    let run = 0, stop = 'edge'
    for (let i = 1; i <= N; i++) {
      const t = offset(m.sq, dir[0] * i, dir[1] * i)
      if (t < 0) break
      if (wall(B, t)) { stop = 'wall'; break }
      if (B.at[t]) { stop = B.at[t]; break }
      run = i
    }
    Object.assign(out, { dir, run, stop })
  }
  return out
}
// Стиль гибели от метки после хода (aftermath).
function afterOf(B, A, m) {
  const by = A.pc[m.id]?.lost?.by, mine = f => f.pid === m.id || (by && f.pid === by) || f.cells?.includes(m.sq) || f.sq === m.sq
  const f = B.fx.find(x => mine(x) && AFTER[String(x.kind).split('.')[0]]) ?? B.fx.find(x => AFTER[String(x.kind).split('.')[0]] && x.owner !== B.pc[m.id]?.c)
  return f ? AFTER[String(f.kind).split('.')[0]] : 'fade'
}

export function plan({ before: S, after, rec, viewer, historyStops }) {
  const act = rec?.act, c = rec?.c
  if (!S?.pos || !after?.pos || !act || !c) return []
  if (rec.bombs) {
    // Публичный снимок между ходом и взрывом. Никаких скрытых выборов в нём нет.
    const {at,types,trail,blasts,rewind} = rec.bombs
    const pc = {...S.pos.pc,...after.pos.pc}
    at.forEach((id,i)=>{ if (id) pc[id] = {...pc[id],t:types[i],fate:null} })
    const pos = {...after.pos,at,pc}
    const middle = {...after,pos}
    const prior = plan({before:S,after:middle,rec:{act:{...act,x:undefined},c},viewer})
    const frames = [menOf(middle)]
    if (rewind) {
      frames.push(menOf(S))
      const past = S.line.slice(after.line.length).reverse()
      for (let i=0; i<past.length; i+=Math.max(1,Math.ceil(past.length/20))) frames.push(menOf({pos:past[i].pos}))
      frames.push(menOf(after))
    }
    const move = !prior.length && act.m ? new Sim(S.pos).move(act.m) : null
    prior.push({id:'chargeAfter',c,move,trail,rewind,frames,blasts:blasts.map(b=>({...b,
      cells: Array.from({length:64},(_,i)=>i).filter(s=>Math.abs((s&7)-(b.sq&7))<=1 && Math.abs((s>>3)-(b.sq>>3))<=1)
    }))})
    return prior
  }
  const list = [], rival = other(viewer)
  // Первое применение раскрыло набор соперника: блик на его карточке идёт перед всем остальным.
  const scenes = story({ S, after, viewer, act, c, list })
  // Отдельный обычный ход и проход через ворота уже поставлены своими сценами.
  const power = scenes.find(p => p.delta)
  if (historyStops?.length && power?.id === 'foresight2' && power.move) {
    power.steps = historyStops.map((pos, j) => diff(historyStops[j - 1] ?? S.pos, pos))
  }
  if (historyStops?.length && power && !power.id.startsWith('speed') && !power.move && !scenes.some(p => p.id === 'gatePass')) {
    const path = [S.pos, ...historyStops, after.pos]
    power.steps = path.slice(1).map((pos, i) => diff(path[i], pos))
    const groups = power.steps.map(step => step.gone.map(m => m.id).filter(id => power.kill?.includes(id)))
    power.smash = groups.filter(ids => ids.length)
  }
  if (hidden(S, rival) && !hidden(after, rival)) return [{ id: 'reveal', c: rival, set: after.sets[rival] }, ...scenes]
  return scenes
}

function story({ S, after, viewer, act, c, list }) {
  // Раскрытие без хода и признание мата доску не меняют.
  if (['m', 'p', 't', 'r', 'c'].every(f => act[f] === undefined)) return []

  // Развилка: пока ничего не сыграно, позиция одна.
  if (act.r !== undefined) return [{ id: 'forkAnswer', c, moves: S.fork.moves.map(m => { const sim = new Sim(S.pos); sim.move(m); return sim.move(act.r) }) }]

  let move = null, hit = null
  if (act.c !== undefined) list.push({ id: 'forkPick', c, pick: act.c, moves: S.fork.moves.map(m => new Sim(S.pos).move(m)) })
  else if (act.t !== undefined) {
    // Перенос с доски B: до двух фигур встают на свои клетки, затем обычный ход на A.
    const board = S.gift?.pos, ids = [].concat(act.t), at = [...S.pos.at], pc = { ...S.pos.pc }
    const men = board ? ids.flatMap(id => { const s = board.at.indexOf(id); return s < 0 ? [] : [{ id, ch: make(c, board.pc[id].t), sq: s }] }) : []
    for (const m of men) { at[m.sq] = m.id; pc[m.id] = board.pc[m.id] }
    list.push({ id: 'gift', c, men })
    if (typeof act.m === 'string') move = new Sim({ ...S.pos, at, pc }).move(act.m)
  } else if (act.p !== undefined) {
    const id = (after.sets[c] ?? S.sets[c]) + act.p
    if (id === 'charge2' && act.k.length === 1) {
      const i = after.line.length - 1, stops = [S.pos, ...S.line.slice(i).map(x => x.pos).reverse()]
      list.push({ id, c, undo: stops.slice(1).map((pos, j) => diff(stops[j], pos)) })
      move = new Sim(S.line[i].pos).move(act.k[0])
    } else if (id === 'parallel2') {
      const old = S.line.findLast(x => x.c === c), B = new Sim(old.pos)
      const men = B.at.flatMap((x, s) => (x ? [B.man(x, s)] : []))
      const mv = old.mv && { from: parseSq(old.mv.slice(0, 2)), to: parseSq(old.mv.slice(2, 4)) }
      list.push({ id, c, men, old: mv, moveB: B.move(act.k[0]) })
    } else {
      const out = power(S, after, act, c, viewer)
      list.push(out.scene)
      move = out.move
      hit = out.hit
    }
  } else move = new Sim(S.pos).move(act.m)
  hit = move?.cap ? move : hit

  // Ход показывает та сцена, которой он принадлежит; ворота делят его на вход и выход.
  if (move) {
    if (act.x === 1 && move.cap) move.hold = true
    if (move.exit !== undefined) list.push({ id: 'gatePass', c, move })
    else if (list.length) list[0].move = move
  }
  if (act.x === 1 && hit) {
    const boom = after.pos.pc[hit.id]?.fate !== null, to = hit.exit ?? hit.to
    hit.hold = boom
    // Взрыв снимает обе фигуры сам: граду умения они не достаются.
    const kill = list[0]?.kill
    if (boom && kill) { list[0].kill = kill.filter(id => id !== hit.id && id !== hit.cap.id); if (!list[0].kill.length) delete list[0].kill }
    list.push({ id: boom ? 'boom' : 'boomQuiet', c, cells: [to, hit.cap.sq], by: { id: hit.id, ch: hit.ch, sq: to }, victim: hit.cap })
  } else if (hit) delete hit.hold

  // Метки, которых больше нет. Откат снимает их сам, показ развилки ещё ничего не меняет.
  if (list[0]?.id !== 'charge2') {
    const left = new Set(after.pos.fx.map(f => f.eid)), ends = []
    for (const f of S.pos.fx) {
      if (left.has(f.eid)) continue
      const own = viewer === f.owner, end = { id: 'effectEnd', kind: f.kind, c: f.owner, own }
      if (f.kind === 'foresight.mark') continue
      if (f.kind === 'mine') {
        // Чужая мина гаснет молча: сопернику нельзя узнать ни клетку, ни сам момент.
        const s = own && f.pid ? after.pos.at.indexOf(f.pid) : -1
        if (s >= 0 && act.x !== 1) ends.push({ ...end, why: 'time', sq: s })
        continue
      }
      if (f.kind === 'gates') { if (move?.exit === undefined || f.owner !== c) ends.push({ ...end, why: 'time', squares: [f.a, f.b] }); continue }
      if (f.cells) { ends.push({ ...end, why: 'time', squares: f.concealed && !own ? CENTER : f.cells }); continue }
      const from = S.pos.at.indexOf(f.pid), to = after.pos.at.indexOf(f.pid)
      if (from < 0) continue
      ends.push({ ...end, why: to < 0 ? 'taken' : 'time', sq: to < 0 ? from : to })
    }
    list.push(...ends)
  }

  // Вторая доска закрылась без переноса.
  if ((S.side && !after.side && !after.gift) || (S.gift && !after.gift && act.t === undefined)) {
    let moveB = null, why = giftOptions(S).length ? 'unused' : 'none' // переносить могло быть и некого
    if (S.side) {
      const B = new Sim(S.side.pos)
      moveB = act.b ? B.move(act.b) : null
      const { pos, by, left } = S.side, pc = Object.fromEntries(Object.entries(pos.pc).map(([id, x]) => [id, { ...x, t: B.ch[id]?.toLowerCase() ?? x.t }]))
      why = after.result ? 'result' : left === 1 && inCheck({ ...pos, at: B.at, pc }, by) ? 'check' : 'over'
    }
    list.push({ id: 'sideClose', c: (S.side ?? S.gift).by, why, moveB })
  } else if (list[0]?.id === 'parallel2' && !after.side) list.push({ id: 'sideClose', c, why: after.result ? 'result' : 'over', moveB: null })

  // Метки могут вернуть укрытую фигуру или снять чужую и после обычного хода.
  if (!list.some(p => p.delta || p.undo || p.id === 'gift') && S.pos.fx.length && !S.fork && !after.fork) {
    const delta = diff(S.pos, after.pos)
    const back = delta.back.filter(m => S.pos.pc[m.id]?.fate === 'hidden')
    const gone = delta.gone.filter(m => {
      const p = after.pos.pc[m.id]
      return p.fate && p.fate !== 'hidden' && p.lost?.cause !== 'capture' && !(act.x === 1 && hit && m.id === hit.id)
    })
    if (back.length || gone.length) list.push({ id: 'aftermath', c, back, gone: gone.map(m => {
      const lost = after.pos.pc[m.id].lost
      const source = lost?.by && S.pos.fx.some(f => f.kind === 'calamity.chase' && f.pid === lost.by && f.of === c)
        ? after.pos.at.indexOf(lost.by) : -1
      if (source >= 0 && lost.cause === 'power') return { ...m, sq: lost.sq, source, death: 'bolt' }
      return { ...m, death: afterOf(S.pos, after.pos, m) }
    }) })
  }
  // Обычный ход виден сам по себе, если показывать больше нечего.
  if (move && list.length && act.m !== undefined && !list.some(x => x.move)) list[0].move = move
  for (const p of list) { const s = smashOf(p); if (s.length) p.smash = s }
  return list
}

// Фигуры, которые умение снимает с доски: каждой группе — свой град ударов. Обычное взятие без умения сюда не входит,
// взятие с миной — тоже: его покажет взрыв.
function smashOf(p) {
  const one = m => (m?.cap && !m.hold ? [[m.cap.id]] : [])
  if (p.kill?.length) return [p.kill]
  if (p.id === 'boom') return [[p.victim.id, p.by.id]]
  if (p.id === 'gatePass') return one(p.move)
  // Развилка: взятие в выбранной ветке сбывается только при выборе — это снятие фигуры умением.
  if (p.id === 'forkPick') return one(p.moves[p.pick])
  return []
}

// ---------- длительности ----------
// Таблица длительностей сцен собирается здесь: общие такты ниже, длины самих сцен — в dur модулей scenes/<набор>.js.
// Из столбца loud считается sceneTime: по нему режим «пауза» останавливает часы у обеих программ.
// После выпуска изменение требует поднять PROTOCOL: любое число loud здесь или в dur модулей и правила timeline ниже.
// intro — замах до сцены умения (introStar — у звёздного), k — во сколько раз медленнее идёт сама постановка,
// smash/smash2 — град ударов (первый в очереди и каждый следующий). Длина сцены — полная, вместе с хвостом.
// kill/kill2 — гибель по смыслу умения (p.death, scenes/deaths.js) вместо града: короче, без ударов.
const BEAT = {
  loud: { intro: 600, introStar: 900, k: 1.6, smash: 2000, smash2: 500, kill: 1100, kill2: 500 },
  full: { intro: 250, introStar: 400, k: 1.15, smash: 1000, smash2: 400, kill: 650, kill2: 350 }
}
export const DUR = { loud: { ...DURS.loud, ...BEAT.loud }, full: { ...DURS.full, ...BEAT.full } }
export const MAX_SCENE = 8000
// Сцена умения любого из наборов: ключ набора и номер умения.
export const isPower = p => /^[a-z]+[012]$/.test(p.id) && Object.hasOwn(SETS, p.id.slice(0, -1))
export const introOf = (p, mode) => (isPower(p) ? DUR[mode][p.id.endsWith('2') ? 'introStar' : 'intro'] : 0)

// Где в очереди начинается и сколько длится каждая сцена; gaps — длины града ударов по порядку.
// Угасания меток идут одновременно, блик карточки — поверх всего.
export function timeline(list, mode = 'loud') {
  const D = DUR[mode] ?? DUR.loud
  let first = true
  const all = list.map(p => (p.smash ?? []).map(() => { const g = p.death ? (first ? D.kill : D.kill2) : first ? D.smash : D.smash2; first = false; return g }))
  let vetoCut = 0
  const lay = () => {
    let t = 0, end = 0
    const items = list.map((p, i) => {
      const gaps = all[i]
      const base = p.id === 'chargeAfter' ? (p.move ? 240 : 0) + (p.rewind ? 3050 : p.blasts.length ? 2190 : 640)
        : p.id === 'zero2' && p.delta
        ? Math.ceil(D.introStar + (vetoTiming(p).end + (p.move ? 470 : 180)) * D.k)
        : (D[p.id] ?? 0) + (p.id === 'effectEnd' && p.move ? 150 * D.k : 0)
      const cut = p.id === 'zero2' ? vetoCut : 0
      const d = base - cut + gaps.reduce((a, b) => a + b, 0)
      if (p.id === 'reveal') { end = Math.max(end, d); return { p, t0: 0, d, gaps } }
      const t0 = t
      end = Math.max(end, t0 + d)
      t = p.id === 'effectEnd' ? t + (p.move ? 150 * D.k : 0) : t0 + d
      const item = { p, t0, d, gaps }
      if (cut) item.scale = D.k * (base - cut - D.introStar) / (base - D.introStar)
      return item
    })
    return { items, total: Math.round(end) }
  }
  let out = lay()
  // Очередь не длиннее MAX_SCENE: сперва убираем поздние грады (0 — по этой группе обычное снятие), потом укорачиваем
  // первый, но не меньше 800 мс. Так sceneTime и настоящая длина совпадают и в самых длинных ходах.
  const flat = all.flatMap((g, i) => g.map((_, j) => [i, j]))
  for (const [i, j] of flat.slice(1).reverse()) { if (out.total <= MAX_SCENE) break; all[i][j] = 0; out = lay() }
  if (out.total > MAX_SCENE && flat.length) { const [i, j] = flat[0]; all[i][j] = Math.max(Math.min(800, all[i][j]), all[i][j] - (out.total - MAX_SCENE)); out = lay() }
  // После Вето могут быть ещё ворота или подрыв. Ускоряем только сам откат.
  const veto = out.items.find(x => x.p.id === 'zero2')
  if (veto && out.total > MAX_SCENE) {
    vetoCut = Math.min(out.total - MAX_SCENE, Math.max(0, veto.d - D.introStar - 400))
    out = lay()
  }
  if (list.some(p => p.id === 'chargeAfter')) out.total = Math.min(out.total,MAX_SCENE)
  return out
}

// Полная «яркая» длительность сцен одного хода. Только по публичному виду: клетка мины, нераскрытый набор и мат,
// который видит одна сторона, на неё не влияют. Без DOM и настроек; в классике сцен нет — 0.
export function sceneTime({ before, after, rec }) {
  try {
    if (!before?.pos || !after?.pos || !rec?.act || !rec.c) return 0
    const list = plan({ before, after, rec, viewer: other(rec.c) }).filter(p => !(p.id === 'effectEnd' && p.kind === 'mine'))
    return Math.min(MAX_SCENE, timeline(list, 'loud').total)
  } catch { return 0 }
}

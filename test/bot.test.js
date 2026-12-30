// Бот: маты, зевки, допустимость действий, время, остановка. Матчи — node --test test/bot.test.js с BOT_MATCHES=1.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as C from '../src/core/chess.js'
import * as P from '../src/core/powers.js'
import { SET_KEYS, SETS } from '../src/core/sets.js'
import { createMatch, play, current } from '../src/core/match.js'
import { think, createBot, Board, Searcher, maskFor } from '../src/core/bot.js'

let seed = 12345
const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n }
const mated = s => !C.legalMoves(s).length && C.inCheck(s)
const after = (s, uci) => C.applyMove(s, C.findMove(s, uci))
const mateIn1 = s => C.legalMoves(s).some(m => mated(C.applyMove(s, m)))
// Мат в 2: после хода любой ответ даёт мат в 1.
const mateIn2By = (s, uci) => { const t = after(s, uci); const r = C.legalMoves(t); return mated(t) || (r.length > 0 && r.every(m => mateIn1(C.applyMove(t, m)))) }

const MATE1 = ['6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
  'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq g3 0 2', '3k4/8/3K4/8/8/8/8/7R w - - 0 1', '6K1/8/6k1/8/8/8/8/r7 b - - 0 1']
const MATE2 = ['k7/8/8/8/8/8/6R1/5R1K w - - 0 1', '5r1k/6r1/8/8/8/8/8/K7 b - - 0 1', 'kbK5/pp6/1P6/8/8/8/8/R7 w - - 0 1',
  'r2qkb1r/pp2nppp/3p4/2pNN1B1/2BnP3/3P4/PPP2PPP/R2bK2R w KQkq - 1 1']
// Ферзь под ударом более дешёвой фигуры.
const HANG = ['rnb1kbnr/pppp1ppp/8/4p1q1/3P4/2N5/PPP1PPPP/R1BQKBNR w KQkq - 0 3', 'rnbqkb1r/pppp1ppp/5n2/4p3/4P2Q/2N5/PPPP1PPP/R1B1KBNR b KQkq - 0 3',
  'r1bqkbnr/pppp1ppp/2n5/4p3/3QP3/8/PPP2PPP/RNB1KBNR w KQkq - 1 3', 'rnb1kbnr/ppp2ppp/8/3qp3/8/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 4']

test('позиции для проверки верны', () => {
  for (const f of MATE1) assert.ok(mateIn1(C.fromFen(f)), f)
  for (const f of MATE2) {
    const s = C.fromFen(f)
    assert.ok(!mateIn1(s) && C.legalMoves(s).some(m => mateIn2By(s, C.toUci(m))), f)
  }
})

test('свой движок: мат в 1 и в 2 на всех уровнях кроме лёгкого', () => {
  for (const level of ['normal', 'hard']) {
    for (const f of MATE1) {
      const s = C.fromFen(f), r = think({ kind: 'classic', state: s, level, budgetMs: 300, seed: 1 })
      assert.ok(mated(after(s, r.uci)), `${level} ${f} ${r.uci}`)
    }
    for (const f of MATE2) {
      const s = C.fromFen(f), r = think({ kind: 'classic', state: s, level, budgetMs: 600, seed: 1 })
      assert.ok(mateIn2By(s, r.uci), `${level} ${f} ${r.uci}`)
    }
  }
})

// Насколько позиция после хода хуже для походившего: короткий честный расчёт своим движком.
const lossAfter = (s, uci) => {
  const t = after(s, uci), x = Board.from(t.board, t.turn, t.castling, t.ep ?? -1, t.half), S = new Searcher()
  S.deadline = Infinity
  const before = Board.from(s.board, s.turn, s.castling, s.ep ?? -1, s.half)
  return -S.search(x, 3, -32000, 32000, 0, true) - before.evaluate()
}
test('свой движок не зевает ферзя', () => {
  for (const level of ['normal', 'hard']) {
    for (const f of HANG) {
      const s = C.fromFen(f), r = think({ kind: 'classic', state: s, level, budgetMs: 300, seed: 2 })
      assert.ok(lossAfter(s, r.uci) > -300, `${level} ${f} ${r.uci}`)
    }
  }
})

const randomClassic = n => {
  const out = []
  while (out.length < n) {
    let s = C.initialState()
    const len = 4 + rnd(70)
    for (let i = 0; i < len; i++) {
      const L = C.legalMoves(s)
      if (!L.length) break
      s = C.applyMove(s, L[rnd(L.length)])
    }
    if (C.legalMoves(s).length) out.push(s)
  }
  return out
}
test('200 случайных позиций классики: каждый ход допустим', () => {
  for (const [i, s] of randomClassic(200).entries()) {
    const r = think({ kind: 'classic', state: s, level: ['easy', 'normal', 'hard'][i % 3], budgetMs: 8, seed: i })
    assert.ok(r?.uci && C.findMove(s, r.uci), C.toFen(s))
  }
})

// Случайный игрок в режиме с умениями: обычные ходы и иногда случайное умение.
function randomAct(S) {
  const c = P.toAct(S)
  if (S.fork) return S.fork.reply ? { c: rnd(2) } : { r: S.fork.replies[rnd(S.fork.replies.length)] }
  const withB = act => (S.side ? { ...act, b: P.legal(S.side.pos, S.side.pos.turn)[rnd(P.legal(S.side.pos, S.side.pos.turn).length)].str } : act)
  const gift = P.giftOptions(S)
  if (gift.length && rnd(2)) {
    // Перенос с доски B: фигуры, затем обычный ход из позиции после переноса.
    const q = P.giftPos(S, [gift[0].id]), L = q && P.legal(q, c)
    if (L?.length) return { t: [gift[0].id], m: L[rnd(L.length)].str }
  }
  if (rnd(10) < 4) {
    const i = rnd(3)
    if (P.status(S, c)[i]?.ready) {
      const k = []
      for (let step = 0; step < 16; step++) {
        const node = P.next(S, i, k)
        if (!node) break
        if (node.done || (node.end && rnd(2))) return withB({ p: i, k })
        const opts = node.sq ?? node.mv?.map(m => m.str) ?? node.opt?.map(o => o.v) ?? []
        if (!opts.length) break
        k.push(opts[rnd(opts.length)])
      }
    }
  }
  const L = P.legal(S.pos, c)
  return L.length ? withB({ m: L[rnd(L.length)].str }) : null
}
const randomPower = n => {
  const out = []
  while (out.length < n) {
    let S = P.newGame({ sets: { w: SET_KEYS[rnd(SET_KEYS.length)], b: SET_KEYS[rnd(SET_KEYS.length)] }, unlock: rnd(3) > 0 })
    const len = 2 + rnd(50)
    for (let i = 0; i < len && !S.result; i++) {
      const act = randomAct(S), done = act && P.apply(S, act)
      if (!done?.S) break
      S = done.S
    }
    if (!S.result) out.push(S)
  }
  return out
}
test('200 случайных позиций с умениями: каждое действие допустимо, бот не подглядывает', () => {
  const used = {}
  for (const [i, S] of randomPower(200).entries()) {
    const color = P.toAct(S), r = think({ kind: 'power', state: S, color, level: ['easy', 'normal', 'hard'][i % 3], budgetMs: 25, seed: i })
    assert.ok(r?.act, JSON.stringify(S.sets))
    const out = P.apply(S, r.act)
    assert.ok(out?.S, `недопустимо: ${JSON.stringify(r.act)} ${S.sets.w}/${S.sets.b}`)
    if (r.power) used[r.power] = (used[r.power] ?? 0) + 1
  }
  assert.ok(Object.keys(used).length > 3, JSON.stringify(used))
})

// Каждый из наборов: случайная партия с unlock, после восьмого хода бот за владельца набора несколько раз выбирает действие.
test('все наборы: бот выбирает допустимое действие и укладывается во время', () => {
  const used = {}
  for (const [n, set] of SET_KEYS.entries()) {
    const color = n % 2 ? 'b' : 'w', foeSet = SET_KEYS[(n * 7 + 3) % SET_KEYS.length]
    let S = P.newGame({ sets: color === 'w' ? { w: set, b: foeSet } : { w: foeSet, b: set }, unlock: true })
    let turns = 0
    for (let ply = 0; ply < 60 && turns < 4; ply++) {
      // Партия кончилась раньше времени: начинаем новую, пока бот не походит хотя бы раз.
      if (S.result) { if (turns) break; S = P.newGame({ sets: S.sets, unlock: true }) }
      const c = P.toAct(S)
      let act
      if (c === color && S.led.played[c] >= 8) {
        const t = Date.now(), r = think({ kind: 'power', state: S, color, level: ['normal', 'hard', 'easy'][turns % 3], budgetMs: 60, seed: n * 10 + turns })
        assert.ok(Date.now() - t < 2000, `${set}: ${Date.now() - t} мс`)
        assert.ok(r?.act, `${set}: нет действия`)
        act = r.act
        if (r.power) used[r.power] = (used[r.power] ?? 0) + 1
        turns++
        const out = P.apply(S, act)
        assert.ok(out?.S, `${set}: недопустимо ${JSON.stringify(act)}`)
        S = out.need ? P.apply(S, { ...act, x: 0 }).S : out.S
        continue
      }
      act = randomAct(S)
      const out = act && P.apply(S, act)
      S = out?.S ?? P.newGame({ sets: S.sets, unlock: true })
    }
    assert.ok(turns > 0, `${set}: бот ни разу не ходил`)
  }
  assert.ok(Object.keys(used).length > 5, JSON.stringify(used))
})

test('маска: набор соперника, пока не раскрыт, и его мины скрыты', () => {
  let S = P.newGame({ sets: { w: 'charge', b: 'gates' }, unlock: true })
  assert.equal(maskFor(S, 'b').sets.w, null)
  assert.equal(maskFor(S, 'b').sets.b, 'gates')
  S = P.apply(S, { p: 0, k: [C.parseSq('e2'), 'd2d4'] }).S
  assert.equal(maskFor(S, 'b').pos.fx.find(f => f.kind === 'mine').pid, null)
  assert.equal(maskFor(S, 'w').pos.fx.find(f => f.kind === 'mine').pid, S.pos.at[C.parseSq('e2')])
})

test('мина соперника: ферзём пешку под возможной миной не берёт', () => {
  // У белых одна пешка, и на ней мина (бот её не видит). Взятие ферзём с шахом соблазнительно, но ферзь взорвался бы.
  let S = P.newGame({ sets: { w: 'charge', b: 'pause' }, unlock: true, fen: '4k3/8/2q5/8/4P3/8/8/4K2R w - - 0 1' })
  S = P.apply(S, { p: 0, k: [C.parseSq('e4'), 'h1h2'] }).S
  for (const level of ['normal', 'hard']) {
    const r = think({ kind: 'power', state: S, color: 'b', level, budgetMs: 200, seed: 3 })
    assert.notEqual(r.act.m, 'c6e4', level)
  }
})

test('мина соперника может стоять на любой фигуре: ферзь не идёт брать коня под возможной миной', () => {
  // Мина на коне d4, у белых две фигуры: взять коня ферзём (обычным ходом или после подготовки) — в среднем потерять ферзя.
  let S = P.newGame({ sets: { w: 'charge', b: 'pause' }, unlock: true, fen: '3q3k/8/8/8/3N4/8/7K/R7 w - - 0 1' })
  S = P.apply(S, { p: 0, k: [C.parseSq('d4'), 'a1a2'] }).S
  const queen = S.pos.at[C.parseSq('d8')]
  for (const level of ['normal', 'hard']) {
    const r = think({ kind: 'power', state: S, color: 'b', level, budgetMs: 200, seed: 3 })
    const out = P.apply(S, r.act)
    assert.ok(out?.S, level)
    assert.equal(out.S.pos.pc[queen].fate, null, `${level}: ${JSON.stringify(r.act)}`)
  }
})

const middle = 'r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 8'
test('бюджет времени соблюдается (±20%)', async () => {
  for (const engine of ['auto', 'own']) {
    for (const level of ['normal', 'hard']) {
      const bot = createBot({ level, engine }), t = Date.now()
      const r = await bot.think({ kind: 'classic', state: C.fromFen(middle), budgetMs: 600 })
      const ms = Date.now() - t
      bot.close()
      assert.ok(r?.uci, engine)
      assert.ok(ms >= 480 && ms <= 720, `${engine} ${level}: ${ms} мс`)
    }
  }
  const S = P.newGame({ sets: { w: 'gates', b: 'gravity' }, unlock: true, fen: middle })
  for (const engine of ['auto', 'own']) {
    const bot = createBot({ level: 'hard', engine }), t = Date.now()
    const r = await bot.think({ kind: 'power', state: S, color: 'w', budgetMs: 800 })
    const ms = Date.now() - t
    bot.close()
    assert.ok(P.apply(S, r.act)?.S)
    assert.ok(ms >= 640 && ms <= 960, `наборы ${engine}: ${ms} мс`)
  }
})

test('stop() прерывает расчёт и даёт допустимый ход', async () => {
  for (const [kind, engine] of [['classic', 'auto'], ['classic', 'own'], ['power', 'own'], ['power', 'auto']]) {
    const bot = createBot({ level: 'hard', engine }), state = kind === 'classic' ? C.fromFen(middle) : P.newGame({ sets: { w: 'pause', b: 'shift' }, unlock: true, fen: middle })
    const t = Date.now(), p = bot.think({ kind, state, color: 'w', budgetMs: 8000 })
    setTimeout(() => bot.stop(), 300)
    const r = await p, ms = Date.now() - t
    bot.close()
    assert.ok(ms < 2500, `${kind} ${engine}: ${ms} мс`)
    if (kind === 'classic') assert.ok(C.findMove(state, r.uci))
    else assert.ok(P.apply(state, r.act)?.S)
  }
})

test('Stockfish: маты и партия через match', async () => {
  const bot = createBot({ level: 'hard' })
  for (const f of MATE1) {
    const s = C.fromFen(f), r = await bot.think({ kind: 'classic', state: s, budgetMs: 500 })
    assert.ok(mated(after(s, r.uci)), f)
  }
  for (const f of MATE2) {
    const s = C.fromFen(f), r = await bot.think({ kind: 'classic', state: s, budgetMs: 1500 })
    assert.ok(mateIn2By(s, r.uci), `${f} ${r.uci}`)
  }
  // Ход из настоящей партии (позиции передаются как ходы от начала).
  const m = createMatch(null)
  for (const u of ['e2e4', 'e7e5', 'g1f3']) play(m, u, 0)
  const r = await bot.think({ kind: 'classic', match: m, budgetMs: 100 })
  assert.ok(C.findMove(current(m), r.uci))
  for (const [i, s] of randomClassic(40).entries()) {
    const x = await bot.think({ kind: 'classic', state: s, budgetMs: 15 + (i % 3) })
    assert.ok(C.findMove(s, x.uci), C.toFen(s))
  }
  bot.close()
})

// ---------- матчи (долго): BOT_MATCHES=1 ----------
const matches = process.env.BOT_MATCHES ? test : test.skip
const material = s => s.board.reduce((n, p) => n + (p ? { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }[p.toLowerCase()] * (p < 'a' ? 1 : -1) : 0), 0)

async function classicGame(white, black, budget) {
  const m = createMatch(null)
  for (let ply = 0; ply < 300 && !m.result; ply++) {
    const s = current(m), who = s.turn === 'w' ? white : black
    const r = await who.bot.think({ kind: 'classic', match: m, budgetMs: who.budget ?? budget })
    assert.ok(play(m, r.uci, 0), r.uci)
  }
  if (m.result) return m.result.winner
  const d = material(current(m))
  return d > 4 ? 'w' : d < -4 ? 'b' : null
}
matches('матч: hard против easy в классике (10 партий)', { timeout: 3600_000 }, async () => {
  for (const engine of ['auto', 'own']) {
    const hard = { bot: createBot({ level: 'hard', engine }), budget: 250 }, easy = { bot: createBot({ level: 'easy', engine }), budget: 100 }
    let score = 0
    const log = []
    for (let g = 0; g < 10; g++) {
      const hw = g % 2 === 0, w = await classicGame(hw ? hard : easy, hw ? easy : hard, 200)
      const res = w === null ? 0.5 : (w === 'w') === hw ? 1 : 0
      score += res
      log.push(res)
    }
    hard.bot.close(); easy.bot.close()
    console.log(`классика ${engine}: hard ${score}/10`, log.join(' '))
    assert.ok(score >= 8, `${engine}: ${score}`)
  }
})

matches('матч: normal против случайных ходов в режиме с умениями (10 партий), умения применяются', { timeout: 3600_000 }, async () => {
  const used = {}
  let wins = 0
  const log = []
  for (let g = 0; g < 10; g++) {
    const sets = { w: SET_KEYS[g % 8], b: SET_KEYS[(g * 3 + 1) % 8] }, botColor = g % 2 ? 'b' : 'w'
    const bot = createBot({ level: 'normal' })
    let S = P.newGame({ sets })
    for (let i = 0; i < 300 && !S.result; i++) {
      const c = P.toAct(S)
      let act
      if (c === botColor) {
        const r = await bot.think({ kind: 'power', state: S, color: c, budgetMs: 300 })
        act = r.act
        if (r.power) used[r.power] = (used[r.power] ?? 0) + 1
      } else act = randomAct(S)
      const out = P.apply(S, act)
      assert.ok(out?.S, JSON.stringify(act))
      S = out.S
    }
    bot.close()
    const win = S.result?.winner === botColor
    wins += win
    log.push(`${sets.w}/${sets.b} бот=${botColor}: ${S.result ? S.result.kind + ' ' + S.result.winner : 'не закончена'}`)
  }
  console.log(log.join('\n'))
  console.log('умения бота:', Object.entries(used).map(([k, n]) => `${SETS[k.split(':')[0]]?.powers[+k.split(':')[1]]?.name ?? k} ${n}`).join(', '))
  assert.ok(wins >= 9, `побед ${wins}`)
  assert.ok(Object.values(used).reduce((a, b) => a + b, 0) > 0)
})

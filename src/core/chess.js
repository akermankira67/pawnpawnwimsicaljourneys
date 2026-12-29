// Правила шахмат. Чистые функции: состояние не меняется, ход возвращает новое.
// Клетки 0..63, a1 = 0, h1 = 7, a8 = 56. Фигуры: 'P' белые, 'p' чёрные.

const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]]
const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]]
const KNIGHT = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]

// Новую фигуру достаточно описать здесь: leaps — прыжки, slides — направления скольжения.
export const PIECES = {
  n: { leaps: KNIGHT },
  b: { slides: DIAG },
  r: { slides: ORTHO },
  q: { slides: [...DIAG, ...ORTHO] },
  k: { leaps: [...DIAG, ...ORTHO] },
  p: { pawn: true }
}
export const PROMOTIONS = ['q', 'r', 'b', 'n']
export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

export const fileOf = s => s & 7
export const rankOf = s => s >> 3
export const sq = (f, r) => r * 8 + f
export const name = s => 'abcdefgh'[fileOf(s)] + (rankOf(s) + 1)
export const parseSq = n => sq(n.charCodeAt(0) - 97, +n[1] - 1)
export const other = c => (c === 'w' ? 'b' : 'w')
export const colorOf = p => (p ? (p < 'a' ? 'w' : 'b') : null)
export const typeOf = p => p.toLowerCase()
const make = (c, t) => (c === 'w' ? t.toUpperCase() : t)
const inside = (f, r) => f >= 0 && f < 8 && r >= 0 && r < 8

export function fromFen(fen) {
  const [rows, turn, castling, ep, half, full] = fen.trim().split(/\s+/)
  const board = Array(64).fill(null)
  rows.split('/').forEach((row, i) => {
    let f = 0
    for (const ch of row) {
      if (/\d/.test(ch)) f += +ch
      else board[sq(f++, 7 - i)] = ch
    }
  })
  return {
    board, turn, castling: castling === '-' ? '' : castling,
    ep: !ep || ep === '-' ? null : parseSq(ep), half: +(half ?? 0), full: +(full ?? 1)
  }
}

const placement = board => {
  const rows = []
  for (let r = 7; r >= 0; r--) {
    let row = '', gap = 0
    for (let f = 0; f < 8; f++) {
      const p = board[sq(f, r)]
      if (!p) { gap++; continue }
      row += (gap || '') + p
      gap = 0
    }
    rows.push(row + (gap || ''))
  }
  return rows.join('/')
}

export const toFen = s =>
  [placement(s.board), s.turn, s.castling || '-', s.ep === null ? '-' : name(s.ep), s.half, s.full].join(' ')

export const initialState = () => fromFen(START_FEN)

export function isAttacked(board, target, by) {
  const tf = fileOf(target), tr = rankOf(target)
  const at = (f, r) => (inside(f, r) ? board[sq(f, r)] : null)
  const back = by === 'w' ? -1 : 1
  for (const df of [-1, 1]) if (at(tf + df, tr + back) === make(by, 'p')) return true
  for (const [t, def] of Object.entries(PIECES)) {
    const piece = make(by, t)
    for (const [df, dr] of def.leaps ?? []) if (at(tf - df, tr - dr) === piece) return true
    for (const [df, dr] of def.slides ?? []) {
      let f = tf - df, r = tr - dr
      while (inside(f, r)) {
        const p = board[sq(f, r)]
        if (p) { if (p === piece) return true; break }
        f -= df; r -= dr
      }
    }
  }
  return false
}

export const kingSquare = (s, c = s.turn) => s.board.indexOf(make(c, 'k'))
export const inCheck = (s, c = s.turn) => {
  const k = kingSquare(s, c)
  return k >= 0 && isAttacked(s.board, k, other(c))
}

// Ходы без проверки, остаётся ли король под шахом.
function pseudoMoves(s, from) {
  const { board, turn } = s
  const p = board[from]
  if (colorOf(p) !== turn) return []
  const f0 = fileOf(from), r0 = rankOf(from), t = typeOf(p), def = PIECES[t], out = []
  const add = (to, extra) => out.push({ from, to, piece: p, captured: board[to], ...extra })

  if (def.pawn) {
    const dir = turn === 'w' ? 1 : -1, start = turn === 'w' ? 1 : 6, last = turn === 'w' ? 7 : 0
    const push = (to, extra) => {
      if (rankOf(to) === last) for (const promotion of PROMOTIONS) add(to, { ...extra, promotion })
      else add(to, extra)
    }
    const one = sq(f0, r0 + dir)
    if (!board[one]) {
      push(one)
      const two = sq(f0, r0 + 2 * dir)
      if (r0 === start && !board[two]) add(two, { double: true })
    }
    for (const df of [-1, 1]) {
      if (!inside(f0 + df, r0 + dir)) continue
      const to = sq(f0 + df, r0 + dir)
      if (colorOf(board[to]) === other(turn)) push(to)
      else if (to === s.ep) add(to, { enPassant: true, captured: make(other(turn), 'p') })
    }
    return out
  }
  for (const [df, dr] of def.leaps ?? []) {
    if (!inside(f0 + df, r0 + dr)) continue
    const to = sq(f0 + df, r0 + dr)
    if (colorOf(board[to]) !== turn) add(to)
  }
  for (const [df, dr] of def.slides ?? []) {
    let f = f0 + df, r = r0 + dr
    while (inside(f, r)) {
      const to = sq(f, r)
      if (colorOf(board[to]) !== turn) add(to)
      if (board[to]) break
      f += df; r += dr
    }
  }
  if (t === 'k') {
    const r = turn === 'w' ? 0 : 7, foe = other(turn)
    const safe = files => files.every(f => !isAttacked(board, sq(f, r), foe))
    const empty = files => files.every(f => !board[sq(f, r)])
    if (from === sq(4, r)) {
      if (s.castling.includes(make(turn, 'k')) && empty([5, 6]) && safe([4, 5, 6])) add(sq(6, r), { castle: 'k' })
      if (s.castling.includes(make(turn, 'q')) && empty([1, 2, 3]) && safe([4, 3, 2])) add(sq(2, r), { castle: 'q' })
    }
  }
  return out
}

const CASTLE_LOSS = { 0: 'Q', 7: 'K', 4: 'KQ', 56: 'q', 63: 'k', 60: 'kq' }

// Применяет ход, полученный из legalMoves.
export function applyMove(s, m) {
  const board = s.board.slice()
  board[m.from] = null
  board[m.to] = m.promotion ? make(s.turn, m.promotion) : m.piece
  if (m.enPassant) board[sq(fileOf(m.to), rankOf(m.from))] = null
  if (m.castle) {
    const r = rankOf(m.from), [a, b] = m.castle === 'k' ? [7, 5] : [0, 3]
    board[sq(b, r)] = board[sq(a, r)]
    board[sq(a, r)] = null
  }
  const lost = (CASTLE_LOSS[m.from] ?? '') + (CASTLE_LOSS[m.to] ?? '')
  return {
    board, turn: other(s.turn),
    castling: [...s.castling].filter(c => !lost.includes(c)).join(''),
    ep: m.double ? (m.from + m.to) / 2 : null,
    half: m.captured || typeOf(m.piece) === 'p' ? 0 : s.half + 1,
    full: s.full + (s.turn === 'b' ? 1 : 0)
  }
}

export function legalMoves(s, from = null) {
  const out = []
  for (let i = from ?? 0; i <= (from ?? 63); i++) {
    if (!s.board[i]) continue
    for (const m of pseudoMoves(s, i)) if (!inCheck(applyMove(s, m), s.turn)) out.push(m)
  }
  return out
}

// Куда фигура могла бы пойти на пустеющей доске: нужно для предходов.
export function premoveTargets(s, from) {
  const p = s.board[from], c = colorOf(p)
  if (!c) return []
  const f0 = fileOf(from), r0 = rankOf(from), def = PIECES[typeOf(p)], out = new Set()
  const add = (f, r) => inside(f, r) && out.add(sq(f, r))
  if (def.pawn) {
    const dir = c === 'w' ? 1 : -1
    for (const df of [-1, 0, 1]) add(f0 + df, r0 + dir)
    if (r0 === (c === 'w' ? 1 : 6)) add(f0, r0 + 2 * dir)
  }
  for (const [df, dr] of def.leaps ?? []) add(f0 + df, r0 + dr)
  for (const [df, dr] of def.slides ?? []) for (let i = 1; i < 8; i++) add(f0 + df * i, r0 + dr * i)
  if (typeOf(p) === 'k' && from === (c === 'w' ? 4 : 60)) {
    if (s.castling.includes(make(c, 'k'))) out.add(from + 2)
    if (s.castling.includes(make(c, 'q'))) out.add(from - 2)
  }
  return [...out]
}

export const toUci = m => name(m.from) + name(m.to) + (m.promotion ?? '')
export function findMove(s, uci) {
  if (typeof uci !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return null
  return legalMoves(s, parseSq(uci)).find(m => toUci(m) === uci) ?? null
}

export function toSan(s, m) {
  const next = applyMove(s, m), t = typeOf(m.piece)
  let san
  if (m.castle) san = m.castle === 'k' ? 'O-O' : 'O-O-O'
  else if (t === 'p') san = (m.captured ? name(m.from)[0] + 'x' : '') + name(m.to) + (m.promotion ? '=' + m.promotion.toUpperCase() : '')
  else {
    const rivals = legalMoves(s).filter(o => o.to === m.to && o.piece === m.piece && o.from !== m.from)
    let hint = ''
    if (rivals.length) {
      const n = name(m.from)
      if (rivals.every(o => fileOf(o.from) !== fileOf(m.from))) hint = n[0]
      else if (rivals.every(o => rankOf(o.from) !== rankOf(m.from))) hint = n[1]
      else hint = n
    }
    san = t.toUpperCase() + hint + (m.captured ? 'x' : '') + name(m.to)
  }
  if (inCheck(next)) san += legalMoves(next).length ? '+' : '#'
  return san
}

// Позиции равны, если равны расстановка, очередь хода, рокировки и реально возможное взятие на проходе.
export function positionKey(s) {
  const ep = s.ep !== null && legalMoves(s).some(m => m.enPassant) ? name(s.ep) : '-'
  return [placement(s.board), s.turn, s.castling || '-', ep].join(' ')
}

const pieceList = s => s.board.flatMap((p, i) => (p && typeOf(p) !== 'k' ? [{ c: colorOf(p), t: typeOf(p), shade: (fileOf(i) + rankOf(i)) & 1 }] : []))

export function insufficientMaterial(s) {
  const rest = pieceList(s)
  if (rest.length === 0) return true
  if (rest.length === 1) return 'bn'.includes(rest[0].t)
  return rest.every(p => p.t === 'b' && p.shade === rest[0].shade)
}
export const onlyKing = (s, c) => pieceList(s).every(p => p.c !== c)

export function perft(s, depth) {
  if (depth === 0) return 1
  const moves = legalMoves(s)
  return depth === 1 ? moves.length : moves.reduce((n, m) => n + perft(applyMove(s, m), depth - 1), 0)
}

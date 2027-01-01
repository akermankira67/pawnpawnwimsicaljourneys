// Компьютерный соперник. Быстрая доска с ходом и отменой, альфа-бета с итеративным углублением,
// таблица перестановок, тихий поиск взятий. В режиме с умениями верхние полуходы считает движок умений,
// а дальше оценивает быстрая доска. Бот знает только свой набор: набор и мины соперника он не видит.
import * as C from './chess.js'
import * as P from './powers.js'
import { SETS } from './sets.js'

// Stockfish (classic): уровень мастерства 0..20 и доля времени.
const SKILL = { easy: 1, normal: 10, hard: 20 }
export const LEVELS = {
  easy: { budget: 400, depth: 2, noise: 110, wild: 0.12, leaves: 10, width: 4 },
  normal: { budget: 1000, depth: 64, noise: 0, wild: 0, leaves: 36, width: 5 },
  hard: { budget: 2000, depth: 64, noise: 0, wild: 0, leaves: 54, width: 6 }
}
const levelOf = name => LEVELS[name] ?? LEVELS.normal

// ---------- геометрия ----------
const P_ = 1, N_ = 2, B_ = 3, R_ = 4, Q_ = 5, K_ = 6
const VAL = [0, 100, 320, 330, 500, 900, 0]
const LETTERS = ' pnbrqk'
const DIRS = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]]
const inside = (f, r) => f >= 0 && f < 8 && r >= 0 && r < 8
const RAYS = DIRS.map(([df, dr]) => Array.from({ length: 64 }, (_, s) => {
  const out = []
  for (let f = (s & 7) + df, r = (s >> 3) + dr; inside(f, r); f += df, r += dr) out.push(r * 8 + f)
  return out
}))
const jumpsOf = list => Array.from({ length: 64 }, (_, s) => list.flatMap(([df, dr]) => (inside((s & 7) + df, (s >> 3) + dr) ? [s + dr * 8 + df] : [])))
const KN = jumpsOf([[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]])
const KG = jumpsOf(DIRS)
// Права рокировки: K=1, Q=2, k=4, q=8. Ход с клетки или на клетку снимает права.
const CR = new Uint8Array(64).fill(15)
CR[4] = 15 & ~3; CR[7] = 15 & ~1; CR[0] = 15 & ~2; CR[60] = 15 & ~12; CR[63] = 15 & ~4; CR[56] = 15 & ~8

// ---------- ключи позиций ----------
let seedZ = 0x9e3779b9
const rand32 = () => { seedZ ^= seedZ << 13; seedZ ^= seedZ >>> 17; seedZ ^= seedZ << 5; return seedZ | 0 }
const ZH = new Int32Array(13 * 64).map(rand32), ZL = new Int32Array(13 * 64).map(rand32)
const TH = new Int32Array(64 * 4).map(rand32), TL = new Int32Array(64 * 4).map(rand32)
const CH = new Int32Array(16).map(rand32), CL = new Int32Array(16).map(rand32)
const EH = new Int32Array(8).map(rand32), EL = new Int32Array(8).map(rand32)
const SH = rand32(), SL = rand32()

// ---------- оценочные таблицы (взгляд белых, первая строка — восьмая горизонталь) ----------
const T = {
  p: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  n: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  b: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  r: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  q: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  k: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
  e: [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50]
}
// PST[код+6][клетка] для середины и эндшпиля, уже с учётом цены фигуры.
const MG = Array.from({ length: 13 }, () => new Int16Array(64)), EG = Array.from({ length: 13 }, () => new Int16Array(64))
for (let t = 1; t <= 6; t++) {
  for (let s = 0; s < 64; s++) {
    const w = (7 - (s >> 3)) * 8 + (s & 7), b = (s >> 3) * 8 + (s & 7), key = LETTERS[t]
    const mg = x => VAL[t] + T[key][x], eg = x => VAL[t] + (t === K_ ? T.e[x] : t === P_ ? T.p[x] / 2 + ((7 - (x >> 3)) * 4) : T[key][x])
    MG[t + 6][s] = mg(w); EG[t + 6][s] = eg(w)
    MG[6 - t][s] = -mg(b); EG[6 - t][s] = -eg(b)
  }
}
const PASSED = [0, 5, 10, 20, 35, 60, 100, 0], PASSED_EG = [0, 10, 20, 35, 60, 100, 150, 0]
const PHASE = [0, 0, 1, 1, 2, 4, 0]
const KING_DANGER = [0, 0, 8, 20, 36, 56, 80, 110, 140, 170, 200, 230, 260, 290, 320, 350]

const MATE = 30000, WIN = MATE - 512, INF = 32000
const FL_EP = 1, FL_CASTLE = 2, FL_DOUBLE = 3
const mv = (from, to, promo = 0, flag = 0) => from | (to << 6) | (promo << 12) | (flag << 15)
const mFrom = m => m & 63, mTo = m => (m >> 6) & 63, mPromo = m => (m >> 12) & 7, mFlag = m => (m >> 15) & 3
const sqName = s => 'abcdefgh'[s & 7] + ((s >> 3) + 1)
export const moveUci = m => sqName(mFrom(m)) + sqName(mTo(m)) + (mPromo(m) ? LETTERS[mPromo(m)] : '')

const MAXPLY = 96, MAXMOVES = 256

// ---------- быстрая доска ----------
// Клетки 0..63 (a1 = 0). Фигуры: +1..+6 белые, -1..-6 чёрные. tag: 1 — своя мина бота, 2 — фигура, которую стоит спасти (вторая доска).
export class Board {
  constructor() {
    this.b = new Int8Array(64); this.tag = new Uint8Array(64)
    this.side = 1; this.castle = 0; this.ep = -1; this.half = 0; this.hh = 0; this.hl = 0
    this.kings = new Int8Array(2)
    this.ply = 0
    const n = MAXPLY + 8
    this.uCap = new Int8Array(n); this.uCapSq = new Int8Array(n); this.uCastle = new Uint8Array(n); this.uEp = new Int8Array(n)
    this.uHalf = new Int16Array(n); this.uHH = new Int32Array(n); this.uHL = new Int32Array(n); this.uTagF = new Uint8Array(n); this.uTagC = new Uint8Array(n); this.uBoom = new Int8Array(n); this.uPiece = new Int8Array(n)
    // Повторения: ключи партии и текущего пути.
    this.repH = new Int32Array(1024); this.repL = new Int32Array(1024); this.repN = 0; this.repBase = 0
    // Риск чужой скрытой мины: штраф стороне riskSide за взятие любой фигуры соперника.
    this.risk = 0; this.riskSide = 0; this.uRisk = new Int32Array(n); this.bias = 0
  }
  static from(chars, turn, castling, ep, half) {
    const x = new Board()
    for (let s = 0; s < 64; s++) {
      const ch = chars[s]
      if (!ch) continue
      const t = LETTERS.indexOf(ch.toLowerCase()), v = ch < 'a' ? t : -t
      x.b[s] = v
      if (t === K_) x.kings[v > 0 ? 0 : 1] = s
    }
    x.side = turn === 'w' ? 1 : -1
    x.castle = (castling.includes('K') ? 1 : 0) | (castling.includes('Q') ? 2 : 0) | (castling.includes('k') ? 4 : 0) | (castling.includes('q') ? 8 : 0)
    // Права только при фигурах на месте: так ход не выйдет за правила.
    if (x.b[4] !== K_) x.castle &= ~3
    if (x.b[7] !== R_) x.castle &= ~1
    if (x.b[0] !== R_) x.castle &= ~2
    if (x.b[60] !== -K_) x.castle &= ~12
    if (x.b[63] !== -R_) x.castle &= ~4
    if (x.b[56] !== -R_) x.castle &= ~8
    x.ep = ep ?? -1
    x.half = half || 0
    x.rehash()
    return x
  }
  rehash() {
    let h = 0, l = 0
    for (let s = 0; s < 64; s++) {
      if (this.b[s]) { h ^= ZH[(this.b[s] + 6) * 64 + s]; l ^= ZL[(this.b[s] + 6) * 64 + s] }
      if (this.tag[s]) { h ^= TH[this.tag[s] * 64 + s]; l ^= TL[this.tag[s] * 64 + s] }
    }
    if (this.side < 0) { h ^= SH; l ^= SL }
    h ^= CH[this.castle]; l ^= CL[this.castle]
    if (this.ep >= 0) { h ^= EH[this.ep & 7]; l ^= EL[this.ep & 7] }
    this.hh = h; this.hl = l
  }
  setTag(s, v) {
    if (this.tag[s]) { this.hh ^= TH[this.tag[s] * 64 + s]; this.hl ^= TL[this.tag[s] * 64 + s] }
    this.tag[s] = v
    if (v) { this.hh ^= TH[v * 64 + s]; this.hl ^= TL[v * 64 + s] }
  }
  pushRep() { this.repH[this.repN] = this.hh; this.repL[this.repN] = this.hl; this.repN++ }
  // Позиция уже была на пути или в партии с последнего необратимого хода.
  repeated() {
    const stop = Math.max(0, this.repN - this.half - 1)
    for (let i = this.repN - 3; i >= stop; i -= 2) if (this.repH[i] === this.hh && this.repL[i] === this.hl) return true
    return false
  }

  attacked(t, by) {
    const b = this.b, f = t & 7
    if (by > 0) {
      if (f > 0 && t >= 9 && b[t - 9] === P_) return true
      if (f < 7 && t >= 7 && b[t - 7] === P_) return true
    } else {
      if (f > 0 && t + 7 < 64 && b[t + 7] === -P_) return true
      if (f < 7 && t + 9 < 64 && b[t + 9] === -P_) return true
    }
    const n = N_ * by, k = K_ * by, r = R_ * by, q = Q_ * by, bi = B_ * by
    for (const s of KN[t]) if (b[s] === n) return true
    for (const s of KG[t]) if (b[s] === k) return true
    for (let d = 0; d < 8; d++) {
      const ray = RAYS[d][t], a = d < 4 ? r : bi
      for (let i = 0; i < ray.length; i++) {
        const p = b[ray[i]]
        if (!p) continue
        if (p === a || p === q) return true
        break
      }
    }
    return false
  }
  inCheck(side = this.side) { return this.attacked(this.kings[side > 0 ? 0 : 1], -side) }

  // Псевдоходы в буфер с позиции off; возвращает новую длину.
  gen(out, off, quiet) {
    const b = this.b, side = this.side
    let n = off
    for (let s = 0; s < 64; s++) {
      const p = b[s] * side
      if (p <= 0) continue
      if (p === P_) {
        const dir = side * 8, to = s + dir, r = s >> 3, last = side > 0 ? 6 : 1, start = side > 0 ? 1 : 6, f = s & 7
        if (!b[to]) {
          if (r === last) { out[n++] = mv(s, to, Q_); if (quiet) { out[n++] = mv(s, to, N_); out[n++] = mv(s, to, R_); out[n++] = mv(s, to, B_) } }
          else if (quiet) {
            out[n++] = mv(s, to)
            if (r === start && !b[to + dir]) out[n++] = mv(s, to + dir, 0, FL_DOUBLE)
          }
        }
        for (const df of [-1, 1]) {
          if ((df < 0 && f === 0) || (df > 0 && f === 7)) continue
          const c = to + df
          if (b[c] * side < 0) {
            if (r === last) { out[n++] = mv(s, c, Q_); if (quiet) { out[n++] = mv(s, c, N_); out[n++] = mv(s, c, R_); out[n++] = mv(s, c, B_) } }
            else out[n++] = mv(s, c)
          } else if (c === this.ep && !b[c]) out[n++] = mv(s, c, 0, FL_EP)
        }
        continue
      }
      if (p === N_ || p === K_) {
        for (const to of (p === N_ ? KN : KG)[s]) {
          const q = b[to] * side
          if (q > 0) continue
          if (q < 0 || quiet) out[n++] = mv(s, to)
        }
        if (p === K_ && quiet) n = this.castles(out, n, s)
        continue
      }
      const d0 = p === R_ ? 0 : p === B_ ? 4 : 0, d1 = p === B_ || p === Q_ ? 8 : 4
      for (let d = d0; d < d1; d++) {
        const ray = RAYS[d][s]
        for (let i = 0; i < ray.length; i++) {
          const to = ray[i], q = b[to] * side
          if (q > 0) break
          if (q < 0) { out[n++] = mv(s, to); break }
          if (quiet) out[n++] = mv(s, to)
        }
      }
    }
    return n
  }
  castles(out, n, s) {
    const b = this.b, side = this.side
    if (side > 0 && s === 4) {
      if (this.castle & 1 && !b[5] && !b[6] && b[7] === R_ && !this.attacked(4, -1) && !this.attacked(5, -1) && !this.attacked(6, -1)) out[n++] = mv(4, 6, 0, FL_CASTLE)
      if (this.castle & 2 && !b[3] && !b[2] && !b[1] && b[0] === R_ && !this.attacked(4, -1) && !this.attacked(3, -1) && !this.attacked(2, -1)) out[n++] = mv(4, 2, 0, FL_CASTLE)
    } else if (side < 0 && s === 60) {
      if (this.castle & 4 && !b[61] && !b[62] && b[63] === -R_ && !this.attacked(60, 1) && !this.attacked(61, 1) && !this.attacked(62, 1)) out[n++] = mv(60, 62, 0, FL_CASTLE)
      if (this.castle & 8 && !b[59] && !b[58] && !b[57] && b[56] === -R_ && !this.attacked(60, 1) && !this.attacked(59, 1) && !this.attacked(58, 1)) out[n++] = mv(60, 58, 0, FL_CASTLE)
    }
    return n
  }

  xor(p, s) { const i = (p + 6) * 64 + s; this.hh ^= ZH[i]; this.hl ^= ZL[i] }
  make(m) {
    const b = this.b, u = this.ply++, from = mFrom(m), to = mTo(m), promo = mPromo(m), flag = mFlag(m), side = this.side, piece = b[from]
    this.uCastle[u] = this.castle; this.uEp[u] = this.ep; this.uHalf[u] = this.half; this.uHH[u] = this.hh; this.uHL[u] = this.hl
    this.uTagF[u] = this.tag[from]; this.uRisk[u] = this.bias; this.uBoom[u] = 0; this.uPiece[u] = piece
    let capSq = to
    if (flag === FL_EP) capSq = to - side * 8
    const cap = b[capSq]
    this.uCap[u] = cap; this.uCapSq[u] = capSq; this.uTagC[u] = this.tag[capSq]
    if (cap) {
      this.xor(cap, capSq); b[capSq] = 0
      if (this.tag[capSq]) this.setTag(capSq, 0)
      if (this.risk && side === this.riskSide && piece * side !== K_) this.bias -= (this.risk * VAL[piece * side]) >> 8
    }
    const tf = this.tag[from]
    if (tf) this.setTag(from, 0)
    this.xor(piece, from); b[from] = 0
    const np = promo ? promo * side : piece
    b[to] = np; this.xor(np, to)
    if (tf) this.setTag(to, tf)
    if (flag === FL_CASTLE) {
      const [rf, rt] = to === 6 ? [7, 5] : to === 2 ? [0, 3] : to === 62 ? [63, 61] : [56, 59], rook = b[rf]
      b[rf] = 0; this.xor(rook, rf); b[rt] = rook; this.xor(rook, rt)
    }
    if (piece * side === K_) this.kings[side > 0 ? 0 : 1] = to
    // Своя мина бота: взявшая фигура исчезает (кроме короля).
    if (cap && (this.uTagC[u] & 1) && piece * side !== K_) {
      this.xor(np, to); b[to] = 0
      if (this.tag[to]) this.setTag(to, 0)
      this.uBoom[u] = 1
    }
    this.hh ^= CH[this.castle]; this.hl ^= CL[this.castle]
    this.castle &= CR[from] & CR[to]
    this.hh ^= CH[this.castle]; this.hl ^= CL[this.castle]
    if (this.ep >= 0) { this.hh ^= EH[this.ep & 7]; this.hl ^= EL[this.ep & 7] }
    this.ep = flag === FL_DOUBLE ? (from + to) >> 1 : -1
    if (this.ep >= 0) { this.hh ^= EH[this.ep & 7]; this.hl ^= EL[this.ep & 7] }
    this.half = cap || piece * side === P_ ? 0 : this.half + 1
    this.side = -side; this.hh ^= SH; this.hl ^= SL
    this.pushRep()
  }
  unmake(m) {
    const b = this.b, u = --this.ply, from = mFrom(m), to = mTo(m), flag = mFlag(m)
    this.repN--
    const side = -this.side
    this.side = side
        const piece = this.uPiece[u]
    b[to] = 0
    b[from] = piece
    if (flag === FL_CASTLE) {
      const [rf, rt] = to === 6 ? [7, 5] : to === 2 ? [0, 3] : to === 62 ? [63, 61] : [56, 59]
      b[rf] = b[rt]; b[rt] = 0
    }
    b[this.uCapSq[u]] = this.uCap[u]
    this.tag[to] = 0
    this.tag[from] = this.uTagF[u]
    this.tag[this.uCapSq[u]] = this.uTagC[u]
    if (piece * side === K_) this.kings[side > 0 ? 0 : 1] = from
    this.castle = this.uCastle[u]; this.ep = this.uEp[u]; this.half = this.uHalf[u]; this.hh = this.uHH[u]; this.hl = this.uHL[u]; this.bias = this.uRisk[u]
  }
  makeNull() {
    const u = this.ply++
    this.uEp[u] = this.ep; this.uHH[u] = this.hh; this.uHL[u] = this.hl; this.uHalf[u] = this.half
    if (this.ep >= 0) { this.hh ^= EH[this.ep & 7]; this.hl ^= EL[this.ep & 7] }
    this.ep = -1; this.side = -this.side; this.hh ^= SH; this.hl ^= SL; this.half++
    this.pushRep()
  }
  unmakeNull() {
    const u = --this.ply
    this.repN--
    this.ep = this.uEp[u]; this.hh = this.uHH[u]; this.hl = this.uHL[u]; this.half = this.uHalf[u]; this.side = -this.side
  }
  // Законный ход из псевдохода: сделать и проверить своего короля.
  tryMake(m) {
    this.make(m)
    if (this.attacked(this.kings[this.side > 0 ? 1 : 0], this.side)) { this.unmake(m); return false }
    return true
  }
  legal() {
    const buf = new Int32Array(MAXMOVES), n = this.gen(buf, 0, true), out = []
    for (let i = 0; i < n; i++) if (this.tryMake(buf[i])) { this.unmake(buf[i]); out.push(buf[i]) }
    return out
  }
  findUci(uci) { return this.legal().find(m => moveUci(m) === uci) ?? 0 }
  nonPawn(side) {
    for (let s = 0; s < 64; s++) { const p = this.b[s] * side; if (p > P_ && p < K_) return true }
    return false
  }

  // Оценка с точки зрения стороны, которая ходит.
  evaluate() {
    const b = this.b, tag = this.tag
    let mg = 0, eg = 0, phase = 0
    const pawns = [new Int8Array(8), new Int8Array(8)], minors = [0, 0], bishops = [0, 0], heavy = [0, 0], mat = [0, 0]
    for (let s = 0; s < 64; s++) {
      const p = b[s]
      if (!p) continue
      mg += MG[p + 6][s]; eg += EG[p + 6][s]
      const t = p > 0 ? p : -p, c = p > 0 ? 0 : 1
      phase += PHASE[t]
      if (t === P_) pawns[c][s & 7]++
      else if (t !== K_) { mat[c] += VAL[t]; if (t === B_) bishops[c]++; if (t <= B_) minors[c]++; else heavy[c]++ }
      if (tag[s] & 2) { const v = (VAL[t] * 3) >> 2; mg += p > 0 ? v : -v; eg += p > 0 ? v : -v }
    }
    if (phase > 24) phase = 24
    const wk = this.kings[0], bk = this.kings[1]
    const zone = [KG[wk], KG[bk]]
    const att = [0, 0], cnt = [0, 0]
    for (let s = 0; s < 64; s++) {
      const p = b[s]
      if (!p) continue
      const t = p > 0 ? p : -p, c = p > 0 ? 0 : 1, sign = p > 0 ? 1 : -1, f = s & 7, r = s >> 3
      if (t === P_) {
        const mine = pawns[c], theirs = pawns[1 - c]
        if (mine[f] > 1) { mg -= 6 * sign; eg -= 12 * sign }
        if ((f === 0 || !mine[f - 1]) && (f === 7 || !mine[f + 1])) { mg -= 10 * sign; eg -= 10 * sign }
        // Проходная: впереди на своей и соседних вертикалях нет чужих пешек.
        let free = true
        const step = sign * 8, enemy = -P_ * sign
        for (let x = s + step; x >= 0 && x < 64 && free; x += step) {
          if (b[x] === enemy || (f > 0 && b[x - 1] === enemy) || (f < 7 && b[x + 1] === enemy)) free = false
        }
        if (free) {
          const rel = c === 0 ? r : 7 - r
          let bonus = PASSED_EG[rel]
          // Свободный путь и далёкий чужой король.
          const ek = c === 0 ? bk : wk, front = s + step
          if (front >= 0 && front < 64 && b[front]) bonus >>= 1
          bonus += Math.max(0, Math.abs((ek & 7) - f) + Math.abs((ek >> 3) - (c === 0 ? 7 : 0)) - (7 - rel)) * 4
          mg += PASSED[rel] * sign; eg += bonus * sign
        }
        continue
      }
      if (t === K_) continue
      // Подвижность и давление на короля.
      let mob = 0, hits = 0
      const ez = zone[1 - c]
      if (t === N_) {
        for (const to of KN[s]) { if (b[to] * sign <= 0) mob++; if (ez.includes(to)) hits++ }
        mg += (mob - 4) * 4 * sign; eg += (mob - 4) * 4 * sign
      } else {
        const d0 = t === R_ ? 0 : t === B_ ? 4 : 0, d1 = t === R_ ? 4 : 8
        for (let d = d0; d < d1; d++) {
          const ray = RAYS[d][s]
          for (let i = 0; i < ray.length; i++) {
            const to = ray[i]
            if (ez.includes(to)) hits++
            if (b[to]) { if (b[to] * sign < 0) mob++; break }
            mob++
          }
        }
        if (t === B_) { mg += (mob - 6) * 5 * sign; eg += (mob - 6) * 5 * sign }
        else if (t === R_) {
          mg += (mob - 7) * 2 * sign; eg += (mob - 7) * 4 * sign
          if (!pawns[c][f]) { const open = !pawns[1 - c][f]; mg += (open ? 20 : 10) * sign; eg += (open ? 10 : 5) * sign }
        } else { mg += (mob - 13) * sign; eg += (mob - 13) * 2 * sign }
      }
      if (hits) { att[c] += hits * (t === Q_ ? 4 : t === R_ ? 3 : 2); cnt[c]++ }
    }
    // Безопасность короля: щит пешек и нападение.
    for (let c = 0; c < 2; c++) {
      const k = c === 0 ? wk : bk, sign = c === 0 ? 1 : -1, f = k & 7, own = c === 0 ? P_ : -P_
      let shield = 0
      for (let df = -1; df <= 1; df++) {
        const x = f + df
        if (x < 0 || x > 7) continue
        const a = k + sign * 8 + df, a2 = a + sign * 8
        if (a >= 0 && a < 64 && b[a] === own) shield += 12
        else if (a2 >= 0 && a2 < 64 && b[a2] === own) shield += 6
        else if (!pawns[c][x]) shield -= 10
      }
      const danger = cnt[1 - c] >= 2 ? KING_DANGER[Math.min(15, att[1 - c])] : 0
      mg += (shield - danger) * sign
    }
    if (bishops[0] >= 2) { mg += 25; eg += 40 }
    if (bishops[1] >= 2) { mg -= 25; eg -= 40 }
    // Дожим в эндшпиле: чужого короля к краю, своего ближе.
    const pw = pawns[0].reduce((a, x) => a + x, 0), pb = pawns[1].reduce((a, x) => a + x, 0)
    const diff = mat[0] + pw * 100 - mat[1] - pb * 100
    if (Math.abs(diff) > 250 && phase < 14) {
      const strong = diff > 0 ? 1 : -1, lk = strong > 0 ? bk : wk, sk = strong > 0 ? wk : bk
      const center = Math.max(3 - (lk & 7), (lk & 7) - 4) + Math.max(3 - (lk >> 3), (lk >> 3) - 4)
      const close = Math.abs((lk & 7) - (sk & 7)) + Math.abs((lk >> 3) - (sk >> 3))
      eg += strong * (center * 12 + (14 - close) * 5)
    }
    let score = ((mg * phase + eg * (24 - phase)) / 24) | 0
    // Без пешек и с перевесом меньше ладьи выиграть трудно.
    if (score > 0 && !pw && mat[0] - mat[1] < 400) score >>= 2
    else if (score < 0 && !pb && mat[1] - mat[0] < 400) score >>= 2
    if (!pw && !pb && !heavy[0] && !heavy[1] && minors[0] <= 1 && minors[1] <= 1) score = 0
    return score * this.side + 10 + (this.riskSide ? (this.side === this.riskSide ? this.bias : -this.bias) : 0)
  }
}

// ---------- поиск ----------
const TT_BITS = 20, TT_SIZE = 1 << TT_BITS, TT_MASK = TT_SIZE - 1
const EXACT = 1, LOWER = 2, UPPER = 3
class Abort extends Error {}

export class Searcher {
  constructor() {
    this.tKey = new Int32Array(TT_SIZE); this.tMove = new Int32Array(TT_SIZE); this.tScore = new Int16Array(TT_SIZE)
    this.tDepth = new Int8Array(TT_SIZE); this.tFlag = new Int8Array(TT_SIZE)
    this.moves = new Int32Array(MAXPLY * MAXMOVES); this.scores = new Int32Array(MAXPLY * MAXMOVES)
    this.killers = new Int32Array(MAXPLY * 2); this.hist = new Int32Array(2 * 64 * 64)
    this.nodes = 0; this.deadline = Infinity; this.stopped = false
  }
  clearTT() { this.tFlag.fill(0) }
  tick() {
    if ((++this.nodes & 1023) === 0 && Date.now() > this.deadline) { this.stopped = true; throw new Abort() }
  }
  probe(x) {
    const i = x.hl & TT_MASK
    return this.tFlag[i] && this.tKey[i] === x.hh ? i : -1
  }
  store(x, depth, flag, score, move, ply) {
    const i = x.hl & TT_MASK
    if (this.tFlag[i] && this.tKey[i] === x.hh && this.tDepth[i] > depth && flag !== EXACT) return
    if (score > WIN) score += ply; else if (score < -WIN) score -= ply
    this.tKey[i] = x.hh; this.tMove[i] = move; this.tScore[i] = score; this.tDepth[i] = depth; this.tFlag[i] = flag
  }
  order(x, off, n, ply, ttMove) {
    const b = x.b, sc = this.scores, mv = this.moves, side = x.side > 0 ? 0 : 1
    for (let i = off; i < n; i++) {
      const m = mv[i], to = mTo(m), cap = b[to], promo = mPromo(m)
      let s
      if (m === ttMove) s = 1e7
      else if (cap || mFlag(m) === FL_EP) s = 1e6 + 10 * VAL[cap ? Math.abs(cap) : 1] - VAL[Math.abs(b[mFrom(m)])] / 10
      else if (promo === Q_) s = 9e5
      else if (m === this.killers[ply * 2]) s = 8e5
      else if (m === this.killers[ply * 2 + 1]) s = 7e5
      else s = this.hist[side * 4096 + mFrom(m) * 64 + to]
      sc[i] = s
    }
  }
  pick(off, i, n) {
    const sc = this.scores, mv = this.moves
    let best = i
    for (let j = i + 1; j < n; j++) if (sc[j] > sc[best]) best = j
    if (best !== i) {
      const t = mv[i]; mv[i] = mv[best]; mv[best] = t
      const u = sc[i]; sc[i] = sc[best]; sc[best] = u
    }
    return mv[i]
  }

  quiesce(x, alpha, beta, ply) {
    this.tick()
    if (ply >= MAXPLY - 2) return x.evaluate()
    const check = x.inCheck()
    let best = -INF
    if (!check) {
      const stand = x.evaluate()
      if (stand >= beta) return stand
      if (stand > alpha) alpha = stand
      best = stand
    }
    const off = ply * MAXMOVES, n = x.gen(this.moves, off, check)
    this.order(x, off, n, ply, 0)
    let legal = 0
    for (let i = off; i < n; i++) {
      const m = this.pick(off, i, n)
      if (!check && best > -WIN) {
        const cap = x.b[mTo(m)], gain = cap ? VAL[Math.abs(cap)] : mFlag(m) === FL_EP ? 100 : 0
        if (best + gain + (mPromo(m) ? 800 : 0) + 200 < alpha) continue
      }
      if (!x.tryMake(m)) continue
      legal++
      const s = -this.quiesce(x, -beta, -alpha, ply + 1)
      x.unmake(m)
      if (s > best) {
        best = s
        if (s > alpha) { alpha = s; if (s >= beta) break }
      }
    }
    if (check && !legal) return -MATE + ply
    return best
  }

  search(x, depth, alpha, beta, ply, nullOk) {
    if (ply && (x.half >= 100 || x.repeated())) return 0
    const check = x.inCheck()
    if (check) depth++
    if (depth <= 0) return this.quiesce(x, alpha, beta, ply)
    this.tick()
    if (ply >= MAXPLY - 4) return x.evaluate()
    // Мат не может быть ближе, чем уже найденный.
    alpha = Math.max(alpha, -MATE + ply); beta = Math.min(beta, MATE - ply - 1)
    if (alpha >= beta) return alpha
    const pv = beta - alpha > 1
    let ttMove = 0
    const ti = this.probe(x)
    if (ti >= 0) {
      ttMove = this.tMove[ti]
      if (!pv && this.tDepth[ti] >= depth) {
        let s = this.tScore[ti]
        if (s > WIN) s -= ply; else if (s < -WIN) s += ply
        const f = this.tFlag[ti]
        if (f === EXACT || (f === LOWER && s >= beta) || (f === UPPER && s <= alpha)) return s
      }
    }
    const stat = check ? -INF : x.evaluate()
    if (!pv && !check && nullOk && depth >= 3 && beta < WIN && stat >= beta && x.nonPawn(x.side)) {
      x.makeNull()
      const s = -this.search(x, depth - 3 - (depth > 6 ? 1 : 0), -beta, -beta + 1, ply + 1, false)
      x.unmakeNull()
      if (s >= beta) return s >= WIN ? beta : s
    }
    const off = ply * MAXMOVES, n = x.gen(this.moves, off, true)
    this.order(x, off, n, ply, ttMove)
    let best = -INF, bestMove = 0, legal = 0
    const a0 = alpha, futile = !pv && !check && depth === 1 && stat + 220 <= alpha
    for (let i = off; i < n; i++) {
      const m = this.pick(off, i, n), quiet = !x.b[mTo(m)] && !mPromo(m) && mFlag(m) !== FL_EP
      if (!x.tryMake(m)) continue
      legal++
      const gives = x.inCheck()
      if (futile && quiet && !gives && legal > 1) { x.unmake(m); continue }
      let s
      if (legal === 1) s = -this.search(x, depth - 1, -beta, -alpha, ply + 1, true)
      else {
        let r = 0
        if (depth >= 3 && quiet && !check && !gives && legal > 3 && m !== this.killers[ply * 2] && m !== this.killers[ply * 2 + 1]) r = legal > 8 && depth > 5 ? 2 : 1
        s = -this.search(x, depth - 1 - r, -alpha - 1, -alpha, ply + 1, true)
        if (s > alpha && (r || s < beta)) s = -this.search(x, depth - 1, -beta, -alpha, ply + 1, true)
      }
      x.unmake(m)
      if (s > best) {
        best = s; bestMove = m
        if (s > alpha) {
          alpha = s
          if (s >= beta) {
            if (quiet) {
              if (this.killers[ply * 2] !== m) { this.killers[ply * 2 + 1] = this.killers[ply * 2]; this.killers[ply * 2] = m }
              const h = (x.side > 0 ? 0 : 1) * 4096 + mFrom(m) * 64 + mTo(m)
              this.hist[h] = Math.min(this.hist[h] + depth * depth, 600000)
            }
            break
          }
        }
      }
    }
    if (!legal) return check ? -MATE + ply : 0
    this.store(x, depth, best >= beta ? LOWER : best > a0 ? EXACT : UPPER, best, bestMove, ply)
    return best
  }

  // Корень: каждый ход со своей оценкой. exact — честные оценки всех ходов (нужны для шума слабого уровня).
  root(x, moves, depth, { exact = false, alpha = -INF, beta = INF, out = [] } = {}) {
    let a = alpha
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i]
      x.make(m)
      let s
      if (exact || i === 0) s = -this.search(x, depth - 1, -beta, -a, 1, true)
      else {
        s = -this.search(x, depth - 1, -a - 1, -a, 1, true)
        if (s > a && s < beta) s = -this.search(x, depth - 1, -beta, -a, 1, true)
      }
      x.unmake(m)
      out.push({ m, s })
      if (!exact && s > a) a = s
    }
    return out
  }
}

let shared = null
const searcher = () => (shared ??= new Searcher())

// Простой генератор случайных чисел с зерном: поведение воспроизводимо в тестах.
const rng = seed => {
  let s = (seed >>> 0) || 1
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 }
}

// ---------- классика ----------
const BOOK = {
  '': ['e2e4', 'd2d4', 'c2c4', 'g1f3'],
  e2e4: ['e7e5', 'c7c5', 'e7e6', 'c7c6'], d2d4: ['d7d5', 'g8f6'], c2c4: ['e7e5', 'g8f6', 'c7c5'], g1f3: ['d7d5', 'g8f6'],
  'e2e4 e7e5': ['g1f3', 'b1c3'], 'e2e4 e7e5 g1f3': ['b8c6'], 'e2e4 c7c5': ['g1f3'], 'e2e4 e7e6': ['d2d4'], 'e2e4 c7c6': ['d2d4'],
  'd2d4 d7d5': ['c2c4', 'g1f3'], 'd2d4 g8f6': ['c2c4', 'g1f3'], 'c2c4 e7e5': ['b1c3'], 'g1f3 d7d5': ['d2d4']
}
const classicBoard = s => Board.from(s.board, s.turn, s.castling ?? '', s.ep ?? -1, s.half ?? 0)

// Задание с продолжением: step(до какого времени) → true, когда ответ готов. Так поиск можно резать на кусочки в одном потоке.
function classicJob({ state, history = [], line = null, level, budgetMs, seed }) {
  const L = levelOf(level), random = rng(seed), start = Date.now(), budget = budgetMs ?? L.budget
  const hard = start + Math.max(5, budget * 0.96)
  const fresh = () => {
    const x = classicBoard(state)
    for (const h of history.slice(-200)) { const y = classicBoard(h); x.repH[x.repN] = y.hh; x.repL[x.repN] = y.hl; x.repN++ }
    x.pushRep()
    return x
  }
  let x = fresh()
  const moves = x.legal(), job = { done: false, result: null, best: null, depth: 0, nodes: 0, score: 0 }
  const finish = m => Object.assign(job, { done: true, result: m ? { uci: moveUci(m) } : null, best: m ? { uci: moveUci(m) } : null })
  if (!moves.length) { finish(0); job.step = () => true; return job }
  const book = line && BOOK[line.join(' ')]?.filter(u => moves.some(m => moveUci(m) === u))
  if (moves.length === 1 || book?.length) {
    finish(book?.length ? moves.find(m => moveUci(m) === book[Math.floor(random() * book.length)]) : moves[0])
    job.step = () => true
    return job
  }
  const s = searcher()
  s.clearTT(); s.killers.fill(0); s.hist.fill(0); s.nodes = 0
  let order = moves.map(m => ({ m, s: 0 })), depth = 1
  job.best = { uci: moveUci(order[0].m) }
  const pickNoisy = list => {
    const noisy = list.map(e => ({ ...e, n: e.s + (random() * 2 - 1) * L.noise })).sort((a, b) => b.n - a.n)
    if (L.wild && random() < L.wild) return noisy[Math.floor(random() * Math.min(5, noisy.length))].m
    return noisy[0].m
  }
  job.step = sliceEnd => {
    s.deadline = Math.min(hard, sliceEnd)
    s.stopped = false
    while (true) {
      const out = []
      try {
        s.root(x, order.map(e => e.m), depth, { exact: L.noise > 0, out })
      } catch (e) {
        if (!(e instanceof Abort)) throw e
        x = fresh()
        job.nodes = s.nodes
        if (Date.now() < hard) return false // кусочек кончился, продолжим ту же глубину
        // Первый ход прошлой глубины досчитан — значит найденное лучше него надёжно.
        const done = out.length && out[0].m === order[0].m ? out.reduce((a, b) => (b.s > a.s ? b : a)) : order[0]
        finish(done.m)
        return true
      }
      out.sort((a, b) => b.s - a.s)
      order = out
      job.depth = depth; job.score = out[0].s; job.nodes = s.nodes
      job.best = { uci: moveUci(out[0].m) }
      const mate = Math.abs(out[0].s) > WIN && depth >= MATE - Math.abs(out[0].s)
      if (depth >= L.depth || depth >= 60 || mate) { finish(L.noise ? pickNoisy(out) : out[0].m); return true }
      depth++
      if (Date.now() >= hard) { finish(order[0].m); return true }
    }
  }
  return job
}

// ---------- режим с умениями ----------
const other = c => (c === 'w' ? 'b' : 'w')
const TYPE = { p: P_, n: N_, b: B_, r: R_, q: Q_, k: K_ }

// Бот видит позицию глазами соперника: чужой набор, пока не раскрыт, и чужие мины скрыты.
export function maskFor(S, color) {
  const foe = other(color)
  const hide = pos => (pos?.fx?.some(f => (f.kind === 'mine' || f.kind === 'foresight.mark') && f.owner === foe && (f.pid !== null || f.s !== undefined))
    ? { ...pos, fx: pos.fx.map(f => { if ((f.kind !== 'mine' && f.kind !== 'foresight.mark') || f.owner !== foe) return f; const { s, ...rest } = f; return { ...rest, pid: null } }) }
    : pos)
  return {
    ...S, pos: hide(S.pos), line: S.line.map(x => ({ ...x, pos: hide(x.pos) })),
    sets: S.shown?.[foe] ? S.sets : { ...S.sets, [foe]: null }
  }
}

const alive = (S, f) => S.led.played[f.of] < f.until && !S.led.burned.includes(f.eid)
// FEN позиции движка умений (для Stockfish): только расстановка, очередь, права, взятие на проходе.
export function fenOfPos(pos) {
  const ch = P.chars(pos), rows = []
  for (let r = 7; r >= 0; r--) {
    let row = '', gap = 0
    for (let f = 0; f < 8; f++) { const p = ch[r * 8 + f]; if (!p) { gap++; continue } row += (gap || '') + p; gap = 0 }
    rows.push(row + (gap || ''))
  }
  const x = Board.from(ch, pos.turn, pos.rights ?? '', -1, 0), cs = 'KQkq'.split('').filter((_, i) => x.castle & (1 << i)).join('')
  return `${rows.join('/')} ${pos.turn} ${cs || '-'} ${pos.ep ? sqName(pos.ep.sq) : '-'} ${Math.max(0, pos.half ?? 0)} 1`
}
// Быстрая доска из позиции движка умений: свои мины бота и спасаемые фигуры помечены.
function boardOfPos(pos, S, color, rescue = null) {
  const x = Board.from(P.chars(pos), pos.turn, pos.rights ?? '', pos.ep?.sq ?? -1, Math.max(0, pos.half ?? 0))
  for (const f of pos.fx ?? []) {
    if (f.kind !== 'mine' || f.owner !== color || f.pid === null || !alive(S, f)) continue
    const s = pos.at.indexOf(f.pid)
    if (s >= 0) x.setTag(s, 1)
  }
  if (rescue) for (const id of rescue) { const s = pos.at.indexOf(+id); if (s >= 0) x.setTag(s, x.tag[s] | 2) }
  // Чужая скрытая мина может стоять на любой его фигуре: взятие рискованно в доле 1 / число его фигур без короля.
  const foe = other(color), hidden = (pos.fx ?? []).some(f => f.kind === 'mine' && f.owner === foe && f.pid === null && alive(S, f))
  if (hidden) {
    const n = foeMen(pos, foe)
    if (n) { x.risk = Math.round(256 / n); x.riskSide = color === 'w' ? 1 : -1 }
  }
  x.pushRep()
  return x
}
// Живые фигуры стороны на доске, кроме короля: кандидаты на скрытую мину.
const foeMen = (pos, foe) => pos.at.reduce((n, id) => n + (id && pos.pc[id].c === foe && pos.pc[id].t !== 'k' ? 1 : 0), 0)
const mineRisk = (S, color) => {
  const foe = other(color), f = S.pos.fx.find(f => f.kind === 'mine' && f.owner === foe && alive(S, f))
  if (!f) return 0
  const n = foeMen(S.pos, foe)
  return n ? 1 / n : 0
}
// Фигуры, которые можно спасти со второй доски: взяты на A, живы на B того же вида.
const rescuable = (S, side) => Object.entries(side.pos.pc).filter(([id, p]) => p.c === side.by && !p.fate && 'nb'.includes(p.t) && S.pos.pc[id]?.fate === 'captured' && S.pos.pc[id].t === p.t).map(([id]) => +id)

function powerJob({ state, color, level, budgetMs, seed, reveal = null, shortlist = 0 }) {
  const L = levelOf(level), random = rng(seed), budget = budgetMs ?? L.budget, start = Date.now()
  const hard = start + Math.max(5, budget * 0.95)
  const foe = other(color), s = searcher()
  s.clearTT(); s.killers.fill(0); s.hist.fill(0); s.nodes = 0
  const S = maskFor(state, color)
  const job = { done: false, result: null, best: null, depth: -1, nodes: 0 }
  const finish = r => { Object.assign(job, { done: true, result: r, best: r }); job.step = () => true; return job }
  if (S.result) return finish(null)
  if (S.needReveal?.includes(color)) return finish({ act: { reveal: reveal ?? { set: S.sets[color] } } })
  if (P.toAct(S) !== color) return finish(null)
  const terminal = (r, ply) => (r.winner === color ? MATE - ply : r.winner === foe ? -MATE + ply : 0)

  // Ход на второй доске: короткий поиск, спасаемые фигуры ценнее для владельца.
  const bCache = new WeakMap()
  const bMove = St => {
    const side = St.side
    if (!side) return null
    if (bCache.has(side)) return bCache.get(side)
    const c = side.pos.turn, strs = new Set(P.legal(side.pos, c).map(m => m.str))
    const x = boardOfPos(side.pos, St, color, rescuable(St, side)), list = x.legal().filter(m => strs.has(moveUci(m)))
    let best = list[0] ? moveUci(list[0]) : [...strs][0]
    if (list.length > 1) {
      const keep = s.deadline
      s.deadline = Infinity
      const res = s.root(x, list, 2)
      s.deadline = keep
      best = moveUci(res.reduce((a, b) => (b.s > a.s ? b : a)).m)
    }
    bCache.set(side, best)
    return best
  }
  const withB = (St, act) => (St.side && (act.m !== undefined || act.p !== undefined) ? { ...act, b: bMove(St) } : act)
  const play = (St, act) => {
    const out = P.apply(St, act)
    if (!out) return null
    if (out.need) { const again = P.apply(St, { ...act, x: 0 }); return again?.S ? { S: again.S, need: true } : null }
    return { S: out.S }
  }

  // Хвост: быстрая доска от позиции движка, оценка с точки зрения бота.
  const tail = (St, d, alpha, beta, ply) => {
    if (St.result) return terminal(St.result, ply)
    const x = boardOfPos(St.pos, St, color)
    const mover = St.pos.turn === color
    let v
    if (d <= 0) v = mover ? s.quiesce(x, alpha, beta, ply) : -s.quiesce(x, -beta, -alpha, ply)
    else v = mover ? s.search(x, d, alpha, beta, ply, true) : -s.search(x, d, -beta, -alpha, ply, true)
    // Ждущий перенос со второй доски почти равен лишней фигуре.
    if (St.gift?.by === color && mover && P.giftOptions(St).length) v += 250
    return v
  }
  // Ответы соперника: только обычные ходы (его набора бот не знает), ответ на развилку, перенос.
  const replies = St => {
    if (St.fork && !St.fork.reply) return St.fork.replies.map(r => ({ r }))
    if (St.fork) return [{ c: 0 }, { c: 1 }]
    const out = P.legal(St.pos, foe).sort((a, b) => (b.cap ? 1 : 0) - (a.cap ? 1 : 0)).map(m => withB(St, { m: m.str }))
    if (St.gift?.by === foe) out.push(...giftActs(St, 2))
    return out
  }
  // Ценность после действия бота (alpha-beta, ход соперника — минимум).
  const afterBot = (cand, d, alpha, beta) => {
    const St = cand.S
    if (St.result) return terminal(St.result, 1)
    if (P.toAct(St) === color) return tail(St, d, alpha, beta, 1)
    cand.rep ??= replies(St).map(act => ({ act, v: 0, S: undefined }))
    if (!cand.rep.length) return P.inCheck(St.pos, foe) ? MATE - 3 : 0
    let best = INF
    for (const r of cand.rep) {
      if (r.S === undefined) r.S = play(St, r.act)?.S ?? null
      if (!r.S) { r.v = INF; continue }
      let v
      if (r.S.result) v = terminal(r.S.result, 2)
      else if (r.S.fork && P.toAct(r.S) === color) {
        // Соперник ответил на нашу развилку: выбираем лучшую ветку.
        v = -INF
        for (const c of [0, 1]) { const z = play(r.S, { c }); if (z) v = Math.max(v, tail(z.S, d - 1, -INF, INF, 3)) }
      } else v = tail(r.S, d, alpha, Math.min(beta, best), 2)
      r.v = v
      if (v < best) { best = v; if (best <= alpha) break }
    }
    cand.rep.sort((a, b) => a.v - b.v)
    return best
  }

  // ----- кандидаты -----
  const cands = [], legalNow = S.fork ? [] : P.legal(S.pos, color)
  const add = (act, extra = 0, tag = null) => {
    const full = withB(S, act), done = play(S, full)
    if (!done) return
    const adj = extra - (done.need ? Math.round(mineRisk(S, color) * capturerValue(S, act, done.S)) : 0)
    cands.push({ act: full, S: done.S, adj, v: -INF, tag })
  }
  if (S.fork && !S.fork.reply) S.fork.replies.forEach(r => add({ r }))
  else if (S.fork) [0, 1].forEach(c => add({ c }))
  else {
    for (const m of legalNow) add({ m: m.str })
    for (const act of giftActs(S, L.width - 2)) add(act, 30, 'gift')
    const set = S.sets[color]
    if (set) {
      const st = P.status(S, color), gen = start + budget * 0.35
      for (let i = 0; i < 3; i++) {
        if (!st[i]?.ready) continue
        const def = SETS[set].powers[i], cost = (i === 2 ? 16 : 6) + 3 * (def.cd ?? 4)
        // Перебор вариантов делим поровну между готовыми умениями: всего не больше трети бюджета.
        for (const k of leaves(S, i, L, Math.min(gen, Date.now() + budget * 0.12))) {
          const n = cands.length
          add({ p: i, k }, 0, `${set}:${i}`)
          const c = cands[n]
          if (!c) continue
          // Бесплатное действие (без активации) не тратит таймеры: и платы за него нет.
          const free = c.S.led.lock[color] === S.led.lock[color] && c.S.led.ready[color][2] === S.led.ready[color][2]
          c.adj += powerBonus(S, color, set, i, k, c.S) - (free ? 0 : cost)
        }
      }
    }
  }
  if (!cands.length) {
    // Ходов нет: своя программа признаёт мат, если набор скрыт.
    if (S.hash?.[color] && !S.shown?.[color]) return finish({ act: { mated: true, reveal: reveal ?? { set: S.sets[color] } } })
    return finish(null)
  }
  // Сначала взятия и умения, остальное по предварительной оценке.
  for (const c of cands) c.v = c.adj + (c.act.m && legalNow.find(m => m.str === c.act.m)?.cap ? 50 : 0)
  cands.sort((a, b) => b.v - a.v)
  job.best = { act: cands[0].act }
  job.candidates = cands.length

  let d = 0, idx = 0, bestV = -INF, bestC = null
  const exact = L.noise > 0 || shortlist > 0, maxD = L === LEVELS.easy ? 0 : 60
  const decide = () => {
    let pick = bestC ?? cands[0]
    if (L.noise) {
      const noisy = cands.map(c => ({ c, n: c.v + (random() * 2 - 1) * L.noise })).sort((a, b) => b.n - a.n)
      pick = L.wild && random() < L.wild ? noisy[Math.floor(random() * Math.min(5, noisy.length))].c : noisy[0].c
    }
    const out = { act: pick.act, ...(pick.tag && { power: pick.tag }) }
    // Короткий список для проверки сильным движком: позиции после действия, ход соперника.
    if (shortlist) {
      out.shortlist = [...cands].sort((a, b) => b.v - a.v).slice(0, shortlist).map(c => ({
        act: c.act, v: c.v, adj: c.adj, power: c.tag ?? null,
        fen: !c.S.result && !c.S.fork && !c.S.side && !c.S.gift && P.toAct(c.S) === foe ? fenOfPos(c.S.pos) : null
      }))
    }
    return finish(out)
  }
  job.step = sliceEnd => {
    s.deadline = hard
    while (true) {
      for (; idx < cands.length; idx++) {
        if (Date.now() >= sliceEnd && Date.now() < hard) return false
        const c = cands[idx]
        try {
          const v = afterBot(c, d, exact ? -INF : bestV - c.adj, INF) + c.adj
          c.v = v
          if (v > bestV) { bestV = v; bestC = c }
        } catch (e) {
          if (!(e instanceof Abort)) throw e
          job.nodes = s.nodes
          // Недосчитанная глубина: берём прошлую, если она есть.
          if (job.prev) { bestC = job.prev; for (const x of cands) x.v = x.pv ?? x.v }
          decide()
          return true
        }
      }
      job.depth = d; job.nodes = s.nodes
      job.best = { act: bestC.act }
      job.prev = bestC
      for (const x of cands) x.pv = x.v
      if (d >= maxD || Math.abs(bestV) > WIN || Date.now() >= hard) { decide(); return true }
      cands.sort((a, b) => b.v - a.v)
      d++; idx = 0; bestV = -INF; bestC = null
    }
  }
  return job
}
// Строка обычного хода среди выборов ('e2e4', 'e7e8q'), а не короткая опция.
const isMove = x => typeof x === 'string' && /^[a-h][1-8][a-h][1-8]/.test(x)
// Цена взявшей фигуры: та, что после действия стоит на клетке, куда пришёл последний обычный ход
// (перед ним умение могло переставить фигуру, поэтому смотрим итоговую позицию; ход через ворота — по выходу).
const capturerValue = (S, act, after) => {
  const str = act.m ?? (Array.isArray(act.k) ? act.k.findLast(isMove) : null)
  if (!str) return 0
  const m = P.legal(S.pos, S.pos.turn).find(x => x.str === str)
  const id = m ? m.id : after.pos.at[C.parseSq(str.slice(2, 4))]
  const t = (after.pos.pc[id] ?? S.pos.pc[id])?.t
  return t && t !== 'k' ? VAL[TYPE[t]] : 0
}

// Перенос с доски B: { t: [ids], m } — одна или две фигуры, затем один из лучших обычных ходов.
function giftActs(St, width) {
  const opts = P.giftOptions(St)
  if (!opts.length) return []
  const groups = opts.map(g => [g.id])
  for (let i = 0; i < opts.length; i++) for (let j = i + 1; j < opts.length; j++) groups.push([opts[i].id, opts[j].id])
  const out = []
  for (const ids of groups) {
    const q = P.giftPos(St, ids)
    if (!q) continue
    const list = P.legal(q, q.turn)
    for (const m of rankMoves(q, list).slice(0, Math.max(1, width))) out.push({ t: ids, m })
  }
  return out
}

// Добавки за то, чего не видит расчёт на обычной доске: метки и ловушки, которые сработают позже.
// Уничтожения, перемещения и возвраты фигур бот оценивает сам по позиции после действия.
function powerBonus(S, color, set, i, k, after) {
  const foe = other(color), board = P.chars(S.pos), cell = Number.isInteger(k[0]) ? k[0] : -1
  const hit = (sq, by) => sq >= 0 && C.isAttacked(board, sq, by)
  const value = sq => { const p = sq >= 0 && S.pos.pc[S.pos.at[sq]]; return p ? VAL[TYPE[p.t]] : 0 }
  if (set === 'charge' && i === 0) return 15 + (hit(cell, foe) ? Math.min(60, value(cell) / 4) + 20 : 0)
  if (set === 'calamity' && i === 0) return hit(cell, foe) ? 48 : 4
  if (set === 'calamity' && i === 1) return hit(cell, foe) ? 40 : 6
  if (set === 'shelter' && i === 1) return hit(cell, foe) ? 40 : 8
  if (set === 'foresight' && i === 0) return 10 + Math.min(40, value(cell) / 12)
  if (set === 'speed' && i === 1) return (S.pos.fx.find(f => f.kind === 'speed.tokens' && f.owner === color)?.n ?? 0) ? 6 : 42
  if (set === 'parallel' && i === 2) {
    // Боковая линия ценна, если на второй доске жив взятый у нас конь или слон.
    const c = S.line.findLast(x => x.c === color)
    return c && Object.entries(c.pos.pc).some(([id, p]) => p.c === color && !p.fate && 'nb'.includes(p.t) && S.pos.pc[id]?.fate === 'captured') ? 160 : 0
  }
  // Остальные новые свои метки (ворота, стены, заморозки и т.п.): небольшая добавка.
  const was = new Set(S.pos.fx.map(f => f.eid))
  const fresh = after.pos.fx.filter(f => f.owner === color && !was.has(f.eid) && f.kind !== 'mine').length
  return Math.min(30, fresh * 10)
}

// Варианты умения: идём по узлам next() и на каждом уровне оставляем несколько лучших выборов.
// Выборов бывает до 16 (серии), поэтому глубже третьего шага ширина сужается, а число вызовов ограничено.
function leaves(S, i, L, until = Infinity) {
  const out = [], cap = L.leaves
  let calls = 0
  const walk = (picks, quota) => {
    if (quota <= 0 || out.length >= cap || picks.length > 16 || calls > cap * 12 || (calls > 1 && Date.now() > until)) return
    calls++
    const node = P.next(S, i, picks)
    if (!node) return
    if (node.done) { if (picks.length) out.push(picks); return }
    let left = quota
    if (node.end && picks.length) { out.push(picks); left-- }
    if (picks.length >= 16) return
    const width = picks.length < 3 ? L.width : Math.max(1, L.width - 3)
    let opts = []
    if (node.mv) opts = rankMoves(node.pos, node.mv).slice(0, Math.max(2, width - 1))
    else if (node.sq) opts = rankSquares(S, node).slice(0, width)
    if (node.opt) opts = [...node.opt.map(o => o.v), ...opts]
    for (let j = 0; j < opts.length && left > 0; j++) {
      const share = Math.ceil(left / (opts.length - j)), before = out.length
      walk([...picks, opts[j]], share)
      left -= out.length - before
    }
  }
  walk([], cap)
  return out
}
// Лучшие ходы по короткому тихому поиску на быстрой доске. Ходы через ворота — первыми.
// Оценки кэшируются по позиции; на одну позицию — не дольше нескольких миллисекунд, остальное — статикой.
const RANKED = new WeakMap()
function rankMoves(pos, list) {
  let memo = RANKED.get(pos)
  if (!memo) RANKED.set(pos, memo = new Map())
  const s = searcher(), keep = [s.deadline, s.stopped], fresh = () => Board.from(P.chars(pos), pos.turn, pos.rights ?? '', pos.ep?.sq ?? -1, 0)
  let x = fresh()
  const legal = x.legal(), stop = Date.now() + 8
  s.deadline = stop
  const scored = list.map(m => {
    if (m.exit !== undefined) return { str: m.str, v: 1e5 }
    if (memo.has(m.str)) return { str: m.str, v: memo.get(m.str) }
    const f = legal.find(z => moveUci(z) === m.str)
    if (!f) return { str: m.str, v: -1e5 }
    let v
    try {
      x.make(f)
      v = Date.now() > stop ? -x.evaluate() : -s.quiesce(x, -INF, INF, 1)
      x.unmake(f)
    } catch (e) {
      if (!(e instanceof Abort)) throw e
      // Доска осталась посреди расчёта: собираем заново и берём статику.
      x = fresh()
      x.make(f)
      v = -x.evaluate()
      x.unmake(f)
    }
    memo.set(m.str, v)
    return { str: m.str, v }
  })
  ;[s.deadline, s.stopped] = keep
  return scored.sort((a, b) => b.v - a.v).map(e => e.str)
}
// Клетки по простым признакам: ценные и атакованные фигуры, близость к чужому королю, достижимость своими фигурами.
function rankSquares(S, node) {
  const pos = node.pos ?? S.pos, color = S.pos.turn, foe = other(color), board = P.chars(pos), ek = board.indexOf(foe === 'w' ? 'K' : 'k')
  const reach = new Set(P.legal(pos, color).filter(m => 'nbr'.includes(m.t)).map(m => m.to))
  const score = sq => {
    const id = pos.at[sq], p = id && pos.pc[id]
    const near = 14 - (Math.abs((sq & 7) - (ek & 7)) + Math.abs((sq >> 3) - (ek >> 3)))
    if (p && p.c === color) return VAL[TYPE[p.t]] / 10 + (C.isAttacked(board, sq, foe) ? 60 : 0) + near
    if (p) return VAL[TYPE[p.t]] / 5 + (C.isAttacked(board, sq, color) ? 30 : 0) + near * 2
    return near * 3 + (reach.has(sq) ? 30 : 0) + (3.5 - Math.abs(3.5 - (sq & 7))) * 2
  }
  return node.sq.map(sq => ({ sq, v: score(sq) })).sort((a, b) => b.v - a.v).map(e => e.sq)
}

// ---------- запуск задания ----------
export function createJob(input) {
  return input.kind === 'power' ? powerJob(input) : classicJob(input)
}
// Синхронный расчёт целиком (воркер и тесты).
export function think(input) {
  const job = createJob(input)
  while (!job.step(Infinity));
  return job.result && { ...job.result, depth: job.depth, nodes: job.nodes }
}

// ---------- Stockfish по протоколу UCI ----------
// В браузере и Electron — Web Worker из dist/stockfish, в Node — модуль stockfish в том же процессе.
const nodeRequire = () => {
  const mod = globalThis.process?.getBuiltinModule?.('module')
  return mod && mod.createRequire(globalThis.process.cwd() + '/')
}
class Uci {
  constructor(url) {
    this.lines = []; this.waiters = []
    const onLine = line => {
      for (const l of String(line).split('\n')) {
        // Движок не смог загрузиться (например, CSP без 'wasm-unsafe-eval'): сразу отказ.
        if (/^(Aborted|failed to asynchronously prepare wasm)/i.test(l)) { this.dead = l; this.waiters.splice(0).forEach(w => w.reject(new Error(l))); continue }
        const w = this.waiters.find(w => w.re.test(l))
        if (w) { this.waiters.splice(this.waiters.indexOf(w), 1); w.resolve(l) }
        else this.onInfo?.(l)
      }
    }
    if (typeof Worker === 'function' && typeof window !== 'undefined') {
      this.w = new Worker(url)
      this.w.onmessage = e => onLine(e.data)
      this.w.onerror = e => { e.preventDefault?.(); this.dead = e.message || 'worker error'; this.waiters.splice(0).forEach(w => w.reject(new Error(this.dead))) }
      this.send = cmd => this.w.postMessage(cmd)
      this.close = () => this.w.terminate()
    } else {
      // Модуль хранит путь к wasm в себе, поэтому для каждого движка — свежая копия.
      const req = nodeRequire(), file = req('stockfish').findEngine('lite-single')
      delete req.cache[file]
      const sf = req(file)()
      sf.listener = onLine
      // Команды движку не шлём изнутри его же вывода: только из очереди.
      this.send = cmd => setTimeout(() => sf.processCommand(cmd))
      this.close = () => setTimeout(() => sf.terminate())
    }
  }
  wait(re, ms = 15000) {
    return new Promise((resolve, reject) => {
      const w = { re, resolve, reject }
      this.waiters.push(w)
      setTimeout(() => { const i = this.waiters.indexOf(w); if (i >= 0) { this.waiters.splice(i, 1); reject(new Error('timeout ' + re)) } }, ms)
    })
  }
  async ready() {
    if (!this.started) {
      this.started = (async () => {
        this.send('uci'); await this.wait(/^uciok/, 8000)
        this.send('setoption name Hash value 32')
        this.send('isready'); await this.wait(/^readyok/, 8000)
      })()
    }
    return this.started
  }
  // Лучший ход и оценка (сантипешки с точки зрения того, кто ходит) за movetime.
  async go({ fen, moves = [], skill = 20, ms }) {
    await this.ready()
    this.send(`setoption name Skill Level value ${skill}`)
    this.send(`position fen ${fen}${moves.length ? ' moves ' + moves.join(' ') : ''}`)
    let score = 0
    this.onInfo = l => {
      const m = / score (cp|mate) (-?\d+)/.exec(l)
      if (m && / pv /.test(l)) score = m[1] === 'cp' ? +m[2] : (+m[2] > 0 ? MATE - +m[2] : -MATE - +m[2])
    }
    this.send(`go movetime ${Math.max(10, Math.round(ms))}`)
    const line = await this.wait(/^bestmove/, ms + 15000)
    return { uci: line.split(/\s+/)[1], score }
  }
  stop() { this.send('stop') }
}

// ---------- бот для интерфейса ----------
// createBot({ level, engine:'auto'|'own', worker:true, botUrl, stockfishUrl }) → { think, stop, close }
// think({ kind:'classic'|'power', match|state, color, budgetMs }) → Promise<{ uci } | { act } | null>
export function createBot({ level = 'normal', engine = 'auto', worker = true, botUrl = 'bot.js', stockfishUrl = 'stockfish/stockfish-19-lite-single.js' } = {}) {
  const L = levelOf(level), browser = typeof window !== 'undefined'
  let sf = null, sfBroken = engine === 'own', own = null, pending = null, seq = 0
  // Stockfish загружается заранее, чтобы первый ход не ждал.
  const stockfish = async () => {
    if (sfBroken) return null
    try {
      sf ??= new Uci(stockfishUrl)
      await sf.ready()
      return sf
    } catch (e) {
      sfBroken = true
      sf?.close(); sf = null
      return null
    }
  }
  // Stockfish ещё грузится — не ждём дольше малой доли времени хода, считаем своим движком.
  const stockfishWithin = ms => Promise.race([stockfish(), new Promise(r => setTimeout(() => r(null), ms))])
  // Свой движок: Web Worker в браузере, иначе тот же поток кусочками (между кусочками можно остановить).
  const ownWorker = () => {
    if (!worker || !browser || typeof Worker !== 'function' || own === false) return null
    try { own ??= new Worker(botUrl) } catch { own = false }
    return own || null
  }
  const runOwn = (input, box) => new Promise((resolve, reject) => {
    const w = ownWorker()
    if (w) {
      bot.info.own = 'worker'
      const id = ++seq
      w.onmessage = e => { if (e.data.id === id) e.data.type === 'done' ? resolve(e.data.result) : reject(new Error(e.data.message)) }
      w.onerror = () => { own = false; w.terminate(); runOwn(input, box).then(resolve, reject) }
      box.kill = () => { w.terminate(); own = null }
      w.postMessage({ id, input })
      return
    }
    bot.info.own = 'thread'
    const job = createJob(input)
    const slice = () => {
      if (box.stopped) return resolve(job.best)
      try { if (job.step(Date.now() + 25)) return resolve(job.result) } catch (e) { return reject(e) }
      setTimeout(slice, 0)
    }
    box.kill = () => { box.stopped = true }
    slice()
  })

  const prepare = ({ kind = 'classic', match, state, color, budgetMs }) => {
    const budget = budgetMs ?? L.budget, seed = (Math.random() * 2 ** 31) | 0
    if (kind === 'power') {
      const S = state ?? match.states.at(-1)
      return { kind, state: JSON.parse(JSON.stringify(S)), color: color ?? P.toAct(S), level, budgetMs: budget, seed }
    }
    const st = state ?? match.states.at(-1), half = st.half ?? 0
    const history = match ? match.states.slice(Math.max(0, match.states.length - 1 - half), -1) : []
    const line = match?.moves?.every(x => x.uci) ? match.moves.map(x => x.uci) : null
    return { kind: 'classic', state: st, history, line, color: color ?? st.turn, level, budgetMs: budget, seed, match }
  }
  // Запасной ход, если остановили раньше времени: короткий расчёт своим движком.
  const quick = input => think({ ...input, match: undefined, budgetMs: 30, level: 'normal', shortlist: 0 })
  const valid = (input, res) => {
    if (!res) return false
    if (input.kind === 'classic') return !!res.uci && !!C.findMove(input.state, res.uci)
    const out = res.act && P.apply(maskFor(input.state, input.color), res.act)
    return !!out && (!!out.S || !!out.need)
  }
  const safe = (input, res) => {
    if (valid(input, res)) return res
    const q = quick(input)
    if (valid(input, q)) return q
    if (input.kind === 'classic') { const m = C.legalMoves(input.state)[0]; return m ? { uci: C.toUci(m) } : null }
    const S = input.state, m = P.legal(S.pos, input.color)[0]
    return m ? { act: S.side ? { m: m.str, b: P.legal(S.side.pos, S.side.pos.turn)[0]?.str } : { m: m.str } } : null
  }

  const classic = async (input, box) => {
    const eng = level === 'easy' && engine !== 'stockfish' ? null : await stockfishWithin(Math.min(1500, input.budgetMs * 0.25))
    if (box.stopped) return null
    bot.info.engine = eng ? 'stockfish' : 'own'
    if (!eng) return runOwn({ ...input, budgetMs: Math.max(10, input.budgetMs - (Date.now() - box.t0)) }, box)
    box.kill = () => eng.stop()
    const start = input.match?.states?.[0], moves = input.line && start ? input.line : []
    const fen = moves.length ? C.toFen(start) : C.toFen(input.state)
    const r = await eng.go({ fen, moves, skill: SKILL[level] ?? 10, ms: input.budgetMs * 0.94 - (Date.now() - box.t0) })
    return { uci: r.uci }
  }
  // Режим с умениями: свой движок с правилами умений даёт короткий список, Stockfish проверяет позиции после каждого действия.
  const power = async (input, box) => {
    const eng = level === 'easy' ? null : await stockfishWithin(Math.min(1500, input.budgetMs * 0.25))
    bot.info.engine = eng ? 'own+stockfish' : 'own'
    if (box.stopped) return null
    const t0 = box.t0, share = eng ? 0.5 : 1
    const res = await runOwn({ ...input, budgetMs: Math.max(10, input.budgetMs * share - (Date.now() - t0)), shortlist: eng ? 6 : 0 }, box)
    const list = res?.shortlist?.filter(x => x.fen)
    if (!eng || box.stopped || !list?.length) return res && { act: res.act, ...(res.power && { power: res.power }) }
    const left = Math.max(30, input.budgetMs * 0.94 - (Date.now() - t0)), each = left / list.length
    box.kill = () => eng.stop()
    let best = null
    for (const x of res.shortlist) {
      let v = x.v
      if (x.fen && !box.stopped) v = -(await eng.go({ fen: x.fen, skill: 20, ms: each })).score + x.adj
      if (!best || v > best.v) best = { ...x, v }
    }
    return { act: best.act, ...(best.power && { power: best.power }) }
  }

  const bot = {
    level,
    // Что сработало в последнем расчёте: engine — 'stockfish' | 'own' | 'own+stockfish', own — 'worker' | 'thread'.
    info: {},
    async think(opts) {
      bot.stop()
      const input = prepare(opts), box = { stopped: false, t0: Date.now() }
      const run = (input.kind === 'power' ? power : classic)(input, box).catch(() => null)
      const done = new Promise(resolve => {
        pending = { box, input, resolve }
        run.then(res => { if (pending?.box === box) { pending = null; resolve(safe(input, res)) } })
      })
      return done
    },
    // Остановить расчёт: обещание сразу получает допустимый ход (лучший найденный или короткий расчёт).
    stop() {
      const p = pending
      if (!p) return
      pending = null
      p.box.stopped = true
      p.box.kill?.()
      p.resolve(safe(p.input, null))
    },
    close() { bot.stop(); sf?.close(); sf = null; sfBroken = true; if (own) own.terminate(); own = null }
  }
  if (engine !== 'own' && level !== 'easy') stockfish()
  return bot
}

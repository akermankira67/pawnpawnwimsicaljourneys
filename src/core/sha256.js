// Синхронный SHA-256 строки (UTF-8) → 64 шестнадцатеричных знака в нижнем регистре.
const K = new Uint32Array(64), START = new Uint32Array(8)
{
  // Константы: дробные части кубических и квадратных корней первых простых чисел.
  const frac = x => Math.floor((x - Math.floor(x)) * 2 ** 32)
  for (let n = 2, i = 0; i < 64; n++) {
    let prime = true
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break }
    if (!prime) continue
    if (i < 8) START[i] = frac(Math.sqrt(n))
    K[i++] = frac(Math.cbrt(n))
  }
}
const rot = (x, n) => (x >>> n) | (x << (32 - n))

export function sha256(text) {
  const src = new TextEncoder().encode(String(text))
  const data = new Uint8Array(((src.length + 72) >> 6) << 6), view = new DataView(data.buffer)
  data.set(src)
  data[src.length] = 0x80
  view.setUint32(data.length - 8, Math.floor(src.length / 2 ** 29))
  view.setUint32(data.length - 4, (src.length << 3) >>> 0)
  const h = START.slice(), w = new Uint32Array(64)
  for (let p = 0; p < data.length; p += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(p + i * 4)
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2]
      w[i] = w[i - 16] + (rot(a, 7) ^ rot(a, 18) ^ (a >>> 3)) + w[i - 7] + (rot(b, 17) ^ rot(b, 19) ^ (b >>> 10))
    }
    let [a, b, c, d, e, f, g, z] = h
    for (let i = 0; i < 64; i++) {
      const t1 = (z + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0
      z = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += z
  }
  return Array.from(h, x => x.toString(16).padStart(8, '0')).join('')
}

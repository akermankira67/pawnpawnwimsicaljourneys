import { playSample } from './sound-packs.js'
// sfx.play(events, from, mode) ставит в очередь события шкалы сцены (t в мс) начиная с from и возвращает { stop }.
// Громкость общая: sfx.setVolume(0…1), 0 — тишина; sfx.setMuted(true) глушит, не забывая громкость. Ошибки звука игру не останавливают.
// Авторы сцен добавляют свои голоса через sounds модуля (scenes/index.js → sfx.register): (out, at, e, kit) → void.
const KEYS = ['pointerdown', 'keydown', 'touchstart']
let ctx = null, master = null, noise = null, volume = 0.8, muted = false, touched = false
// Звук создаётся только после первого действия игрока: до него сцены идут молча, AudioContext не заводится.
if (typeof addEventListener === 'function') {
  const first = () => { touched = true; for (const k of KEYS) removeEventListener(k, first, true) }
  for (const k of KEYS) addEventListener(k, first, { capture: true, passive: true })
}
const LOUD = { loud: 1, full: 0.6 }
// Свой лад у каждого набора: три ступени, от которых строятся звон замаха и хвост.
const NOTES = { pause: [523, 659, 784], repair: [440, 554, 659], charge: [392, 466, 587], shift: [349, 440, 523], foresight: [494, 587, 740], gates: [415, 523, 622], gravity: [262, 311, 392], parallel: [466, 587, 698] }

function boot() {
  if (ctx) return ctx
  if (!touched) return null
  const AC = globalThis.AudioContext ?? globalThis.webkitAudioContext
  if (!AC) return null
  ctx = new AC()
  const limit = ctx.createDynamicsCompressor()
  limit.threshold.value = -14; limit.knee.value = 8; limit.ratio.value = 6; limit.attack.value = 0.003; limit.release.value = 0.18
  master = ctx.createGain()
  master.gain.value = muted ? 0 : volume
  master.connect(limit).connect(ctx.destination)
  noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const d = noise.getChannelData(0)
  let s = 1
  for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = s / 1073741823.5 - 1 }
  // Браузер пускает звук только после действия игрока.
  const wake = () => { if (ctx.state === 'suspended') ctx.resume().catch(() => {}) }
  for (const k of KEYS) addEventListener(k, wake, { capture: true, passive: true })
  return ctx
}

// ---------- голоса ----------
// out — шина одного показа; at — время AudioContext.
function env(g, at, peak, a, len) { g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + a); g.gain.exponentialRampToValueAtTime(0.0001, at + a + len) }
function tone(out, at, { f0, f1 = f0, len, peak, type = 'sine', a = 0.004 }) {
  const o = ctx.createOscillator(), g = ctx.createGain()
  o.type = type
  o.frequency.setValueAtTime(f0, at)
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), at + a + len)
  env(g, at, peak, a, len)
  o.connect(g).connect(out)
  o.start(at); o.stop(at + a + len + 0.05)
  return o
}
function hiss(out, at, { len, peak, type = 'bandpass', f0 = 1200, f1 = f0, q = 1, a = 0.003 }) {
  const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain()
  n.buffer = noise
  n.loop = true
  n.playbackRate.value = 0.7 + Math.random() * 0.6
  f.type = type; f.Q.value = q
  f.frequency.setValueAtTime(f0, at)
  f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), at + a + len)
  env(g, at, peak, a, len)
  n.connect(f).connect(g).connect(out)
  n.start(at, Math.random()); n.stop(at + a + len + 0.05)
  return n
}
// Колокол из двух синусов: несущая и модулятор с затухающей глубиной.
function bell(out, at, f, len, peak) {
  const c = ctx.createOscillator(), m = ctx.createOscillator(), mg = ctx.createGain(), g = ctx.createGain()
  c.frequency.value = f; m.frequency.value = f * 1.41
  mg.gain.setValueAtTime(f * 2.2, at); mg.gain.exponentialRampToValueAtTime(1, at + len)
  m.connect(mg).connect(c.frequency)
  env(g, at, peak, 0.005, len)
  c.connect(g).connect(out)
  for (const o of [c, m]) { o.start(at); o.stop(at + len + 0.05) }
}

const VOICE = {
  rise(out, at, e) {
    const len = Math.max(0.15, e.dur / 1000), [n] = NOTES[e.set] ?? NOTES.pause
    tone(out, at, { f0: e.low ? 55 : n / 4, f1: e.low ? 110 : n, len, peak: 0.16, type: 'sawtooth', a: len * 0.85 })
    hiss(out, at, { len, peak: 0.12, f0: 300, f1: 4000, q: 2.5, a: len * 0.9 })
  },
  whoosh(out, at, e) { hiss(out, at, { len: e.dur / 1000, peak: 0.28, f0: 500, f1: 2600, q: 1.2, a: e.dur / 2600 }) },
  swish(out, at, e) { const pitch = e.pitch ?? 1; hiss(out, at, { len: Math.min(0.25, Math.max(0.06, e.dur / 1000)) / pitch, peak: 0.12, f0: 900 * pitch, f1: 2400 * pitch, q: 1.5, a: 0.02 }) },
  timeStop(out, at, e) {
    const len = (e.dur ?? 2200) / 1000
    tone(out, at, { f0: 160, f1: 42, len: len * .92, peak: .48, type: 'triangle' })
    hiss(out, at, { len: len * .76, peak: .22, f0: 5000, f1: 90, q: 2, a: .025 })
    tone(out, at + len * .13, { f0: 72, f1: 28, len: len * .8, peak: .34 })
  },
  chime(out, at, e) {
    const ns = NOTES[e.set] ?? NOTES.pause
    ns.forEach((f, i) => bell(out, at + i * (e.big ? 0.07 : 0.05), f * (e.big ? 1 : 2), e.big ? 1.4 : 0.8, 0.12))
    if (e.big) tone(out, at, { f0: 70, f1: 40, len: 0.9, peak: 0.5 })
  },
  tail(out, at, e) {
    const [, , n] = NOTES[e.set] ?? NOTES.pause, len = Math.max(0.3, e.dur / 1000)
    bell(out, at + 0.05, n, len, 0.06)
    hiss(out, at, { len, peak: 0.06, type: 'lowpass', f0: 1600, f1: 200, a: 0.02 })
  },
  hit(out, at, e) {
    const p = e.power ?? 0.7
    tone(out, at, { f0: 160, f1: 45, len: 0.22, peak: 0.7 * p })
    hiss(out, at, { len: 0.05, peak: 0.45 * p, type: 'lowpass', f0: 2500, f1: 600 })
    tone(out, at, { f0: 1800, f1: 600, len: 0.02, peak: 0.12 * p, type: 'square' })
  },
  punch(out, at, e) {
    const q = e.i / Math.max(1, e.n - 1), f = 95 + ((e.i * 37) % 23) * 3
    tone(out, at, { f0: f * 1.8, f1: f * 0.6, len: 0.09 + 0.05 * q, peak: 0.35 + 0.45 * q })
    hiss(out, at, { len: 0.035, peak: 0.25 + 0.3 * q, type: 'bandpass', f0: 1400 + q * 1200, f1: 500, q: 0.8 })
  },
  blast(out, at, e) {
    const q = e.i / Math.max(1, e.n - 1)
    hiss(out, at, { len: 0.16, peak: 0.3 + 0.4 * q, type: 'lowpass', f0: 1800, f1: 140 })
    tone(out, at, { f0: 90, f1: 32, len: 0.18, peak: 0.3 + 0.4 * q })
  },
  slam(out, at) {
    tone(out, at, { f0: 120, f1: 28, len: 0.9, peak: 0.95 })
    hiss(out, at, { len: 1.1, peak: 0.7, type: 'lowpass', f0: 3000, f1: 90 })
    tone(out, at, { f0: 2400, f1: 400, len: 0.06, peak: 0.25, type: 'square' })
  },
  shatter(out, at) { for (let i = 0; i < 9; i++) hiss(out, at + i * 0.028, { len: 0.06, peak: 0.18, type: 'bandpass', f0: 2500 + i * 700, f1: 1200, q: 6 }) },
  click(out, at, e) { tone(out, at, { f0: 2200, f1: 900, len: 0.025, peak: e.soft ? 0.12 : 0.25, type: 'square' }); hiss(out, at, { len: 0.02, peak: 0.1, f0: 4000 }) },
  stamp(out, at) { tone(out, at, { f0: 220, f1: 70, len: 0.12, peak: 0.4 }); hiss(out, at, { len: 0.04, peak: 0.2, type: 'lowpass', f0: 1500 }) }
}
export const KINDS = Object.keys(VOICE)
// Приёмы для голосов из модулей сцен: ctx берётся живой на момент звучания.
const kit = { tone, hiss, bell, env, get ctx() { return ctx }, NOTES }

export const sfx = {
  get kinds() { return Object.keys(VOICE) },
  get volume() { return volume },
  get muted() { return muted },
  setVolume(v) { volume = Math.min(1, Math.max(0, Number(v) || 0)); if (master) master.gain.value = muted ? 0 : volume },
  setMuted(v) { muted = !!v; if (master) master.gain.value = muted ? 0 : volume },
  // Свой голос для событий { type: 'sound', kind: name }. Встроенные имена занять нельзя.
  register(name, fn) {
    if (VOICE[name] && !VOICE[name].custom) throw new Error('Голос ' + name + ' уже встроен')
    VOICE[name] = Object.assign((out, at, e) => fn(out, at, e, kit), { custom: true })
  },
  play(events, from = 0, mode = 'loud') {
    const gain = LOUD[mode] ?? 0
    if (!gain || !volume || muted || !events.length) return null
    try {
      if (!boot()) return null
      if (ctx.state === 'suspended') ctx.resume().catch(() => {})
      const out = ctx.createGain(), start = ctx.currentTime + 0.03
      out.gain.value = gain
      out.connect(master)
      for (const e of events) if (e.t >= from && VOICE[e.kind]) try {
        const at = start + (e.t - from) / 1000
        if (!playSample(e.kind, ctx, out, at, e)) VOICE[e.kind](out, at, e)
      } catch { /* один голос не мешает остальным */ }
      // Остановка: шина глохнет за 30 мс, все запланированные голоса уходят вместе с ней.
      return { stop() { try { out.gain.setTargetAtTime(0, ctx.currentTime, 0.01); setTimeout(() => out.disconnect(), 120) } catch { /* уже отключено */ } } }
    } catch { return null }
  }
}
export default sfx

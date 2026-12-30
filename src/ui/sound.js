// Звуки синтезируются на месте, файлов нет.
let ctx
export const sound = { on: true, volume: 0.8 }
function hit(at, freq, dur, gain, type = 'triangle') {
  const o = ctx.createOscillator(), g = ctx.createGain()
  o.type = type
  o.frequency.setValueAtTime(freq, at)
  o.frequency.exponentialRampToValueAtTime(freq * 0.6, at + dur)
  g.gain.setValueAtTime(Math.max(0.0001, gain * sound.volume / 0.8), at)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  o.connect(g).connect(ctx.destination)
  o.start(at)
  o.stop(at + dur)
}
export function play(kind) {
  if (!sound.on || !sound.volume) return
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') ctx.resume()
    const t = ctx.currentTime + 0.005
    const wood = (at, f, g) => { hit(at, f, 0.07, g); hit(at, f * 2.7, 0.025, g * 0.5, 'square') }
    if (kind === 'move') wood(t, 260, 0.35)
    else if (kind === 'capture') { wood(t, 190, 0.45); wood(t + 0.045, 330, 0.25) }
    else if (kind === 'check') { wood(t, 260, 0.35); hit(t + 0.06, 740, 0.18, 0.14, 'sine') }
    else if (kind === 'start') [392, 523].forEach((f, i) => hit(t + i * 0.11, f, 0.25, 0.16, 'sine'))
    else if (kind === 'end') [523, 415, 311].forEach((f, i) => hit(t + i * 0.13, f, 0.4, 0.16, 'sine'))
    else if (kind === 'ask') hit(t, 587, 0.22, 0.14, 'sine')
  } catch { /* без звука игра продолжается */ }
}

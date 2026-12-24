import { useSettings } from '../../lib/settings.ts'

let context: AudioContext | null = null

/** Стук кости о стол: короткий шум и глухой тон. */
export function knock() {
  if (!useSettings.getState().sound) return
  try {
    context ??= new AudioContext()
    const ctx = context
    if (ctx.state === 'suspended') void ctx.resume()
    const at = ctx.currentTime
    const noise = ctx.createBufferSource()
    noise.buffer = ctx.createBuffer(1, ctx.sampleRate * 0.03, ctx.sampleRate)
    const data = noise.buffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = 1900
    const tone = ctx.createOscillator()
    tone.frequency.setValueAtTime(240, at)
    tone.frequency.exponentialRampToValueAtTime(110, at + 0.07)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.35, at)
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.09)
    noise.connect(filter).connect(gain)
    tone.connect(gain)
    gain.connect(ctx.destination)
    noise.start(at)
    tone.start(at)
    tone.stop(at + 0.1)
  } catch {
    // Без звука играть можно.
  }
}

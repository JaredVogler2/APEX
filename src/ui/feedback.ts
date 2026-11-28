/**
 * Optional, capability-detected rest-timer feedback. Audio is synthesized with Web Audio (no
 * asset), and vibration is used only where supported. Neither is guaranteed in the background.
 */
let ctx: AudioContext | null = null

function audio(): AudioContext | null {
  try {
    const AC =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return null
    ctx ??= new AC()
    return ctx
  } catch {
    return null
  }
}

/** Call from a user gesture once so iOS allows later playback. */
export function primeAudio(): void {
  const a = audio()
  if (a && a.state === 'suspended') void a.resume().catch(() => {})
}

export function chime(): void {
  const a = audio()
  if (!a) return
  try {
    const t = a.currentTime
    for (const [i, f] of [880, 1320].entries()) {
      const o = a.createOscillator()
      const g = a.createGain()
      o.type = 'sine'
      o.frequency.value = f
      g.gain.setValueAtTime(0.0001, t + i * 0.18)
      g.gain.exponentialRampToValueAtTime(0.25, t + i * 0.18 + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.16)
      o.connect(g).connect(a.destination)
      o.start(t + i * 0.18)
      o.stop(t + i * 0.18 + 0.18)
    }
  } catch {
    /* audio unavailable */
  }
}

export function buzz(pattern: number | number[] = [180, 90, 180]): void {
  try {
    if ('vibrate' in navigator) navigator.vibrate(pattern)
  } catch {
    /* unsupported */
  }
}

/** A short click for pacing cues (tempo guide); "high" marks the lifting phase. */
export function tick(pitch: 'high' | 'low' = 'low'): void {
  const a = audio()
  if (!a) return
  try {
    const t = a.currentTime
    const o = a.createOscillator()
    const g = a.createGain()
    o.type = 'triangle'
    o.frequency.value = pitch === 'high' ? 1100 : 660
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.2, t + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08)
    o.connect(g).connect(a.destination)
    o.start(t)
    o.stop(t + 0.1)
  } catch {
    /* audio unavailable */
  }
}

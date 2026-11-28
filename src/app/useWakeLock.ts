import { useEffect, useState } from 'react'

interface Sentinel {
  release(): Promise<void>
  addEventListener(type: 'release', cb: () => void): void
}
type WakeLockApi = { request(type: 'screen'): Promise<Sentinel> }

export function wakeLockSupported(): boolean {
  return typeof navigator !== 'undefined' && 'wakeLock' in navigator
}

/**
 * Keeps the screen on while `active` (an open workout) using the Screen Wake Lock API, and
 * re-acquires it when the tab becomes visible again. Best effort: unsupported browsers, low-power
 * modes or a refusal simply leave the screen behaving normally — no guarantee is implied.
 */
export function useWakeLock(active: boolean): 'off' | 'on' | 'unsupported' | 'refused' {
  const [state, setState] = useState<'off' | 'on' | 'unsupported' | 'refused'>('off')
  useEffect(() => {
    if (!active) {
      setState('off')
      return
    }
    if (!wakeLockSupported()) {
      setState('unsupported')
      return
    }
    const api = (navigator as unknown as { wakeLock: WakeLockApi }).wakeLock
    let sentinel: Sentinel | null = null
    let disposed = false
    const acquire = async () => {
      if (document.visibilityState !== 'visible' || sentinel) return
      try {
        const s = await api.request('screen')
        if (disposed) return void s.release()
        sentinel = s
        setState('on')
        s.addEventListener('release', () => {
          sentinel = null
          if (!disposed) setState('off')
        })
      } catch {
        if (!disposed) setState('refused')
      }
    }
    const onVisible = () => void acquire()
    void acquire()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', onVisible)
      void sentinel?.release().catch(() => {})
      sentinel = null
    }
  }, [active])
  return state
}

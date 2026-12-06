import { useCallback, useEffect, useRef, useState } from 'react'
import { acquireWorkoutLock } from '../../data/tabs'

export type LockState = 'acquiring' | 'held' | 'elsewhere' | 'lost'

/** Exclusive control of the in-progress workout across tabs (Web Locks with fallback). */
export function useWorkoutLock(sessionId: string, enabled: boolean) {
  const [status, setStatus] = useState<{ id: string; state: LockState } | null>(null)
  const current = useRef<AbortController | null>(null)
  const heldSession = useRef<string | null>(null)

  const acquire = useCallback(
    async (steal: boolean) => {
      current.current?.abort()
      heldSession.current = null
      const request = new AbortController()
      current.current = request
      setStatus({ id: sessionId, state: 'acquiring' })
      // StrictMode can immediately dispose and restart this effect in development.
      await Promise.resolve()
      if (request.signal.aborted) return
      let lost = false
      const lock = await acquireWorkoutLock(sessionId, {
        steal,
        signal: request.signal,
        onLost: () => {
          lost = true
          if (!request.signal.aborted) {
            heldSession.current = null
            setStatus({ id: sessionId, state: 'lost' })
          }
        },
      })
      if (!request.signal.aborted && !lost) {
        heldSession.current = lock ? sessionId : null
        setStatus({ id: sessionId, state: lock ? 'held' : 'elsewhere' })
      }
    },
    [sessionId],
  )

  useEffect(() => {
    if (enabled) void acquire(false)
    else setStatus(null)
    return () => {
      current.current?.abort()
      current.current = null
      heldSession.current = null
    }
  }, [enabled, acquire])

  const takeOver = useCallback(() => {
    if (enabled) void acquire(true)
  }, [enabled, acquire])

  // Toast callbacks can outlive the runner render that created them.
  const isOwner = useCallback(() => heldSession.current === sessionId, [sessionId])

  return {
    state: enabled && status?.id === sessionId ? status.state : 'acquiring',
    takeOver,
    isOwner,
  }
}

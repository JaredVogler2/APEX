import { useCallback, useEffect, useRef, useState } from 'react'
import { acquireWorkoutLock, type WorkoutLock } from '../../data/tabs'

export type LockState = 'acquiring' | 'held' | 'elsewhere' | 'lost'

/** Exclusive control of the in-progress workout across tabs (Web Locks with fallback). */
export function useWorkoutLock(
  sessionId: string,
  enabled: boolean,
): { state: LockState; takeOver: () => void } {
  const [state, setState] = useState<LockState>('acquiring')
  const lockRef = useRef<WorkoutLock | null>(null)

  const acquire = useCallback(
    async (steal: boolean) => {
      const lock = await acquireWorkoutLock(sessionId, { steal, onLost: () => setState('lost') })
      if (lock) {
        lockRef.current = lock
        setState('held')
      } else {
        setState('elsewhere')
      }
    },
    [sessionId],
  )

  useEffect(() => {
    if (!enabled) return
    void acquire(false)
    return () => {
      lockRef.current?.release()
      lockRef.current = null
    }
  }, [enabled, acquire])

  const takeOver = useCallback(() => {
    void acquire(true)
  }, [acquire])

  return { state: enabled ? state : 'held', takeOver }
}

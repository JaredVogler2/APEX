/**
 * Cross-tab coordination. Live data already syncs through Dexie; this module covers what must be
 * exclusive: only one tab drives an in-progress workout (Web Locks, with a best-effort
 * BroadcastChannel fallback), plus broadcast notices (mode changes, full reset).
 */
export type TabMessage =
  | { type: 'mode-changed'; mode: 'real' | 'demo' }
  | { type: 'data-reset' }
  | { type: 'workout-claimed'; tabId: string; sessionId: string }

const CHANNEL = 'apex'
export const TAB_ID = (() => {
  try {
    return crypto.randomUUID()
  } catch {
    return `tab-${Math.random().toString(36).slice(2)}`
  }
})()

let channel: BroadcastChannel | null = null
function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null
  if (!channel) channel = new BroadcastChannel(CHANNEL)
  return channel
}

export function postTabMessage(msg: TabMessage): void {
  try {
    getChannel()?.postMessage(msg)
  } catch {
    /* closed */
  }
}

export function onTabMessage(fn: (msg: TabMessage) => void): () => void {
  const ch = getChannel()
  if (!ch) return () => {}
  const handler = (e: MessageEvent<TabMessage>) => fn(e.data)
  ch.addEventListener('message', handler)
  return () => ch.removeEventListener('message', handler)
}

export interface WorkoutLock {
  readonly sessionId: string
  release(): void
}

const LOCK_NAME = 'apex-active-workout'

/**
 * Acquire exclusive control of the active workout. `steal` takes it from another tab, which is
 * notified through `onLost`. Returns null when another tab holds it and steal is false.
 */
export async function acquireWorkoutLock(
  sessionId: string,
  opts: { steal?: boolean; onLost?: () => void } = {},
): Promise<WorkoutLock | null> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  if (!locks) {
    postTabMessage({ type: 'workout-claimed', tabId: TAB_ID, sessionId })
    const off = onTabMessage((m) => {
      if (m.type === 'workout-claimed' && m.tabId !== TAB_ID) {
        off()
        opts.onLost?.()
      }
    })
    return { sessionId, release: off }
  }
  return new Promise<WorkoutLock | null>((resolve) => {
    let releaseFn: () => void = () => {}
    const held = new Promise<void>((r) => {
      releaseFn = r
    })
    const options: LockOptions = opts.steal ? { steal: true } : { ifAvailable: true }
    locks
      .request(LOCK_NAME, options, async (lock) => {
        if (!lock) {
          resolve(null)
          return
        }
        postTabMessage({ type: 'workout-claimed', tabId: TAB_ID, sessionId })
        resolve({ sessionId, release: releaseFn })
        await held
      })
      .catch(() => {
        // AbortError: another tab stole the lock.
        opts.onLost?.()
      })
  })
}

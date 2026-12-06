/**
 * Cross-tab coordination. Live data already syncs through Dexie; this module covers what must be
 * exclusive: only one tab drives an in-progress workout (Web Locks, with a best-effort
 * BroadcastChannel fallback), plus broadcast notices (mode changes, full reset).
 */
export type TabMessage =
  | { type: 'mode-changed'; mode: 'real' | 'demo' }
  | { type: 'data-reset' }
  | { type: 'workout-probe' | 'workout-claimed'; tabId: string; sessionId: string }
  | { type: 'workout-busy'; tabId: string; requester: string }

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
  try {
    if (!channel) channel = new BroadcastChannel(CHANNEL)
  } catch {
    return null
  }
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

interface LockRequest {
  steal?: boolean
  signal?: AbortSignal
  onLost?: () => void
}

// BroadcastChannel has no atomic lock operation. Let a responding holder reject an
// ordinary request, and break simultaneous probes deterministically by tab ID.
function acquireBroadcastLock(sessionId: string, opts: LockRequest): Promise<WorkoutLock | null> {
  return new Promise((resolve) => {
    let held = false
    let timer: ReturnType<typeof setTimeout> | undefined
    function release() {
      clearTimeout(timer)
      off()
      opts.signal?.removeEventListener('abort', release)
      resolve(null)
    }
    const off = onTabMessage((m) => {
      if (m.type === 'workout-probe' && m.tabId !== TAB_ID && (held || TAB_ID < m.tabId)) {
        postTabMessage({ type: 'workout-busy', tabId: TAB_ID, requester: m.tabId })
      } else if (!held && m.type === 'workout-busy' && m.requester === TAB_ID) {
        release()
      } else if (m.type === 'workout-claimed' && m.tabId !== TAB_ID) {
        release()
        if (held) opts.onLost?.()
      }
    })
    function claim() {
      held = true
      postTabMessage({ type: 'workout-claimed', tabId: TAB_ID, sessionId })
      resolve({ sessionId, release })
    }
    opts.signal?.addEventListener('abort', release, { once: true })
    if (opts.steal || !getChannel()) claim()
    else {
      postTabMessage({ type: 'workout-probe', tabId: TAB_ID, sessionId })
      timer = setTimeout(claim, 200)
    }
  })
}

/**
 * Acquire exclusive control of the active workout. Aborting the signal disposes both a
 * pending request and an acquired lock. Only an explicit takeover displaces a holder.
 */
export async function acquireWorkoutLock(
  sessionId: string,
  opts: LockRequest = {},
): Promise<WorkoutLock | null> {
  if (opts.signal?.aborted) return null
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  if (!locks) return acquireBroadcastLock(sessionId, opts)
  return new Promise<WorkoutLock | null>((resolve) => {
    let acquired = false
    let finish: () => void
    const held = new Promise<void>((done) => {
      finish = done
    })
    function release() {
      acquired = false
      opts.signal?.removeEventListener('abort', release)
      finish()
      resolve(null)
    }
    opts.signal?.addEventListener('abort', release, { once: true })
    const options: LockOptions = opts.steal ? { steal: true } : { ifAvailable: true }
    locks
      .request(LOCK_NAME, options, (lock) => {
        if (!lock || opts.signal?.aborted) {
          release()
          return
        }
        acquired = true
        postTabMessage({ type: 'workout-claimed', tabId: TAB_ID, sessionId })
        resolve({ sessionId, release })
        return held
      })
      .catch(() => {
        if (acquired) opts.onLost?.()
        release()
      })
  })
}

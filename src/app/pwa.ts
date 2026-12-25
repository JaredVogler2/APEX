/**
 * A new service worker waits for the user to accept the update. The UI offers installation when
 * no workout is running or when it is paused. The page reloads when the new worker takes control.
 */
type Listener = (state: UpdateState) => void
export interface UpdateState {
  updateReady: boolean
  /** False while the shell is being prepared, null when offline storage is unavailable. */
  offlineReady: boolean | null
}

let state: UpdateState = { updateReady: false, offlineReady: false }
let waiting: ServiceWorker | null = null
const listeners = new Set<Listener>()
let reloadOnControllerChange = false

function set(next: Partial<UpdateState>) {
  state = { ...state, ...next }
  listeners.forEach((l) => l(state))
}

export function subscribeUpdate(l: Listener): () => void {
  listeners.add(l)
  l(state)
  return () => listeners.delete(l)
}

export function getUpdateState(): UpdateState {
  return state
}

export function applyUpdate(): void {
  if (!waiting) return
  reloadOnControllerChange = true
  waiting.postMessage({ type: 'SKIP_WAITING' })
}

/** Minutes to wait before trying again when the offline copy could not be completed. */
const RETRY_AFTER_MIN = [1, 5, 15]

export async function registerServiceWorker(): Promise<void> {
  if (
    !import.meta.env.PROD ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator)
  ) {
    set({ offlineReady: null })
    return
  }
  let reg: ServiceWorkerRegistration | null = null
  let failures = 0
  // A connection that drops during the first download: carry on later with what is missing.
  function incomplete() {
    const min = RETRY_AFTER_MIN[failures++]
    set({ offlineReady: min === undefined ? null : false })
    if (min !== undefined) setTimeout(() => void start(), min * 60_000)
  }
  const updateWaits = (sw: ServiceWorker) => {
    waiting = sw
    set({ updateReady: true })
  }
  async function start() {
    try {
      const now = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      reg = now
      const track = (sw: ServiceWorker | null) => {
        if (!sw) return
        const sync = () => {
          if (sw.state === 'installed') {
            if (navigator.serviceWorker.controller) updateWaits(now.waiting ?? sw)
            else set({ offlineReady: true })
          }
          if (sw.state === 'redundant' && !now.active) incomplete()
        }
        sw.addEventListener('statechange', sync)
        sync()
      }
      if (now.waiting && navigator.serviceWorker.controller) updateWaits(now.waiting)
      if (now.active) set({ offlineReady: true })
      // A page that was loading while the worker took over, or that was force-reloaded, is outside its
      // care: without signal the next screen would not open. Ask to be taken in.
      if (now.active && !navigator.serviceWorker.controller) now.active.postMessage({ type: 'CLAIM' })
      track(now.installing)
      now.addEventListener('updatefound', () => track(now.installing))
    } catch (e) {
      // Blocked by the browser's settings stays blocked; a lost connection comes back.
      if (e instanceof DOMException && e.name === 'SecurityError') set({ offlineReady: null })
      else incomplete()
    }
  }
  try {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (navigator.serviceWorker.controller) set({ offlineReady: true })
      if (reloadOnControllerChange) window.location.reload()
      else if (reg?.waiting) updateWaits(reg.waiting)
    })
    const check = () => {
      if (document.visibilityState === 'visible' && navigator.onLine)
        void reg?.update().catch(() => {})
    }
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    setInterval(check, 60 * 60 * 1000)
  } catch {
    set({ offlineReady: null })
    return
  }
  await start()
}

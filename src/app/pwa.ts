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

export async function registerServiceWorker(): Promise<void> {
  if (
    !import.meta.env.PROD ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator)
  ) {
    set({ offlineReady: null })
    return
  }
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
    const track = (sw: ServiceWorker | null) => {
      if (!sw) return
      const sync = () => {
        if (sw.state === 'installed') {
          if (navigator.serviceWorker.controller) {
            waiting = reg.waiting ?? sw
            set({ updateReady: true })
          } else {
            set({ offlineReady: true })
          }
        }
        if (sw.state === 'redundant' && !reg.active) set({ offlineReady: null })
      }
      sw.addEventListener('statechange', sync)
      sync()
    }
    if (reg.waiting && navigator.serviceWorker.controller) {
      waiting = reg.waiting
      set({ updateReady: true })
    }
    if (reg.active) set({ offlineReady: true })
    track(reg.installing)
    reg.addEventListener('updatefound', () => track(reg.installing))
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (navigator.serviceWorker.controller) set({ offlineReady: true })
      if (reloadOnControllerChange) window.location.reload()
    })
    const check = () => {
      if (document.visibilityState === 'visible' && navigator.onLine)
        void reg.update().catch(() => {})
    }
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    setInterval(check, 60 * 60 * 1000)
  } catch {
    set({ offlineReady: null })
  }
}

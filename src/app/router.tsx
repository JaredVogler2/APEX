/**
 * Minimal typed history router. Routes are parsed from the pathname; unknown paths render the
 * not-found screen. Route params are validated (IDs must match the ID pattern) so deep links
 * (QR/NFC tags) cannot inject arbitrary values.
 */
import {
  useSyncExternalStore,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { ID_RE } from '../domain/ids/ids'

export type Route =
  | { name: 'home' }
  | { name: 'onboarding' }
  | { name: 'train' }
  | { name: 'session'; id: string }
  | { name: 'session-review'; id: string }
  | { name: 'weekly-review' }
  | { name: 'paper' }
  | { name: 'history' }
  | { name: 'plan' }
  | { name: 'plan-changes' }
  | { name: 'goals' }
  | { name: 'goal'; id: string }
  | { name: 'exercises' }
  | { name: 'exercise'; id: string }
  | { name: 'progress' }
  | { name: 'weak-links' }
  | { name: 'muscle-map' }
  | { name: 'strength-balance' }
  | { name: 'lift'; key: string }
  | { name: 'body' }
  | { name: 'plateau' }
  | { name: 'resilience' }
  | { name: 'lab' }
  | { name: 'coach' }
  | { name: 'coach-thread'; id: string }
  | { name: 'settings' }
  | { name: 'settings-section'; section: SettingsSection }
  | { name: 'tag'; id: string }
  | { name: 'not-found'; path: string }

export const SETTINGS_SECTIONS = [
  'profile',
  'goals',
  'equipment',
  'display',
  'data',
  'ai',
  'privacy',
  'labs',
  'about',
  'restrictions',
] as const
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]

const LIFT_KEY_RE = /^[a-z0-9][a-z0-9:._|-]{0,160}$/i

function decode(seg: string | undefined): string | null {
  if (seg === undefined) return null
  try {
    return decodeURIComponent(seg)
  } catch {
    return null
  }
}

export function parseRoute(pathname: string): Route {
  const parts = pathname.split('/').filter(Boolean)
  const [a, b, c] = parts
  const id = decode(b)
  const validId = id !== null && ID_RE.test(id)
  switch (a) {
    case undefined:
      return { name: 'home' }
    case 'onboarding':
      return { name: 'onboarding' }
    case 'train':
      if (b === undefined) return { name: 'train' }
      if (b === 'paper' && c === undefined) return { name: 'paper' }
      if (b === 'history') return { name: 'history' }
      if (b === 'plan' && c === undefined) return { name: 'plan' }
      if (b === 'plan' && c === 'changes') return { name: 'plan-changes' }
      break
    case 'session':
      if (validId && c === undefined) return { name: 'session', id: id! }
      if (validId && c === 'review') return { name: 'session-review', id: id! }
      break
    case 'review':
      if (b === undefined) return { name: 'weekly-review' }
      break
    case 'goals':
      if (b === undefined) return { name: 'goals' }
      if (validId && c === undefined) return { name: 'goal', id: id! }
      break
    case 'exercises':
      if (b === undefined) return { name: 'exercises' }
      if (validId) return { name: 'exercise', id: id! }
      break
    case 'progress':
      if (b === undefined) return { name: 'progress' }
      if (b === 'investigate' && c === undefined) return { name: 'weak-links' }
      if (b === 'muscles' && c === undefined) return { name: 'muscle-map' }
      if (b === 'balance' && c === undefined) return { name: 'strength-balance' }
      if (b === 'body') return { name: 'body' }
      if (b === 'plateau') return { name: 'plateau' }
      if (b === 'lift' && c !== undefined) {
        const key = decode(c)
        if (key !== null && LIFT_KEY_RE.test(key)) return { name: 'lift', key }
      }
      break
    case 'resilience':
      if (b === undefined) return { name: 'resilience' }
      break
    case 'lab':
      if (b === undefined) return { name: 'lab' }
      break
    case 'coach':
      if (b === undefined) return { name: 'coach' }
      if (validId) return { name: 'coach-thread', id: id! }
      break
    case 'settings':
      if (b === undefined) return { name: 'settings' }
      if ((SETTINGS_SECTIONS as readonly string[]).includes(b))
        return { name: 'settings-section', section: b as SettingsSection }
      break
    case 't':
      if (validId && c === undefined) return { name: 'tag', id: id! }
      break
  }
  return { name: 'not-found', path: pathname.slice(0, 200) }
}

export function href(route: Route): string {
  const e = encodeURIComponent
  switch (route.name) {
    case 'home':
      return '/'
    case 'onboarding':
      return '/onboarding'
    case 'train':
      return '/train'
    case 'paper':
      return '/train/paper'
    case 'history':
      return '/train/history'
    case 'plan':
      return '/train/plan'
    case 'plan-changes':
      return '/train/plan/changes'
    case 'session':
      return `/session/${e(route.id)}`
    case 'session-review':
      return `/session/${e(route.id)}/review`
    case 'weekly-review':
      return '/review'
    case 'goals':
      return '/goals'
    case 'goal':
      return `/goals/${e(route.id)}`
    case 'exercises':
      return '/exercises'
    case 'exercise':
      return `/exercises/${e(route.id)}`
    case 'progress':
      return '/progress'
    case 'weak-links':
      return '/progress/investigate'
    case 'muscle-map':
      return '/progress/muscles'
    case 'strength-balance':
      return '/progress/balance'
    case 'lift':
      return `/progress/lift/${e(route.key)}`
    case 'body':
      return '/progress/body'
    case 'plateau':
      return '/progress/plateau'
    case 'resilience':
      return '/resilience'
    case 'lab':
      return '/lab'
    case 'coach':
      return '/coach'
    case 'coach-thread':
      return `/coach/${e(route.id)}`
    case 'settings':
      return '/settings'
    case 'settings-section':
      return `/settings/${route.section}`
    case 'tag':
      return `/t/${e(route.id)}`
    case 'not-found':
      return route.path
  }
}

const listeners = new Set<() => void>()
function emit() {
  listeners.forEach((l) => l())
}
if (typeof window !== 'undefined') window.addEventListener('popstate', emit)

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
const getPath = () => (typeof window === 'undefined' ? '/' : window.location.pathname)

export function usePathname(): string {
  return useSyncExternalStore(subscribe, getPath, () => '/')
}

export function useRoute(): Route {
  return parseRoute(usePathname())
}

function depth(): number {
  const d = (window.history.state as { apexDepth?: unknown } | null)?.apexDepth
  return typeof d === 'number' ? d : 0
}

export function navigate(to: string | Route, opts: { replace?: boolean } = {}): void {
  const path = typeof to === 'string' ? to : href(to)
  if (path === window.location.pathname + window.location.search) return
  const state = { apexDepth: depth() + (opts.replace ? 0 : 1) }
  if (opts.replace) window.history.replaceState(state, '', path)
  else window.history.pushState(state, '', path)
  window.scrollTo({ top: 0 })
  emit()
}

/** Goes back within the app when possible, otherwise replaces with the fallback route. */
export function back(fallback: Route = { name: 'home' }): void {
  if (depth() > 0) window.history.back()
  else navigate(fallback, { replace: true })
}

export function Link({
  to,
  children,
  onClick,
  replace,
  ...rest
}: {
  to: Route | string
  children: ReactNode
  replace?: boolean
} & AnchorHTMLAttributes<HTMLAnchorElement>) {
  const path = typeof to === 'string' ? to : href(to)
  return (
    <a
      href={path}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e)
        if (
          e.defaultPrevented ||
          e.button !== 0 ||
          e.metaKey ||
          e.ctrlKey ||
          e.shiftKey ||
          e.altKey
        )
          return
        e.preventDefault()
        navigate(to, replace ? { replace } : {})
      }}
      {...rest}
    >
      {children}
    </a>
  )
}

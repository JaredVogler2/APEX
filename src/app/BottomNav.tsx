import { cx } from '../ui/cx'
import { Icon, type IconName } from '../ui/Icon'
import { Link, type Route } from './router'

export type Tab = 'home' | 'train' | 'progress' | 'coach' | 'settings'

const TABS: { tab: Tab; label: string; icon: IconName; to: Route }[] = [
  { tab: 'home', label: 'Home', icon: 'house', to: { name: 'home' } },
  { tab: 'train', label: 'Train', icon: 'dumbbell', to: { name: 'train' } },
  { tab: 'progress', label: 'Progress', icon: 'chartLine', to: { name: 'progress' } },
  { tab: 'coach', label: 'Coach', icon: 'messageCircle', to: { name: 'coach' } },
  { tab: 'settings', label: 'Settings', icon: 'settings', to: { name: 'settings' } },
]

export function tabForRoute(route: Route): Tab | null {
  switch (route.name) {
    case 'home':
      return 'home'
    case 'train':
    case 'paper':
    case 'history':
    case 'plan':
    case 'session-review':
    case 'exercises':
    case 'exercise':
    case 'resilience':
    case 'tag':
      return 'train'
    case 'progress':
    case 'goals':
    case 'goal':
    case 'weak-links':
    case 'muscle-map':
    case 'strength-balance':
    case 'lift':
    case 'body':
    case 'plateau':
    case 'lab':
      return 'progress'
    case 'coach':
    case 'coach-thread':
    case 'weekly-review':
      return 'coach'
    case 'settings':
    case 'settings-section':
      return 'settings'
    default:
      return null
  }
}

export function BottomNav({ active }: { active: Tab | null }) {
  return (
    <nav
      aria-label="Main"
      className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/92 backdrop-blur-md lg:hidden"
    >
      <ul className="mx-auto flex h-[var(--nav-h)] max-w-xl items-stretch justify-around">
        {TABS.map((t) => {
          const on = t.tab === active
          return (
            <li key={t.tab} className="flex-1">
              <Link
                to={t.to}
                aria-current={on ? 'page' : undefined}
                className={cx(
                  'flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors',
                  on ? 'text-accent-ink' : 'text-text-3 hover:text-text-2',
                )}
              >
                <span
                  className={cx(
                    'flex h-8 w-12 items-center justify-center rounded-[10px] transition-colors',
                    on && 'bg-accent-soft text-accent-ink ring-1 ring-inset ring-accent-ink/20',
                  )}
                >
                  <Icon name={t.icon} size={22} strokeWidth={on ? 2.4 : 2} />
                </span>
                {t.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

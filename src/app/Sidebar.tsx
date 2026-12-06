import styles from './Sidebar.module.css'
import { BrandLockup } from '../ui/Brand'
import { cx } from '../ui/cx'
import { Icon, type IconName } from '../ui/Icon'
import { Link, type Route } from './router'
import type { Tab } from './BottomNav'
import { useFlag } from './useFlag'

const ITEMS: { tab: Tab | 'exercises' | 'history' | 'resilience'; label: string; icon: IconName; to: Route }[] = [
  { tab: 'home', label: 'Home', icon: 'house', to: { name: 'home' } },
  { tab: 'train', label: 'Train', icon: 'dumbbell', to: { name: 'train' } },
  { tab: 'progress', label: 'Progress', icon: 'chartLine', to: { name: 'progress' } },
  { tab: 'exercises', label: 'Exercise library', icon: 'bookOpen', to: { name: 'exercises' } },
  { tab: 'resilience', label: 'Resilience', icon: 'heartPulse', to: { name: 'resilience' } },
  { tab: 'history', label: 'History', icon: 'calendarDays', to: { name: 'history' } },
  { tab: 'coach', label: 'Coach', icon: 'sparkles', to: { name: 'coach' } },
  { tab: 'settings', label: 'Settings', icon: 'settings', to: { name: 'settings' } },
]

/** Desktop navigation (≥ 1024 px). Mobile keeps the bottom tab bar. */
export function Sidebar({ active, routeName }: { active: Tab | null; routeName: Route['name'] }) {
  const [lab] = useFlag('lab')
  const items = lab
    ? [...ITEMS.slice(0, 5), { tab: 'lab' as const, label: 'Strength lab', icon: 'flaskConical' as const, to: { name: 'lab' } as Route }, ...ITEMS.slice(5)]
    : ITEMS
  return (
    <aside className={`fixed inset-y-0 left-0 z-30 hidden w-64 flex-col lg:flex ${styles.sidebar}`}>
      <div className={styles.brand}>
        <BrandLockup tone="light" signature={false} />
      </div>
      <nav aria-label="Main" className={styles.nav}>
        {items.map((it) => {
          // Routes with their own sidebar entry win over the tab they live under on mobile.
          const own: Partial<Record<(typeof items)[number]['tab'], readonly Route['name'][]>> = {
            exercises: ['exercises', 'exercise'],
            history: ['history'],
            resilience: ['resilience'],
            lab: ['lab'],
          }
          const claimed = Object.values(own).some((names) => names!.includes(routeName))
          const on = own[it.tab] ? own[it.tab]!.includes(routeName) : !claimed && it.tab === active
          return (
            <Link
              key={it.label}
              to={it.to}
              aria-current={on ? 'page' : undefined}
              className={cx(
                styles.item,
                on && styles.current,
                it.tab === 'settings' && styles.settings,
              )}
            >
              <Icon name={it.icon} size={20} />
              {it.label}
            </Link>
          )
        })}
      </nav>
    </aside>
  )
}

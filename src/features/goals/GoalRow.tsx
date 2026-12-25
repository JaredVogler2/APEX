import { Link } from '../../app/router'
import type { GoalView } from '../../domain/goals/board'
import { goalNumbers, goalOutlook, stateBadge } from '../../domain/goals/words'
import type { LocalDate } from '../../domain/time/time'
import type { MassUnit } from '../../domain/units/mass'
import { Icon, type IconName } from '../../ui/Icon'
import { Badge } from '../../ui/primitives'

export const GOAL_ICON: Record<GoalView['goal']['kind'], IconName> = { total: 'trophy', lift: 'target', bodyweight: 'scale', muscle: 'dumbbell', tendon: 'link', consistency: 'calendarDays' }

const pct = (x: number) => `${Math.max(0, Math.min(1, x)) * 100}%`

/** How far along: confirmed singles are solid, the estimate behind them is lighter. A weekly goal shows this week. */
export function GoalBar({ view: v, className = 'h-2' }: { view: GoalView; className?: string }) {
  const target = v.habit ? v.wanted : v.goal.targetKg
  const solid = v.habit ? v.thisWeek : (v.status.achievedKg ?? 0)
  const estimate = v.habit ? 0 : (v.nowKg ?? 0)
  return (
    <span aria-hidden className={`relative block w-full overflow-hidden rounded-full bg-surface-3 ${className}`}>
      <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: pct(estimate / target), background: 'color-mix(in srgb, var(--accent-bright) 45%, var(--surface-3))' }} />
      <span className={`absolute inset-y-0 left-0 rounded-full ${solid >= target ? 'bg-good' : 'bg-accent-bright'}`} style={{ width: pct(solid / target) }} />
    </span>
  )
}

/** One goal in a list: where it stands and what to expect, with everything else a tap away. */
export function GoalRow({ view: v, unit, asOf }: { view: GoalView; unit: MassUnit; asOf: LocalDate }) {
  const badge = stateBadge(v)
  return (
    <Link to={{ name: 'goal', id: v.goal.id }} className="flex items-center gap-3 px-4 py-3" data-testid="goal-row">
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2 font-semibold">
            <Icon name={GOAL_ICON[v.goal.kind]} size={17} className="shrink-0 text-accent-ink" />
            <span className="min-w-0">{v.goal.title}</span>
          </span>
          <Badge tone={badge.tone} className="shrink-0 whitespace-nowrap">{badge.text}</Badge>
        </span>
        <span className="num mt-1 block text-[14px]">{goalNumbers(v, unit)}</span>
        <GoalBar view={v} className="my-1.5 h-2" />
        <span className="block text-pretty text-[13px] text-text-2">{goalOutlook(v, asOf)}</span>
      </span>
      <Icon name="chevronRight" size={18} className="shrink-0 text-text-3" />
    </Link>
  )
}

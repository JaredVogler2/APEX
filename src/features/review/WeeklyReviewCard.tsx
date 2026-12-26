import { Link } from '../../app/router'
import type { PlannerState } from '../../app/usePlanner'
import { useWeeklyReview } from '../../app/weeklyReview'
import { weekRange } from '../../domain/review/words'
import { Icon } from '../../ui/Icon'
import { Badge, Skeleton } from '../../ui/primitives'

/** The way in from the Coach tab: which week, and what its review comes to. */
export function WeeklyReviewCard({ planner }: { planner: PlannerState | null }) {
  const weekly = useWeeklyReview(planner)
  if (!weekly) return <Skeleton className="mt-2 h-24" />
  const { review, unread } = weekly
  return (
    <Link to={{ name: 'weekly-review' }} className="card mt-2 flex items-center gap-3 p-4" data-testid="weekly-review-card">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-ink">
        <Icon name="clipboardCheck" size={22} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[17px] font-bold">Weekly review</span>
          {unread ? <Badge tone="accent">New</Badge> : null}
        </span>
        <span className="mt-0.5 block text-[14px] text-text-2">
          {review.started ? <><span className="num">{weekRange(review.week)}</span> · {review.title}</> : 'Your first one comes after your first week of training.'}
        </span>
      </span>
      <Icon name="chevronRight" size={18} className="shrink-0 text-text-3" />
    </Link>
  )
}

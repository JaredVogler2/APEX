import { useState } from 'react'
import { useProfile } from '../../app/db-context'
import { newGoal, type GoalDraft } from '../../app/goalActions'
import { Link } from '../../app/router'
import { useDashboard } from '../../app/useDashboard'
import { useGoals } from '../../app/useGoals'
import type { PlannerState } from '../../app/usePlanner'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { SectionTitle, Skeleton } from '../../ui/primitives'
import { GoalIdeaCard } from './GoalIdeas'
import { GoalRow } from './GoalRow'
import { GoalSheet } from './GoalSheet'

const SHOWN = 3
const ALL = 99

/** Goals on Home and Progress: how each one is going, in the athlete's order. Progress shows them all. */
export function GoalsCard({ planner, all = false }: { planner: PlannerState | null; all?: boolean }) {
  const profile = useProfile()
  const dash = useDashboard()
  const goals = useGoals(planner)
  const [draft, setDraft] = useState<GoalDraft | null>(null)
  const unit = profile?.unitSystem ?? 'lb'
  const views = goals?.views ?? []
  const shown = views.slice(0, all ? ALL : SHOWN)
  const idea = goals?.ideas[0]
  const link = (
    <Link to={{ name: 'goals' }} className="inline-flex min-h-11 items-center text-[14px] font-semibold text-accent-ink">
      {views.length > shown.length ? `All ${views.length} goals` : 'All goals'}
    </Link>
  )
  return (
    <section aria-labelledby="goals-h" data-testid="goals" className={all ? undefined : 'card p-0'}>
      {all ? (
        <SectionTitle id="goals-h" action={link}>Goals</SectionTitle>
      ) : (
        <div className="flex items-center justify-between gap-3 px-4 pt-2.5">
          <h2 id="goals-h" className="text-[17px] font-bold">Goals</h2>
          {link}
        </div>
      )}
      {!goals || !dash ? (
        <div className={all ? undefined : 'px-4 pb-4'}><Skeleton className="h-28" /></div>
      ) : shown.length ? (
        <ul className={cx('divide-y divide-[var(--line)]', all && 'card p-0')}>
          {shown.map((v) => (
            <li key={v.goal.id}><GoalRow view={v} unit={unit} asOf={dash.asOf} /></li>
          ))}
        </ul>
      ) : (
        <div className={all ? undefined : 'px-4 pb-4 pt-1'}>
          {idea ? (
            <GoalIdeaCard idea={idea} onPick={setDraft} />
          ) : (
            <div className="flex items-center justify-between gap-3">
              <p className="text-[15px] text-text-2">A goal decides what your plan puts first.</p>
              <Button size="md" variant="secondary" className="shrink-0" onClick={() => setDraft(newGoal(unit))}>Set a goal</Button>
            </div>
          )}
        </div>
      )}
      <GoalSheet draft={draft} onClose={() => setDraft(null)} planner={planner} />
    </section>
  )
}

import { useState } from 'react'
import { useDb, useProfile, useSetting } from '../../app/db-context'
import { finishGoal, newGoal, removeGoal, type GoalDraft } from '../../app/goalActions'
import { back, href, Link } from '../../app/router'
import { useDashboard } from '../../app/useDashboard'
import { useGoals } from '../../app/useGoals'
import { useTodayPlan } from '../../app/useToday'
import { setGoalStatus } from '../../data/repositories/profile'
import { SETTINGS } from '../../data/settings'
import { formatLocalDate, localDateOf } from '../../domain/time/time'
import { formatMass } from '../../domain/units/mass'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Card, EmptyState, PageHeader, SectionTitle, Skeleton } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { screenIntents } from '../../coach/intents'
import { AskApex } from '../coach/AskApex'
import { BackButton } from '../settings/SettingsPage'
import { GoalIdeaCard } from './GoalIdeas'
import { GoalRow } from './GoalRow'
import { GoalSheet } from './GoalSheet'

/** Every goal, how it is going, and what is worth setting next. */
export function GoalsScreen() {
  const profile = useProfile()
  const dash = useDashboard()
  const { state } = useTodayPlan()
  const goals = useGoals(state)
  const unit = profile?.unitSystem ?? 'lb'
  const [draft, setDraft] = useState<GoalDraft | null>(null)
  return (
    <div className="mx-auto max-w-2xl px-4 pb-12">
      <PageHeader
        title="Goals"
        subtitle="What you train for. Your plan puts these first."
        back={<BackButton label="Back" onClick={() => back({ name: 'home' })} />}
        actions={<AskApex intents={screenIntents('goals', {})} />}
      />
      {!goals || !dash ? (
        <div className="space-y-3" aria-busy>
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : (
        <>
          {goals.views.length ? (
            <ul className="card divide-y divide-[var(--line)] p-0" aria-label="Active goals">
              {goals.views.map((v) => (
                <li key={v.goal.id}><GoalRow view={v} unit={unit} asOf={dash.asOf} /></li>
              ))}
            </ul>
          ) : (
            <Card>
              <EmptyState icon="target" title="No goals yet">
                A goal decides what your plan puts first. A weight, a muscle, your tendons or simply training every week.
              </EmptyState>
            </Card>
          )}
          <Button variant="primary" size="lg" block icon="plus" className="mt-4" onClick={() => setDraft(newGoal(unit))}>
            Add goal
          </Button>
          {goals.ideas.length ? (
            <>
              <SectionTitle>Worth setting</SectionTitle>
              <div className="space-y-3">
                {goals.ideas.map((i) => <GoalIdeaCard key={i.key} idea={i} onPick={setDraft} />)}
              </div>
            </>
          ) : null}
          <SectionTitle>Body weight</SectionTitle>
          <BodyWeightGoal />
          {goals.reached.length ? <Reached goals={goals.reached} /> : null}
        </>
      )}
      <GoalSheet draft={draft} onClose={() => setDraft(null)} planner={state} />
    </div>
  )
}

const MODE = { gain: 'Gain weight', maintain: 'Keep your weight', lose: 'Lose weight' } as const

/** Set on the Body screen, together with the daily fueling it needs. */
function BodyWeightGoal() {
  const profile = useProfile()
  const dash = useDashboard()
  const [goal] = useSetting(SETTINGS.fuelingGoal)
  const unit = profile?.unitSystem ?? 'lb'
  const now = dash?.body.currentKg ?? null
  return (
    <Link to={`${href({ name: 'body' })}?tab=fueling`} className="card flex min-h-14 items-center gap-3 px-4 py-2.5">
      <Icon name="scale" size={20} className="shrink-0 text-accent-ink" />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">Bodyweight and fueling goals</span>
        <span className="num block text-[13px] text-text-2">{goal ? MODE[goal.mode] : 'Not set'}{now !== null ? ` · ${formatMass(now, unit)} now` : ''}</span>
      </span>
      <Icon name="chevronRight" size={18} className="shrink-0 text-text-3" />
    </Link>
  )
}

function Reached({ goals }: { goals: NonNullable<ReturnType<typeof useGoals>>['reached'] }) {
  const { ctx } = useDb()
  const toast = useToast()
  return (
    <>
      <SectionTitle>Reached</SectionTitle>
      <ul className="card divide-y divide-[var(--line)] p-0">
        {goals.map((g) => (
          <li key={g.id} className="flex min-h-14 items-center gap-3 px-4 py-2">
            <Icon name="badgeCheck" size={20} className="shrink-0 text-good" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{g.title}</span>
              <span className="block text-[13px] text-text-2">{formatLocalDate(localDateOf(g.updatedAt, ctx().clock.timeZone()), { withYear: true })}</span>
            </span>
            <Button
              size="sm"
              variant="ghost"
              className="min-h-11"
              onClick={async () => {
                await setGoalStatus(ctx(), g.id, 'active')
                toast({ message: 'Goal is active again.', action: { label: 'Undo', run: async () => void (await finishGoal(ctx(), g.id)) } })
              }}
            >
              Reopen
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="min-h-11"
              onClick={async () => {
                const undo = await removeGoal(ctx(), g.id)
                toast({ message: 'Goal removed.', action: { label: 'Undo', run: undo } })
              }}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
    </>
  )
}

import { useEffect, type ReactNode } from 'react'
import { useProfile } from '../../app/db-context'
import { back, Link, type Route } from '../../app/router'
import type { PlannerState } from '../../app/usePlanner'
import { useAiReadiness } from '../../app/useAi'
import { useTodayPlan } from '../../app/useToday'
import { useWeeklyReview, type WeeklyReview } from '../../app/weeklyReview'
import { exerciseName } from '../../domain/catalog/catalog'
import { CHECK_DAYS, RECORD_WEEKS } from '../../domain/goals/expectation'
import type { Limiter } from '../../domain/insights/limiters'
import { bestText, CHECK_RESULT, missedText, rangeText, tendonText, weekRange } from '../../domain/review/words'
import { LIFT_NAMES } from '../../domain/strength/goalPaths'
import { addDays, formatLocalDate } from '../../domain/time/time'
import { formatEstimate, formatMass, type MassUnit } from '../../domain/units/mass'
import { RangeBar } from '../../ui/charts'
import { Icon } from '../../ui/Icon'
import { Badge, Card, EmptyState, PageHeader, SectionTitle, Skeleton, Stat } from '../../ui/primitives'
import { Findings, HowSure, LiftNotes, RunningChanges } from '../progress/Findings'
import { BackButton } from '../settings/SettingsPage'
import { ReviewCard } from '../train/ReviewCard'
import { SecondOpinion } from './SecondOpinion'

/** Bests shown before the rest is folded away. */
const BESTS = 4

/** The weekly review: one decision, then what it rests on. */
export function WeeklyReviewScreen() {
  const profile = useProfile()
  const { state } = useTodayPlan()
  const weekly = useWeeklyReview(state)
  const unit = profile?.unitSystem ?? 'lb'

  useEffect(() => {
    weekly?.markSeen()
  }, [weekly])

  return (
    <div className="mx-auto max-w-2xl px-4 pb-12">
      <PageHeader title="Weekly review" subtitle={weekly ? weekRange(weekly.review.week) : undefined} back={<BackButton label="Coach" onClick={() => back({ name: 'coach' })} />} />
      {!weekly || !state ? (
        <div className="space-y-3 pt-2" aria-busy>
          <Skeleton className="h-56" />
          <Skeleton className="h-40" />
        </div>
      ) : weekly.review.started ? (
        <Review review={weekly.review} planner={state} unit={unit} />
      ) : (
        <Card>
          <EmptyState icon="clipboardCheck" title="Your first review comes after your first week">
            Every week APEX looks at what you did, checks whether your lifts moved as expected and picks the one thing worth changing.
          </EmptyState>
        </Card>
      )}
    </div>
  )
}

function Review({ review, planner, unit }: { review: WeeklyReview; planner: PlannerState; unit: MassUnit }) {
  const { config } = useAiReadiness()
  const { decision, checks, answer } = review
  // What the decision shows already isn't listed again.
  const shown = decision.kind === 'review' ? [decision.change.id] : decision.kind === 'wait' ? decision.changes.map((c) => c.id) : []
  const running = review.running.filter((c) => !shown.includes(c.id))
  const settled = decision.kind === 'change' || decision.kind === 'safety' ? decision.item.key : null
  const others = answer.items.filter((x) => x.key !== settled)
  return (
    <>
      <Decision review={review} planner={planner} />
      <SecondOpinion review={review} />
      <YourWeek review={review} unit={unit} />
      {checks.length ? <Expected review={review} unit={unit} /> : null}
      <Ahead review={review} unit={unit} />
      {running.length ? (
        <>
          <SectionTitle>{shown.length ? 'Other changes you are trying' : 'Changes you are trying'}</SectionTitle>
          <RunningChanges changes={running} />
        </>
      ) : null}
      {others.length ? <Others items={others} held={decision.kind === 'wait'} /> : null}
      {config && !config.enabled ? (
        <div className="card mt-5 px-4"><NextLink to={{ name: 'settings-section', section: 'ai' }}>Get a second opinion from your own AI</NextLink></div>
      ) : null}
    </>
  )
}

/** Where a focus or an experiment gets its check. */
const CHECKED_AT: Record<string, { to: Route; label: string }> = {
  focus: { to: { name: 'weak-links' }, label: 'Check your training focus' },
  experiment: { to: { name: 'lab' }, label: 'Check your experiment' },
}

function Decision({ review, planner }: { review: WeeklyReview; planner: PlannerState }) {
  const { decision: d, title, text, due, running, answer } = review
  const safety = d.kind === 'safety'
  const elsewhere = d.kind === 'review' && !due ? (CHECKED_AT[d.change.kind] ?? null) : null
  return (
    <section aria-labelledby="decision" data-testid="weekly-decision">
      <Card as="div" className="space-y-4">
        <div>
          {d.kind === 'change' || safety ? <HowSure of={d.item} /> : null}
          <h2 id="decision" className="mt-1.5 text-[22px] font-bold leading-tight">{title}</h2>
          <p className="mt-1 text-[15px] text-text-2">{text}</p>
        </div>
        {d.kind === 'change' || safety ? <Findings item={d.item} planner={planner} running={running} first headingLevel={3} /> : null}
        {d.kind === 'review' && due ? <ReviewCard due={due} /> : null}
        {elsewhere ? <NextLink to={elsewhere.to}>{elsewhere.label}</NextLink> : null}
        {d.kind === 'review' && d.more ? <NextLink to={{ name: 'plan-changes' }}>{d.more === 1 ? 'One more is ready to check' : `${d.more} more are ready to check`}</NextLink> : null}
        {d.kind === 'wait' ? <RunningChanges changes={d.changes} /> : null}
        {d.kind === 'steady' || d.kind === 'trying' || d.kind === 'learning' ? <LiftNotes answer={answer} /> : null}
      </Card>
    </section>
  )
}

const NextLink = ({ to, children }: { to: Route; children: ReactNode }) => (
  <Link to={to} className="flex min-h-11 items-center justify-between gap-2 text-[15px] font-semibold text-accent-ink">
    {children}
    <Icon name="chevronRight" size={16} className="shrink-0" />
  </Link>
)

function YourWeek({ review: { week }, unit }: { review: WeeklyReview; unit: MassUnit }) {
  const { workouts, planned, minutes, sets, usualSets, repsLeft, lighter, bests } = week
  if (!workouts.length)
    return (
      <>
        <SectionTitle>Your week</SectionTitle>
        <Card as="div"><p className="text-[15px] text-text-2">No workouts from {weekRange(week)}.</p></Card>
      </>
    )
  const tendon = tendonText(week.tendonDays)
  const kg = (x: number) => formatMass(x, unit)
  return (
    <>
      <SectionTitle>Your week</SectionTitle>
      <Card as="div" data-testid="weekly-facts">
        <div className="grid grid-cols-2 gap-x-4 gap-y-4">
          <Stat label="Workouts" value={planned === null ? workouts.length : `${workouts.length} of ${planned}`} sub={minutes ? `${minutes.average} minutes${workouts.length > 1 ? ' on average' : ''}` : undefined} />
          <Stat label="Sets" value={sets} sub={lighter ? 'Your lighter week' : usualSets !== null ? `${usualSets} in a usual week` : undefined} />
          <Stat label="Reps left" value={repsLeft ? repsLeft.average.toFixed(1) : '–'} sub={repsLeft ? `Average of ${repsLeft.sets} sets` : 'Not logged'} />
          <Stat label="Tendon work" value={tendon.value} sub={tendon.sub} />
        </div>
        {bests.length ? (
          <div className="mt-4 border-t border-line pt-3">
            <h3 className="text-[15px] font-semibold">New bests</h3>
            <Bests bests={bests.slice(0, BESTS)} kg={kg} />
            {bests.length > BESTS ? (
              <details className="group">
                <summary className="flex min-h-11 cursor-pointer items-center gap-1 text-[14px] font-semibold text-text-2">
                  {bests.length - BESTS} more
                  <Icon name="chevronDown" size={16} className="transition-transform group-open:rotate-180" />
                </summary>
                <Bests bests={bests.slice(BESTS)} kg={kg} />
              </details>
            ) : null}
          </div>
        ) : null}
      </Card>
    </>
  )
}

const Bests = ({ bests, kg }: { bests: WeeklyReview['week']['bests']; kg: (x: number) => string }) => (
  <ul>
    {bests.map((b) => (
      <li key={b.exerciseId}>
        <Link to={{ name: 'session-review', id: b.sessionId }} className="flex min-h-12 items-center gap-3 py-1.5" data-testid="weekly-best">
          <Icon name="trophy" size={18} className="shrink-0 text-accent-ink" />
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold">{exerciseName(b.exerciseId)}</span>
            <span className="num block text-[14px] text-text-2">{bestText(b, kg)}</span>
          </span>
          <Icon name="chevronRight" size={16} className="shrink-0 text-text-3" />
        </Link>
      </li>
    ))}
  </ul>
)

function Expected({ review: { checks, record, attendance }, unit }: { review: WeeklyReview; unit: MassUnit }) {
  const est = (kg: number) => formatEstimate(kg, unit)
  const missed = checks.some((c) => c.result === 'below') ? missedText(attendance) : null
  return (
    <>
      <SectionTitle>Did it go as expected?</SectionTitle>
      <Card as="div" className="space-y-4" data-testid="weekly-checks">
        <p className="text-[14px] text-text-2">
          Your estimated maxes today, next to what your log from {formatLocalDate(checks[0]!.from)} gave reason to expect. About 8 in 10 land inside the band.
        </p>
        <ul className="space-y-4">
          {checks.map((c) => (
            <li key={c.lift}>
              <div className="flex min-h-7 items-center justify-between gap-3">
                <h3 className="text-[16px] font-semibold">{LIFT_NAMES[c.lift]}</h3>
                {c.result === 'as-expected' ? null : <Badge tone={c.result === 'above' ? 'good' : 'warn'}>{CHECK_RESULT[c.result]}</Badge>}
              </div>
              <p className="num mb-2 text-[14px] text-text-2">
                {est(c.nowKg)} now. Expected about {est(c.kg)}<span className="sr-only">, most likely {rangeText(c, est)}</span>.
              </p>
              <RangeBar value={c.nowKg} low={c.low} high={c.high} format={est} tone={c.result === 'below' ? 'warn' : 'accent'} />
            </li>
          ))}
        </ul>
        {missed ? <p className="text-[14px]">{missed}</p> : null}
        {record ? <p className="num text-[13px] text-text-2">Over the last {RECORD_WEEKS} weeks, {record.held} of {record.checks} landed inside the band.</p> : null}
      </Card>
    </>
  )
}

function Ahead({ review: { ahead, asOf }, unit }: { review: WeeklyReview; unit: MassUnit }) {
  const { nextDay, lighterFrom, expected } = ahead
  if (!nextDay && !lighterFrom && !expected.length) return null
  const est = (kg: number) => formatEstimate(kg, unit)
  return (
    <>
      <SectionTitle>The next four weeks</SectionTitle>
      <Card as="div" className="space-y-3" data-testid="weekly-ahead">
        {expected.length ? (
          <div>
            <p className="text-[14px] text-text-2">If you keep training as planned, expect these estimated maxes by {formatLocalDate(addDays(asOf, CHECK_DAYS))}. APEX checks itself then.</p>
            <ul className="num mt-2 divide-y divide-[var(--line)]">
              {expected.map((e) => (
                <li key={e.lift} className="flex items-baseline justify-between gap-3 py-2">
                  <span className="text-[15px] font-semibold">{LIFT_NAMES[e.lift]}</span>
                  <span className="text-right text-[15px]">
                    {est(e.kg)}
                    <span className="block text-[13px] text-text-2">{rangeText(e, est)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {nextDay || lighterFrom ? (
          <ul className="space-y-2 text-[15px]">
            {nextDay ? (
              <li className="flex items-start gap-3">
                <Icon name="calendarDays" size={18} className="mt-0.5 shrink-0 text-text-3" />
                <span>Next workout: {nextDay}</span>
              </li>
            ) : null}
            {lighterFrom ? (
              <li className="flex items-start gap-3">
                <Icon name="activity" size={18} className="mt-0.5 shrink-0 text-text-3" />
                <span>Your lighter week starts {formatLocalDate(lighterFrom)}</span>
              </li>
            ) : null}
          </ul>
        ) : null}
      </Card>
    </>
  )
}

function Others({ items, held }: { items: readonly Limiter[]; held: boolean }) {
  return (
    <>
      <SectionTitle>{held ? 'What comes after that' : 'Also worth a look'}</SectionTitle>
      <div className="card p-0">
        <ul className="divide-y divide-[var(--line)] px-4">
          {items.map((x) => (
            <li key={x.key} className="py-3" data-testid="weekly-other">
              <p className="text-[15px] font-semibold">{x.title}</p>
              <p className="mt-0.5 text-[14px] text-text-2">{x.why}</p>
            </li>
          ))}
        </ul>
        <div className="border-t border-line px-4"><NextLink to={{ name: 'progress' }}>See them all with what to do</NextLink></div>
      </div>
    </>
  )
}

import { useMemo, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../app/db-context'
import { draftOf, finishGoal, removeGoal, saveGoalDraft, type GoalDraft } from '../../app/goalActions'
import { startPlan } from '../../app/planActions'
import { back, Link, navigate } from '../../app/router'
import { useDashboard } from '../../app/useDashboard'
import { useGoals } from '../../app/useGoals'
import { useLimiters } from '../../app/useLimiters'
import type { PlannerState } from '../../app/usePlanner'
import { useTodayPlan } from '../../app/useToday'
import type { Goal } from '../../data/records'
import { screenIntents } from '../../coach/intents'
import type { Dashboard } from '../../domain/analytics/dashboard'
import { REGION_INFO } from '../../domain/body/muscleBalance'
import { exerciseName } from '../../domain/catalog/catalog'
import type { GoalView, HabitView, PlanWork, StrengthView } from '../../domain/goals/board'
import { valueAfter } from '../../domain/goals/outlook'
import { goalEffect } from '../../domain/goals/plan'
import { betterDate, forecastBasis, goalFacts, goalNumbers, goalOutlook, oddsText, shareNote, stateBadge, type Fact } from '../../domain/goals/words'
import type { Limiter } from '../../domain/insights/limiters'
import { LIFT_NAMES } from '../../domain/strength/goalPaths'
import { weeklyEstimates } from '../../domain/strength/weeklyEstimates'
import { dayNumber, formatLocalDate, formatMonth, fromDayNumber } from '../../domain/time/time'
import { formatEstimate, formatMass, fromKg, type MassUnit } from '../../domain/units/mass'
import { Button } from '../../ui/Button'
import { BarChart, TONE } from '../../ui/charts'
import { Icon } from '../../ui/Icon'
import { LineChart } from '../../ui/LineChart'
import { Badge, Card, EmptyState, PageHeader, SectionTitle, Skeleton } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { AskApex } from '../coach/AskApex'
import { LimiterAdvice } from '../progress/HoldingBack'
import { AskWeaknessCoach } from '../progress/WeaknessInvestigation'
import { BackButton } from '../settings/SettingsPage'
import { DecisionCard } from '../train/DecisionCard'
import { GoalBar } from './GoalRow'
import { GoalSheet } from './GoalSheet'

/** One goal: where it stands, where it is heading, what the plan does for it and what would help. */
export function GoalScreen({ id }: { id: string }) {
  const { db } = useDb()
  const profile = useProfile()
  const dash = useDashboard()
  const { state } = useTodayPlan()
  const goals = useGoals(state)
  const stored = useLiveQuery(() => db.goals.get(id).then((g) => g ?? null), [db, id])
  const [draft, setDraft] = useState<GoalDraft | null>(null)
  const unit = profile?.unitSystem ?? 'lb'
  const view = goals?.views.find((v) => v.goal.id === id)
  return (
    <div className="mx-auto max-w-2xl px-4 pb-12">
      {!goals || !dash || stored === undefined ? (
        <div className="safe-top space-y-3 pt-16" aria-busy>
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-40" />
          <Skeleton className="h-56" />
        </div>
      ) : !view || !stored ? (
        <>
          <PageHeader title={stored && !stored.deletedAt ? stored.title : 'Goal'} back={<Back />} />
          <Card>
            <EmptyState icon={stored?.status === 'achieved' && !stored.deletedAt ? 'badgeCheck' : 'target'} title={stored?.status === 'achieved' && !stored.deletedAt ? 'Reached' : 'This goal is gone'}>
              <Link to={{ name: 'goals' }} className="font-semibold text-accent-ink underline">All goals</Link>
            </EmptyState>
          </Card>
        </>
      ) : (
        <>
          <PageHeader
            title={view.goal.title}
            subtitle={`${goalOutlook(view, dash.asOf)}.`}
            back={<Back />}
            actions={<AskApex intents={screenIntents('goals', { stalled: view.habit ? [] : view.stalled })} />}
          />
          {view.habit ? <HabitBody view={view} planner={state} asOf={dash.asOf} unit={unit} /> : <StrengthBody view={view} stored={stored} planner={state} dash={dash} unit={unit} />}
          <Actions view={view} stored={stored} onEdit={() => setDraft(draftOf(stored))} />
        </>
      )}
      <GoalSheet draft={draft} onClose={() => setDraft(null)} planner={state} />
    </div>
  )
}

const Back = () => <BackButton label="Goals" onClick={() => back({ name: 'goals' })} />

function StrengthBody({ view: v, stored, planner, dash, unit }: { view: StrengthView; stored: Goal; planner: PlannerState | null; dash: Dashboard; unit: MassUnit }) {
  const profile = useProfile()
  const badge = stateBadge(v)
  const basis = forecastBasis(v)
  const others = (planner?.goals ?? []).flatMap((g) => (g.kind === 'total' || g.kind === 'lift' ? [g] : []))
  const other = others.find((g) => g.kind === (v.goal.kind === 'lift' ? 'total' : 'lift'))
  const share = other && v.state !== 'reached' ? shareNote(v.goal.kind === 'lift' ? v.goal : other, v.goal.kind === 'lift' ? other : v.goal, profile?.dotsCategory ?? null) : null
  return (
    <div className="space-y-4">
      <Card className="space-y-3" data-testid="goal-now">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[14px] text-text-2">{v.goal.lifts.length > 1 ? 'Estimated total now' : 'Estimated max now'}</p>
            <p className="num text-[34px] font-bold leading-tight">{v.nowKg === null ? '—' : formatEstimate(v.nowKg, unit)}</p>
          </div>
          <Badge tone={badge.tone} className="shrink-0 whitespace-nowrap">{badge.text}</Badge>
        </div>
        <GoalBar view={v} className="h-3" />
        <p className="num flex flex-wrap justify-between gap-x-4 text-[13px] text-text-2">
          <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-accent-bright" aria-hidden />Confirmed {v.status.achievedKg === null ? 'none yet' : formatMass(v.status.achievedKg, unit)}</span>
          <span>Goal {formatMass(v.goal.targetKg, unit)}</span>
        </p>
        {v.nowKg === null ? <p className="text-[14px]">{goalNumbers(v, unit)}.</p> : null}
      </Card>
      {v.outlook ? <ForecastCard view={v} dash={dash} unit={unit} basis={basis} /> : null}
      <Card><FactList facts={goalFacts(v, unit, dash.asOf).filter((f) => !/now$|^(Best c|C)onfirmed/.test(f.label))} /></Card>
      <NewDate view={v} stored={stored} />
      {share ? (
        <Card className="flex gap-3 text-[14px]">
          <Icon name="info" size={19} className="mt-0.5 shrink-0 text-info" />
          <p>{share}</p>
        </Card>
      ) : null}
      <WhatHelps view={v} planner={planner} />
      {v.goal.kind === 'total' || v.goal.window.kind === 'same-day' ? <ByLift view={v} dash={dash} unit={unit} /> : null}
      <InPlan work={v.inPlan} what="its lifts" />
      <p className="px-1 text-[13px] text-text-2">
        Reached by completed singles you confirmed as meeting your standard{v.goal.window.kind === 'same-day' ? ', all on the same day' : ` in the last ${v.goal.window.days} days`}. Max testing is never required.
      </p>
      {v.state !== 'reached' ? <AskWeaknessCoach goalId={v.goal.id} /> : null}
    </div>
  )
}

/** A date that has passed or is out of reach: one tap moves it to the day with even odds. */
function NewDate({ view: v, stored }: { view: StrengthView; stored: Goal }) {
  const { ctx } = useDb()
  const on = betterDate(v)
  if (!on) return null
  const day = formatLocalDate(on, { withYear: true })
  const old = formatLocalDate(v.goal.targetDate!, { withYear: true })
  return (
    <DecisionCard
      testId="goal-new-date"
      title={`Move the date to ${day}?`}
      detail={`${v.state === 'date-passed' ? `Your date was ${old}.` : `By ${old} it is ${oddsText(v.pace!.date!.chance)} likely.`} By ${day} it is about as likely as not.`}
      yes={{ label: 'Move the date', done: `The date is now ${day}.`, run: async () => (await saveGoalDraft(ctx(), { ...draftOf(stored), targetDate: on })).undo }}
    />
  )
}

/** The weeks behind and the weeks ahead on one axis: the estimate, the expected path with its likely range, and the goal. */
function ForecastCard({ view: v, dash, unit, basis }: { view: StrengthView; dash: Dashboard; unit: MassUnit; basis: string | null }) {
  const today = dayNumber(dash.asOf)
  const chart = useMemo(() => {
    const y = (kg: number) => fromKg(kg, unit)
    const lifts = v.goal.lifts.flatMap((l) => dash.lifts.find((x) => x.lift === l) ?? [])
    const past = weeklyEstimates(lifts.map((l) => l.points), dash.asOf, PAST_WEEKS)
    const from = past[0] ? dayNumber(past[0].on) : today
    const singles = lifts.length === 1 ? lifts[0]!.points.filter((p) => p.bestSingle !== null && dayNumber(p.localDate) >= from).map((p) => ({ x: dayNumber(p.localDate), y: y(p.bestSingle!) })) : []
    const { pace } = v
    const until = pace?.date?.weeks ?? (pace?.expectedOn ? ((dayNumber(pace.expectedOn) - today) / 7) * 1.15 : FAR_WEEKS)
    const weeks = pace ? Math.min(MOST_WEEKS, Math.max(LEAST_WEEKS, until)) : 0
    const steps = Math.min(24, Math.ceil(weeks))
    const ahead = weeks ? Array.from({ length: steps + 1 }, (_, i) => ({ x: today + Math.round((7 * weeks * i) / steps), ...valueAfter(v.outlook!, (weeks * i) / steps) })) : []
    return { past: past.map((p) => ({ x: dayNumber(p.on), y: y(p.kg) })), singles, ahead: ahead.map((p) => ({ x: p.x, y: y(p.kg), low: y(p.low), high: y(p.high) })) }
  }, [v, dash, unit, today])
  if (chart.past.length < 2 && !chart.ahead.length) return null
  const { past, ahead, singles } = chart
  const far = ahead.at(-1)
  const n = (x: number) => Math.round(x).toLocaleString('en-US')
  const span = (far?.x ?? today) - (past[0]?.x ?? today)
  return (
    <Card className="space-y-3" data-testid="goal-forecast">
      <h2 className="text-[16px] font-bold">Where this is heading</h2>
      <LineChart
        height={230}
        ariaLabel={`Estimated ${n(past.at(-1)?.y ?? fromKg(v.nowKg!, unit))} ${unit} today. ${far ? `Expected ${n(far.y)} ${unit} by ${formatMonth(fromDayNumber(far.x))}, likely between ${n(far.low)} and ${n(far.high)}. ` : ''}Goal ${formatMass(v.goal.targetKg, unit)}.`}
        series={[
          { id: 'est', label: 'Estimated', points: past.length ? past : [{ x: today, y: fromKg(v.nowKg!, unit) }], style: 'dashed', tone: 'accent' },
          { id: 'path', label: 'Expected', points: ahead, style: 'dotted', tone: 'accent' },
          { id: 'singles', label: 'Lifted singles', points: singles, style: 'dots', tone: 'good' },
        ]}
        band={{ label: 'Likely range', points: ahead }}
        target={{ y: fromKg(v.goal.targetKg, unit), label: `Goal ${formatMass(v.goal.targetKg, unit)}` }}
        annotations={ahead.length ? [{ x: today, label: 'Today' }] : []}
        yFormat={n}
        xFormat={(x) => (span > 300 ? formatMonth(fromDayNumber(x)) : formatLocalDate(fromDayNumber(x)))}
        table={{
          columns: ['Date', `Estimated or expected (${unit})`, `Likely range (${unit})`],
          rows: [...past.map((p) => [formatLocalDate(fromDayNumber(p.x), { withYear: true }), n(p.y), '']), ...ahead.slice(1).map((p) => [formatLocalDate(fromDayNumber(p.x), { withYear: true }), `${n(p.y)} expected`, `${n(p.low)}–${n(p.high)}`])],
        }}
      />
      {basis ? <p className="text-[13px] text-text-2">{basis} Six in ten lifters like you end up inside the range. It’s a forecast, not a promise.</p> : null}
    </Card>
  )
}
const PAST_WEEKS = 26
const LEAST_WEEKS = 12
const FAR_WEEKS = 52
const MOST_WEEKS = 156

const FactList = ({ facts }: { facts: readonly Fact[] }) => (
  <dl className="num divide-y divide-[var(--line)] text-[14px]">
    {facts.map((f) => (
      <div key={f.label} className="flex items-baseline justify-between gap-4 py-2 first:pt-0 last:pb-0">
        <dt className="text-text-2">{f.label}</dt>
        <dd className="text-right font-semibold">
          {f.value}
          {f.note ? <span className="block text-[12px] font-normal text-text-2">{f.note}</span> : null}
        </dd>
      </div>
    ))}
  </dl>
)

/** Confirmed singles next to estimates, lift by lift, so the two are never mixed up. */
function ByLift({ view: v, dash, unit }: { view: StrengthView; dash: Dashboard; unit: MassUnit }) {
  const g = v.status
  const mass = (kg: number | null | undefined) => (kg == null ? '—' : formatMass(kg, unit))
  return (
    <Card aria-label={`${v.goal.title} by lift`}>
      <h2 className="text-[16px] font-bold">Lift by lift</h2>
      <table className="mt-2 w-full text-[14px]">
        <caption className="sr-only">{v.goal.title} by lift</caption>
        <thead>
          <tr className="text-left text-[12px] text-text-2">
            <th scope="col" className="pb-1 font-semibold">Lift</th>
            <th scope="col" className="pb-1 text-right font-semibold">Confirmed single</th>
            <th scope="col" className="pb-1 text-right font-semibold">Estimate</th>
          </tr>
        </thead>
        <tbody>
          {g.lines.map((l) => (
            <tr key={l.lift} className="border-t border-line">
              <td className="py-2">
                <Link to={{ name: 'lift', key: l.lift }} className="font-semibold text-accent-ink">{LIFT_NAMES[l.lift]}</Link>
              </td>
              <td className="num py-2 text-right font-semibold">{l.best ? `${mass(l.best.kg)}${l.best.localDate ? ` · ${formatLocalDate(l.best.localDate)}` : ''}` : '—'}</td>
              <td className="num py-2 text-right text-text-2">{l.estimatedKg !== null ? `${formatEstimate(l.estimatedKg, unit)} est.` : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 space-y-1 text-[13px] text-text-2">
        <p>Rolling best total{g.windowStart ? ` (since ${formatLocalDate(g.windowStart, { withYear: true })})` : ''}: <span className="num font-semibold text-text">{mass(g.rollingTotalKg)}</span></p>
        <p>Best same-day total: <span className="num font-semibold text-text">{g.sameDayTotal ? `${mass(g.sameDayTotal.kg)} on ${formatLocalDate(g.sameDayTotal.localDate)}` : '—'}</span></p>
        <p>Estimated total: <span className="num">{g.estimatedTotalKg !== null ? formatEstimate(g.estimatedTotalKg, unit) : '—'}</span> (never counted as reached)</p>
        {dash.supporting ? (
          <p className="pt-1">
            Planning targets to reach the total without trading away the bench goal: squat <span className="num font-semibold text-text">{formatEstimate(dash.supporting.squatKg, unit)}</span>, deadlift <span className="num font-semibold text-text">{formatEstimate(dash.supporting.deadliftKg, unit)}</span> ({dash.supporting.basis === 'your-ratio' ? 'your current squat to deadlift ratio' : 'the usual 45 to 55 ratio'}).
          </p>
        ) : null}
      </div>
    </Card>
  )
}

function HabitBody({ view: v, planner, asOf, unit }: { view: HabitView; planner: PlannerState | null; asOf: string; unit: MassUnit }) {
  const badge = stateBadge(v)
  const half = (x: number) => String(Math.round(x * 2) / 2)
  const name = v.goal.kind === 'muscle' ? 'sets' : v.goal.kind === 'tendon' ? 'days with tendon work' : 'workouts'
  return (
    <div className="space-y-4">
      <Card className="space-y-3" data-testid="goal-now">
        <div className="flex items-start justify-between gap-3">
          <p className="num text-[22px] font-bold leading-tight">{goalNumbers(v, unit)}</p>
          <Badge tone={badge.tone} className="shrink-0 whitespace-nowrap">{badge.text}</Badge>
        </div>
        <GoalBar view={v} className="h-3" />
      </Card>
      {v.history.length ? (
        <Card className="space-y-3">
          <h2 className="text-[16px] font-bold">Week by week</h2>
          <BarChart
            bars={v.history.map((w, i) => ({ label: i === v.history.length - 1 ? 'Now' : formatLocalDate(w.start).replace(' ', '\u00A0'), value: w.value, tone: w.since ? 'accent' : 'muted' }))}
            target={v.wanted}
            ariaLabel={`${name} per week, goal ${v.wanted}: ${v.history.map((w) => `${formatLocalDate(w.start)} ${half(w.value)}`).join(', ')}`}
            format={half}
          />
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-text-2">
            <span className="inline-flex items-center gap-1.5"><span className="w-5 border-t-2 border-dashed border-good" aria-hidden />Goal {v.wanted}</span>
            {v.history.some((w) => !w.since) ? <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-3 rounded-sm" style={{ background: TONE.muted }} aria-hidden />Before you set it</span> : null}
          </p>
        </Card>
      ) : null}
      <Card><FactList facts={goalFacts(v, unit, asOf).filter((f) => f.label !== 'This week')} /></Card>
      <NoRoom view={v} planner={planner} />
      {v.goal.kind === 'consistency' ? null : <InPlan work={v.inPlan} what={v.goal.kind === 'muscle' ? REGION_INFO[v.goal.region].label.toLowerCase() : 'these tendons'} />}
      <WhatHelps view={v} planner={planner} />
      {v.goal.kind === 'muscle' ? (
        <NextLink to={{ name: 'muscle-map' }}>All muscles on the muscle map</NextLink>
      ) : v.goal.kind === 'tendon' ? (
        <NextLink to={{ name: 'resilience' }}>All tendon work on Resilience</NextLink>
      ) : (
        <NextLink to={{ name: 'history' }}>Your finished workouts</NextLink>
      )}
    </div>
  )
}

const NextLink = ({ to, children }: { to: Parameters<typeof Link>[0]['to']; children: ReactNode }) => (
  <Link to={to} className="flex min-h-11 items-center gap-1 px-1 text-[14px] font-semibold text-accent-ink">{children}<Icon name="chevronRight" size={16} /></Link>
)

/** A plan that can't hold the goal in the time there is: longer workouts, or another plan. */
function NoRoom({ view: v, planner }: { view: HabitView; planner: PlannerState | null }) {
  const { ctx } = useDb()
  const effect = useMemo(() => (planner && v.state === 'no-room' ? goalEffect(v.goal, planner.planContext(), v.goal) : null), [planner, v])
  if (v.state !== 'no-room' || !planner) return null
  const { program } = planner
  if (v.goal.kind === 'consistency')
    return <DecisionCard title={`Your plan has ${planner.template.days.length} days`} detail={`Pick one with ${v.wanted}, or fill the rest with your own workouts. They count too.`} yes={{ label: 'Choose a plan', to: { name: 'plan' } }} />
  if (!effect?.short) return null
  if (!effect.enoughAt || !program) return <DecisionCard title="Your plan can’t hold all of it" detail={`${Math.round(effect.after * 2) / 2} of ${v.wanted} fit next to your main lifts. A plan with more days has more room.`} yes={{ label: 'Compare plans', to: { name: 'plan' } }} />
  const minutes = effect.enoughAt
  return (
    <DecisionCard
      title={`Make workouts ${minutes} minutes`}
      detail={`In ${program.minutesPerSession ?? planner.planContext().usualMin} minutes, ${Math.round(effect.after * 2) / 2} of ${v.wanted} fit next to your main lifts. ${minutes} minutes hold all of it.`}
      yes={{ label: `Use ${minutes} minutes`, done: `Workouts are ${minutes} minutes from now on.`, run: () => startPlan(ctx(), { templateId: program.templateId, minutesPerSession: minutes, changeNote: `Room for ${v.goal.title}` }) }}
    />
  )
}

/** The first finding of the ranked answer that has to do with this goal. */
function related(v: GoalView, items: readonly Limiter[]): Limiter | null {
  const general = new Set<Limiter['kind']>(['stop', 'pain', 'consistency'])
  const mine = (i: Limiter) =>
    general.has(i.kind) ||
    (v.habit ? (v.goal.kind === 'muscle' && i.key === `region-sets:${v.goal.region}`) : i.kind === 'all-lifts' || i.kind === 'time' || i.lifts.some((l) => v.goal.lifts.includes(l)))
  return items.find(mine) ?? null
}

function WhatHelps({ view: v, planner }: { view: GoalView; planner: PlannerState | null }) {
  const answer = useLimiters(planner)
  if (!answer || v.state === 'reached' || v.state === 'on-target') return null
  const item = related(v, answer.items)
  if (!item || !planner) return null
  return (
    <section aria-labelledby="goal-help">
      <SectionTitle id="goal-help">What would help most</SectionTitle>
      <LimiterAdvice item={item} planner={planner} />
    </section>
  )
}

function InPlan({ work, what }: { work: readonly PlanWork[]; what: string }) {
  const days = [...new Set(work.map((w) => w.dayKey))]
  if (!days.length) return null
  return (
    <Card>
      <h2 className="text-[16px] font-bold">In your plan</h2>
      <p className="text-[13px] text-text-2">What a normal week holds for {what}.</p>
      <ul className="mt-2 divide-y divide-[var(--line)]">
        {days.map((d) => {
          const mine = work.filter((w) => w.dayKey === d)
          return (
            <li key={d} className="py-2">
              <p className="text-[13px] font-semibold text-text-2">{mine[0]!.day}</p>
              <ul>
                {mine.map((w) => (
                  <li key={w.exerciseId} className="flex items-baseline justify-between gap-3 text-[15px]">
                    <Link to={{ name: 'exercise', id: w.exerciseId }} className="flex min-h-11 items-center font-semibold">{exerciseName(w.exerciseId)}</Link>
                    <span className="num shrink-0 text-text-2">{w.sets} {w.sets === 1 ? 'set' : 'sets'}</span>
                  </li>
                ))}
              </ul>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

function Actions({ view, stored, onEdit }: { view: GoalView; stored: Goal; onEdit: () => void }) {
  const { ctx } = useDb()
  const toast = useToast()
  const leave = (message: string, run: () => Promise<() => Promise<void>>) => async () => {
    const undo = await run()
    navigate({ name: 'goals' }, { replace: true })
    toast({ message, action: { label: 'Undo', run: undo } })
  }
  return (
    <div className="mt-6 space-y-2">
      {view.state === 'reached' ? (
        <Button variant="primary" block size="lg" icon="check" onClick={leave('Goal reached. Well done.', () => finishGoal(ctx(), stored.id))}>Mark as reached</Button>
      ) : null}
      <Button variant="secondary" block icon="pencil" onClick={onEdit}>Edit goal</Button>
      <Button variant="ghost" block onClick={leave('Goal removed.', () => removeGoal(ctx(), stored.id))}>Remove goal</Button>
    </div>
  )
}


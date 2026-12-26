/** The parts of the ranked answer that Progress and the weekly review share. */
import type { ReactNode } from 'react'
import { useDb } from '../../app/db-context'
import { acceptLimiter, declineLimiter } from '../../app/limiterActions'
import { Link, type Route } from '../../app/router'
import { useNow } from '../../app/useNow'
import type { PlannerState } from '../../app/usePlanner'
import type { Limiter, LimiterAction, LimiterAnswer, LimiterPlace } from '../../domain/insights/limiters'
import type { PlanChange } from '../../domain/planner/changes'
import { MANY_CHANGES } from '../../domain/review/decide'
import { LIFT_NAMES } from '../../domain/strength/goalPaths'
import { addDays, formatLocalDate, localDateOf, systemClock, type LocalDate } from '../../domain/time/time'
import { Icon } from '../../ui/Icon'
import { Badge } from '../../ui/primitives'
import { DecisionCard, EvidenceRows } from '../train/DecisionCard'

const PLACE: Record<LimiterPlace, { to: Route; label: string }> = {
  resilience: { to: { name: 'resilience' }, label: 'Open Resilience' },
  plan: { to: { name: 'plan' }, label: 'Open your plan' },
  plateau: { to: { name: 'plateau' }, label: 'Open the plateau check' },
  balance: { to: { name: 'strength-balance' }, label: 'Open strength balance' },
  muscles: { to: { name: 'muscle-map' }, label: 'Open the muscle map' },
  'weak-links': { to: { name: 'weak-links' }, label: 'Open weak links' },
}
const SURE: Record<Limiter['confidence'], { label: string; tone: 'info' | 'neutral' }> = {
  clear: { label: 'Clear from your log', tone: 'info' },
  likely: { label: 'Likely', tone: 'info' },
  possible: { label: 'Possible', tone: 'neutral' },
}

export const HowSure = ({ of }: { of: Pick<Limiter, 'confidence'> }) => <Badge tone={SURE[of.confidence].tone}>{SURE[of.confidence].label}</Badge>

/** What a finding rests on, its likely cause and the one thing to do about it. `here`: the screen it stands on needs no link to itself. */
export function Findings({ item, planner, running, first = false, headingLevel = 4, here }: { item: Limiter; planner: PlannerState; running: readonly PlanChange[]; first?: boolean; headingLevel?: 3 | 4; here?: LimiterPlace }) {
  return (
    <>
      <EvidenceRows rows={item.judged ? [{ label: 'How likely', value: item.judged.odds }, ...item.evidence] : item.evidence} />
      {item.cause ? (
        <div className="rounded-xl bg-surface-2 p-3 text-[14px]">
          {item.kind === 'lift' ? <p className="text-[13px] font-semibold text-text-2">Most likely cause</p> : null}
          <p className="text-[15px] font-semibold">{item.cause.title}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-text-2">
            {item.cause.facts.map((f) => <li key={f}>{f}</li>)}
          </ul>
        </div>
      ) : null}
      {item.action ? <WhatToDo item={item} action={item.action} planner={planner} running={running} headingLevel={headingLevel} /> : null}
      <div className="divide-y divide-[var(--line)] border-y border-line empty:hidden">
        {item.others.length ? <More title="What else it could be"><Notes rows={item.others} /></More> : null}
        {item.tried.length ? <More title="What you already tried"><Notes rows={item.tried} /></More> : null}
        {first ? <More title="Why this comes first"><p>{item.first}</p></More> : null}
        {item.details && item.details !== here && !(item.action?.type === 'open' && item.action.to === item.details) ? (
          <Link to={PLACE[item.details].to} className="flex min-h-11 items-center justify-between gap-2 text-[14px] font-semibold text-accent-ink">
            {PLACE[item.details].label}
            <Icon name="chevronRight" size={16} />
          </Link>
        ) : null}
      </div>
    </>
  )
}

const Notes = ({ rows }: { rows: readonly { title: string; detail: string }[] }) => (
  <ul className="space-y-2">
    {rows.map((o) => (
      <li key={o.title + o.detail}><span className="font-semibold text-text">{o.title}{o.detail ? '.' : ''}</span> {o.detail}</li>
    ))}
  </ul>
)

const More = ({ title, children }: { title: string; children: ReactNode }) => (
  <details className="group/more">
    <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 text-[14px] font-semibold">
      {title}
      <Icon name="chevronDown" size={16} className="text-text-3 transition-transform group-open/more:rotate-180" />
    </summary>
    <div className="pb-3 text-[14px] text-text-2">{children}</div>
  </details>
)

function yesWords(a: Exclude<LimiterAction, { type: 'open' }>, planner: PlannerState, reviewOn: LocalDate | null) {
  if (a.type === 'edit') return { label: 'Add to my plan', done: `In your plan. APEX checks it again in ${Math.round(a.edit.reviewDays / 7)} weeks.` }
  if (a.type === 'lighter-week') return { label: 'Start it today', done: 'Your lighter week starts today.' }
  if (a.type === 'plan') {
    if (!planner.program) return { label: 'Start this plan', done: 'Plan started.' }
    return a.templateId === planner.program.templateId ? { label: `Use ${a.minutes} minutes`, done: `Workouts are ${a.minutes} minutes from now on.` } : { label: 'Use this plan', done: 'Plan updated. The previous version is kept in history.' }
  }
  return { label: 'Try it', done: reviewOn ? `Started. APEX checks it again on ${formatLocalDate(reviewOn)}.` : 'Started.' }
}

function WhatToDo({ item, action: a, planner, running, headingLevel }: { item: Limiter; action: LimiterAction; planner: PlannerState; running: readonly PlanChange[]; headingLevel: 3 | 4 }) {
  const { ctx } = useDb()
  const { title, detail, test, reviewDays } = a.type === 'edit' ? { title: a.edit.title, detail: a.edit.cost, test: null, reviewDays: a.edit.reviewDays } : a
  const today = localDateOf(useNow(60_000), systemClock.timeZone())
  // Another plan has no review of its own. The next answer looks at how it goes.
  const reviewOn = reviewDays && a.type !== 'plan' ? addDays(today, reviewDays) : null
  // Pain is settled with a check-in, not put aside.
  const no = item.kind === 'stop' || item.kind === 'pain' ? undefined : { label: 'Not now', done: a.type === 'trial' && a.lift !== 'all' ? 'Okay. APEX looks for something else.' : a.type === 'edit' ? 'Okay. APEX won’t suggest this again for 8 weeks.' : 'Okay. APEX leaves this for now.', run: () => declineLimiter(ctx(), item) }
  const crowded = running.length >= MANY_CHANGES && (a.type === 'edit' || a.type === 'trial')
  return (
    <DecisionCard
      testId="limiter-action"
      headingLevel={headingLevel}
      exerciseId={a.type === 'edit' ? (a.edit.withExerciseId ?? a.edit.exerciseId) : a.type === 'trial' ? a.exerciseId : null}
      title={title}
      detail={detail}
      yes={a.type === 'open' ? { label: PLACE[a.to].label, to: PLACE[a.to].to } : { ...yesWords(a, planner, reviewOn), run: () => acceptLimiter(ctx(), item, planner) }}
      no={no}
    >
      {test || reviewOn ? (
        <p className="text-[14px] text-text-2">{test}{test && reviewOn ? ' ' : ''}{reviewOn ? `Next look: ${formatLocalDate(reviewOn)}.` : ''}</p>
      ) : null}
      {crowded ? <p className="text-[14px] text-text-2">You already have {running.length} changes running. With fewer at a time, it’s easier to see what helps.</p> : null}
    </DecisionCard>
  )
}

/** The lifts that go up, those that don't, those that aren't clear yet, and what it takes to judge the others. */
export function LiftNotes({ answer: { good, stuck, unclear, needs } }: { answer: Pick<LimiterAnswer, 'good' | 'stuck' | 'unclear' | 'needs'> }) {
  if (!good.length && !stuck.length && !unclear.length && !needs.length) return null
  return (
    <ul className="space-y-1.5 text-[14px]">
      {good.map((g) => (
        <li key={g.lift} className="flex items-center gap-2">
          <Icon name="trendingUp" size={16} className="shrink-0 text-good" />
          <span className="font-semibold">{LIFT_NAMES[g.lift]}</span>
          <span className="num ml-auto text-right text-text-2">{g.text}</span>
        </li>
      ))}
      {[...stuck, ...unclear, ...needs].map((n) => (
        <li key={n.lift} className="flex items-center gap-2">
          <Icon name="clipboardList" size={16} className="shrink-0 text-text-3" />
          <span className="font-semibold">{LIFT_NAMES[n.lift]}</span>
          <span className="num ml-auto text-right text-text-2">{n.text}</span>
        </li>
      ))}
    </ul>
  )
}

/** One line for everything that runs: how many, and when the next one gets a look. */
export function RunningChanges({ changes }: { changes: readonly PlanChange[] }) {
  const due = changes.filter((c) => c.due).length
  const next = changes.flatMap((c) => c.reviewOn ?? []).sort()[0]
  return (
    <Link to={{ name: 'plan-changes' }} className="card flex min-h-14 items-center gap-3 px-4 py-2.5" data-testid="running-changes">
      <Icon name="repeat" size={20} className="shrink-0 text-accent-ink" />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{changes.length === 1 ? changes[0]!.title : `${changes.length} changes running`}</span>
        <span className="block text-[13px] text-text-2">{due ? (due === 1 ? 'One is ready to review' : `${due} are ready to review`) : next ? `Next look on ${formatLocalDate(next)}` : 'No review planned'}</span>
      </span>
      {due ? <Badge tone="accent">Review</Badge> : null}
      <Icon name="chevronRight" size={18} className="shrink-0 text-text-3" />
    </Link>
  )
}

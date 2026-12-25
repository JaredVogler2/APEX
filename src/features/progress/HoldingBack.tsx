import type { ReactNode } from 'react'
import { useNow } from '../../app/useNow'
import { useDb } from '../../app/db-context'
import { acceptLimiter, declineLimiter } from '../../app/limiterActions'
import { Link, type Route } from '../../app/router'
import { useLimiters } from '../../app/useLimiters'
import type { PlannerState } from '../../app/usePlanner'
import { usePlanChanges } from '../../app/usePlanChanges'
import { HOW_IT_RANKS, type Limiter, type LimiterAction, type LimiterAnswer, type LimiterPlace } from '../../domain/insights/limiters'
import { SOURCE_LABEL, type PlanChange } from '../../domain/planner/changes'
import { inWords } from '../../domain/words'
import { LIFT_NAMES } from '../../domain/strength/goalPaths'
import { addDays, formatLocalDate, localDateOf, systemClock, type LocalDate } from '../../domain/time/time'
import { Icon } from '../../ui/Icon'
import { Badge, Card, SectionTitle, Skeleton } from '../../ui/primitives'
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
/** With this many changes at once, nobody can tell which one helped. */
const MANY = 3

/** One finding of the ranked answer on its own, for a screen it concerns. */
export function LimiterAdvice({ item, planner }: { item: Limiter; planner: PlannerState }) {
  const changes = usePlanChanges(planner.editEffects)
  return (
    <Card as="article" className="space-y-4" data-testid="limiter">
      <div>
        <Badge tone={SURE[item.confidence].tone}>{SURE[item.confidence].label}</Badge>
        <h3 className="mt-1.5 text-[20px] font-bold leading-tight">{item.title}</h3>
        <p className="mt-1 text-[15px] text-text-2">{item.why}</p>
      </div>
      <Findings item={item} planner={planner} running={runningOf(changes ?? [])} />
    </Card>
  )
}

const runningOf = (changes: readonly PlanChange[]) => changes.filter((c) => c.kind !== 'plan' || c.by !== SOURCE_LABEL.athlete)

/** "What's holding you back?": the first finding in full with one thing to do, the rest a tap away. */
export function HoldingBack({ planner }: { planner: PlannerState | null }) {
  const answer = useLimiters(planner)
  const changes = usePlanChanges(planner?.editEffects)
  if (!planner || !answer || !changes)
    return (
      <section aria-busy aria-label="What’s holding you back">
        <SectionTitle>What’s holding you back</SectionTitle>
        <Skeleton className="h-72" />
      </section>
    )
  const [top, ...rest] = answer.items
  const running = runningOf(changes)
  return (
    <section aria-labelledby="holding-back" data-testid="holding-back">
      <SectionTitle id="holding-back">What’s holding you back</SectionTitle>
      <div className="space-y-3">
        {top ? (
          <Card as="article" className="space-y-4" data-testid="limiter">
            <div>
              <Badge tone={SURE[top.confidence].tone}>{SURE[top.confidence].label}</Badge>
              <h3 className="mt-1.5 text-[22px] font-bold leading-tight">{top.title}</h3>
              <p className="mt-1 text-[15px] text-text-2">{top.why}</p>
            </div>
            <Findings item={top} planner={planner} running={running} first />
          </Card>
        ) : (
          <AllClear answer={answer} />
        )}
        {answer.state === 'improve' && answer.good.length ? <GoingWell answer={answer} /> : null}
        {running.length ? <Running changes={running} /> : null}
        {rest.length ? (
          <div className="card divide-y divide-[var(--line)] p-0">
            <h3 className="px-4 pb-1 pt-3 text-[14px] font-semibold text-text-2">Also worth a look</h3>
            {rest.map((item) => (
              <details key={item.key} className="group" data-testid="limiter-more">
                <Summary>{item.title}</Summary>
                <div className="space-y-4 px-4 pb-4">
                  <p className="text-[14px] text-text-2">{item.why}</p>
                  <Findings item={item} planner={planner} running={running} />
                </div>
              </details>
            ))}
          </div>
        ) : null}
        <details className="group px-1">
          <summary className="flex min-h-11 cursor-pointer items-center gap-1 text-[14px] font-semibold text-text-2">
            How APEX decides what comes first
            <Icon name="chevronDown" size={16} className="transition-transform group-open:rotate-180" />
          </summary>
          <p className="text-[14px] text-text-2">Always in this order, from your own log. Nothing in your plan changes until you say yes.</p>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[14px] text-text-2">
            {HOW_IT_RANKS.map((r) => (
              <li key={r.title}><span className="font-semibold text-text">{r.title}.</span> {r.why}</li>
            ))}
          </ol>
        </details>
      </div>
    </section>
  )
}

const Summary = ({ children }: { children: ReactNode }) => (
  <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-3 px-4 py-2 font-semibold">
    <span className="min-w-0">{children}</span>
    <Icon name="chevronDown" size={18} className="shrink-0 text-text-3 transition-transform group-open:rotate-180" />
  </summary>
)

function Findings({ item, planner, running, first = false }: { item: Limiter; planner: PlannerState; running: readonly PlanChange[]; first?: boolean }) {
  const others = item.others
  return (
    <>
      <EvidenceRows rows={item.evidence} />
      {item.cause ? (
        <div className="rounded-xl bg-surface-2 p-3 text-[14px]">
          {item.kind === 'lift' ? <p className="text-[13px] font-semibold text-text-2">Most likely cause</p> : null}
          <p className="text-[15px] font-semibold">{item.cause.title}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-text-2">
            {item.cause.facts.map((f) => <li key={f}>{f}</li>)}
          </ul>
        </div>
      ) : null}
      {item.action ? <WhatToDo item={item} action={item.action} planner={planner} running={running} /> : null}
      <div className="divide-y divide-[var(--line)] border-y border-line">
        {others.length ? (
          <More title="What else it could be">
            <ul className="space-y-2">
              {others.map((o) => (
                <li key={o.title}><span className="font-semibold text-text">{o.title}{o.detail ? '.' : ''}</span> {o.detail}</li>
              ))}
            </ul>
          </More>
        ) : null}
        {first ? <More title="Why this comes first"><p>{item.first}</p></More> : null}
        {item.details ? (
          <Link to={PLACE[item.details].to} className="flex min-h-11 items-center justify-between gap-2 text-[14px] font-semibold text-accent-ink">
            {PLACE[item.details].label}
            <Icon name="chevronRight" size={16} />
          </Link>
        ) : null}
      </div>
    </>
  )
}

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

function WhatToDo({ item, action: a, planner, running }: { item: Limiter; action: LimiterAction; planner: PlannerState; running: readonly PlanChange[] }) {
  const { ctx } = useDb()
  const { title, detail, test, reviewDays } = a.type === 'edit' ? { title: a.edit.title, detail: a.edit.cost, test: null, reviewDays: a.edit.reviewDays } : a
  const today = localDateOf(useNow(60_000), systemClock.timeZone())
  const reviewOn = reviewDays ? addDays(today, reviewDays) : null
  // Pain is settled with a check-in, not put aside.
  const no = item.kind === 'stop' || item.kind === 'pain' ? undefined : { label: 'Not now', done: a.type === 'trial' && a.lift !== 'all' ? 'Okay. APEX looks for something else.' : a.type === 'edit' ? 'Okay. APEX won’t suggest this again for 8 weeks.' : 'Okay. APEX leaves this for now.', run: () => declineLimiter(ctx(), item) }
  const crowded = running.length >= MANY && (a.type === 'edit' || a.type === 'trial')
  return (
    <DecisionCard
      testId="limiter-action"
      headingLevel={4}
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

function AllClear({ answer }: { answer: LimiterAnswer }) {
  const { state, trying } = answer
  const [title, text] =
    state === 'trying'
      ? [`You’re already working on your ${inWords(trying.map((l) => LIFT_NAMES[l].toLowerCase()))}`, 'Give the change time to show before you add another.']
      : state === 'learning'
        ? ['Too early to say', 'Log your main lifts for about three weeks. Then APEX can tell what limits them.']
        : ['Nothing stands out', 'Your lifts are moving and your plan covers the rest. Keep going.']
  return (
    <Card as="article" className="space-y-3" data-testid="limiter-clear">
      <div>
        <h3 className="text-[22px] font-bold leading-tight">{title}</h3>
        <p className="mt-1 text-[15px] text-text-2">{text}</p>
      </div>
      <LiftNotes answer={answer} />
    </Card>
  )
}

const GoingWell = ({ answer }: { answer: LimiterAnswer }) => (
  <Card as="div" className="space-y-2">
    <h3 className="text-[14px] font-semibold text-text-2">Going well</h3>
    <LiftNotes answer={{ ...answer, needs: [] }} />
  </Card>
)

function LiftNotes({ answer: { good, needs } }: { answer: Pick<LimiterAnswer, 'good' | 'needs'> }) {
  if (!good.length && !needs.length) return null
  return (
    <ul className="space-y-1.5 text-[14px]">
      {good.map((g) => (
        <li key={g.lift} className="flex items-center gap-2">
          <Icon name="trendingUp" size={16} className="shrink-0 text-good" />
          <span className="font-semibold">{LIFT_NAMES[g.lift]}</span>
          <span className="num ml-auto text-right text-text-2">{g.text}</span>
        </li>
      ))}
      {needs.map((n) => (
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
function Running({ changes }: { changes: readonly PlanChange[] }) {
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

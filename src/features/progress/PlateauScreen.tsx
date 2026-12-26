import type { ReactNode } from 'react'
import { useChangeReviews, type DueReview } from '../../app/changeReviews'
import { useDb, useProfile } from '../../app/db-context'
import { fromKg } from '../../domain/units/mass'
import { back, Link, navigate } from '../../app/router'
import { declineTrial, startLighterWeek, startTrial, stopTrial } from '../../app/planActions'
import { useAttempt } from '../../app/useAttempt'
import { useLimiters } from '../../app/useLimiters'
import { usePlateauOnPlan } from '../../app/usePlateau'
import { useTodayPlan } from '../../app/useToday'
import { useActiveTrainingFocus } from '../../app/useTrainingFocus'
import { isKept, triesLift, type InterventionDraft } from '../../data/repositories/interventions'
import type { Intervention } from '../../data/records'
import { noChangeText, oddsText, STATUS_LABEL, type PlateauStatus } from '../../domain/plateau/engine'
import type { Hypothesis } from '../../domain/plateau/diagnose'
import type { InterventionOption } from '../../domain/plateau/interventions'
import { needsTimeText, optionDetail } from '../../domain/plateau/onPlan'
import type { PlateauReport } from '../../domain/plateau/report'
import { addDays, formatLocalDate, type LocalDate } from '../../domain/time/time'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Icon } from '../../ui/Icon'
import { Badge, Banner, Card, SectionTitle, Skeleton } from '../../ui/primitives'
import { BackButton } from '../settings/SettingsPage'
import { DecisionCard } from '../train/DecisionCard'
import { ReviewCard } from '../train/ReviewCard'
import { LimiterAdvice } from './HoldingBack'

const NAME = { bench: 'Bench press', squat: 'Squat', deadlift: 'Deadlift' } as const
const TONE: Record<PlateauStatus, 'good' | 'info' | 'warn' | 'bad' | 'neutral'> = {
  progressing: 'good',
  stable: 'info',
  plateau: 'warn',
  regression: 'bad',
  deload: 'info',
  insufficient: 'neutral',
}
const LEVEL_LABEL: Record<Hypothesis['level'], string> = { likely: 'Likely', possible: 'Possible', unlikely: 'Unlikely', unknown: 'Unknown' }
const FATIGUE = ['No extra fatigue', 'Some extra fatigue', 'More fatigue']

/** Plateau check: observed status per lift, why, possible causes, and one reversible change. */
export function PlateauScreen() {
  const planner = useTodayPlan().state
  const state = usePlateauOnPlan(planner)
  const reviews = useChangeReviews(planner)
  // Lifts that stopped together get one change for all of them before each gets its own.
  const answer = useLimiters(planner)
  const shared = answer?.items.find((x) => x.kind === 'all-lifts') ?? null
  const focus = useActiveTrainingFocus()
  const { ctx } = useDb()
  const attempt = useAttempt()
  if (!state || !reviews || !answer) return <div className="mx-auto max-w-3xl space-y-3 px-4 pt-10"><Skeleton className="h-40" /><Skeleton className="h-40" /></div>
  const active = state.interventions.filter((i) => i.status === 'active')
  const deload = active.find((i) => i.kind === 'deload' && !(i.reviewOn && i.reviewOn <= state.asOf))
  const changesFor = (key: Intervention['liftKey']) =>
    active
      .filter((i) => i.liftKey === key && i.kind !== 'deload')
      .map((i) => <TrialCard key={i.id} change={i} review={reviews.find((r) => r.id === i.id) ?? null} inLab={state.inLab.has(i.id)} />)
  return (
    <div className="mx-auto max-w-3xl px-4 pb-12">
      <header className="safe-top">
        <BackButton label="Progress" onClick={() => back({ name: 'progress' })} />
        <h1 className="text-[28px] font-bold leading-tight">Plateau check</h1>
        <p className="text-[14px] text-text-2">What your workouts show first, possible causes second. Nothing changes unless you accept it.</p>
      </header>
      {focus?.lifts?.length ? (
        <Card className="mt-4 space-y-1">
          <p className="font-semibold">Training focus · {focus.title}</p>
          <p className="text-sm text-text-2">
            This focus already tracks {focus.lifts.map((lift) => NAME[lift]).join(', ')}.
            Review the current trial before adding another change to these lifts.
          </p>
          <Link to={{ name: 'weak-links' }} className="inline-flex min-h-11 items-center text-sm font-semibold text-accent-ink">
            Review training focus
          </Link>
        </Card>
      ) : null}
      <div className="mt-4">
        {deload ? (
          <Banner tone="info" title={`Lighter week through ${formatLocalDate(deload.reviewOn ? addDays(deload.reviewOn, -1) : deload.startedOn)}`} action={<Button size="sm" variant="secondary" onClick={() => void attempt(() => stopTrial(ctx(), deload.id), 'Your lighter week has ended.')}>End it now</Button>}>
            Fewer sets and lighter weights. Workouts in it aren’t judged as a plateau or a step back.
          </Banner>
        ) : (
          <Button variant="secondary" size="sm" icon="calendarDays" onClick={() => void attempt(() => startLighterWeek(ctx()), 'Your lighter week starts today. Its workouts aren’t judged.')}>Take a lighter week</Button>
        )}
      </div>
      <Link
        to={{ name: 'weak-links' }}
        className="card mt-4 flex min-h-14 items-center gap-3 p-3.5"
      >
        <Icon name="route" size={20} className="shrink-0 text-accent-ink" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Investigate weak links across lifts</span>
          <span className="block text-sm text-text-2">Trace possible causes back to your strength goals.</span>
        </span>
        <Icon name="chevronRight" size={18} className="shrink-0 text-text-3" />
      </Link>
      {shared && planner ? (
        <section aria-labelledby="plateau-shared" data-testid="plateau-shared">
          <SectionTitle id="plateau-shared">Start with what they share</SectionTitle>
          <LimiterAdvice item={shared} planner={planner} here="plateau" />
        </section>
      ) : null}
      <div className="mt-4 space-y-4">
        {changesFor('all')}
        {state.reports.map((r) => (
          <LiftReport key={r.lift} report={r} changes={changesFor(r.lift)} trying={active.some((i) => triesLift(i, r.lift))} later={!!shared?.lifts.includes(r.lift)} asOf={state.asOf} usualMin={planner?.planContext().usualMin ?? 0} />
        ))}
      </div>
      <p className="mt-6 text-[12px] text-text-3">
        Worked out on this device: the same log always gives the same result. Causes are possible reasons with evidence for and against, never a diagnosis. Where a rep slows down doesn’t prove on its own that a muscle is weak.
      </p>
    </div>
  )
}

/** `later`: a change shared with other lifts comes first, so this lift's own options wait behind a tap. */
function LiftReport({ report: r, changes, trying, later, asOf, usualMin }: { report: PlateauReport; changes: ReactNode[]; trying: boolean; later: boolean; asOf: LocalDate; usualMin: number }) {
  const { ctx } = useDb()
  const unit = useProfile()?.unitSystem ?? 'lb'
  const formatKg = (kg: number) => `${Math.round(fromKg(kg, unit))}`
  const a = r.analysis
  const choice = (o: InterventionOption): InterventionDraft => ({
    liftKey: r.lift,
    kind: o.kind,
    title: o.title,
    hypothesis: o.addresses[0] ?? null,
    evidenceIds: a.evidence.sessionIds,
    exerciseId: o.exerciseId ?? null,
    dayKey: o.dayKey,
    reviewDays: o.reviewDays,
    test: o.test,
    analysisStatus: a.status,
  })
  const others = r.recommended ? r.options.slice(later ? 0 : 1) : []
  const yes = (o: InterventionOption) => ({
    label: 'Try it',
    done: `Started. APEX checks it again on ${formatLocalDate(addDays(asOf, o.reviewDays))}.`,
    run: () => startTrial(ctx(), choice(o)),
  })

  return (
    <Card className="space-y-3" aria-labelledby={`pl-${r.lift}`}>
      <div className="flex items-start justify-between gap-3">
        <h2 id={`pl-${r.lift}`} className="text-[20px] font-bold leading-tight">{NAME[r.lift]}</h2>
        <Badge tone={TONE[a.status]}>{STATUS_LABEL[a.status]}</Badge>
      </div>
      <p className="text-[15px] font-semibold" data-testid={`plateau-headline-${r.lift}`}>{a.headline}</p>
      <p className="text-[12px] text-text-3">
        {oddsText(a) ? `${oddsText(a)}. ` : ''}Judged by {a.metrics.exposures} comparable workout{a.metrics.exposures === 1 ? '' : 's'}{a.metrics.spanDays ? ` over ${Math.round(a.metrics.spanDays / 7)} weeks` : ''}.
      </p>
      {r.safety !== 'ok' || a.symptomContext ? (
        <Banner tone="warn" title="Symptoms or restrictions apply to this lift">
          No more weight is suggested for now. <button type="button" className="font-semibold text-accent-ink underline" onClick={() => navigate({ name: 'resilience' })}>See Resilience</button>
        </Banner>
      ) : null}

      {a.reasons.length || a.missing.length ? (
        <details className="group rounded-xl bg-surface-2/60 px-3 py-2">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between text-[14px] font-semibold">{a.status === 'progressing' || a.status === 'stable' ? 'How this was judged' : 'Why this was flagged'}<Icon name="chevronDown" size={16} className="text-text-3 transition-transform group-open:rotate-180" /></summary>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-[13px] text-text-2">
            {a.reasons.map((x) => <li key={x}>{x}</li>)}
            {a.missing.map((x) => <li key={x}><span className="font-semibold">Missing:</span> {x}</li>)}
          </ul>
          {a.evidence.points.length ? (
            <div className="mt-2">
              <p className="text-[12px] font-semibold text-text-2">Workouts used (estimated max)</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {a.evidence.points.slice(-8).map((p) => (
                  <button key={p.sessionId} type="button" onClick={() => navigate({ name: 'session-review', id: p.sessionId })} className={cx('num min-h-11 rounded-full border px-3 text-[12px] font-semibold hover:bg-surface', a.outlier?.sessionId === p.sessionId ? 'border-warn text-warn' : 'border-line text-text-2')} aria-label={`Open workout from ${formatLocalDate(p.localDate)}`}>
                    {formatLocalDate(p.localDate)} · {formatKg(p.estimate)}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </details>
      ) : null}

      {r.hypotheses.length ? (
        <details className="group rounded-xl bg-surface-2/60 px-3 py-2">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between text-[14px] font-semibold">Possible causes<Icon name="chevronDown" size={16} className="text-text-3 transition-transform group-open:rotate-180" /></summary>
          <ul className="mt-1 space-y-2">
            {r.hypotheses.map((h) => (
              <li key={h.id} className="rounded-xl bg-surface p-3">
                <p className="flex items-center justify-between gap-2 text-[14px] font-semibold">
                  {h.title}
                  <Badge tone={h.level === 'likely' ? 'warn' : h.level === 'possible' ? 'info' : 'neutral'}>{LEVEL_LABEL[h.level]}</Badge>
                </p>
                {h.for.length ? <EvidenceList label="Evidence for" items={h.for.map((e) => e.text)} /> : null}
                {h.against.length ? <EvidenceList label="Evidence against" items={h.against.map((e) => e.text)} /> : null}
                {h.missing.length ? <EvidenceList label="Missing" items={h.missing} /> : null}
                <p className="mt-1 text-[12px] text-text-2"><span className="font-semibold">How to check safely:</span> {h.check}</p>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {changes}
      {trying || later || !r.recommended ? null : (
        <DecisionCard
          testId={`plateau-recommended-${r.lift}`}
          exerciseId={r.recommended.exerciseId}
          title={r.recommended.title}
          detail={optionDetail(r.recommended)}
          yes={yes(r.recommended)}
          no={{ label: 'Not now', done: 'Okay. APEX looks for something else.', run: () => declineTrial(ctx(), choice(r.recommended!)) }}
        >
          <OptionFacts option={r.recommended} asOf={asOf} />
        </DecisionCard>
      )}
      {trying || !others.length ? null : (
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between text-[14px] font-semibold text-text-2">{later ? 'Changes for this lift alone' : 'Other options'}<Icon name="chevronDown" size={16} className="text-text-3 transition-transform group-open:rotate-180" /></summary>
          <div className="mt-1 space-y-2">
            {others.map((o) => (
              <DecisionCard key={o.kind} exerciseId={o.exerciseId} title={o.title} detail={optionDetail(o)} yes={yes(o)}>
                <OptionFacts option={o} asOf={asOf} />
              </DecisionCard>
            ))}
          </div>
        </details>
      )}
      {!trying && !later && !r.recommended && !r.needsTime && noChangeText(a) ? <p className="text-[14px] text-text-2">{noChangeText(a)}</p> : null}
      {r.needsTime && !trying ? (
        <p className="text-[14px] text-text-2" data-testid={`plateau-needs-time-${r.lift}`}>
          {needsTimeText(r.needsTime, usualMin)} <Link to={{ name: 'plan' }} className="font-semibold text-accent-ink underline">Open your plan</Link>
        </p>
      ) : null}
    </Card>
  )
}

const OptionFacts = ({ option: o, asOf }: { option: InterventionOption; asOf: LocalDate }) => (
  <p className="text-[13px] text-text-2">
    {o.test} {FATIGUE[o.fatigue]}, {o.minutesPerWeek > 0 ? `about ${o.minutesPerWeek} minutes a week` : 'no extra time'}. Next look: {formatLocalDate(addDays(asOf, o.reviewDays))}.
  </p>
)

/** A change for a lift: being tried, ready for its review, or kept in the plan. */
function TrialCard({ change, review, inLab }: { change: Intervention; review: DueReview | null; inLab: boolean }) {
  const { ctx } = useDb()
  const attempt = useAttempt()
  const testId = `plateau-active-${change.liftKey}`
  if (review)
    return (
      <div className="space-y-1" data-testid={testId}>
        <p className="px-1 text-[13px] font-semibold text-accent-ink">Ready to review</p>
        <ReviewCard due={review} />
      </div>
    )
  const kept = isKept(change)
  return (
    <div className="rounded-2xl border border-[var(--card-border)] bg-accent-soft/40 p-3" data-testid={testId}>
      <p className="text-[13px] font-semibold text-accent-ink">{kept ? 'Part of your plan' : 'Trying this now'}</p>
      <p className="mt-0.5 font-semibold">{change.title}</p>
      {change.test && !kept ? <p className="text-[13px] text-text-2">{change.test}</p> : null}
      <p className="mt-1 text-[13px] text-text-3">Started {formatLocalDate(change.startedOn)}{change.reviewOn && !inLab ? ` · next look ${formatLocalDate(change.reviewOn)}` : ''}</p>
      {inLab ? (
        <Link to={{ name: 'lab' }} className="mt-1 inline-flex min-h-11 items-center text-[14px] font-semibold text-accent-ink">Part of your experiment in the Strength lab</Link>
      ) : (
        <Button size="sm" variant="ghost" className="mt-1 min-h-11" onClick={() => void attempt(() => stopTrial(ctx(), change.id), 'Stopped. Your plan is as it was.')}>{kept ? 'Take it out' : 'Stop this change'}</Button>
      )}
    </div>
  )
}

function EvidenceList({ label, items }: { label: string; items: string[] }) {
  return (
    <div className="mt-1">
      <p className={cx('text-[12px] font-semibold', label === 'Evidence against' ? 'text-text-2' : label === 'Missing' ? 'text-text-3' : 'text-text')}>{label}</p>
      <ul className="list-disc pl-5 text-[13px] text-text-2">
        {items.map((x) => <li key={x}>{x}</li>)}
      </ul>
    </div>
  )
}

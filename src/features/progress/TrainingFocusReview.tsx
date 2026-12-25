import { useMemo, useState } from 'react'
import { Link } from '../../app/router'
import { useFocusSamples } from '../../app/useTrainingFocus'
import type { TrainingFocus, TrainingFocusMeasurement } from '../../data/records'
import { getExercise, inSentence } from '../../domain/catalog/catalog'
import {
  MIN_FOCUS_SESSIONS,
  reviewInvestigationCheck,
  reviewTrainingFocus,
  trainingFocusDose,
  type InvestigationCheckReview,
} from '../../domain/strength/focusReview'
import type { WeaknessCheck } from '../../domain/strength/weaknessInvestigation'
import { formatLocalDate, type LocalDate } from '../../domain/time/time'
import { fromKg, type MassUnit } from '../../domain/units/mass'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Badge, Skeleton } from '../../ui/primitives'
import { EvidenceSessionLinks } from './GoalEvidenceMap'

type Review = ReturnType<typeof reviewTrainingFocus>
type ReviewAction = 'continue' | 'reassess' | 'extend' | 'maintenance' | 'close'

const VERDICT: Record<Review['verdict'], string> = {
  resolved: 'Ready for maintenance',
  'transfer-unclear': 'Capacity gain, transfer unclear',
  improving: 'Improving',
  insufficient: 'Need more evidence',
  reassess: 'Reassess this focus',
  restricted: 'Restriction affects focus',
}

const RECOMMENDED: Record<
  Exclude<Review['verdict'], 'restricted'>,
  { action: ReviewAction; label: string }
> = {
  resolved: { action: 'maintenance', label: 'Move to maintenance' },
  'transfer-unclear': { action: 'reassess', label: 'Reassess the linked lifts' },
  improving: { action: 'continue', label: 'Continue focus' },
  insufficient: { action: 'extend', label: 'Extend review by one week' },
  reassess: { action: 'reassess', label: 'Reassess the focus' },
}

const MEASUREMENT_KIND = {
  capacity: 'Capacity',
  movement: 'Movement',
  lift: 'Lift performance',
} as const
const MEASUREMENT_STATUS = {
  improved: 'Improved',
  worse: 'Lower',
  steady: 'Steady',
  insufficient: 'Need more comparable sets',
  inconclusive: 'Inconclusive',
} as const

const REVIEW_ACTION: Record<string, string> = {
  continue: 'Continued',
  reassess: 'Marked for reassessment',
  extend: 'Review extended',
  maintenance: 'Moved to maintenance',
  close: 'Closed',
  stop: 'Stopped',
  adjust: 'Adjusted',
}

const CHECK_OUTCOME: Record<InvestigationCheckReview['outcome'], string> = {
  'more-data': 'Collecting evidence',
  restricted: 'Check restricted',
  supports: 'Check supports the hypothesis',
  weakens: 'Check weakens the hypothesis',
  mixed: 'Mixed results',
  recorded: 'Baseline collected',
}

function formatValue(
  value: number,
  tracking: TrainingFocusMeasurement['tracking'],
  unit: MassUnit,
) {
  if (tracking === 'brace') return `${Math.round(value * 100)}% brace held`
  if (tracking === 'phase') return `${Math.round(value * 100)}% phase controlled`
  if (tracking === 'duration') return `${Math.round(value)} s`
  return `${fromKg(value, unit).toLocaleString('en-US', { maximumFractionDigits: 1 })} ${unit}`
}

function FocusMeasurements({
  rows,
  unit,
}: {
  rows: readonly TrainingFocusMeasurement[]
  unit: MassUnit
}) {
  if (!rows.length) return null
  return (
    <dl className="divide-y divide-line rounded-xl bg-surface-2 px-3">
      {rows.map((row) => (
        <div key={row.id} className="py-2.5">
          <dt className="font-semibold text-text">
            <span className="block text-xs font-medium text-text-2">
              {MEASUREMENT_KIND[row.kind]}
            </span>
            {row.label}
          </dt>
          <dd className="num">
            {row.baseline !== null && row.followup !== null
              ? `${formatValue(row.baseline, row.tracking, unit)} → ${formatValue(row.followup, row.tracking, unit)}`
              : row.followup !== null
                ? formatValue(row.followup, row.tracking, unit)
                : MEASUREMENT_STATUS[row.verdict]}
          </dd>
          <dd className="text-xs text-text-2">
            {row.baselineCount} before · {row.followupCount} during
            {row.baseline !== null && row.followup !== null
              ? ` · ${MEASUREMENT_STATUS[row.verdict]}`
              : ''}
          </dd>
          {row.evidenceIds?.length ? (
            <dd className="mt-1">
              <EvidenceSessionLinks ids={row.evidenceIds} />
            </dd>
          ) : null}
        </div>
      ))}
    </dl>
  )
}

export function FocusTracking({
  focus,
  asOf,
  unit,
  reviewDue,
  saving,
  onReview,
  onPause,
}: {
  focus: TrainingFocus
  asOf: LocalDate
  unit: MassUnit
  reviewDue: boolean
  saving: boolean
  onReview: (review: Review, action: ReviewAction) => void
  onPause: () => void
}) {
  const samples = useFocusSamples(focus, asOf, reviewDue)
  const report = useMemo(
    () => (samples && reviewDue ? reviewTrainingFocus({ ...samples, focus, asOf }) : null),
    [samples, focus, asOf, reviewDue],
  )
  const dose = useMemo(
    () => (samples ? trainingFocusDose({ ...samples, focus, asOf }) : null),
    [samples, focus, asOf],
  )
  const next = report && report.verdict !== 'restricted' ? RECOMMENDED[report.verdict] : null
  const baselineMissing =
    report?.verdict === 'insufficient' &&
    (!report.metrics.length ||
      report.metrics.some((metric) => metric.baselineCount < MIN_FOCUS_SESSIONS))
  const incompleteBaseline = focus.baseline.some(
    (metric) => (metric.observations?.length ?? 0) < MIN_FOCUS_SESSIONS,
  )

  return (
    <div className="space-y-3 text-sm text-text-2">
      <div className="rounded-xl bg-surface-2 p-3">
        <p className="font-semibold text-text">
          {dose
            ? `${dose.completedSets} of ${dose.plannedSets} scheduled focus sets logged`
            : 'Focused work'}
        </p>
        <p className="mt-0.5">
          {focus.dose.setsPerSession} sets per workout · aim for {focus.dose.sessionsPerWeek}{' '}
          workouts a week
          {dose?.completedSessions ? ` · ${dose.completedSessions} ${dose.completedSessions === 1 ? 'workout' : 'workouts'} logged` : ''}
        </p>
      </div>
      {reviewDue ? (
        report ? (
          <div className="space-y-2">
            <Badge tone={report.verdict === 'resolved' ? 'good' : 'neutral'}>
              {VERDICT[report.verdict]}
            </Badge>
            <p>{report.summary}</p>
            {baselineMissing ? (
              <p>
                Some checks need a fresh baseline. Record comparable workouts before starting the
                next trial.
              </p>
            ) : null}
            <FocusMeasurements rows={report.metrics} unit={unit} />
            {report.cautions.length ? (
              <ul className="list-disc space-y-1 pl-5 text-xs">
                {report.cautions.map((caution) => (
                  <li key={caution}>{caution}</li>
                ))}
              </ul>
            ) : null}
            {next ? (
              <Button
                block
                variant="primary"
                loading={saving}
                onClick={() => onReview(report, baselineMissing ? 'reassess' : next.action)}
              >
                {baselineMissing ? 'Reassess the baseline' : next.label}
              </Button>
            ) : focus.status === 'active' ? (
              <Button block variant="secondary" loading={saving} onClick={onPause}>
                Pause focus
              </Button>
            ) : null}
            <Button
              block
              variant="ghost"
              disabled={saving}
              onClick={() => onReview(report, 'close')}
            >
              Close focus and save review
            </Button>
          </div>
        ) : (
          <Skeleton className="h-20" />
        )
      ) : (
        <>
          <p>
            Review on {formatLocalDate(focus.reviewOn)}. {focus.reviewNote}
          </p>
          {incompleteBaseline ? (
            <p>
              Some checks started with limited baseline data. The review may recommend a fresh
              baseline.
            </p>
          ) : null}
          {focus.status === 'active' ? (
            <Link
              to={{ name: 'plan' }}
              className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-accent-soft px-4 font-semibold text-accent-ink"
            >
              Open training plan <Icon name="chevronRight" size={16} />
            </Link>
          ) : null}
        </>
      )}
      {focus.baseline.length ? (
        <details className="rounded-xl border border-line px-3">
          <summary className="min-h-11 cursor-pointer py-3 font-semibold text-text">
            What will be retested
          </summary>
          <p className="mb-2">
            Use the same setup, rep count, and effort. In Set details, record the brace or phase
            outcome for each movement check.
          </p>
          <ul className="list-disc space-y-1 pb-3 pl-5">
            {focus.baseline.map((metric) => (
              <li key={metric.id}>
                {MEASUREMENT_KIND[metric.kind]} · {metric.label}
                {metric.target !== undefined
                  ? ` · Target ${formatValue(metric.target, metric.tracking, unit)}`
                  : ''}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  )
}

export function InvestigationCheckTracking({
  focus,
  asOf,
  unit,
  saving,
  nextCheck,
  onAdvance,
  onNextCheck,
  onRecord,
}: {
  focus: TrainingFocus
  asOf: LocalDate
  unit: MassUnit
  saving: boolean
  nextCheck?: WeaknessCheck
  onAdvance?: (report: InvestigationCheckReview) => void
  onNextCheck?: (report: InvestigationCheckReview) => void
  onRecord: (report: InvestigationCheckReview) => void
}) {
  const samples = useFocusSamples(focus, asOf, true)
  const report = useMemo(
    () => (samples ? reviewInvestigationCheck({ ...samples, focus, asOf }) : null),
    [samples, focus, asOf],
  )
  const protocol = focus.investigation
  if (protocol?.stage !== 'check') return null
  const active = focus.status === 'active'
  const train = protocol.training && getExercise(protocol.training.exerciseId)
  const ready =
    active && report && report.outcome !== 'restricted' && report.outcome !== 'more-data'
  const rules = protocol.decision
    ? [protocol.decision, protocol.decision.comparison].flatMap((rule) => {
        const metric = rule && focus.baseline.find(({ id }) => id === rule.measurementId)
        return rule && metric
          ? [
              {
                id: metric.id,
                label: metric.label,
                condition: rule.supportsWhen === 'below' ? 'Below' : 'At least',
                value: formatValue(rule.threshold, metric.tracking, unit),
              },
            ]
          : []
      })
    : []

  return (
    <div className="space-y-3 text-sm text-text-2">
      <div className="space-y-1 rounded-xl bg-surface-2 p-3">
        <p className="font-semibold text-text">{protocol.title}</p>
        <p>{protocol.instructions}</p>
        {focus.baseline.some((metric) => metric.tracking === 'duration') ? (
          <p>Use the hold timer in APEX and save the measured time.</p>
        ) : null}
      </div>
      <details className="rounded-xl border border-line px-3">
        <summary className="min-h-11 cursor-pointer py-3 font-semibold text-text">
          How APEX will evaluate the check
        </summary>
        <p className="pb-2">
          {rules.length
            ? 'Compare work sets on two different days. The result supports this link when each condition holds.'
            : 'Compare work sets on two different days to establish a baseline for the next check.'}
        </p>
        {rules.length ? (
          <dl className="space-y-1.5 pb-3">
            {rules.map(({ id, label, condition, value }) => (
              <div key={id}>
                <dt className="font-medium text-text">{label}</dt>
                <dd>
                  {condition} {value}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
      </details>
      {active ? (
        <div className="space-y-1">
          <p>
            Record these observations in your normal workouts. Check-in{' '}
            {formatLocalDate(focus.reviewOn)}.
          </p>
          <Link
            to={{ name: 'train' }}
            className="inline-flex min-h-11 items-center gap-1 font-semibold text-accent-ink"
          >
            Open Train
            <Icon name="chevronRight" size={15} />
          </Link>
        </div>
      ) : (
        <p>Resume the check to keep following comparable workouts.</p>
      )}
      {report ? (
        <div className="space-y-2">
          <div className="space-y-1" aria-live="polite">
            <Badge
              tone={
                report.outcome === 'supports'
                  ? 'good'
                  : report.outcome === 'restricted'
                    ? 'warn'
                    : 'neutral'
              }
            >
              {CHECK_OUTCOME[report.outcome]}
            </Badge>
            <p>{report.summary}</p>
          </div>
          <FocusMeasurements rows={report.measurements} unit={unit} />
          {ready ? (
            <div className="space-y-2">
              {report.outcome === 'supports' && train && onAdvance ? (
                <>
                  <p>
                    Train {inSentence(train.name)} as a four-week focus, then compare the
                    supporting movement and the linked lifts to today’s baseline.
                  </p>
                  <Button
                    block
                    variant="primary"
                    loading={saving}
                    onClick={() => onAdvance(report)}
                  >
                    Start targeted 4-week focus
                  </Button>
                </>
              ) : null}
              {nextCheck && onNextCheck && report.outcome !== 'weakens' ? (
                <>
                  <p>
                    <strong className="text-text">Follow-up check</strong> · {nextCheck.title}
                  </p>
                  <Button
                    block
                    variant="secondary"
                    loading={saving}
                    onClick={() => onNextCheck(report)}
                  >
                    Start next check
                  </Button>
                </>
              ) : null}
              <Button block variant="ghost" disabled={saving} onClick={() => onRecord(report)}>
                Save check and reassess
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <Skeleton className="h-14" />
      )}
    </div>
  )
}

export function TrainingFocusHistory({
  focuses,
  unit,
}: {
  focuses: readonly TrainingFocus[]
  unit: MassUnit
}) {
  const [expanded, setExpanded] = useState(false)
  if (!focuses.some((focus) => focus.status === 'closed' || focus.reviews.length)) return null
  return (
    <details
      className="border-t border-line text-sm text-text-2"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary className="min-h-11 cursor-pointer py-3 font-semibold text-text">
        Focus history
      </summary>
      {expanded ? (
        <div className="space-y-2">
          {focuses
            .filter((focus) => focus.status === 'closed' || focus.reviews.length)
            .map((focus) => (
              <details key={focus.id} className="rounded-xl border border-line px-3">
                <summary className="min-h-11 cursor-pointer py-3 font-semibold text-text">
                  {focus.title}
                </summary>
                <div className="space-y-2 pb-3">
                  <p>
                    Started {formatLocalDate(focus.startedOn)}
                    {focus.goalTitles.length ? ` · ${focus.goalTitles.join(' · ')}` : ''}
                  </p>
                  {focus.reviews.length ? (
                    <ul className="space-y-3">
                      {focus.reviews
                        .slice()
                        .reverse()
                        .map((review, index) => {
                          const protocol = [focus, ...focus.previousTrials].find(
                            (trial) => trial.trialNumber === review.trialNumber,
                          )?.investigation
                          return (
                            <li
                              key={`${review.reviewedOn}:${review.action}:${index}`}
                              className="space-y-1.5 rounded-lg bg-surface-2/70 p-2.5"
                            >
                              <p className="font-semibold text-text">
                                {review.investigationOutcome
                                  ? CHECK_OUTCOME[review.investigationOutcome]
                                  : (REVIEW_ACTION[review.action] ?? 'Review saved')}
                              </p>
                              {review.investigationOutcome && protocol ? (
                                <p className="font-medium text-text-2">{protocol.title}</p>
                              ) : null}
                              <p className="text-xs">{formatLocalDate(review.reviewedOn)}</p>
                              <p>{review.summary}</p>
                              {review.cautions?.length ? (
                                <ul className="list-disc space-y-1 pl-4 text-xs">
                                  {review.cautions.map((caution) => (
                                    <li key={caution}>{caution}</li>
                                  ))}
                                </ul>
                              ) : null}
                              {review.nextReviewOn ? (
                                <p className="text-xs">
                                  Follow-up {formatLocalDate(review.nextReviewOn)}
                                  {review.followupCheckedOn
                                    ? ` · checked ${formatLocalDate(review.followupCheckedOn)}`
                                    : ''}
                                </p>
                              ) : null}
                              {review.dose ? (
                                <p className="text-xs">
                                  {review.dose.completedSets} of {review.dose.plannedSets} scheduled
                                  sets logged · {review.dose.completedSessions} workouts
                                </p>
                              ) : null}
                              <FocusMeasurements rows={review.measurements ?? []} unit={unit} />
                            </li>
                          )
                        })}
                    </ul>
                  ) : (
                    <p>Closed before a review.</p>
                  )}
                </div>
              </details>
            ))}
        </div>
      ) : null}
    </details>
  )
}

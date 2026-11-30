import { useId, useMemo, useState } from 'react'
import { useSetting } from '../../app/db-context'
import { Link } from '../../app/router'
import { SETTINGS, type GoalFocus } from '../../data/settings'
import type { Dashboard, LiftSummary } from '../../domain/analytics/dashboard'
import { REGION_INFO, type BodyRegionId } from '../../domain/body/muscleBalance'
import { getExercise } from '../../domain/catalog/catalog'
import { parseComparableKey } from '../../domain/lifts/comparable'
import { goalPriorities, type GoalPriority } from '../../domain/strength/goalPriorities'
import { addDays, formatLocalDate } from '../../domain/time/time'
import { fromKg, type MassUnit } from '../../domain/units/mass'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Icon } from '../../ui/Icon'
import { Badge } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { ExerciseThumbnail } from '../exercises/ExerciseTechnique'
import { GoalEvidenceMap } from './GoalEvidenceMap'

const LIFT_NAME = { bench: 'Bench press', squat: 'Squat', deadlift: 'Deadlift' } as const
const FOCUS_DAYS = 28
const BRACE_ROLE =
  'A steady brace helps keep your torso rigid in the squat and deadlift and helps you hold position on the bench.'
const BRACE_CONTEXT = 'Setup, fatigue, and technique can also contribute to brace loss.'
const REVIEW_NOTE =
  'Check whether the original issue improved at similar loads and reps before deciding what to prioritize next.'

const mass = (kg: number, unit: MassUnit) =>
  `${fromKg(kg, unit).toLocaleString('en-US', { maximumFractionDigits: 1 })} ${unit}`

const isBracingFocus = ({ region, exerciseId }: Pick<GoalFocus, 'region' | 'exerciseId'>) =>
  region === 'abs' && exerciseId === 'plank'

function FocusReview({ focus, dash, unit }: { focus: GoalFocus; dash: Dashboard; unit: MassUnit }) {
  const beforeStart = addDays(focus.startedOn, -FOCUS_DAYS)
  const reviewLifts = dash.lifts.filter((lift) => focus.lifts?.includes(lift.lift))
  const showBraceReports = isBracingFocus(focus) && beforeStart >= addDays(dash.asOf, -83)

  function comparison(lift: LiftSummary) {
    const matches = lift.keys.flatMap((key) => {
      const points = lift.points.filter((p) => p.key === key && p.e1rm !== null)
      const before = points.filter(
        (p) => p.localDate >= beforeStart && p.localDate < focus.startedOn,
      )
      const during = points.filter(
        (p) => p.localDate >= focus.startedOn && p.localDate < focus.reviewOn,
      )
      if (before.length < 2 || during.length < 2) return []
      return [
        {
          key,
          before,
          during,
          sessions: Math.min(before.length, during.length),
        },
      ]
    })
    return matches.sort((a, b) => b.sessions - a.sessions)[0]
  }

  return (
    <div className="space-y-2 text-sm text-text-2">
      {reviewLifts.length > 0 ? (
        <>
          <p>
            Best estimated maxes in the four weeks before and during focus, using the same lift
            setup.
          </p>
          <dl className="divide-y divide-line rounded-xl bg-surface-2 px-3">
            {reviewLifts.map((lift) => {
              const match = comparison(lift)
              const name = match
                ? (getExercise(parseComparableKey(match.key).exerciseId)?.name ??
                  LIFT_NAME[lift.lift])
                : LIFT_NAME[lift.lift]
              const reports = new Set(
                showBraceReports && match
                  ? dash.braceObservations
                      .filter((r) => r.lift === lift.lift)
                      .map((r) => r.sessionId)
                  : [],
              )
              return (
                <div key={lift.lift} className="py-2">
                  <dt className="font-semibold text-text">{name}</dt>
                  <dd className="num">
                    {match
                      ? `${mass(Math.max(...match.before.map((p) => p.e1rm!)), unit)} → ${mass(Math.max(...match.during.map((p) => p.e1rm!)), unit)}`
                      : 'Need more comparable sets'}
                  </dd>
                  {showBraceReports && match ? (
                    <dd>
                      {`${match.before.filter((p) => reports.has(p.sessionId)).length}/${match.before.length} → ${match.during.filter((p) => reports.has(p.sessionId)).length}/${match.during.length} sampled workouts with reported brace loss`}
                    </dd>
                  ) : null}
                </div>
              )
            })}
          </dl>
        </>
      ) : null}
      <p>{focus.reviewNote ?? REVIEW_NOTE}</p>
    </div>
  )
}

export function GoalTrainingPriorities({
  dash,
  unit,
  region,
}: {
  dash: Dashboard
  unit: MassUnit
  region?: BodyRegionId
}) {
  const heading = useId()
  const toast = useToast()
  const [targets] = useSetting(SETTINGS.strengthBenchmarks)
  const [focus, saveFocus] = useSetting(SETTINGS.goalFocus)
  const [saving, setSaving] = useState(false)
  const { pendingGoals, priorities } = useMemo(() => goalPriorities(dash, targets), [dash, targets])
  const visibleFocus = focus && (!region || region === focus.region) ? focus : null
  const visiblePriorities = priorities.filter(
    (p) => (!region || p.region === region) && p.region !== visibleFocus?.region,
  )
  const [topPriority, ...otherPriorities] = visiblePriorities

  async function updateFocus(next: GoalFocus | null) {
    setSaving(true)
    try {
      await saveFocus(next)
    } catch {
      toast({ message: 'Could not save your training focus. Try again.', tone: 'bad' })
    } finally {
      setSaving(false)
    }
  }

  function start(priority: GoalPriority) {
    void updateFocus({
      region: priority.region,
      exerciseId: priority.exerciseId,
      lifts: priority.lifts,
      reviewNote: priority.success,
      startedOn: dash.asOf,
      reviewOn: addDays(dash.asOf, FOCUS_DAYS),
    })
  }

  function priorityDetails(priority: GoalPriority, compact = false) {
    const exercise = getExercise(priority.exerciseId)
    return (
      <div className="space-y-3">
        {compact ? null : <h3 className="text-lg font-semibold">{priority.title}</h3>}
        <div>
          <GoalEvidenceMap priority={priority} />
          <p className="mt-2 text-sm text-text-2">
            {isBracingFocus(priority)
              ? `${BRACE_ROLE} ${BRACE_CONTEXT}`
              : 'Fatigue and recent programming can also affect these strength benchmarks.'}
          </p>
        </div>
        <div className="space-y-2 rounded-xl bg-surface-2 p-3 text-sm">
          {exercise ? (
            <Link
              to={{ name: 'exercise', id: exercise.id }}
              className="flex min-h-11 items-center gap-2.5 font-semibold"
            >
              <ExerciseThumbnail id={exercise.id} />
              <span className="flex-1">
                <span className="block text-xs text-text-2">Suggested focus</span>
                {exercise.name}
              </span>
              <Icon name="chevronRight" size={16} className="text-text-2" />
            </Link>
          ) : (
            <p className="font-semibold">Four-week training focus</p>
          )}
          <p className="text-text-2">
            {priority.confidence === 'supported' && !focus
              ? 'The highest-ranked priority with multiple signs can go into your daily plan when it fits. Start a focus to work on this priority for four weeks.'
              : 'The planner can trade one optional accessory for this focus when it fits your session.'}
          </p>
          <p className="text-text-2">{priority.success}</p>
        </div>
        {focus ? (
          <p className="text-sm text-text-2">
            Finish or stop your current focus in Progress before starting another.
          </p>
        ) : (
          <Button
            block
            variant="primary"
            icon="target"
            loading={saving}
            onClick={() => start(priority)}
          >
            Start 4-week focus
          </Button>
        )}
      </div>
    )
  }

  if (region && !visibleFocus && pendingGoals.length === 0) return null

  const reviewDue = visibleFocus !== null && dash.asOf >= visibleFocus.reviewOn
  const currentEvidence = visibleFocus && priorities.find((p) => p.region === visibleFocus.region)
  const exercise = visibleFocus && getExercise(visibleFocus.exerciseId)

  return (
    <section
      id={region ? undefined : 'goal-training-priorities'}
      aria-labelledby={heading}
      className={cx('space-y-3', region ? 'mt-4 border-t border-line pt-4' : 'card mt-3 p-4')}
    >
      <h2 id={heading} className="flex items-center gap-2 text-base font-bold">
        <Icon name="target" size={19} className="shrink-0 text-accent-ink" />
        {region ? 'Goal relevance' : 'Goal training priorities'}
      </h2>
      {visibleFocus ? (
        <div className="space-y-3">
          <div>
            <Badge tone="accent">{reviewDue ? 'Review your focus' : 'Active focus'}</Badge>
            <h3 className="mt-1 text-lg font-semibold">
              {currentEvidence?.title ??
                (isBracingFocus(visibleFocus)
                  ? 'Core bracing'
                  : REGION_INFO[visibleFocus.region].label)}
            </h3>
            <p className="text-sm text-text-2">
              {[exercise?.name, ...(visibleFocus.lifts ?? []).map((lift) => LIFT_NAME[lift])]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {currentEvidence ? (
              <p className="text-sm text-text-2">{currentEvidence.goals.join(' · ')}</p>
            ) : null}
          </div>
          {reviewDue ? (
            <FocusReview focus={visibleFocus} dash={dash} unit={unit} />
          ) : (
            <>
              <p className="text-sm text-text-2">
                Review on {formatLocalDate(visibleFocus.reviewOn)}.{' '}
                {visibleFocus.reviewNote ?? REVIEW_NOTE}
              </p>
              <Link
                to={{ name: 'plan' }}
                className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-accent-soft px-4 font-semibold text-accent-ink"
              >
                Open training plan <Icon name="chevronRight" size={16} />
              </Link>
            </>
          )}
          {currentEvidence && !reviewDue ? (
            <details className="text-sm text-text-2">
              <summary className="cursor-pointer py-2 font-semibold text-text">
                Why this is a priority
              </summary>
              <GoalEvidenceMap priority={currentEvidence} />
            </details>
          ) : null}
          <Button variant="ghost" loading={saving} onClick={() => void updateFocus(null)}>
            {reviewDue ? 'Finish review' : 'Stop focus'}
          </Button>
        </div>
      ) : topPriority ? (
        priorityDetails(topPriority)
      ) : pendingGoals.length > 0 ? (
        <div className="space-y-1 text-sm text-text-2">
          <p className="font-semibold text-text">
            {region ? 'No clear link to your goals yet' : 'No clear bottleneck yet'}
          </p>
          {region ? (
            <p>
              Weekly set counts show training exposure. A goal priority needs supporting strength or
              technique evidence.
            </p>
          ) : null}
          <p>
            Log comparable working sets to track supporting strength. If your brace gives out during
            a lift, mark <strong>Lost my brace</strong> in Set details.
          </p>
        </div>
      ) : (
        <p className="text-sm text-text-2">
          Add a lift or total goal in Settings to see what may be holding it back.
        </p>
      )}
      {(visibleFocus ? visiblePriorities : otherPriorities).map((priority) => (
        <details key={priority.region} className="border-t border-line pt-1">
          <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">
            {priority.title}
          </summary>
          {priorityDetails(priority, true)}
        </details>
      ))}
      {!region && pendingGoals.length > 0 ? (
        <details className="border-t border-line text-sm text-text-2">
          <summary className="min-h-11 cursor-pointer py-3 font-semibold text-text">
            How APEX ranks weak spots
          </summary>
          <p className="pb-2">
            APEX looks at the lifts in your unfinished goals. It checks for repeated brace-loss
            reports and comparisons between goal lifts and supporting movements. Each movement is
            measured against its own prior best or saved target.
          </p>
          <p className="pb-2">
            Priorities with multiple signs come first, followed by the number of linked lifts and
            distinct observations or exercises. Each priority is a hypothesis you can test with a
            four-week focus.
          </p>
        </details>
      ) : null}
    </section>
  )
}

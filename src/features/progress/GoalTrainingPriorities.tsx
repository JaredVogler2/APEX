import { useId, useMemo, useState } from 'react'
import { useDb, useSetting } from '../../app/db-context'
import { Link } from '../../app/router'
import {
  loadFocusSamples,
  maintenanceFollowupDue,
  useTrainingFocuses,
} from '../../app/useTrainingFocus'
import { RepoError } from '../../data/errors'
import {
  acknowledgeTrainingFocusFollowup,
  pauseTrainingFocus,
  resumeTrainingFocus,
  reviewTrainingFocus,
  startTrainingFocus,
  stopTrainingFocus,
} from '../../data/repositories/trainingFocus'
import { SETTINGS } from '../../data/settings'
import type { Dashboard } from '../../domain/analytics/dashboard'
import type { BodyRegionId } from '../../domain/body/muscleBalance'
import { getExercise } from '../../domain/catalog/catalog'
import { captureFocusBaseline } from '../../domain/strength/focusReview'
import {
  goalPriorities,
  weaknessEvidenceIsFresh,
  type GoalPriority,
} from '../../domain/strength/goalPriorities'
import { addDays, formatLocalDate } from '../../domain/time/time'
import type { MassUnit } from '../../domain/units/mass'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Icon } from '../../ui/Icon'
import { Badge, Skeleton } from '../../ui/primitives'
import { ConfirmSheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'
import { ExerciseThumbnail } from '../exercises/ExerciseTechnique'
import { GoalEvidenceMap } from './GoalEvidenceMap'
import { FocusTracking, TrainingFocusHistory } from './TrainingFocusReview'

const LIFT_NAME = { bench: 'Bench press', squat: 'Squat', deadlift: 'Deadlift' } as const
const FOCUS_DAYS = 28
const BRACE_ROLE =
  'A steady brace helps keep your torso rigid in the squat and deadlift and helps you hold position on the bench.'
const BRACE_CONTEXT = 'Setup, fatigue, and technique can also contribute to brace loss.'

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
  const { db, ctx } = useDb()
  const [targets] = useSetting(SETTINGS.strengthBenchmarks)
  const focuses = useTrainingFocuses()
  const focus = focuses?.find((item) => item.status !== 'closed')
  const [saving, setSaving] = useState(false)
  const [confirmStop, setConfirmStop] = useState(false)
  const { pendingGoals, priorities } = useMemo(() => goalPriorities(dash, targets), [dash, targets])
  const visibleFocus = focus && (!region || region === focus.region) ? focus : null
  const visiblePriorities = priorities.filter((priority) => {
    if ((region && priority.region !== region) || priority.region === visibleFocus?.region)
      return false
    const finished = focuses?.find(
      (item) =>
        item.status === 'closed' &&
        item.region === priority.region &&
        item.exerciseId === priority.exerciseId,
    )
    return !finished?.endedOn || weaknessEvidenceIsFresh(priority, finished.endedOn, dash)
  })
  const [topPriority, ...otherPriorities] = visiblePriorities

  async function save(action: () => Promise<unknown>, message: string) {
    setSaving(true)
    try {
      await action()
      toast({ message, tone: 'good' })
    } catch (error) {
      toast({
        message:
          error instanceof RepoError
            ? error.userMessage
            : 'Could not save your training focus. Try again.',
        tone: 'bad',
      })
    } finally {
      setSaving(false)
    }
  }

  function start(priority: GoalPriority) {
    void save(async () => {
      const samples = await loadFocusSamples(db, addDays(dash.asOf, -FOCUS_DAYS), dash.asOf)
      return startTrainingFocus(ctx(), {
        region: priority.region,
        exerciseId: priority.exerciseId,
        title: priority.title,
        lifts: priority.lifts,
        reviewNote: priority.success,
        reviewOn: addDays(dash.asOf, FOCUS_DAYS),
        goalIds: priority.goalLinks.map((goal) => goal.id),
        goalTitles: priority.goalLinks.map((goal) => goal.title),
        paths: priority.paths,
        evidence: priority.signals,
        confidence: priority.confidence,
        baseline: captureFocusBaseline({
          ...samples,
          measurements: priority.measurements,
          asOf: dash.asOf,
        }),
      })
    }, 'Training focus started.')
  }

  function priorityDetails(priority: GoalPriority, compact = false) {
    const exercise = getExercise(priority.exerciseId)
    return (
      <div className="space-y-3">
        {compact ? null : <h3 className="text-lg font-semibold">{priority.title}</h3>}
        <div>
          <GoalEvidenceMap priority={priority} />
          <p className="mt-2 text-sm text-text-2">
            {priority.region === 'abs' && priority.exerciseId === 'plank'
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
              ? 'The highest-ranked priority can go into your daily plan when it fits. Start a focus to track the work and review its effect.'
              : 'The planner can trade one optional accessory for this focus when it fits your session.'}
          </p>
          <p className="text-text-2">{priority.success}</p>
        </div>
        {focus ? (
          <p className="text-sm text-text-2">
            Review or stop your current focus before starting another.
          </p>
        ) : (
          <Button
            block
            variant="primary"
            icon="target"
            loading={saving}
            disabled={!focuses}
            onClick={() => start(priority)}
          >
            Start 4-week focus
          </Button>
        )}
      </div>
    )
  }

  if (region && !visibleFocus && pendingGoals.length === 0) return null

  const reviewDue = visibleFocus?.status === 'active' && dash.asOf >= visibleFocus.reviewOn
  const exercise = visibleFocus && getExercise(visibleFocus.exerciseId)
  const maintenance =
    !focus && !region ? focuses?.find((item) => maintenanceFollowupDue(item, dash.asOf)) : undefined
  const maintenanceReview = maintenance?.reviews.at(-1)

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
      {maintenance && maintenanceReview?.nextReviewOn ? (
        <aside className="space-y-2 rounded-xl border border-line bg-surface-2 p-3 text-sm text-text-2">
          <div>
            <p className="font-semibold text-text">Maintenance check due</p>
            <p>
              {maintenance.title} · {formatLocalDate(maintenanceReview.nextReviewOn)}
            </p>
          </div>
          <p>
            Repeat the same capacity and movement checks at comparable effort. Your previous results
            are in Focus history.
          </p>
          <Button
            variant="secondary"
            loading={saving}
            onClick={() =>
              void save(
                () => acknowledgeTrainingFocusFollowup(ctx(), maintenance.id, maintenance.rev),
                'Maintenance check recorded.',
              )
            }
          >
            Mark maintenance checked
          </Button>
        </aside>
      ) : null}
      {!focuses ? (
        <Skeleton className="h-20" />
      ) : visibleFocus ? (
        <div className="space-y-3">
          <div>
            <Badge tone={reviewDue ? 'warn' : 'accent'}>
              {visibleFocus.status === 'paused'
                ? 'Focus paused'
                : reviewDue
                  ? 'Review your focus'
                  : 'Active focus'}
            </Badge>
            <h3 className="mt-1 text-lg font-semibold">{visibleFocus.title}</h3>
            <p className="text-sm text-text-2">
              {[exercise?.name, ...(visibleFocus.lifts ?? []).map((lift) => LIFT_NAME[lift])]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {visibleFocus.goalTitles.length ? (
              <p className="text-sm text-text-2">{visibleFocus.goalTitles.join(' · ')}</p>
            ) : null}
          </div>
          <FocusTracking
            focus={visibleFocus}
            asOf={dash.asOf}
            unit={unit}
            reviewDue={reviewDue}
            saving={saving}
            onReview={(report, action) =>
              void save(
                () =>
                  reviewTrainingFocus(ctx(), visibleFocus.id, visibleFocus.rev, {
                    action,
                    verdict: report.verdict,
                    summary: report.summary,
                    measurements: report.metrics,
                    dose: report.dose,
                    cautions: report.cautions,
                  }),
                'Focus review saved.',
              )
            }
            onPause={() =>
              void save(
                () => pauseTrainingFocus(ctx(), visibleFocus.id, visibleFocus.rev),
                'Focus paused.',
              )
            }
          />
          {visibleFocus.evidence.length || visibleFocus.paths.length ? (
            <details className="text-sm text-text-2">
              <summary className="min-h-11 cursor-pointer py-3 font-semibold text-text">
                Why this focus was selected
              </summary>
              <GoalEvidenceMap
                priority={{
                  lifts: visibleFocus.lifts ?? [],
                  paths: visibleFocus.paths,
                  signals: visibleFocus.evidence,
                  goalLinks: visibleFocus.goalIds.flatMap((id, index) => {
                    const title = visibleFocus.goalTitles[index]
                    const lifts = visibleFocus.paths
                      .filter((path) => path.goalIds.includes(id))
                      .map((path) => path.lift)
                    return title && lifts.length ? [{ id, title, lifts }] : []
                  }),
                  confidence: visibleFocus.confidence ?? 'candidate',
                }}
              />
            </details>
          ) : null}
          {!reviewDue ? (
            <div className="flex flex-wrap items-center gap-1">
              {visibleFocus.status === 'paused' ? (
                <Button
                  variant="secondary"
                  loading={saving}
                  onClick={() =>
                    void save(
                      () => resumeTrainingFocus(ctx(), visibleFocus.id, visibleFocus.rev),
                      'Focus resumed.',
                    )
                  }
                >
                  Resume focus
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  loading={saving}
                  onClick={() =>
                    void save(
                      () => pauseTrainingFocus(ctx(), visibleFocus.id, visibleFocus.rev),
                      'Focus paused.',
                    )
                  }
                >
                  Pause focus
                </Button>
              )}
              <Button variant="ghost" disabled={saving} onClick={() => setConfirmStop(true)}>
                Stop focus
              </Button>
            </div>
          ) : null}
          <ConfirmSheet
            open={confirmStop}
            title="Stop training focus?"
            body="APEX will stop scheduling this focus and keep the work you logged in its history."
            confirmLabel="Stop focus"
            busy={saving}
            onCancel={() => setConfirmStop(false)}
            onConfirm={() => {
              setConfirmStop(false)
              void save(
                () => stopTrainingFocus(ctx(), visibleFocus.id, visibleFocus.rev),
                'Focus stopped.',
              )
            }}
          />
        </div>
      ) : topPriority ? (
        priorityDetails(topPriority)
      ) : pendingGoals.length > 0 ? (
        <div className="space-y-1 text-sm text-text-2">
          <p className="font-semibold text-text">
            {region ? 'No clear link to your goals yet' : 'No clear bottleneck yet'}
          </p>
          <p>
            Log comparable working sets to track supporting strength. In Set details, mark when you
            lose your brace or can hold it under load.
          </p>
        </div>
      ) : (
        <p className="text-sm text-text-2">
          Add a lift or total goal in Settings to see what may be holding it back.
        </p>
      )}
      {(visibleFocus ? visiblePriorities : otherPriorities).map((priority) => (
        <details key={priority.region} className="border-t border-line pt-1">
          <summary className="min-h-11 cursor-pointer py-3 font-semibold text-text">
            {priority.title}
          </summary>
          {priorityDetails(priority, true)}
        </details>
      ))}
      {!region && focuses ? <TrainingFocusHistory focuses={focuses} unit={unit} /> : null}
      {!region && pendingGoals.length > 0 ? (
        <details className="border-t border-line text-sm text-text-2">
          <summary className="min-h-11 cursor-pointer py-3 font-semibold text-text">
            How APEX ranks weak spots
          </summary>
          <p className="pb-2">
            APEX looks at the lifts in your unfinished goals. Each movement is measured against its
            own prior best or saved target when comparable sets are available.
          </p>
          <p className="pb-2">
            Priorities with multiple signs come first, followed by the number of linked lifts and
            distinct observations or exercises. The evidence map shows where a test would clarify
            the relationship.
          </p>
        </details>
      ) : null}
    </section>
  )
}

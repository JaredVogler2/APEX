import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useDb, useSetting } from '../../app/db-context'
import { Link } from '../../app/router'
import {
  loadFocusSamples,
  maintenanceFollowupDue,
  useTrainingFocuses,
} from '../../app/useTrainingFocus'
import { RepoError } from '../../data/errors'
import type { TrainingFocus } from '../../data/records'
import {
  acknowledgeTrainingFocusFollowup,
  advanceTrainingFocus,
  pauseTrainingFocus,
  recordInvestigationCheck,
  resumeTrainingFocus,
  reviewTrainingFocus,
  startTrainingFocus,
  stopTrainingFocus,
  type TrainingFocusDraft,
} from '../../data/repositories/trainingFocus'
import { SETTINGS } from '../../data/settings'
import type { Dashboard } from '../../domain/analytics/dashboard'
import type { BodyRegionId } from '../../domain/body/muscleBalance'
import { getExercise } from '../../domain/catalog/catalog'
import {
  captureFocusBaseline,
  MIN_FOCUS_SESSIONS,
  type FocusMetricSpec,
  type InvestigationCheckReview,
} from '../../domain/strength/focusReview'
import {
  goalPriorities,
  weaknessEvidenceIsFresh,
  type GoalPriority,
} from '../../domain/strength/goalPriorities'
import {
  investigateWeaknesses,
  type WeaknessInvestigationCandidate,
} from '../../domain/strength/weaknessInvestigation'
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
import {
  FocusTracking,
  InvestigationCheckTracking,
  TrainingFocusHistory,
} from './TrainingFocusReview'
import { WeaknessInvestigation } from './WeaknessInvestigation'

const LIFT_NAME = { bench: 'Bench press', squat: 'Squat', deadlift: 'Deadlift' } as const
const FOCUS_DAYS = 28
const CHECK_DAYS = 14
const BRACE_ROLE =
  'A steady brace helps keep your torso rigid in the squat and deadlift and helps you hold position on the bench.'
const BRACE_CONTEXT = 'Setup, fatigue, and technique can also contribute to brace loss.'

export function GoalTrainingPriorities({
  dash,
  unit,
  region,
  openInvestigation = false,
}: {
  dash: Dashboard
  unit: MassUnit
  region?: BodyRegionId
  openInvestigation?: boolean
}) {
  const heading = useId()
  const toast = useToast()
  const { db, ctx } = useDb()
  const [targets] = useSetting(SETTINGS.strengthBenchmarks)
  const focuses = useTrainingFocuses()
  const focus = focuses?.find((item) => item.status !== 'closed')
  const [saving, setSaving] = useState(false)
  const [confirmStop, setConfirmStop] = useState(false)
  const activeHeading = useRef<HTMLHeadingElement>(null)
  const focusAfterStart = useRef(false)
  const { pendingGoals, priorities } = useMemo(() => goalPriorities(dash, targets), [dash, targets])
  const investigation = useMemo(
    () => investigateWeaknesses(dash, targets, focuses),
    [dash, targets, focuses],
  )
  const visibleFocus = focus && (!region || region === focus.region) ? focus : null
  const focusId = visibleFocus?.id
  const trialNumber = visibleFocus?.trialNumber
  useEffect(() => {
    if (focusAfterStart.current && activeHeading.current) {
      focusAfterStart.current = false
      activeHeading.current.focus()
    }
  }, [focusId, trialNumber])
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
      focusAfterStart.current = false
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

  async function baseline(measurements: readonly FocusMetricSpec[]) {
    const samples = await loadFocusSamples(db, addDays(dash.asOf, -FOCUS_DAYS), dash.asOf)
    return captureFocusBaseline({ ...samples, measurements, asOf: dash.asOf })
  }

  async function transferBaseline(measurements: readonly FocusMetricSpec[]) {
    const snapshot = await baseline(measurements)
    const missing = snapshot.filter((metric) =>
      new Set(metric.observations?.map((point) => point.localDate)).size < MIN_FOCUS_SESSIONS,
    )
    if (missing.length) {
      const labels = [...new Set(missing.map((metric) => metric.label))].join(', ')
      throw new RepoError('state', `Log ${MIN_FOCUS_SESSIONS} comparable workouts on separate days before the trial. Still needed for ${labels}.`)
    }
    return snapshot
  }

  function priorityDraft(priority: GoalPriority): TrainingFocusDraft {
    return {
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
    }
  }

  function start(priority: GoalPriority) {
    void save(
      async () =>
        startTrainingFocus(ctx(), {
          ...priorityDraft(priority),
          baseline: await baseline(priority.measurements),
        }),
      'Training focus started.',
    )
  }

  async function investigationDraft(
    candidate: WeaknessInvestigationCandidate,
  ): Promise<TrainingFocusDraft> {
    const { priority, check } = candidate
    const training = check.stage === 'transfer'
    const measurements = training ? priority.measurements : check.measurements
    return {
      ...priorityDraft(priority),
      exerciseId: training ? priority.exerciseId : check.exerciseId,
      reviewNote: training ? priority.success : check.instructions,
      reviewOn: addDays(dash.asOf, training ? FOCUS_DAYS : CHECK_DAYS),
      dose: training ? undefined : { setsPerSession: 1, sessionsPerWeek: 2 },
      baseline: training ? await transferBaseline(measurements) : await baseline(measurements),
      investigation: {
        candidateId: candidate.id,
        checkId: check.id,
        stage: training ? 'training' : 'check',
        title: check.title,
        instructions: check.instructions,
        measurementIds: measurements.map((measurement) => measurement.id),
        decision: check.decision,
        training: {
          exerciseId: priority.exerciseId,
          objective: priority.success,
          measurements: priority.measurements,
        },
      },
    }
  }

  function startInvestigation(candidate: WeaknessInvestigationCandidate) {
    focusAfterStart.current = true
    const message =
      candidate.check.stage === 'transfer'
        ? 'Targeted training focus started.'
        : 'Investigation check started.'
    void save(async () => startTrainingFocus(ctx(), await investigationDraft(candidate)), message)
  }

  function advance(
    focus: TrainingFocus,
    candidate: WeaknessInvestigationCandidate,
    result: InvestigationCheckReview,
  ) {
    const saved = focus.investigation
    if (!saved?.training) return
    focusAfterStart.current = true
    const { priority, check } = candidate
    const { exerciseId } = saved.training
    void save(
      async () =>
        advanceTrainingFocus(
          ctx(),
          focus.id,
          focus.rev,
          {
            ...priorityDraft(priority),
            exerciseId,
            baseline: await transferBaseline(priority.measurements),
            investigation: {
              candidateId: saved.candidateId,
              checkId: saved.checkId,
              stage: 'training',
              title: check.title,
              instructions: check.instructions,
              measurementIds: priority.measurements.map((measurement) => measurement.id),
            },
          },
          result,
        ),
      'Targeted training focus started.',
    )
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
  const isInvestigationCheck = visibleFocus?.investigation?.stage === 'check'
  const nextCandidate = isInvestigationCheck
    ? investigation.candidates.find(
        (candidate) =>
          candidate.id === visibleFocus.investigation?.candidateId &&
          candidate.check.id !== visibleFocus.investigation?.checkId &&
          !visibleFocus.previousTrials.some(
            (trial) => trial.investigation?.checkId === candidate.check.id,
          ),
      )
    : undefined
  const nextEvidenceCheck = nextCandidate?.check.stage !== 'transfer' ? nextCandidate : undefined
  const exercise = visibleFocus && getExercise(visibleFocus.exerciseId)
  const maintenance =
    !focus && !region ? focuses?.find((item) => maintenanceFollowupDue(item, dash.asOf)) : undefined
  const maintenanceReview = maintenance?.reviews.at(-1)
  const investigationPanel = !region ? (
    <WeaknessInvestigation
      key={String(openInvestigation)}
      result={investigation}
      initiallyOpen={openInvestigation && !isInvestigationCheck}
      activeFocus={!!focus}
      saving={saving}
      onStart={focuses && !focus ? startInvestigation : undefined}
    />
  ) : null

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
      {!isInvestigationCheck ? investigationPanel : null}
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
                : isInvestigationCheck
                  ? 'Investigation check'
                  : reviewDue
                    ? 'Review your focus'
                    : 'Active focus'}
            </Badge>
            <h3
              ref={activeHeading}
              tabIndex={-1}
              className="mt-1 scroll-mt-16 text-lg font-semibold"
            >
              {visibleFocus.title}
            </h3>
            <p className="text-sm text-text-2">
              {[exercise?.name, ...(visibleFocus.lifts ?? []).map((lift) => LIFT_NAME[lift])]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {visibleFocus.goalTitles.length ? (
              <p className="text-sm text-text-2">{visibleFocus.goalTitles.join(' · ')}</p>
            ) : null}
          </div>
          {isInvestigationCheck ? (
            <InvestigationCheckTracking
              focus={visibleFocus}
              asOf={dash.asOf}
              unit={unit}
              saving={saving}
              nextCheck={nextEvidenceCheck?.check}
              onAdvance={
                nextCandidate?.check.stage === 'transfer' && visibleFocus.investigation?.training
                  ? (result) => advance(visibleFocus, nextCandidate, result)
                  : undefined
              }
              onNextCheck={
                nextEvidenceCheck
                  ? (result) => {
                      focusAfterStart.current = true
                      void save(
                        async () =>
                          advanceTrainingFocus(
                            ctx(),
                            visibleFocus.id,
                            visibleFocus.rev,
                            await investigationDraft(nextEvidenceCheck),
                            result,
                          ),
                        'Next check started.',
                      )
                    }
                  : undefined
              }
              onRecord={(result) =>
                void save(
                  () => recordInvestigationCheck(ctx(), visibleFocus.id, visibleFocus.rev, result),
                  'Investigation check saved.',
                )
              }
            />
          ) : (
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
          )}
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
          {!reviewDue || isInvestigationCheck ? (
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
        <div className="text-sm text-text-2">
          <p>Add a lift or total goal to see what may be holding it back.</p>
          <Link
            to={{ name: 'settings-section', section: 'goals' }}
            className="inline-flex min-h-11 items-center gap-1 font-semibold text-accent-ink"
          >
            Set a strength goal <Icon name="chevronRight" size={14} />
          </Link>
        </div>
      )}
      {isInvestigationCheck ? investigationPanel : null}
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
            APEX traces how an underlying capacity could affect a movement, a phase of a lift and
            the goals that lift supports. Repeated measurements and movement reports rank ahead of
            untested relationships. A cause that could affect several goal lifts gets more weight
            when those links have comparable evidence.
          </p>
        </details>
      ) : null}
    </section>
  )
}

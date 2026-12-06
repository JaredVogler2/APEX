import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile, useSetting } from '../../app/db-context'
import { useWakeLock } from '../../app/useWakeLock'
import { SETTINGS } from '../../data/settings'
import { navigate } from '../../app/router'
import { useNow } from '../../app/useNow'
import { useCatalog, useEquipment, inventoryOf } from '../../app/useCatalog'
import { RepoError } from '../../data/errors'
import { listBaselines, standardFor } from '../../data/repositories/profile'
import { touchExercise } from '../../data/repositories/exercises'
import {
  addSlot,
  adjustRestTimer,
  clearRestTimer,
  deleteSet,
  logSet,
  pauseSession,
  resumeSession,
  sessionBundle,
  setActiveSlot,
  setSlotEquipment,
  skipSlot,
  updateSlotPrescription,
  type LogSetInput,
} from '../../data/repositories/sessions'
import type { PlannedSet, SetLog, Slot } from '../../data/records'
import { getExercise } from '../../domain/catalog/catalog'
import { substitutes } from '../../domain/catalog/graph'
import type { CatalogExercise } from '../../domain/catalog/types'
import { comparableKey, LOAD_CONVENTION_LABEL } from '../../domain/lifts/comparable'
import { newId } from '../../domain/ids/ids'
import { formatLoggedSet } from '../../domain/session/formatLoggedSet'
import { defaultPrescription, roleFor } from '../../domain/session/drafts'
import {
  activeElapsedSec,
  initialDraft,
  isPaused,
  lastComparableSet,
  nextOpenSlot,
  remainingPlanSec,
  slotProgress,
} from '../../domain/session/state'
import { formatDuration, formatLocalDate, formatMinutes } from '../../domain/time/time'
import { formatMass, fromKg, toKg, type MassUnit } from '../../domain/units/mass'
import { warmupRamp } from '../../domain/warmup/warmup'
import { Button, IconButton } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { primeAudio } from '../../ui/feedback'
import { Icon } from '../../ui/Icon'
import { Badge, Banner, EmptyState, Skeleton } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { Stepper } from '../../ui/Stepper'
import { useToast, useToastPlacement } from '../../ui/Toast'
import { ExerciseBrowser } from '../exercises/ExerciseBrowser'
import { ExerciseGuideSheet, ExerciseThumbnail } from '../exercises/ExerciseTechnique'
import { HoldTimer } from './HoldTimer'
import { loadingContext, toUnit, type LoadingContext } from './loading'
import { RestPanel } from './RestPanel'
import { SessionMenu } from './SessionMenu'
import { SetEntrySheet, type EntryValues } from './SetEntrySheet'
import { useFlag } from '../../app/useFlag'
import { screenIntents } from '../../coach/intents'
import { AskApex } from '../coach/AskApex'
import { SetDetailsSheet } from './SetDetailsSheet'
import { useWorkoutLock } from './useWorkoutLock'
import { ResilienceExtras } from './ResilienceExtras'
import { AdaptNotice } from './AdaptNotice'
import { adaptSession, type Adjustment } from '../../domain/planner/adapt'
import { estimateItem } from '../../domain/timing/timeModel'
import { useResilience } from '../../app/useResilience'
import { checkExercise, type SafetyConstraints } from '../../domain/resilience/safety'

const SET_TYPE_LABEL: Record<SetLog['setType'], string> = {
  warmup: 'Warm-up',
  working: 'Working',
  top: 'Top set',
  backoff: 'Back-off',
  amrap: 'AMRAP',
  drop: 'Drop set',
  timed: 'Timed',
}

interface Draft {
  key: string
  opId: string
  load: number | null
  reps: number | null
  hold: { sec: number | null; measured: boolean }
  rir: number | null
  setType: SetLog['setType']
  side: SetLog['side']
  assistance: number | null
  band: string | null
  source: string
}

/** The draft with values from typed or spoken entry (only the parts that were given). */
function applyEntry(d: Draft, v: EntryValues): Draft {
  return {
    ...d,
    load: v.load !== undefined ? v.load : d.load,
    reps: v.reps !== undefined ? v.reps : d.reps,
    rir: v.rir !== undefined ? v.rir : d.rir,
    side: v.side ?? d.side,
    setType: v.setType ?? d.setType,
    hold: v.holdSec !== undefined ? { sec: v.holdSec, measured: false } : d.hold,
  }
}

export function SessionRunner({ id }: { id: string }) {
  const { db, ctx, mode } = useDb()
  const toast = useToast()
  useToastPlacement('top')
  const profile = useProfile()
  const { exercises } = useCatalog()
  const { equipment } = useEquipment()
  const bundle = useLiveQuery(() => sessionBundle(db, id), [db, id])
  const baselines = useLiveQuery(() => listBaselines(db), [db])
  const now = useNow(500)
  const resilience = useResilience()
  const inProgress = bundle?.session.status === 'in-progress'
  const [keepAwake] = useSetting(SETTINGS.wakeLock)
  useWakeLock(keepAwake && !!inProgress)
  const lock = useWorkoutLock(id, !!inProgress)
  const [busy, setBusy] = useState(false)
  const [sheet, setSheet] = useState<
    | null
    | 'add'
    | 'swap'
    | 'menu'
    | 'finish'
    | 'cancel'
    | 'details'
    | 'guide'
    | 'set-type'
    | 'machine'
    | 'entry'
  >(null)
  const [voiceFlag] = useFlag('voice')
  const [detailsSet, setDetailsSet] = useState<SetLog | null>(null)
  useEffect(() => {
    if (lock.state === 'elsewhere' || lock.state === 'lost') {
      setSheet(null)
      setDetailsSet(null)
    }
  }, [lock.state])
  const unitPref = profile?.unitSystem ?? 'lb'

  const session = bundle?.session
  const slots = useMemo(() => bundle?.slots ?? [], [bundle])
  const sets = useMemo(() => bundle?.sets ?? [], [bundle])

  const activeSlot: Slot | null = useMemo(() => {
    if (!session) return null
    const current = slots.find((s) => s.id === session.activeSlotId && s.status !== 'skipped')
    if (current && !slotProgress(current, sets).complete) return current
    // Finished (or skipped) exercise: move on to the next unfinished one, or show completion.
    return nextOpenSlot(slots, sets, session.activeSlotId) ?? null
  }, [session, slots, sets])
  const lastDoneSlot = useMemo(
    () =>
      [...slots]
        .reverse()
        .find((s) => s.status !== 'skipped' && sets.some((x) => x.slotId === s.id)) ?? null,
    [slots, sets],
  )
  const ex: CatalogExercise | undefined = activeSlot
    ? getExercise(activeSlot.exerciseId)
    : undefined
  void exercises
  const progress = activeSlot ? slotProgress(activeSlot, sets) : null
  const planned = progress?.nextPlanned ?? null

  // Tagged with its exercise: useLiveQuery keeps the previous result while a new query runs, and
  // a stale history must never seed the next exercise's draft.
  const historyResult = useLiveQuery(
    async () =>
      activeSlot
        ? {
            exerciseId: activeSlot.exerciseId,
            sets: (await db.sets.where('exerciseId').equals(activeSlot.exerciseId).toArray()).filter(
              (s) => s.deletedAt === null,
            ),
          }
        : null,
    [db, activeSlot?.exerciseId],
  )
  const historyReady = !!activeSlot && historyResult?.exerciseId === activeSlot.exerciseId
  const history = historyReady ? historyResult!.sets : undefined

  const loading: LoadingContext | null = useMemo(
    () =>
      ex ? loadingContext(ex, equipment ?? [], unitPref, activeSlot?.equipmentId ?? null) : null,
    [ex, equipment, unitPref, activeSlot?.equipmentId],
  )

  const keyOf = (s: {
    exerciseId: string
    equipmentId: string | null
    standard: SetLog['standard']
  }) =>
    ex
      ? comparableKey(ex, {
          exerciseId: s.exerciseId,
          equipmentId: s.equipmentId,
          standard: s.standard,
        })
      : ''
  const currentStandard =
    ex?.liftGroup && profile ? standardFor(ex.liftGroup, profile.liftStandards) : null
  const currentKey = ex
    ? keyOf({
        exerciseId: ex.id,
        equipmentId: activeSlot?.equipmentId ?? loading?.equipment?.id ?? null,
        standard: currentStandard,
      })
    : ''
  const lastLoggedSet = sets.at(-1)
  const lastInSession = activeSlot
    ? ([...sets].reverse().find((s) => s.slotId === activeSlot.id && keyOf(s) === currentKey) ?? null)
    : null
  const lastComparable = useMemo(
    () => (history && ex ? lastComparableSet(history, ex, currentKey, id) : null),
    [history, ex, id, currentKey],
  )

  const baseline = useMemo(() => {
    if (!ex?.liftGroup || !baselines) return null
    const b =
      baselines.find((x) => x.exerciseId === ex.id) ??
      baselines.find((x) => x.liftGroup === ex.liftGroup)
    return b ? { loadKg: b.loadKg, reps: b.reps } : null
  }, [ex, baselines])

  const draftKey = activeSlot
    ? `${activeSlot.id}:${progress?.logged ?? 0}:${planned?.setType ?? 'x'}:${planned?.side ?? 'b'}:${currentKey}:${loading?.unit}`
    : ''
  const [storedDraft, setDraft] = useState<Draft | null>(null)
  const draft = storedDraft?.key === draftKey ? storedDraft : null
  useEffect(() => {
    if (!activeSlot || !ex || !loading || !equipment || !profile || !baselines || !historyReady)
      return
    if (draft?.key === draftKey) return
    const init = initialDraft({
      planned,
      lastInSession,
      lastComparable,
      baseline,
      toUnit: (kg) => toUnit(kg, loading.unit),
      roundDown: loading.roundDown,
    })
    setDraft({
      key: draftKey,
      opId: newId(),
      load: ex.loadConvention === 'bodyweight-plus' ? (init.load ?? 0) : init.load,
      reps: init.reps ?? (ex.tracking === 'reps' ? ex.typical.repRange[0] : null),
      hold: { sec: null, measured: false },
      rir: null,
      setType:
        planned?.setType ??
        (ex.tracking === 'time' ? 'timed' : (lastInSession?.setType ?? 'working')),
      side:
        planned?.side ??
        (ex.laterality === 'unilateral'
          ? lastInSession?.side === 'left'
            ? 'right'
            : 'left'
          : 'both'),
      assistance:
        ex.loadConvention === 'assistance'
          ? lastInSession?.assistanceKg != null
            ? toUnit(lastInSession.assistanceKg, loading.unit)
            : lastComparable?.assistanceKg != null
              ? toUnit(lastComparable.assistanceKg, loading.unit)
              : null
          : null,
      band: lastInSession?.bandLabel ?? lastComparable?.bandLabel ?? null,
      source: init.source,
    })
  }, [
    draftKey,
    activeSlot,
    ex,
    loading,
    planned,
    lastInSession,
    lastComparable,
    baseline,
    baselines,
    equipment,
    profile,
    historyReady,
    draft?.key,
  ])

  // Auto-advance away from a finished exercise.
  useEffect(() => {
    if (!session || !inProgress || !activeSlot || lock.state !== 'held') return
    if (session.activeSlotId !== activeSlot.id)
      void setActiveSlot(ctx(), session.id, activeSlot.id).catch(() => {})
  }, [session, inProgress, activeSlot, ctx, lock.state])

  if (bundle === undefined) {
    return (
      <div
        className="mx-auto max-w-xl space-y-3 px-4 pt-6"
        role="status"
        aria-label="Loading workout"
      >
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }
  if (bundle === null || bundle.session.deletedAt !== null) {
    return (
      <div className="mx-auto max-w-xl px-4 pt-16">
        <EmptyState
          icon="search"
          title="Workout not found"
          action={<Button onClick={() => navigate({ name: 'train' })}>Back to Train</Button>}
        />
      </div>
    )
  }
  if (!inProgress || !session) {
    return (
      <div className="mx-auto max-w-xl px-4 pt-16">
        <EmptyState
          icon="circleCheck"
          title="This workout has ended"
          action={
            <Button
              variant="primary"
              onClick={() => navigate({ name: 'session-review', id }, { replace: true })}
            >
              View summary
            </Button>
          }
        />
      </div>
    )
  }

  const paused = isPaused(session.pauses)
  const elapsed = activeElapsedSec(session.startedAt, session.pauses, now)
  const remaining = remainingPlanSec(slots, sets, getExercise)
  const projected = elapsed + remaining
  const budgetSec = session.timeBudgetMin * 60
  const overBudget = !paused && projected > budgetSec + 60
  const readOnly = lock.state !== 'held'

  async function applyAdjustment(a: Adjustment) {
    if (!activeSlot || !ex) return
    try {
      if (a.kind === 'stop-exercise') {
        await skipSlot(ctx(), activeSlot.id, 'pain')
        toast({ message: 'Exercise stopped. Logged with reason "pain".' })
        return
      }
      if (a.kind === 'drop-slot') {
        await skipSlot(ctx(), a.slotId, 'time')
        toast({ message: 'Skipped to stay on time.' })
        return
      }
      const inc = unitPref === 'lb' ? (ex.increments?.lb ?? 5) * 0.45359237 : (ex.increments?.kg ?? 2.5)
      const done = sets.filter((x) => x.slotId === activeSlot.id && x.deletedAt === null).length
      const next = activeSlot.prescription.map((p, i) => {
        if (i < done || p.setType === 'warmup' || p.targetLoadKg === null) return p
        if (a.kind === 'reduce-load') return { ...p, targetLoadKg: Math.max(0, Math.floor((p.targetLoadKg * (1 - a.pct / 100)) / inc + 1e-9) * inc) }
        return p.setType === 'backoff' ? { ...p, targetLoadKg: p.targetLoadKg + a.kg } : p
      })
      await updateSlotPrescription(ctx(), activeSlot.id, next)
      if (draft?.load != null && loading) {
        const newLoad = a.kind === 'reduce-load' ? loading.roundDown(draft.load * (1 - a.pct / 100)) : draft.load + toUnit(a.kg, loading.unit)
        setDraft({ ...draft, load: Math.max(0, newLoad) })
      }
      toast({ message: a.kind === 'reduce-load' ? 'Remaining sets lowered.' : 'Back-offs nudged up.', tone: 'good' })
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not apply.', tone: 'bad' })
    }
  }

  async function doLog(d: Draft | null = draft) {
    if (!activeSlot || !ex || !d || d.key !== draftKey || !loading || !session || readOnly || paused || busy) return
    primeAudio()
    const timed = d.setType === 'timed'
    if (!timed && (d.reps === null || d.reps < 0))
      return toast({ message: 'Enter reps (0 for a missed attempt).', tone: 'warn' })
    if (timed && !(d.hold.sec && d.hold.sec > 0))
      return toast({ message: 'Time the hold or enter seconds.', tone: 'warn' })
    const needsLoad =
      ex.loadConvention === 'total' ||
      ex.loadConvention === 'per-hand' ||
      ex.loadConvention === 'stack' ||
      ex.loadConvention === 'plate-loaded'
    if (ex.loadConvention === 'assistance' && d.assistance === null)
      return toast({ message: 'Enter the assistance weight (0 if unassisted).', tone: 'warn' })
    if (needsLoad && (d.load === null || d.load <= 0))
      return toast({ message: 'Enter the weight.', tone: 'warn' })
    const isLastPlanned =
      progress !== null &&
      progress.nextIndex !== null &&
      progress.nextIndex === progress.planned - 1
    const restAfter = planned?.restSec ?? ex.typical.restSec[0]
    const input: LogSetInput = {
      opId: d.opId,
      sessionId: session.id,
      slotId: activeSlot.id,
      exerciseId: ex.id,
      equipmentId: activeSlot.equipmentId ?? loading.equipment?.id ?? null,
      setType: d.setType,
      side: d.side,
      entered:
        d.load !== null &&
        ex.loadConvention !== 'none' &&
        ex.loadConvention !== 'band' &&
        ex.loadConvention !== 'assistance'
          ? { value: d.load, unit: loading.unit }
          : null,
      assistanceEntered:
        ex.loadConvention === 'assistance' && d.assistance !== null
          ? { value: d.assistance, unit: loading.unit }
          : null,
      bandLabel: d.band,
      reps: timed ? null : d.reps,
      completed: timed ? true : (d.reps ?? 0) > 0,
      failedReps: !timed && d.reps === 0 ? 1 : null,
      durationSec: timed ? d.hold.sec : null,
      durationMeasured: timed ? d.hold.measured : false,
      rir: d.rir,
      rpe: null,
      tempo: planned?.tempo ?? null,
      standard: currentStandard,
      planned: planned as PlannedSet | null,
      restAfterSec: isLastPlanned ? Math.min(restAfter, 120) : restAfter,
    }
    setBusy(true)
    try {
      const r = await logSet(ctx(), input)
      if (!r.duplicate) {
        void touchExercise(ctx(), ex.id)
        const isSingle =
          r.set.reps === 1 && r.set.completed && !!ex.liftGroup && r.set.setType !== 'warmup'
        toast({
          message: isSingle
            ? 'Single logged — open details to confirm it for your goals.'
            : 'Set logged',
          tone: 'good',
          action: {
            label: 'Undo',
            run: async () => {
              if (!lock.isOwner()) return
              await deleteSet(ctx(), r.set.id)
              toast({ message: 'Set removed.' })
            },
          },
        })
        if (isSingle) {
          setDetailsSet(r.set)
          setSheet('details')
        }
      }
    } catch (e) {
      toast({
        message: e instanceof RepoError ? e.userMessage : 'Could not save the set.',
        tone: 'bad',
      })
    } finally {
      setBusy(false)
    }
  }

  const addWarmups = async () => {
    if (!activeSlot || !ex || !loading || !draft?.load) return
    const ramp = warmupRamp({
      working: draft.load,
      bar: loading.bar?.barWeight ?? null,
      round: loading.roundDown,
      workingReps: draft.reps ?? 5,
      heavy: (draft.reps ?? 5) <= 3,
    })
    if (!ramp.length)
      return toast({ message: 'This load is light enough to start without warm-up sets.' })
    const warm: PlannedSet[] = ramp.map((w) => ({
      setType: 'warmup',
      targetReps: w.reps,
      targetRepsMax: null,
      targetLoadKg: toKg(w.load, loading.unit),
      targetRir: null,
      targetDurationSec: null,
      restSec: w.restSec,
      tempo: null,
      side: 'both',
    }))
    try {
      await updateSlotPrescription(ctx(), activeSlot.id, [...warm, ...activeSlot.prescription])
    } catch (e) {
      toast({
        message: e instanceof RepoError ? e.userMessage : 'Could not add warm-ups.',
        tone: 'bad',
      })
    }
  }

  const nextLabel = (() => {
    if (!activeSlot || !progress) return undefined
    if (progress.nextPlanned) {
      const p = progress.nextPlanned
      const load =
        draft?.load != null && loading
          ? formatMass(toKg(draft.load, loading.unit), loading.unit)
          : ''
      return `${SET_TYPE_LABEL[p.setType]} ${progress.logged + 1}/${progress.planned}${load ? ` · ${load}` : ''}${p.targetReps ? ` × ${p.targetReps}` : p.targetDurationSec ? ` · ${p.targetDurationSec}s` : ''}`
    }
    const n = nextOpenSlot(slots, sets, activeSlot.id)
    return n ? getExercise(n.exerciseId)?.name : 'Finish when ready'
  })()

  const showWarmupOffer =
    !!ex &&
    !!activeSlot &&
    !!draft?.load &&
    progress?.logged === 0 &&
    !activeSlot.prescription.some((p) => p.setType === 'warmup') &&
    (activeSlot.role === 'main' || activeSlot.role === 'secondary') &&
    ex.tracking === 'reps' &&
    (ex.loadConvention === 'total' || ex.loadConvention === 'per-hand')

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
      {/* Header */}
      <header className="safe-top sticky top-0 z-20 border-b border-line bg-bg/95 px-3 pb-2 pt-2 backdrop-blur">
        <div className="flex items-center gap-2">
          <IconButton
            icon="chevronDown"
            label="Minimize workout"
            onClick={() => navigate({ name: 'train' })}
          />
          <div className="min-w-0 flex-1 text-center">
            <p className="truncate text-[15px] font-semibold">
              {session.title}
              {mode === 'demo' ? ' · demo' : ''}
            </p>
            <p className={cx('num text-[13px]', overBudget ? 'font-semibold text-warn' : 'text-text-2')}>
              {paused ? (
                `Paused · ${formatDuration(elapsed)} active`
              ) : (
                <>
                  {formatDuration(elapsed)} ·{' '}
                  {remaining > 0
                    ? `~${Math.max(1, Math.round(remaining / 60))} min left`
                    : 'plan complete'}
                  {overBudget
                    ? ` · ${formatMinutes(projected - budgetSec)} over ${session.timeBudgetMin} min`
                    : ` of ${session.timeBudgetMin} min`}
                </>
              )}
            </p>
          </div>
          <AskApex
            variant="icon"
            intents={screenIntents('session', {
              exerciseId: activeSlot?.exerciseId,
              exerciseName: ex?.name,
              // "What to cut?" only when the rest of the plan no longer fits the time budget.
              minutesLeft: overBudget ? Math.max(5, (budgetSec - elapsed) / 60) : undefined,
            })}
          />
          <IconButton icon="ellipsis" label="Workout menu" disabled={readOnly} onClick={() => setSheet('menu')} />
        </div>
        <div
          role="group"
          aria-label="Workout controls"
          className="mx-auto mt-1 grid max-w-xs grid-cols-2 gap-2"
        >
          <Button
            size="sm"
            variant="secondary"
            icon={paused ? 'play' : 'pause'}
            className="min-h-11"
            disabled={readOnly}
            onClick={() => void (paused ? resumeSession : pauseSession)(ctx(), session.id)}
          >
            {paused ? 'Resume workout' : 'Pause workout'}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon="x"
            className="min-h-11"
            disabled={readOnly}
            onClick={() => setSheet('cancel')}
          >
            Cancel workout
          </Button>
        </div>
        {/* Exercise strip */}
        <div className="-mx-1 mt-2 flex items-center gap-2 px-1">
          <nav
            aria-label="Exercises in this workout"
            className="no-scrollbar flex min-w-0 flex-1 gap-1.5 overflow-x-auto"
          >
            {slots.map((s) => {
              const p = slotProgress(s, sets)
              const e = getExercise(s.exerciseId)
              const active = s.id === activeSlot?.id
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={readOnly}
                  aria-current={active ? 'step' : undefined}
                  onClick={() => void setActiveSlot(ctx(), session.id, s.id)}
                  className={cx(
                    'flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold',
                    active ? 'border-text bg-text text-bg' : 'border-line bg-surface text-text-2',
                    s.status === 'skipped' && 'line-through opacity-60',
                  )}
                >
                  {p.complete ? <Icon name="check" size={14} strokeWidth={3} /> : null}
                  <span className="max-w-[9rem] truncate">{e?.name ?? 'Exercise'}</span>
                  {p.planned ? (
                    <span className="num opacity-70">
                      {p.logged}/{p.planned}
                    </span>
                  ) : null}
                </button>
              )
            })}
            <button
              type="button"
              disabled={readOnly}
              onClick={() => setSheet('add')}
              className="flex min-h-10 shrink-0 items-center gap-1 rounded-full border border-dashed border-line px-3 text-[13px] font-semibold text-text-2"
            >
              <Icon name="plus" size={14} /> Add
            </button>
          </nav>
          {ex ? (
            <button
              type="button"
              onClick={() => setSheet('guide')}
              aria-label={`How to do ${ex.name}`}
              aria-haspopup="dialog"
              className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-surface-2 pr-2.5 text-[13px] font-semibold text-accent-ink"
            >
              <ExerciseThumbnail id={ex.id} />
              How to
            </button>
          ) : null}
        </div>
      </header>

      {lock.state === 'elsewhere' || lock.state === 'lost' ? (
        <div className="px-4 pt-3">
          <Banner
            tone="warn"
            title={
              lock.state === 'lost'
                ? 'Workout opened in another tab'
                : 'This workout is open in another tab'
            }
            action={
              <Button size="sm" variant="secondary" onClick={lock.takeOver}>
                Use this tab
              </Button>
            }
          >
            To keep your log consistent, only one tab can record sets at a time.
          </Banner>
        </div>
      ) : null}

      <fieldset disabled={readOnly} className="contents" aria-label="Active workout">
      <div className="flex-1 px-4 pb-4 pt-4">
        {paused ? (
          <Banner tone="info" title="Workout paused">
            Paused time doesn't count toward your session.
          </Banner>
        ) : null}

        {!activeSlot || !ex ? (
          <EmptyState
            icon={slots.length ? 'circleCheck' : 'dumbbell'}
            title={slots.length ? 'Every planned exercise is done' : 'Add your first exercise'}
            action={
              <div className="flex flex-col gap-2">
                {slots.length ? (
                  <Button variant="primary" icon="circleCheck" onClick={() => setSheet('finish')}>
                    Finish workout
                  </Button>
                ) : null}
                <Button
                  variant={slots.length ? 'secondary' : 'primary'}
                  icon="plus"
                  onClick={() => setSheet('add')}
                  disabled={readOnly}
                >
                  Add exercise
                </Button>
                {lastLoggedSet ? (
                  <Button
                    variant="ghost"
                    icon="notebookPen"
                    disabled={readOnly}
                    onClick={() => {
                      setDetailsSet(lastLoggedSet)
                      setSheet('details')
                    }}
                  >
                    Details for last set
                  </Button>
                ) : null}
                {lastDoneSlot ? (
                  <Button
                    variant="ghost"
                    disabled={readOnly}
                    onClick={async () => {
                      const lastPlan = lastDoneSlot.prescription
                        .filter((p) => p.setType !== 'warmup')
                        .at(-1)
                      const ex2 = getExercise(lastDoneSlot.exerciseId)
                      const extra: PlannedSet = lastPlan
                        ? {
                            ...lastPlan,
                            setType: lastPlan.setType === 'warmup' ? 'working' : lastPlan.setType,
                          }
                        : (defaultPrescription(ex2!, { sets: 1 })[0] as PlannedSet)
                      await updateSlotPrescription(ctx(), lastDoneSlot.id, [
                        ...lastDoneSlot.prescription,
                        extra,
                      ])
                      await setActiveSlot(ctx(), session.id, lastDoneSlot.id)
                    }}
                  >
                    One more set of {getExercise(lastDoneSlot.exerciseId)?.name}
                  </Button>
                ) : null}
              </div>
            }
          >
            {slots.length
              ? 'Add something else, or finish to see your summary.'
              : 'Search the library and log sets as you go.'}
          </EmptyState>
        ) : (
          <ExerciseHeader
            ex={ex}
            slot={activeSlot}
            progress={progress!}
            planned={planned}
            lastComparable={lastComparable}
            loading={loading}
            draftSource={draft?.source ?? 'none'}
            onSwap={() => setSheet('swap')}
            onMachine={() => setSheet('machine')}
            standardLabel={
              currentStandard
                ? Object.values(currentStandard)
                    .filter((v) => typeof v === 'string')
                    .join(' · ')
                : null
            }
          />
        )}

        {ex && resilience ? <SafetyNotice ex={ex} constraints={resilience.constraints} onSwap={() => setSheet('swap')} /> : null}
        {ex && activeSlot && resilience && !readOnly && progress && progress.logged > 0 ? (
          <AdaptNotice
            key={`${activeSlot.id}:${progress.logged}`}
            adjustments={adaptSession({
              role: activeSlot.role,
              prescription: activeSlot.prescription,
              logged: sets.filter((x) => x.slotId === activeSlot.id && x.deletedAt === null).map((x) => ({ setType: x.setType, reps: x.reps, loadKg: x.loadKg, rir: x.rir ?? (x.rpe !== null ? 10 - x.rpe : null), completed: x.completed, painScore: x.painScore })),
              remaining: slots
                .filter((x) => x.id !== activeSlot.id && x.status !== 'skipped' && x.status !== 'done')
                .map((x) => {
                  const e2 = getExercise(x.exerciseId)
                  return {
                    slotId: x.id,
                    name: e2?.name ?? x.exerciseId,
                    optional: x.role === 'accessory' || x.role === 'resilience',
                    estSec: e2 ? estimateItem({ setupSec: e2.typical.setupSec, secPerRep: e2.typical.secPerRep, sets: x.prescription.map((p) => ({ reps: p.targetReps ?? e2.typical.repRange[0], durationSec: p.targetDurationSec, restSec: p.restSec, tempo: p.tempo })) }).total : 0,
                  }
                }),
              elapsedSec: elapsed,
              budgetSec,
              remainingSec: remaining,
              incrementKg: unitPref === 'lb' ? (ex.increments?.lb ?? 5) * 0.45359237 : (ex.increments?.kg ?? 2.5),
              safety: checkExercise(ex, resilience.constraints).mode,
            })}
            onApply={(a) => applyAdjustment(a)}
          />
        ) : null}
        {ex && activeSlot ? <ResilienceExtras key={activeSlot.id} ex={ex} tempo={planned?.tempo ?? ex.resilience?.tempo ?? null} reps={planned?.targetReps ?? null} sessionId={session.id} /> : null}

        {showWarmupOffer && draft?.load && loading ? (
          <div className="mt-3 rounded-2xl border border-line bg-surface p-3">
            <p className="text-[14px] font-semibold">Warm-up ramp</p>
            <p className="num text-[14px] text-text-2">
              {warmupRamp({
                working: draft.load,
                bar: loading.bar?.barWeight ?? null,
                round: loading.roundDown,
                workingReps: draft.reps ?? 5,
                heavy: (draft.reps ?? 5) <= 3,
              })
                .map((w) => `${w.load}×${w.reps}`)
                .join(' · ') || 'Not needed at this load'}
            </p>
            <div className="mt-2 flex gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void addWarmups()}
                disabled={readOnly}
              >
                Add warm-up sets
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Bottom control panel (thumb zone) */}
      {activeSlot && ex && draft && loading ? (
        <section
          aria-label="Log a set"
          className="safe-bottom [@media(min-height:850px)]:sticky bottom-0 z-10 space-y-3 border-t border-line bg-surface px-4 pb-4 pt-3 shadow-[0_-8px_24px_rgb(0_0_0/0.06)]"
        >
          {session.restTimer && !paused ? (
            <RestPanel
              timer={session.restTimer}
              now={now}
              onAdjust={(d) => void adjustRestTimer(ctx(), session.id, d)}
              onSkip={() => void clearRestTimer(ctx(), session.id)}
              {...(nextLabel ? { nextLabel } : {})}
            />
          ) : null}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSheet('set-type')}
              disabled={readOnly}
              className="flex min-h-10 items-center gap-1 rounded-full bg-surface-2 px-3 text-[13px] font-semibold"
            >
              {SET_TYPE_LABEL[draft.setType]} <Icon name="chevronDown" size={14} />
            </button>
            {ex.laterality === 'unilateral' ? (
              <div
                role="radiogroup"
                aria-label="Side"
                className="flex rounded-full bg-surface-2 p-0.5"
              >
                {(['left', 'right'] as const).map((side) => (
                  <button
                    key={side}
                    type="button"
                    role="radio"
                    aria-checked={draft.side === side}
                    onClick={() => setDraft({ ...draft, side })}
                    className={cx(
                      'min-h-9 rounded-full px-3 text-[13px] font-semibold',
                      draft.side === side ? 'bg-surface shadow-sm' : 'text-text-2',
                    )}
                  >
                    {side === 'left' ? 'Left' : 'Right'}
                  </button>
                ))}
              </div>
            ) : null}
            <span className="num text-[13px] font-semibold text-text-2">
              {progress?.nextIndex !== null && progress
                ? `Set ${progress.logged + 1} of ${progress.planned}`
                : `Extra set ${progress ? progress.logged + 1 : 1}`}
            </span>
          </div>

          <LoadControl ex={ex} loading={loading} draft={draft} setDraft={setDraft} />
          {draft.setType === 'timed' ? (
            <HoldTimer
              key={draft.key}
              target={planned?.targetDurationSec ?? ex.resilience?.holdSec ?? null}
              value={draft.hold}
              onChange={(hold) => setDraft({ ...draft, hold })}
            />
          ) : (
            <>
              <div>
                <Stepper
                  value={draft.reps}
                  onChange={(v) => setDraft({ ...draft, reps: v })}
                  step={1}
                  min={0}
                  max={100}
                  label="Reps"
                  unit={
                    planned?.targetRepsMax
                      ? `reps (target ${planned.targetReps}–${planned.targetRepsMax})`
                      : 'reps'
                  }
                  decimals={0}
                  testId="reps-stepper"
                />
              </div>
              <div
                className="flex items-center gap-1.5"
                role="group"
                aria-label="Reps in reserve (optional)"
              >
                <span className="w-12 shrink-0 text-[12px] font-semibold leading-tight text-text-2">
                  Reps left
                </span>
                {[0, 1, 2, 3, 4, 5].map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={draft.rir === r}
                    aria-label={`${r}${r === 5 ? ' or more' : ''} reps in reserve`}
                    onClick={() => setDraft({ ...draft, rir: draft.rir === r ? null : r })}
                    className={cx(
                      'num min-h-10 flex-1 rounded-xl text-[15px] font-semibold',
                      draft.rir === r ? 'bg-text text-bg' : 'bg-surface-2 text-text-2',
                    )}
                  >
                    {r === 5 ? '5+' : r}
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="xl"
              className="shrink-0 px-4"
              aria-label="Details for last set"
              disabled={!lastLoggedSet || readOnly}
              onClick={() => {
                if (lastLoggedSet) {
                  setDetailsSet(lastLoggedSet)
                  setSheet('details')
                }
              }}
            >
              <Icon name="notebookPen" size={22} />
            </Button>
            {voiceFlag ? (
              <Button
                variant="secondary"
                size="xl"
                className="shrink-0 px-4"
                aria-label="Type or say a set"
                disabled={readOnly || paused}
                onClick={() => setSheet('entry')}
              >
                <Icon name="keyboard" size={22} />
              </Button>
            ) : null}
            <Button
              variant="primary"
              size="xl"
              block
              loading={busy}
              disabled={readOnly || paused || (draft.setType === 'timed' && !draft.hold.sec)}
              onClick={() => void doLog()}
              data-testid="log-set"
            >
              {draft.setType === 'timed'
                ? 'Log hold'
                : `Log set${progress && progress.nextIndex !== null ? ` ${progress.logged + 1}` : ''}`}
            </Button>
          </div>
        </section>
      ) : null}

      </fieldset>

      {voiceFlag && ex && draft && loading ? (
        <SetEntrySheet
          open={sheet === 'entry'}
          onClose={() => setSheet(null)}
          exercise={ex}
          exercises={exercises}
          unit={loading.unit}
          currentLoad={draft.load}
          voice={voiceFlag}
          onFill={(v) => {
            setDraft(applyEntry(draft, v))
            setSheet(null)
          }}
          onLog={(v) => {
            const next = applyEntry(draft, v)
            setDraft(next)
            setSheet(null)
            void doLog(next)
          }}
        />
      ) : null}

      <SessionMenu
        open={sheet === 'menu' || sheet === 'finish' || sheet === 'cancel'}
        startView={sheet === 'finish' ? 'end' : sheet === 'cancel' ? 'cancel' : 'main'}
        onClose={() => setSheet(null)}
        session={session}
        slots={slots}
        sets={sets}
        activeSlot={activeSlot}
        canCancel={!readOnly}
        onPause={() => void pauseSession(ctx(), session.id)}
        onResume={() => void resumeSession(ctx(), session.id)}
      />

      <ExerciseGuideSheet exercise={sheet === 'guide' ? ex : undefined} onClose={() => setSheet(null)} />

      <Sheet open={sheet === 'add'} onClose={() => setSheet(null)} title="Add exercise" size="full">
        <ExerciseBrowser
          actionLabel="Add"
          onSelect={async (e) => {
            try {
              await addSlot(
                ctx(),
                session.id,
                {
                  exerciseId: e.id,
                  equipmentId: null,
                  role: roleFor(e),
                  prescription: defaultPrescription(e, { role: roleFor(e) }),
                  supersetGroup: null,
                },
                { makeActive: true },
              )
              setSheet(null)
            } catch (err) {
              toast({
                message: err instanceof RepoError ? err.userMessage : 'Could not add.',
                tone: 'bad',
              })
            }
          }}
        />
      </Sheet>

      {activeSlot && ex ? (
        <SwapSheet
          open={sheet === 'swap'}
          onClose={() => setSheet(null)}
          ex={ex}
          slotId={activeSlot.id}
          equipment={equipment ?? []}
          constraints={resilience?.constraints ?? null}
        />
      ) : null}

      <Sheet open={sheet === 'set-type'} onClose={() => setSheet(null)} title="Set type">
        <div className="grid grid-cols-2 gap-2 pb-2">
          {(ex?.tracking === 'time'
            ? (['timed'] as const)
            : (['warmup', 'working', 'top', 'backoff', 'amrap', 'drop'] as const)
          ).map((t) => (
            <Button
              key={t}
              variant={draft?.setType === t ? 'primary' : 'secondary'}
              onClick={() => {
                if (draft) setDraft({ ...draft, setType: t })
                setSheet(null)
              }}
            >
              {SET_TYPE_LABEL[t]}
            </Button>
          ))}
        </div>
        <p className="pb-2 text-[13px] text-text-2">
          AMRAP sets are capped by technique: stop when form breaks or with 1 rep left. Warm-up sets
          never count toward records.
        </p>
      </Sheet>

      {loading && activeSlot ? (
        <Sheet open={sheet === 'machine'} onClose={() => setSheet(null)} title="Which equipment?">
          <div className="space-y-2 pb-2">
            {loading.instances.length === 0 ? (
              <p className="text-text-2">
                No matching equipment listed. Add machines in Settings → Equipment to track them
                separately.
              </p>
            ) : null}
            {loading.instances.map((m) => (
              <Button
                key={m.id}
                block
                variant={
                  (activeSlot.equipmentId ?? loading.equipment?.id) === m.id
                    ? 'primary'
                    : 'secondary'
                }
                onClick={async () => {
                  await setSlotEquipment(ctx(), activeSlot.id, m.id)
                  setSheet(null)
                }}
              >
                {m.name}
                {m.model ? ` · ${m.model}` : ''}
              </Button>
            ))}
            <p className="text-[13px] text-text-2">Loads are only compared on the same machine.</p>
          </div>
        </Sheet>
      ) : null}

      <SetDetailsSheet
        open={sheet === 'details' && detailsSet !== null}
        set={detailsSet}
        unit={loading?.unit ?? unitPref}
        onClose={() => {
          setSheet(null)
          setDetailsSet(null)
        }}
        slotId={detailsSet?.slotId ?? null}
      />
    </div>
  )
}

function ExerciseHeader({
  ex,
  slot,
  progress,
  planned,
  lastComparable,
  loading,
  draftSource,
  onSwap,
  onMachine,
  standardLabel,
}: {
  ex: CatalogExercise
  slot: Slot
  progress: ReturnType<typeof slotProgress>
  planned: PlannedSet | null
  lastComparable: SetLog | null
  loading: LoadingContext | null
  draftSource: string
  onSwap: () => void
  onMachine: () => void
  standardLabel: string | null
}) {
  const unit = loading?.unit ?? 'lb'
  const target = planned ? targetLabel(planned, unit) : null
  return (
    <section aria-labelledby="ex-name">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge
              tone={
                slot.role === 'main' ? 'accent' : slot.role === 'resilience' ? 'info' : 'neutral'
              }
            >
              {slot.role === 'main'
                ? 'Main lift'
                : slot.role === 'resilience'
                  ? 'Tendon & stability'
                  : slot.role === 'secondary'
                    ? 'Supporting'
                    : 'Accessory'}
            </Badge>
            {standardLabel ? <Badge>{standardLabel}</Badge> : null}
            {slot.focusId ? <Badge tone="accent">Training focus</Badge> : null}
          </div>
          <h1 id="ex-name" className="mt-1.5 text-[26px] font-bold leading-tight">
            {ex.name}
          </h1>
        </div>
        <div className="flex shrink-0 gap-1">
          <IconButton
            icon="arrowLeftRight"
            label="Swap exercise"
            onClick={onSwap}
            variant="secondary"
            size="sm"
          />
        </div>
      </div>
      {slot.rationale ? <p className="mt-1 text-[14px] text-text-2">{slot.rationale}</p> : null}
      <dl className="mt-3 space-y-1.5 text-[15px]">
        {target ? (
          <div className="flex gap-2">
            <dt className="w-20 shrink-0 text-text-2">Target</dt>
            <dd className="num font-semibold">{target}</dd>
          </div>
        ) : (
          <div className="flex gap-2">
            <dt className="w-20 shrink-0 text-text-2">Target</dt>
            <dd className="text-text-2">
              {progress.planned ? 'Extra set — log what you do' : 'No plan — log what you do'}
            </dd>
          </div>
        )}
        <div className="flex gap-2">
          <dt className="w-20 shrink-0 text-text-2">Last time</dt>
          <dd className="num">
            {lastComparable ? (
              `${formatLoggedSet(lastComparable, unit)}${lastComparable.rir != null ? ` @ RIR ${lastComparable.rir}` : lastComparable.rpe != null ? ` @ RPE ${lastComparable.rpe}` : ''} · ${formatLocalDate(lastComparable.localDate)}`
            ) : (
              <span className="text-text-2">No comparable sets yet</span>
            )}
          </dd>
        </div>
      </dl>
      {draftSource === 'baseline' ? (
        <p className="mt-1.5 text-[13px] text-text-2">
          Starting weight estimated from your self-reported set (rounded down). Adjust freely.
        </p>
      ) : null}
      {draftSource === 'none' && ex.loadConvention !== 'none' && ex.tracking === 'reps' ? (
        <p className="mt-1.5 text-[13px] text-text-2">
          No history yet — pick a weight you could lift for the target reps with 2–3 to spare.
        </p>
      ) : null}
      {ex.comparability === 'equipment-instance' ? (
        <button
          type="button"
          onClick={onMachine}
          className="mt-2 flex min-h-10 items-center gap-1.5 rounded-xl bg-surface-2 px-3 text-[13px] font-semibold"
        >
          <Icon name="slidersHorizontal" size={15} />{' '}
          {loading?.equipment ? loading.describe : 'Choose machine'}{' '}
          <Icon name="chevronDown" size={14} />
        </button>
      ) : null}
      {ex.loadConvention !== 'total' &&
      ex.loadConvention !== 'stack' &&
      ex.loadConvention !== 'plate-loaded' ? (
        <p className="mt-1 text-[12px] text-text-3">{LOAD_CONVENTION_LABEL[ex.loadConvention]}</p>
      ) : null}
    </section>
  )
}

function LoadControl({
  ex,
  loading,
  draft,
  setDraft,
}: {
  ex: CatalogExercise
  loading: LoadingContext
  draft: Draft
  setDraft: (d: Draft) => void
}) {
  if (ex.loadConvention === 'none') return null
  if (ex.loadConvention === 'band') {
    return (
      <div className="flex gap-1.5" role="group" aria-label="Band">
        {['Light', 'Medium', 'Heavy', 'X-heavy'].map((b) => (
          <button
            key={b}
            type="button"
            aria-pressed={draft.band === b}
            onClick={() => setDraft({ ...draft, band: b })}
            className={cx(
              'min-h-11 flex-1 rounded-xl text-[14px] font-semibold',
              draft.band === b ? 'bg-text text-bg' : 'bg-surface-2 text-text-2',
            )}
          >
            {b}
          </button>
        ))}
      </div>
    )
  }
  if (ex.loadConvention === 'assistance') {
    return (
      <Stepper
        value={draft.assistance}
        onChange={(v) => setDraft({ ...draft, assistance: v })}
        step={loading.step}
        min={0}
        max={500}
        label="Assistance"
        unit={`${loading.unit} assistance · lower is harder`}
        allowNull
      />
    )
  }
  const sol = draft.load !== null ? loading.plates(draft.load) : null
  const other = loading.unit === 'lb' ? 'kg' : 'lb'
  return (
    <div>
      <Stepper
        value={draft.load}
        onChange={(v) => setDraft({ ...draft, load: v })}
        onStep={(dir) => loading.next(draft.load, dir)}
        step={loading.step}
        min={0}
        max={2000}
        label={ex.loadConvention === 'bodyweight-plus' ? 'Added weight' : 'Weight'}
        unit={`${loading.unit}${ex.loadConvention === 'per-hand' ? ' per hand' : ex.loadConvention === 'bodyweight-plus' ? ' added' : ''}`}
        allowNull={ex.loadConvention !== 'bodyweight-plus'}
        testId="load-stepper"
      />
      <p className="num mt-1 text-center text-[13px] text-text-2" aria-live="polite">
        {sol
          ? (sol.perSide.length ? `${sol.perSide.join(' · ')} per side` : 'Empty bar') +
            (sol.exact ? '' : ` · loads ${sol.total} ${loading.unit}`)
          : null}
        {draft.load !== null && draft.load > 0
          ? `${sol ? ' · ' : ''}≈ ${Math.round(fromKg(toKg(draft.load, loading.unit), other) * 10) / 10} ${other}`
          : null}
      </p>
    </div>
  )
}

const rank = (c: ReturnType<typeof checkExercise> | null) => (c === null || c.mode === 'ok' ? 0 : c.mode === 'hold' ? 1 : 2)

function SwapSheet({
  open,
  onClose,
  ex,
  slotId,
  equipment,
  constraints,
}: {
  open: boolean
  onClose: () => void
  ex: CatalogExercise
  slotId: string
  equipment: Parameters<typeof inventoryOf>[0]
  constraints: SafetyConstraints | null
}) {
  const { ctx } = useDb()
  const toast = useToast()
  const { exercises } = useCatalog()
  const [browse, setBrowse] = useState(false)
  const inventory = inventoryOf(equipment)
  const currentBlocked = constraints ? checkExercise(ex, constraints).mode === 'blocked' : false
  const { options, affected } = useMemo(() => {
    const inv =
      (equipment?.length ?? 0) > 0
        ? inventory
        : {
            kinds: new Set([
              'barbell',
              'plates',
              'rack',
              'bench',
              'dumbbells',
              'cable',
              'machine-selectorized',
              'machine-plate-loaded',
              'bodyweight-station',
              'band',
            ] as const),
          }
    if (!constraints) return { options: substitutes(ex, exercises, { inventory: inv }, 8).map((o) => ({ ...o, check: null })), affected: [] }
    // Safety first: search the whole catalog for allowed matches, then show held ones after allowed.
    const safe = substitutes(ex, exercises, { inventory: inv, blockedTissues: constraints.tissueLimits }, 40)
      .map((o) => ({ ...o, check: checkExercise(o.exercise, constraints) }))
      .filter((o) => o.check.mode !== 'blocked')
      .map((o, i) => ({ ...o, i }))
      .sort((a, b) => rank(a.check) - rank(b.check) || a.i - b.i)
      .slice(0, 8)
    const blocked = currentBlocked
      ? substitutes(ex, exercises, { inventory: inv }, 4)
          .map((o) => ({ ...o, check: checkExercise(o.exercise, constraints) }))
          .filter((o) => o.check.mode === 'blocked')
          .slice(0, 3)
      : []
    return { options: safe, affected: blocked }
  }, [ex, exercises, inventory, equipment, constraints, currentBlocked])
  const skip = async () => {
    try {
      const { skipSlot } = await import('../../data/repositories/sessions')
      await skipSlot(ctx(), slotId, 'pain')
      toast({ message: 'Skipped for today.' })
      onClose()
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not skip.', tone: 'bad' })
    }
  }
  const swap = async (id: string) => {
    try {
      const { substituteSlot } = await import('../../data/repositories/sessions')
      await substituteSlot(ctx(), slotId, id, currentBlocked ? 'pain' : 'equipment-busy')
      toast({ message: 'Swapped. The original stays in your log as skipped.' })
      onClose()
      setBrowse(false)
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not swap.', tone: 'bad' })
    }
  }
  return (
    <Sheet
      open={open}
      onClose={() => {
        setBrowse(false)
        onClose()
      }}
      title={`Swap ${ex.name}`}
      size="tall"
    >
      {browse ? (
        <ExerciseBrowser actionLabel="Use" onSelect={(e) => void swap(e.id)} />
      ) : (
        <div className="space-y-2 pb-2">
          <p className="text-[14px] text-text-2">
            {constraints && constraints.tissueLimits.size > 0
              ? 'Closest matches that avoid the areas you flagged, with your equipment. Loads don\u2019t carry over between exercises.'
              : 'Closest matches with your equipment. Loads don\u2019t carry over between exercises.'}
          </p>
          {currentBlocked && options.length === 0 ? (
            <Banner tone="warn" title="No close match avoids the affected area" action={<Button size="sm" variant="secondary" onClick={() => void skip()}>Skip it today</Button>}>
              Skipping is the safest choice here. It's logged as skipped for pain, which keeps your history honest.
            </Banner>
          ) : null}
          {options.map((o) => (
            <button
              key={o.exercise.id}
              type="button"
              onClick={() => void swap(o.exercise.id)}
              className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-left hover:bg-surface-2"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{o.exercise.name}</span>
                <span className="block text-[13px] text-text-2">{o.reasons.join(' · ')}</span>
                {o.check?.mode === 'hold' ? (
                  <span className="mt-1 block text-[12px] font-semibold text-warn">Allowed · hold loads</span>
                ) : null}
              </span>
              <Icon name="chevronRight" size={18} className="text-text-3" />
            </button>
          ))}
          {currentBlocked && options.length > 0 ? (
            <Button variant="ghost" block onClick={() => void skip()}>Skip it today instead</Button>
          ) : null}
          {affected.length ? (
            <div className="pt-1">
              <p className="text-[12px] font-semibold uppercase tracking-wide text-text-3">Also loads the affected area</p>
              <ul className="mt-1 space-y-1 text-[14px] text-text-2">
                {affected.map((o) => <li key={o.exercise.id}>{o.exercise.name}</li>)}
              </ul>
            </div>
          ) : null}
          <Button variant="ghost" block icon="search" onClick={() => setBrowse(true)}>
            Search all exercises
          </Button>
        </div>
      )}
    </Sheet>
  )
}

const NOTICE: Record<NonNullable<ReturnType<typeof checkExercise>['cause']>, { title: string; body: string }> = {
  urgent: { title: 'Training paused', body: 'You reported urgent warning signs. Stop training and get medical help.' },
  restriction: { title: 'Restricted exercise', body: 'A restriction you entered says to avoid this. Swap it or skip it today.' },
  paused: { title: 'This exercise loads a paused area', body: "Based on your check-ins, skip or swap it today. Don't push through pain." },
  caution: { title: 'High load on an area you flagged', body: 'Swap to a lower-load option today, or skip it. Loads for this area are on hold.' },
}

function SafetyNotice({ ex, constraints, onSwap }: { ex: CatalogExercise; constraints: SafetyConstraints; onSwap: () => void }) {
  const check = checkExercise(ex, constraints)
  if (check.mode === 'ok' && check.maxLoadKg === null) return null
  if (check.mode === 'blocked' && check.cause) {
    const n = NOTICE[check.cause]
    return (
      <div className="mt-3">
        <Banner
          tone={check.cause === 'caution' ? 'warn' : 'bad'}
          role="alert"
          title={n.title}
          action={check.cause === 'urgent' ? undefined : <Button size="sm" variant="secondary" icon="arrowLeftRight" onClick={onSwap}>Swap exercise</Button>}
        >
          {n.body}
        </Banner>
      </div>
    )
  }
  return (
    <div className="mt-3">
      <Banner tone="warn" title={check.mode === 'hold' ? 'Hold loads today' : 'Load limit applies'}>
        {check.mode === 'hold' ? "Don't increase the weight for this exercise until check-ins show the area settling." : 'A restriction caps the load for this exercise.'}
      </Banner>
    </div>
  )
}

/** "100 lb × 5 · RIR 2", "6–10 reps", "30 s hold · left"; null when the plan sets no target. */
function targetLabel(p: PlannedSet, unit: MassUnit): string | null {
  const side = p.side !== 'both' ? p.side : null
  if (p.setType === 'timed') return [p.targetDurationSec !== null ? `${p.targetDurationSec} s hold` : 'Hold', side].filter(Boolean).join(' · ')
  const reps = p.targetReps !== null ? `${p.targetReps}${p.targetRepsMax ? `–${p.targetRepsMax}` : ''}` : null
  const main = p.targetLoadKg != null ? `${formatMass(p.targetLoadKg, unit)}${reps ? ` × ${reps}` : ''}` : reps ? `${reps} reps` : null
  const parts = [main, p.targetRir != null ? `RIR ${p.targetRir}` : null, side].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile, useSetting } from '../../app/db-context'
import { useAttempt } from '../../app/useAttempt'
import { useWakeLock } from '../../app/useWakeLock'
import { SETTINGS } from '../../data/settings'
import { navigate } from '../../app/router'
import { useNow } from '../../app/useNow'
import { useCatalog, useEquipment } from '../../app/useCatalog'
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
  restoreSet,
  resumeSession,
  sessionBundle,
  setActiveSlot,
  setSlotEquipment,
  skipSlot,
  updateSlotPrescription,
  type LogSetInput,
} from '../../data/repositories/sessions'
import type { PlannedSet, SetLog, Slot } from '../../data/records'
import { withWorkout } from '../../data/tabs'
import { getExercise } from '../../domain/catalog/catalog'
import type { CatalogExercise } from '../../domain/catalog/types'
import { comparableKey } from '../../domain/lifts/comparable'
import { newId } from '../../domain/ids/ids'
import { defaultPrescription, roleFor, withOneMore } from '../../domain/session/drafts'
import {
  activeElapsedSec,
  initialDraft,
  setBefore,
  isPaused,
  lastComparableSet,
  nextOpenSlot,
  remainingPlanSec,
  restLeft,
  slotProgress,
} from '../../domain/session/state'
import { toKg } from '../../domain/units/mass'
import { warmupRamp } from '../../domain/warmup/warmup'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { primeAudio } from '../../ui/feedback'
import { Banner, EmptyState, Skeleton } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { useToast, useToastPlacement } from '../../ui/Toast'
import { ExerciseBrowser } from '../exercises/ExerciseBrowser'
import { ExerciseGuideSheet } from '../exercises/ExerciseTechnique'
import { CheckinSheet } from '../resilience/CheckinSheet'
import { AllDone } from './AllDone'
import { applyEntry, draftWords, missing, SET_TYPE_LABEL, type Draft } from './draft'
import { ExerciseHeader } from './ExerciseHeader'
import { useHold } from './HoldTimer'
import { loadingContext, toUnit, type LoadingContext } from './loading'
import { LogBar, type MainAction } from './LogBar'
import { PlannedSetSheet, useChangeSets } from './PlannedSetSheet'
import { RestPanel } from './RestPanel'
import { SafetyNotice } from './SafetyNotice'
import { SessionMenu } from './SessionMenu'
import { SetInputs } from './SetInputs'
import { SetStrip } from './SetStrip'
import { SwapSheet } from './SwapSheet'
import { TimeNotice, type WorkoutTime } from './TimeLeft'
import { SetEntrySheet } from './SetEntrySheet'
import { useFlag } from '../../app/useFlag'
import { screenIntents } from '../../coach/intents'
import { SetDetailsSheet } from './SetDetailsSheet'
import { useWorkoutLock } from './useWorkoutLock'
import { regionForTissue, ResilienceExtras } from './ResilienceExtras'
import { AdaptNotice } from './AdaptNotice'
import { WorkoutHeader } from './WorkoutHeader'
import { adaptSession, type Adjustment } from '../../domain/planner/adapt'
import { useResilience } from '../../app/useResilience'
import { checkExercise } from '../../domain/resilience/safety'

type SheetName = 'add' | 'swap' | 'menu' | 'time' | 'finish' | 'cancel' | 'skip' | 'details' | 'guide' | 'set-type' | 'machine' | 'entry' | 'pain'

/** How long the button says a set is logged, and a second tap of the same thumb does nothing. */
const LOGGED_MS = 700

export function SessionRunner({ id }: { id: string }) {
  const { db, ctx, mode } = useDb()
  const toast = useToast()
  const attempt = useAttempt()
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
  const [justLogged, setJustLogged] = useState(false)
  useEffect(() => {
    if (!justLogged) return
    const t = setTimeout(() => setJustLogged(false), LOGGED_MS)
    return () => clearTimeout(t)
  }, [justLogged])
  const [said, setSaid] = useState('')
  const [sheet, setSheet] = useState<SheetName | null>(null)
  const [oneHand] = useSetting(SETTINGS.oneHand)
  const [voiceFlag] = useFlag('voice')
  const [detailsSet, setDetailsSet] = useState<SetLog | null>(null)
  const [plannedIndex, setPlannedIndex] = useState<number | null>(null)
  /** A finished exercise the athlete went back to. */
  const [viewing, setViewing] = useState<string | null>(null)
  /** A double tap on Undo takes back one set, not two. */
  const removing = useRef(false)
  /** The set just taken back: its numbers are the start for logging it again. */
  const [undone, setUndone] = useState<{ set: SetLog; logged: number } | null>(null)
  const changeSets = useChangeSets()
  /** The sets before an accepted adjustment. Taking back the set it was about takes it back as well. */
  const adjusted = useRef<{ setId: string; before: Slot; after: PlannedSet[] } | null>(null)
  useEffect(() => {
    if (lock.state === 'elsewhere' || lock.state === 'lost') {
      setSheet(null)
      setDetailsSet(null)
      setPlannedIndex(null)
    }
  }, [lock.state])
  const unitPref = profile?.unitSystem ?? 'lb'

  const session = bundle?.session
  const slots = useMemo(() => bundle?.slots ?? [], [bundle])
  const sets = useMemo(() => bundle?.sets ?? [], [bundle])

  const viewed = viewing ? slots.find((s) => s.id === viewing && s.status !== 'skipped') : undefined
  const activeSlot: Slot | null = useMemo(() => {
    if (!session) return null
    if (viewed) return viewed
    const current = slots.find((s) => s.id === session.activeSlotId && s.status !== 'skipped')
    if (current && !slotProgress(current, sets).complete) return current
    // Finished (or skipped) exercise: move on to the next unfinished one, or show completion.
    return nextOpenSlot(slots, sets, session.activeSlotId) ?? null
  }, [session, slots, sets, viewed])
  const ex: CatalogExercise | undefined = activeSlot
    ? getExercise(activeSlot.exerciseId)
    : undefined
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
  const doneHere = activeSlot ? sets.filter((s) => s.slotId === activeSlot.id && keyOf(s) === currentKey) : []
  const lastInSession = doneHere.at(-1) ?? null
  const before = setBefore(doneHere, planned?.side)
  const side = planned?.side
  // Warm-ups lead up to the first work set, and a set beyond the plan is another one like the last.
  const work = activeSlot?.prescription.filter((p) => p.setType !== 'warmup')
  const like = planned && planned.setType !== 'warmup' ? planned : planned ? work?.[0] : work?.at(-1)
  const [askedReps, askedOn] = [like?.targetReps ?? null, activeSlot?.lastOn]
  const lastComparable = useMemo(
    () => (history && ex ? lastComparableSet(history, ex, currentKey, id, side, { reps: askedReps, on: askedOn }) : null),
    [history, ex, id, currentKey, side, askedReps, askedOn],
  )

  const baseline = useMemo(() => {
    if (!ex?.liftGroup || !baselines) return null
    const b =
      baselines.find((x) => x.exerciseId === ex.id) ??
      baselines.find((x) => x.liftGroup === ex.liftGroup)
    return b ? { loadKg: b.loadKg, reps: b.reps } : null
  }, [ex, baselines])

  const draftKey = activeSlot
    ? `${activeSlot.id}:${progress?.logged ?? 0}:${planned?.setType ?? 'x'}:${planned?.side ?? 'b'}:${planned?.targetLoadKg ?? ''}:${currentKey}:${loading?.unit}`
    : ''
  const [storedDraft, setDraft] = useState<Draft | null>(null)
  const draft = storedDraft?.key === draftKey ? storedDraft : null
  const hold = useHold(
    draftKey,
    useCallback((v) => setDraft((d) => (d?.key === draftKey ? { ...d, hold: v } : d)), [draftKey]),
  )
  // Before the next paint: the inputs stay in place from one set to the next.
  useLayoutEffect(() => {
    if (!activeSlot || !ex || !loading || !equipment || !profile || !baselines || !historyReady)
      return
    if (draft?.key === draftKey) return
    const again = undone && undone.set.slotId === activeSlot.id && undone.logged === progress?.logged ? undone.set : null
    if (again) {
      const inUnit = (entered: SetLog['entered'], kg: number | null) => (entered?.unit === loading.unit ? entered.value : kg === null ? null : toUnit(kg, loading.unit))
      setDraft({
        key: draftKey,
        opId: newId(),
        load: inUnit(again.entered, again.loadKg),
        reps: again.reps,
        hold: { sec: again.durationSec, measured: again.durationMeasured },
        rir: again.rir,
        setType: again.setType,
        side: again.side,
        assistance: inUnit(null, again.assistanceKg),
        band: again.bandLabel,
        source: 'this-session',
      })
      return
    }
    const init = initialDraft({
      planned,
      lastInSession: before,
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
          ? before?.assistanceKg != null
            ? toUnit(before.assistanceKg, loading.unit)
            : lastComparable?.assistanceKg != null
              ? toUnit(lastComparable.assistanceKg, loading.unit)
              : null
          : null,
      band: before?.bandLabel ?? lastComparable?.bandLabel ?? null,
      source: init.source,
    })
  }, [
    draftKey,
    activeSlot,
    ex,
    loading,
    planned,
    lastInSession,
    before,
    lastComparable,
    baseline,
    baselines,
    equipment,
    profile,
    historyReady,
    draft?.key,
    undone,
    progress?.logged,
  ])

  // Auto-advance away from a finished exercise.
  useEffect(() => {
    if (!session || !inProgress || !activeSlot || viewed || lock.state !== 'held') return
    if (session.activeSlotId !== activeSlot.id)
      void setActiveSlot(ctx(), session.id, activeSlot.id).catch(() => {})
  }, [session, inProgress, activeSlot, viewed, ctx, lock.state])

  // Every exercise starts at its top, however far the one before was scrolled.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [activeSlot?.id])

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
  const resting = restLeft(session, slots, sets, now)
  const remaining = remainingPlanSec(slots, sets, getExercise, session.pace) + resting
  const time: WorkoutTime = { elapsed, remaining, resting }
  const projected = elapsed + remaining
  const budgetSec = session.timeBudgetMin * 60
  const overBudget = !paused && projected > budgetSec + 60
  const readOnly = lock.state !== 'held'
  const unit = loading?.unit ?? unitPref
  const own = activeSlot ? sets.filter((s) => s.slotId === activeSlot.id) : []
  const safety = resilience && ex ? checkExercise(ex, resilience.constraints) : null
  const say = (e: unknown, fallback: string) => toast({ message: e instanceof RepoError ? e.userMessage : fallback, tone: 'bad' })
  /** For the small changes that show themselves: only a failure needs words. */
  const store = (write: Promise<unknown>) => void write.catch((e) => say(e, 'That didn’t work. Try again.'))

  /** Shows an exercise: the next one to do, or a finished one to correct or add to. */
  async function openExercise(slot: Slot) {
    const done = slot.status !== 'skipped' && slotProgress(slot, sets).complete
    setViewing(done ? slot.id : null)
    if (!done) await setActiveSlot(ctx(), session!.id, slot.id).catch((e) => say(e, 'Could not open the exercise.'))
  }

  function editSet(set: SetLog) {
    setDetailsSet(set)
    setSheet('details')
  }

  async function removeSet(set: SetLog) {
    if (!lock.isOwner() || removing.current) return
    removing.current = true
    const slot = slots.find((s) => s.id === set.slotId)
    const before = slot ? slotProgress(slot, sets) : null
    const change = adjusted.current?.setId === set.id && JSON.stringify(slot?.prescription) === JSON.stringify(adjusted.current.after) ? adjusted.current.before : null
    try {
      await deleteSet(ctx(), set.id)
      if (change) await updateSlotPrescription(ctx(), change.id, change.prescription, change.fullPrescription)
      if (slot && before && slot.status !== 'skipped') {
        const complete = before.planned > 0 && before.logged - 1 >= before.planned
        setViewing(complete ? slot.id : null)
        if (!complete) await setActiveSlot(ctx(), session!.id, slot.id)
      }
      setUndone(slot && before ? { set, logged: before.logged - 1 } : null)
      setSaid('')
      toast({
        message: change ? 'Set removed. Next sets back to plan.' : 'Set removed.',
        action: {
          label: 'Put it back',
          // Also after leaving the workout: the toast outlives the screen.
          run: () =>
            withWorkout(id, async () => {
              if ((await sessionBundle(db, id))?.sets.length !== sets.length - 1) throw new RepoError('state', 'You logged a set since then. Log this one again if you need it.')
              await restoreSet(ctx(), set.id)
              setUndone(null)
            }),
        },
      })
    } catch (e) {
      say(e, 'Could not remove the set.')
    } finally {
      setTimeout(() => (removing.current = false), LOGGED_MS)
    }
  }

  /** One more set like the last one. A finished exercise opens again for it. */
  async function addSet(slot: Slot) {
    const of = getExercise(slot.exerciseId)
    if (!of) return
    await attempt(
      async () => {
        await updateSlotPrescription(ctx(), slot.id, withOneMore(of, slot.prescription, sets.filter((s) => s.slotId === slot.id)))
        setViewing(null)
        await setActiveSlot(ctx(), session!.id, slot.id)
      },
      undefined,
      { failed: 'Could not add a set.' },
    )
  }

  async function applyAdjustment(a: Adjustment<PlannedSet>) {
    if (!activeSlot || !ex) return
    if (a.kind === 'stop-exercise') {
      try {
        await skipSlot(ctx(), activeSlot.id, 'pain')
        toast({ message: 'Exercise stopped. Logged with reason "pain".' })
      } catch (e) {
        say(e, 'Could not stop the exercise.')
      }
      return
    }
    const about = own.at(-1)
    if ((await changeSets(activeSlot, a.prescription, a.kind === 'reduce-load' ? 'Remaining sets lowered.' : 'Back-offs nudged up.')) && about)
      adjusted.current = { setId: about.id, before: activeSlot, after: a.prescription }
  }

  async function doLog(d: Draft | null = draft) {
    if (!activeSlot || !ex || !d || d.key !== draftKey || !loading || !session || readOnly || paused || busy || justLogged) return
    primeAudio()
    const ask = missing(d, ex)
    if (ask) {
      toast({ message: ask, tone: 'warn' })
      // On a short phone the empty field may be below the fold: go there.
      const fields = [...document.querySelectorAll<HTMLInputElement>('#set-inputs input')]
      return (fields.find((f) => !f.value) ?? fields.find((f) => f.value === '0'))?.focus()
    }
    const timed = d.setType === 'timed'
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
        setUndone(null)
        setJustLogged(true)
        setSaid(`${ex.name}, set ${own.length + 1} logged: ${draftWords(d, ex, loading.unit)}.`)
        void touchExercise(ctx(), ex.id)
        // A competition single can count toward a goal, and only the athlete can say it was good.
        if (r.set.reps === 1 && r.set.completed && ex.liftGroup && r.set.setType !== 'warmup') editSet(r.set)
      }
    } catch (e) {
      say(e, 'Could not save the set.')
    } finally {
      setBusy(false)
    }
  }

  const ramp =
    ex && loading && draft?.load
      ? warmupRamp({
          working: draft.load,
          bar: loading.bar?.barWeight ?? null,
          round: loading.roundDown,
          workingReps: draft.reps ?? 5,
          heavy: (draft.reps ?? 5) <= 3,
        })
      : []
  const showWarmupOffer =
    !!ex &&
    ramp.length > 0 &&
    progress?.logged === 0 &&
    !activeSlot!.prescription.some((p) => p.setType === 'warmup') &&
    (activeSlot!.role === 'main' || activeSlot!.role === 'secondary') &&
    ex.tracking === 'reps' &&
    (ex.loadConvention === 'total' || ex.loadConvention === 'per-hand')
  const addWarmups = () =>
    changeSets(
      activeSlot!,
      [
        ...ramp.map((w): PlannedSet => ({ setType: 'warmup', targetReps: w.reps, targetRepsMax: null, targetLoadKg: toKg(w.load, unit), targetRir: null, targetDurationSec: null, restSec: w.restSec, tempo: null, side: 'both' })),
        ...activeSlot!.prescription,
      ],
      'Warm-up sets added.',
    )

  const timed = draft?.setType === 'timed'
  const startHold = () => {
    if (session.restTimer) store(clearRestTimer(ctx(), session.id))
    hold.start()
  }
  const thing = ex?.pattern === 'carry' ? 'carry' : 'hold'
  const holdTarget = planned?.targetDurationSec ?? ex?.resilience?.holdSec ?? null
  const main: MainAction | null = !activeSlot
    ? slots.length
      ? { label: 'Finish workout', onClick: () => setSheet('finish') }
      : null
    : !ex
      ? null
    : paused
      ? { label: 'Resume', onClick: () => store(resumeSession(ctx(), session.id)) }
      : timed && hold.phase === 'ready'
        ? { label: 'Start now', detail: 'Get into position', onClick: hold.startNow }
        : timed && hold.phase === 'running'
          ? { label: 'Stop', onClick: hold.stop }
          : timed && !draft.hold.sec && !justLogged
            ? {
                label: `Start ${thing}`,
                detail: holdTarget ? `${holdTarget} s` : undefined,
                onClick: startHold,
              }
            : {
                label: justLogged ? 'Logged' : timed ? `Log ${thing}` : progress?.nextIndex !== null && progress ? `Log set ${progress.logged + 1}` : 'Log extra set',
                detail: justLogged || !draft || !ex ? undefined : (missing(draft, ex)?.replace(/ \(.*|\.$/g, '') ?? draftWords(draft, ex, unit)),
                onClick: () => void doLog(),
                done: justLogged,
                disabled: !draft,
                testId: 'log-set',
              }
  const next = viewed ? nextOpenSlot(slots, sets, viewed.id) : null
  const painArea = ex?.resilience?.focus[0]

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <WorkoutHeader
        title={`${session.title}${mode === 'demo' ? ' · demo' : ''}`}
        elapsed={elapsed}
        remaining={remaining}
        budgetMin={session.timeBudgetMin}
        overMin={overBudget ? Math.round((projected - budgetSec) / 60) : 0}
        paused={paused}
        readOnly={readOnly}
        slots={slots}
        sets={sets}
        activeId={activeSlot?.id ?? null}
        intents={screenIntents('session', {
          exerciseId: activeSlot?.exerciseId,
          exerciseName: ex?.name,
          // "What to cut?" only when the rest of the plan no longer fits the time budget.
          minutesLeft: overBudget ? Math.max(5, (budgetSec - elapsed) / 60) : undefined,
        })}
        onMinimize={() => navigate({ name: 'train' })}
        onTime={() => setSheet('time')}
        onMenu={() => setSheet('menu')}
        onPause={() => store((paused ? resumeSession : pauseSession)(ctx(), session.id))}
        onCancel={() => setSheet('cancel')}
        onOpen={(s) => void openExercise(s)}
        onAdd={() => setSheet('add')}
      />
      <p className="sr-only" role="status">{said}</p>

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
              <Button size="sm" variant="secondary" className="min-h-11" onClick={lock.takeOver}>
                Use this tab
              </Button>
            }
          >
            To keep your log consistent, only one tab can record sets at a time.
          </Banner>
        </div>
      ) : null}

      <fieldset disabled={readOnly} className="contents" aria-label="Active workout">
        <div className="flex flex-1 flex-col px-4 pt-3">
          {paused ? (
            <div className="mb-3">
              <Banner tone="info" title="Workout paused">
                Paused time doesn't count toward your session.
              </Banner>
            </div>
          ) : null}

          {activeSlot && !ex ? (
            <EmptyState icon="search" title="This exercise isn’t in the library" action={<Button variant="secondary" size="lg" icon="skipForward" onClick={() => setSheet('skip')}>Skip it</Button>}>
              It may have come with a backup from another version of APEX. The rest of the workout is unchanged.
            </EmptyState>
          ) : !activeSlot || !ex ? (
            <AllDone slots={slots} sets={sets} unit={unitPref} onEdit={editSet} onAdd={() => setSheet('add')} onMore={(s) => void addSet(s)} />
          ) : (
            <>
              <ExerciseHeader
                ex={ex}
                slot={activeSlot}
                started={own.length > 0}
                lastComparable={lastComparable}
                loading={loading}
                unit={unit}
                draftSource={draft?.source ?? 'none'}
                standardLabel={
                  currentStandard
                    ? Object.values(currentStandard)
                        .filter((v) => typeof v === 'string')
                        .join(' · ')
                    : null
                }
                onGuide={() => setSheet('guide')}
                onSwap={() => setSheet('swap')}
                onMachine={() => setSheet('machine')}
              />
              <SetStrip slot={activeSlot} ex={ex} sets={own} unit={unit} onEdit={editSet} onPlanned={setPlannedIndex} onAdd={() => void addSet(activeSlot)} />
              {viewed ? (
                <div className="mt-3 flex items-center gap-3 rounded-2xl bg-surface-2 py-2 pl-4 pr-2">
                  <p className="min-w-0 flex-1 text-[14px]">All planned sets are done. Tap one to correct it, or log an extra set.</p>
                  <Button size="sm" variant="primary" className="min-h-11 shrink-0" onClick={() => setViewing(null)}>{next ? 'Next exercise' : 'All done'}</Button>
                </div>
              ) : null}
              {resilience ? <SafetyNotice ex={ex} constraints={resilience.constraints} onSwap={() => setSheet('swap')} /> : null}
              {safety && !readOnly && progress && progress.logged > 0 ? (
                <AdaptNotice
                  key={`${activeSlot.id}:${progress.logged}`}
                  adjustments={adaptSession({
                    role: activeSlot.role,
                    prescription: activeSlot.prescription,
                    logged: own,
                    incrementKg: unitPref === 'lb' ? (ex.increments?.lb ?? 5) * 0.45359237 : (ex.increments?.kg ?? 2.5),
                    safety: safety.mode,
                    maxLoadKg: safety.maxLoadKg,
                  })}
                  unit={unitPref}
                  onApply={(a) => applyAdjustment(a)}
                />
              ) : null}
              {!paused && !readOnly ? <TimeNotice session={session} slots={slots} sets={sets} time={time} /> : null}
              <div hidden={hold.startAt !== null}>
                <ResilienceExtras key={activeSlot.id} ex={ex} tempo={planned?.tempo ?? ex.resilience?.tempo ?? null} reps={planned?.targetReps ?? null} sessionId={session.id} />
              </div>
              {showWarmupOffer ? (
                <div className="mt-3 flex items-center gap-3 rounded-2xl border border-line bg-surface py-2 pl-4 pr-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-semibold">Warm-up ramp</p>
                    <p className="num text-[14px] text-text-2">{ramp.map((w) => `${w.load}×${w.reps}`).join(' · ')}</p>
                  </div>
                  <Button size="sm" variant="secondary" className="min-h-11 shrink-0" onClick={() => void addWarmups()}>
                    Add warm-up sets
                  </Button>
                </div>
              ) : null}
              {draft && loading && progress ? (
                <section id="set-inputs" aria-label="Log a set" className={cx('scroll-mb-36 space-y-2 pb-2 pt-2.5 [&_:is(button,input)]:scroll-mb-36', oneHand && 'mt-auto')}>
                  <SetInputs ex={ex} loading={loading} draft={draft} setDraft={setDraft} planned={planned as PlannedSet | null} progress={progress} holdStart={hold.startAt} onHoldAgain={paused ? undefined : startHold} onSetType={() => setSheet('set-type')} />
                </section>
              ) : null}
            </>
          )}
        </div>

        {main ? (
          <LogBar
            main={main}
            rest={
              session.restTimer && !paused && activeSlot ? (
                <RestPanel timer={session.restTimer} now={now} onAdjust={(d) => store(adjustRestTimer(ctx(), session.id, d))} onSkip={() => store(clearRestTimer(ctx(), session.id))} />
              ) : null
            }
            onUndo={sets.length ? () => void removeSet(sets.at(-1)!) : null}
            onEntry={voiceFlag && activeSlot && !paused && hold.startAt === null ? () => setSheet('entry') : undefined}
          />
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
            const filled = applyEntry(draft, v)
            setDraft(filled)
            setSheet(null)
            void doLog(filled)
          }}
        />
      ) : null}

      <SessionMenu
        open={sheet === 'menu' || sheet === 'time' || sheet === 'finish' || sheet === 'cancel' || sheet === 'skip'}
        startView={sheet === 'finish' ? 'end' : sheet === 'cancel' || sheet === 'time' || sheet === 'skip' ? sheet : 'main'}
        onClose={() => setSheet(null)}
        time={time}
        session={session}
        slots={slots}
        sets={sets}
        activeSlot={activeSlot}
        canCancel={!readOnly}
        onPause={() => store(pauseSession(ctx(), session.id))}
        onResume={() => store(resumeSession(ctx(), session.id))}
        onPain={() => setSheet('pain')}
      />
      <CheckinSheet open={sheet === 'pain'} onClose={() => setSheet(null)} region={painArea ? regionForTissue(painArea) : null} phase="during" sessionId={session.id} exerciseId={activeSlot?.exerciseId ?? null} />
      {activeSlot ? (
        <PlannedSetSheet
          slot={activeSlot}
          index={plannedIndex}
          logged={own.length}
          unit={unit}
          onClose={() => setPlannedIndex(null)}
          onSkip={() => {
            setPlannedIndex(null)
            setSheet('skip')
          }}
        />
      ) : null}

      <ExerciseGuideSheet exercise={sheet === 'guide' ? ex : undefined} onClose={() => setSheet(null)} />

      <Sheet open={sheet === 'add'} onClose={() => setSheet(null)} title="Add exercise" size="full">
        <ExerciseBrowser
          actionLabel="Add"
          onSelect={async (e) => {
            const slot = { exerciseId: e.id, equipmentId: null, role: roleFor(e), prescription: defaultPrescription(e, { role: roleFor(e) }), supersetGroup: null }
            if (!(await attempt(() => addSlot(ctx(), session.id, slot, { makeActive: true }), undefined, { failed: 'Could not add the exercise.' }))) return
            setViewing(null)
            setSheet(null)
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
                  if (await attempt(() => setSlotEquipment(ctx(), activeSlot.id, m.id))) setSheet(null)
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
        onRemove={(set) => {
          setSheet(null)
          setDetailsSet(null)
          void removeSet(set)
        }}
      />
    </div>
  )
}

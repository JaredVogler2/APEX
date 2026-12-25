/**
 * Pure session-state helpers for the runner: per-exercise progress, next set, elapsed active time
 * (pauses excluded), remaining-time estimate and initial values for the next set.
 */
import type { CatalogExercise } from '../catalog/types'
import { comparableKey, type SetLike } from '../lifts/comparable'
import { estimateSession, type TimedItem } from '../timing/timeModel'
import { estimate1rm, loadForReps } from '../strength/e1rm'
import { anotherSet, effortEstimate, type EffortSet, type PlannedEffort } from '../strength/estimate'
import { dayNumber, type LocalDate } from '../time/time'

export interface PlannedSetLike {
  setType: 'warmup' | 'working' | 'top' | 'backoff' | 'amrap' | 'drop' | 'timed'
  targetReps: number | null
  targetRepsMax: number | null
  targetLoadKg: number | null
  targetRir: number | null
  targetDurationSec: number | null
  restSec: number
  tempo: { ecc: number; pauseBottom: number; con: number; pauseTop: number } | null
  side: 'both' | 'left' | 'right'
}

export interface SlotLike {
  id: string
  exerciseId: string
  order: number
  status: 'pending' | 'active' | 'done' | 'skipped'
  prescription: readonly PlannedSetLike[]
  role: 'main' | 'secondary' | 'accessory' | 'resilience'
}

export interface LoggedSetLike {
  id: string
  slotId: string | null
  exerciseId: string
  setType: PlannedSetLike['setType']
  side: 'both' | 'left' | 'right'
  loadKg: number | null
  reps: number | null
  durationSec: number | null
  rir: number | null
  rpe?: number | null
  completed: boolean
  failedReps?: number | null
  completedAt: number
  /** What the plan asked for when the set was logged. */
  planned?: PlannedEffort | null
}

export interface SlotProgress {
  logged: number
  planned: number
  /** Index into the prescription for the next set, or null when all planned sets are logged. */
  nextIndex: number | null
  nextPlanned: PlannedSetLike | null
  complete: boolean
}

export function slotProgress(slot: SlotLike, sets: readonly LoggedSetLike[]): SlotProgress {
  const logged = sets.filter((s) => s.slotId === slot.id).length
  const planned = slot.prescription.length
  const nextIndex = logged < planned ? logged : null
  return {
    logged,
    planned,
    nextIndex,
    nextPlanned: nextIndex === null ? null : slot.prescription[nextIndex]!,
    complete: planned > 0 && logged >= planned,
  }
}

export function nextOpenSlot<T extends SlotLike>(
  slots: readonly T[],
  sets: readonly LoggedSetLike[],
  afterId: string | null,
): T | null {
  const ordered = [...slots].sort((a, b) => a.order - b.order)
  const open = (s: T) => s.status !== 'skipped' && !slotProgress(s, sets).complete
  const idx = afterId ? ordered.findIndex((s) => s.id === afterId) : -1
  return ordered.slice(idx + 1).find(open) ?? ordered.slice(0, Math.max(0, idx)).find(open) ?? null
}

export function activeElapsedSec(
  startedAt: number,
  pauses: readonly { start: number; end: number | null }[],
  now: number,
  endedAt: number | null = null,
): number {
  // A stored pause can arrive before the UI's next clock tick. Freeze at its recorded start.
  const end = endedAt ?? pauses.find((pause) => pause.end === null)?.start ?? now
  const paused = pauses.reduce((t, p) => t + Math.max(0, Math.min(p.end ?? end, end) - p.start), 0)
  return Math.max(0, (end - startedAt - paused) / 1000)
}

export function isPaused(pauses: readonly { end: number | null }[]): boolean {
  return pauses.some((p) => p.end === null)
}

/**
 * Remaining planned time (seconds): setup for exercises not yet started, the rest of the work,
 * and rests between remaining sets, at the athlete's own pace. Excludes general warm-up once the
 * session has begun.
 */
export function remainingPlanSec(
  slots: readonly SlotLike[],
  sets: readonly LoggedSetLike[],
  exerciseOf: (id: string) => CatalogExercise | undefined,
  pace = 1,
): number {
  const items: TimedItem[] = []
  for (const slot of slots) {
    if (slot.status === 'skipped') continue
    const ex = exerciseOf(slot.exerciseId)
    if (!ex) continue
    const p = slotProgress(slot, sets)
    const remaining = slot.prescription.slice(p.logged)
    if (!remaining.length) continue
    items.push({
      setupSec: p.logged === 0 ? ex.typical.setupSec : 0,
      secPerRep: ex.typical.secPerRep,
      perSide: ex.laterality === 'unilateral' && remaining.every((r) => r.side === 'both'),
      sets: remaining.map((r) => ({
        reps: r.targetReps,
        durationSec: r.targetDurationSec,
        restSec: r.restSec,
        tempo: r.tempo,
      })),
    })
  }
  if (!items.length) return 0
  const est = estimateSession(items, { generalWarmupSec: 0, minBufferSec: 0, bufferPct: 0.05, pace })
  return est.total
}

/**
 * What is left of a running rest, when the exercise it belongs to has more sets. After an exercise's
 * last set, resting and setting up the next one overlap.
 */
export function restLeft(
  session: { restTimer: { deadlineAt: number; afterSetId: string | null } | null },
  slots: readonly SlotLike[],
  sets: readonly LoggedSetLike[],
  now: number,
): number {
  const { restTimer } = session
  const after = restTimer?.afterSetId ? sets.find((s) => s.id === restTimer.afterSetId) : undefined
  const slot = after && slots.find((s) => s.id === after.slotId)
  return restTimer && slot && !slotProgress(slot, sets).complete ? Math.max(0, (restTimer.deadlineAt - now) / 1000) : 0
}

export interface DraftValues {
  load: number | null
  reps: number | null
  durationSec: number | null
  source: 'plan' | 'this-session' | 'last-time' | 'baseline' | 'none'
}

/**
 * The set the next one goes on from. One-sided work follows its own side, because a weaker arm or leg
 * must not be handed the other one's weight; before that side has a set, the other side's shows where
 * to start.
 */
export function setBefore<T extends Pick<LoggedSetLike, 'side'>>(sets: readonly T[], side: PlannedSetLike['side'] | undefined): T | null {
  const own = side === undefined || side === 'both' ? undefined : sets.findLast((s) => s.side === side || s.side === 'both')
  return own ?? sets.at(-1) ?? null
}

/**
 * Initial values for the next set, in order of trust: the planned target (at the weight just used,
 * when the plan had the same weight for the set before), what was just done in this exercise today,
 * the last comparable set, then a self-reported baseline estimate (rounded down). A weight is carried
 * over only for reps it was right for: after a heavy single, sets of five go back to theirs. Never
 * invents a load when none of these exist.
 */
export function initialDraft(args: {
  planned: PlannedSetLike | null
  lastInSession: LoggedSetLike | null
  lastComparable: LoggedSetLike | null
  baseline: { loadKg: number; reps: number } | null
  toUnit: (kg: number) => number
  roundDown: (v: number) => number
}): DraftValues {
  const { planned, lastInSession, lastComparable, baseline, toUnit, roundDown } = args
  const did: EffortSet | null = lastInSession && { ...lastInSession, rpe: lastInSession.rpe ?? null }
  const reps = planned?.targetReps ?? lastInSession?.reps ?? lastComparable?.reps ?? null
  const durationSec =
    planned?.targetDurationSec ?? lastInSession?.durationSec ?? lastComparable?.durationSec ?? null
  if (planned?.targetLoadKg != null) {
    // Sets planned at one weight stay together: an athlete who changed the last one changed them all.
    const changed =
      lastInSession?.loadKg != null &&
      !anotherSet(did!) &&
      lastInSession.setType !== 'warmup' &&
      planned.setType !== 'warmup' &&
      lastInSession.planned?.targetLoadKg === planned.targetLoadKg &&
      roundDown(toUnit(lastInSession.loadKg)) !== roundDown(toUnit(planned.targetLoadKg))
    return changed
      ? { load: toUnit(lastInSession.loadKg!), reps, durationSec, source: 'this-session' }
      : { load: roundDown(toUnit(planned.targetLoadKg)), reps, durationSec, source: 'plan' }
  }
  /** The weight for the planned reps by what a set showed, but never a heavier one. */
  const fitting = (from: LoggedSetLike) => {
    const max = planned?.targetReps && from.setType !== 'warmup' ? effortEstimate({ ...from, rpe: from.rpe ?? null }) : null
    return max === null ? from.loadKg! : Math.min(from.loadKg!, loadForReps(max, planned!.targetReps!, planned!.targetRir ?? 2))
  }
  const tooFewReps = (from: LoggedSetLike) => planned?.targetReps != null && from.reps !== null && planned.targetReps - from.reps >= 2
  if (
    lastInSession &&
    lastInSession.loadKg !== null &&
    lastInSession.setType === (planned?.setType ?? lastInSession.setType)
  ) {
    return {
      load: tooFewReps(lastInSession) ? roundDown(toUnit(fitting(lastInSession))) : toUnit(lastInSession.loadKg),
      reps: planned?.targetReps ?? lastInSession.reps,
      durationSec,
      source: 'this-session',
    }
  }
  if (lastComparable && lastComparable.loadKg !== null)
    return { load: tooFewReps(lastComparable) ? roundDown(toUnit(fitting(lastComparable))) : toUnit(lastComparable.loadKg), reps, durationSec, source: 'last-time' }
  // First time with this lift: the warm-up shows where to start, the first set what the next can be.
  if (lastInSession && lastInSession.loadKg !== null && planned)
    return { load: roundDown(toUnit(fitting(lastInSession))), reps, durationSec, source: 'this-session' }
  if (baseline && planned && planned.setType !== 'warmup' && planned.targetReps) {
    const e = estimate1rm(baseline.loadKg, baseline.reps, 'epley', 12)
    if (e)
      return {
        load: roundDown(toUnit(loadForReps(e, planned.targetReps, planned.targetRir ?? 2))),
        reps,
        durationSec,
        source: 'baseline',
      }
  }
  return { load: null, reps, durationSec, source: 'none' }
}

/** What is known of the set to compare with: its reps, and the day of the workout its planned weight comes from. */
export interface AskedSet {
  reps: number | null
  on?: LocalDate | undefined
}

/** Older sets at the same reps say less about today than newer ones at other reps. */
const SAME_REPS_DAYS = 42

/**
 * The set from an earlier session to show as "last time": load-comparable with what is being done now
 * and on the same side when the next set is one-sided. It is the one the plan went by, so its reason
 * and this set never tell two stories: from the workout the weight comes from, or else the newest with
 * these reps, the heaviest set at these reps and, of equally heavy ones, the one that went worst. A
 * missed attempt counts only where the plan went by it.
 * Sets of any other exercise are ignored outright: comparableKey() keys by the exercise passed in, so a
 * stray set from another exercise must never reach it.
 */
export function lastComparableSet<T extends LoggedSetLike & SetLike & { sessionId: string; localDate: LocalDate; completedAt: number }>(
  history: readonly T[],
  ex: CatalogExercise,
  currentKey: string,
  excludeSessionId: string,
  side: PlannedSetLike['side'] = 'both',
  asked: AskedSet = { reps: null },
): T | null {
  const otherSide = side === 'left' ? 'right' : side === 'right' ? 'left' : null
  const sets = history.filter(
    (s) => s.exerciseId === ex.id && s.sessionId !== excludeSessionId && s.setType !== 'warmup' && (s.completed || s.localDate === asked.on) && !(otherSide && s.side === otherSide) && comparableKey(ex, s) === currentKey,
  )
  const newest = (list: readonly T[]) => list.reduce<T | null>((best, s) => (!best || s.completedAt > best.completedAt ? s : best), null)
  const latest = newest(sets)
  if (!latest) return null
  // The next hold is planned from the shortest one of last time.
  if (asked.reps === null) return sets.filter((s) => s.sessionId === latest.sessionId && s.durationSec !== null).sort((a, b) => a.durationSec! - b.durationSec!)[0] ?? latest
  const off = (s: T) => {
    const reps = anotherSet({ ...s, rpe: s.rpe ?? null }) ? s.reps : (s.planned?.targetReps ?? s.reps)
    return reps === null ? Infinity : Math.abs(reps - asked.reps!)
  }
  const since = dayNumber(latest.localDate) - SAME_REPS_DAYS
  const from = newest(sets.filter((s) => s.localDate === asked.on)) ?? newest(sets.filter((s) => off(s) === 0 && dayNumber(s.localDate) >= since)) ?? latest
  const left = (s: T) => s.rir ?? (s.rpe != null ? 10 - s.rpe : Infinity)
  return sets
    .filter((s) => s.sessionId === from.sessionId)
    .sort((a, b) => off(a) - off(b) || (b.loadKg ?? 0) - (a.loadKg ?? 0) || (a.reps ?? 0) - (b.reps ?? 0) || left(a) - left(b) || b.completedAt - a.completedAt)[0]!
}

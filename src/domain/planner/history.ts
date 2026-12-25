/**
 * What the log says about each exercise, in the form the planner needs. Pure: the same log always
 * gives the same answers, and the app and the long-run tests share this code.
 *
 *  - Effort counts. Reps left in reserve are part of what a set shows about strength, so 200 × 3
 *    with 2 left is worth more than 200 × 3 to failure. Without this, following the plan would lower
 *    every weight a little each session.
 *  - Blank is not zero. When reps left were not logged but every planned rep was done, the set is
 *    assumed to have gone as planned. Progression then asks for two clean sessions, not one.
 *  - Deliberately light sessions (lighter week, low readiness) are not mistaken for lost strength.
 *  - Back-offs, drop sets and warm-ups never set the next target.
 */
import { getExercise, liftFamily } from '../catalog/catalog'
import type { CatalogExercise } from '../catalog/types'
import { epley } from '../strength/e1rm'
import { dayNumber, type LocalDate } from '../time/time'
import type { LastHold, LastSet } from './progression'

export interface LoggedWork {
  sessionId: string
  localDate: LocalDate
  completedAt: number
  exerciseId: string
  setType: string
  side?: 'both' | 'left' | 'right'
  loadKg: number | null
  reps: number | null
  durationSec: number | null
  rir: number | null
  rpe: number | null
  completed: boolean
  failedReps: number | null
  painScore?: number | null
  planned: {
    targetReps: number | null
    targetRepsMax: number | null
    targetRir: number | null
    targetDurationSec: number | null
  } | null
}

export interface LastSetQuery {
  repsMax?: number | null
  /** The effort this kind of set normally asks for (lighter week and low readiness not included). */
  rir?: number
  side?: 'left' | 'right'
}

/** Estimates look back this far; older sets describe a different athlete. */
export const ESTIMATE_DAYS = 56
/** A comparable set older than this no longer anchors the next target. */
export const ANCHOR_DAYS = 42
/** Reserve above this is a guess; count no more than this toward an estimate. */
const MAX_RESERVE = 5
/** High-rep sets say little about a one-rep max, so reps + reserve is capped here. */
const MAX_EFFECTIVE_REPS = 12

/** Reps left as logged (RIR, or 10 − RPE), or null when the athlete left effort blank. */
export function loggedReserve(s: Pick<LoggedWork, 'rir' | 'rpe'>): number | null {
  return s.rir ?? (s.rpe !== null ? Math.max(0, 10 - s.rpe) : null)
}

export function missedReps(s: Pick<LoggedWork, 'completed' | 'failedReps' | 'reps' | 'planned'>): boolean {
  return !s.completed || (s.failedReps ?? 0) > 0 || (s.planned?.targetReps != null && s.reps !== null && s.reps < s.planned.targetReps)
}

/** Strength shown by one set, counting reps left. Missed sets had nothing left. */
export function effortEstimate(s: LoggedWork): number | null {
  if (s.loadKg === null || !(s.loadKg > 0) || s.reps === null || s.reps < 1) return null
  const reserve = missedReps(s) ? 0 : (loggedReserve(s) ?? s.planned?.targetRir ?? 0)
  const reps = Math.min(MAX_EFFECTIVE_REPS, s.reps + Math.min(MAX_RESERVE, reserve))
  return reps <= 1 ? s.loadKg : epley(s.loadKg, reps)
}

const isWork = (s: LoggedWork) => s.setType !== 'warmup'
/** Sets that can anchor the next target: the main work of a session, not what came after it. */
const canAnchor = (s: LoggedWork) => s.setType === 'top' || s.setType === 'working' || s.setType === 'amrap'
/** Body-weight and band work has no load of its own; treat it as zero added. */
const carriesNoLoad = (ex: CatalogExercise | undefined) =>
  ex?.loadConvention === 'bodyweight-plus' || ex?.loadConvention === 'none' || ex?.loadConvention === 'band' || ex?.loadConvention === 'assistance'

/** Sessions newest first, each with its sets. */
function bySession(sets: readonly LoggedWork[]): LoggedWork[][] {
  const groups = new Map<string, LoggedWork[]>()
  for (const s of sets) {
    const g = groups.get(s.sessionId)
    if (g) g.push(s)
    else groups.set(s.sessionId, [s])
  }
  const latest = (g: LoggedWork[]) => Math.max(...g.map((s) => s.completedAt))
  return [...groups.values()].sort((a, b) => latest(b) - latest(a))
}

/**
 * Estimated max for planning (not a record): the best of the last three sessions within 56 days, or
 * the newest session alone when it missed reps.
 */
export function planningEstimate(sets: readonly LoggedWork[], asOf: LocalDate): number | null {
  const since = dayNumber(asOf) - ESTIMATE_DAYS
  const recent = bySession(sets.filter((s) => isWork(s) && dayNumber(s.localDate) >= since && effortEstimate(s) !== null)).slice(0, 3)
  if (!recent.length) return null
  const best = (g: LoggedWork[]) => Math.max(...g.map((s) => effortEstimate(s)!))
  if (recent[0]!.some((s) => canAnchor(s) && missedReps(s))) return best(recent[0]!)
  return Math.max(...recent.map(best))
}

/** Workouts of the last eight weeks that say something about an exercise's max, oldest first. */
export function estimateSessions(sets: readonly LoggedWork[], asOf: LocalDate): { id: string; on: LocalDate }[] {
  const since = dayNumber(asOf) - ESTIMATE_DAYS
  return bySession(sets.filter((s) => isWork(s) && dayNumber(s.localDate) >= since && effortEstimate(s) !== null))
    .map((g) => ({ id: g[0]!.sessionId, on: g[0]!.localDate }))
    .reverse()
}

interface SessionAnchor {
  loadKg: number
  reps: number
  rir: number | null
  plannedRir: number | null
  missed: boolean
  cleanLoadKg: number | null
  localDate: LocalDate
}

/** The heaviest comparable work of one session, judged by its weakest set at that weight. */
function anchorOf(sets: readonly LoggedWork[]): SessionAnchor {
  const load = (s: LoggedWork) => s.loadKg ?? 0
  const heaviest = Math.max(...sets.map(load))
  const at = sets.filter((s) => load(s) >= heaviest - 1e-6)
  const reserves = at.map(loggedReserve).filter((x): x is number => x !== null)
  const planned = at.map((s) => s.planned?.targetRir ?? null).filter((x): x is number => x !== null)
  const clean = sets.filter((s) => !missedReps(s) && load(s) < heaviest - 1e-6).map(load)
  return {
    loadKg: heaviest,
    reps: Math.min(...at.map((s) => s.reps ?? 0)),
    rir: reserves.length ? Math.min(...reserves) : null,
    plannedRir: planned.length ? Math.max(...planned) : null,
    missed: at.some(missedReps),
    cleanLoadKg: clean.length ? Math.max(...clean) : null,
    localDate: at[0]!.localDate,
  }
}

/**
 * The last comparable work at these reps and this effort, with how recent sessions went. Sets planned
 * for exactly these reps come first, so a top set of 5 on one day never steers 4 × 6 on another.
 * Sets one rep away are used only until there is a closer match.
 */
export function lastWork(sets: readonly LoggedWork[], reps: number, asOf: LocalDate, q: LastSetQuery = {}): LastSet | null {
  const since = dayNumber(asOf) - ANCHOR_DAYS
  const eligible = sets.filter(
    (s) =>
      canAnchor(s) &&
      s.reps !== null &&
      dayNumber(s.localDate) >= since &&
      (!q.side || s.side === undefined || s.side === 'both' || s.side === q.side),
  )
  const top = q.repsMax ?? reps
  const plannedReps = (s: LoggedWork) => s.planned?.targetReps ?? null
  const inRange = (s: LoggedWork, slack: number) => s.reps! >= reps - slack && s.reps! <= top + slack
  const exact = eligible.filter((s) => (plannedReps(s) === null ? inRange(s, 0) : plannedReps(s) === reps))
  return anchorFrom(exact, q) ?? anchorFrom(eligible.filter((s) => inRange(s, 1)), q)
}

function anchorFrom(comparable: readonly LoggedWork[], q: LastSetQuery): LastSet | null {
  const anchors = bySession(comparable).map(anchorOf)
  // A session planned at a different effort (a lighter week, a run-down day, a technique day) is not
  // evidence about this kind of set. Unplanned sets always count.
  const sameEffort = (a: SessionAnchor) => q.rir === undefined || a.plannedRir === null || Math.abs(a.plannedRir - q.rir) < 0.75
  const idx = anchors.findIndex(sameEffort)
  if (idx === -1) return null
  const last = anchors[idx]!
  const same = anchors.filter(sameEffort)
  const streak = (pred: (a: SessionAnchor) => boolean) => {
    let n = 0
    for (const a of same) {
      if (!pred(a) || a.loadKg < last.loadKg - 1e-6) break
      n++
    }
    return n
  }
  const lighterSessionWasHard = anchors
    .slice(0, idx)
    .some((a) => a.plannedRir !== null && q.rir !== undefined && a.plannedRir > q.rir && (a.missed || (a.rir !== null && a.rir <= a.plannedRir - 2)))
  return {
    loadKg: last.loadKg,
    reps: last.reps,
    rir: last.rir,
    missed: last.missed,
    plannedRir: last.plannedRir,
    cleanLoadKg: last.cleanLoadKg,
    cleanSessions: streak((a) => !a.missed),
    missedSessions: streak((a) => a.missed),
    harderSessions: streak((a) => a.rir !== null && a.rir < (q.rir ?? a.plannedRir ?? 0)),
    localDate: last.localDate,
    ...(lighterSessionWasHard ? { lighterSessionWasHard } : {}),
  }
}

/** The last timed hold or carry: the shortest set of the most recent session that has one. */
export function lastHold(sets: readonly LoggedWork[], asOf: LocalDate): LastHold | null {
  const since = dayNumber(asOf) - ESTIMATE_DAYS
  const session = bySession(sets.filter((s) => isWork(s) && s.durationSec !== null && s.durationSec > 0 && dayNumber(s.localDate) >= since))[0]
  if (!session) return null
  const loads = session.map((s) => s.loadKg).filter((x): x is number => x !== null && x > 0)
  const planned = session.map((s) => s.planned?.targetDurationSec ?? null).filter((x): x is number => x !== null)
  const pain = session.map((s) => s.painScore ?? null).filter((x): x is number => x !== null)
  return {
    durationSec: Math.min(...session.map((s) => s.durationSec!)),
    loadKg: loads.length ? Math.min(...loads) : null,
    plannedSec: planned.length ? Math.max(...planned) : null,
    completed: session.every((s) => s.completed),
    painScore: pain.length ? Math.max(...pain) : null,
    localDate: session[0]!.localDate,
  }
}

export interface TrainingHistory {
  estimateKg: (exerciseId: string) => number | null
  /** The workouts an estimate rests on, oldest first. */
  estimateSessions: (exerciseId: string) => { id: string; on: LocalDate }[]
  lastSet: (exerciseId: string, reps: number, q?: LastSetQuery) => LastSet | null
  lastHold: (exerciseId: string) => LastHold | null
  /** Days since this exercise, or another version of the same competition lift, was trained. */
  daysSinceTrained: (exerciseId: string) => number | null
  /** The same answers under the names PlannerInput uses. */
  plannerFields: {
    lastSet: TrainingHistory['lastSet']
    lastHold: TrainingHistory['lastHold']
    exerciseE1rm: TrainingHistory['estimateKg']
    daysSinceTrained: TrainingHistory['daysSinceTrained']
  }
}

/**
 * Builds the history for a plan. `sets` are completed-session sets. `comparable` decides which sets
 * of an exercise may be compared (the app passes the athlete's lift standard); by default all may.
 */
export function trainingHistory(
  sets: readonly LoggedWork[],
  asOf: LocalDate,
  comparable: (s: LoggedWork) => boolean = () => true,
): TrainingHistory {
  const byExercise = new Map<string, LoggedWork[]>()
  const lastByExercise = new Map<string, number>()
  const lastByLift = new Map<string, number>()
  const today = dayNumber(asOf)
  for (const s of sets) {
    const day = dayNumber(s.localDate)
    if (day > today || !isWork(s)) continue
    lastByExercise.set(s.exerciseId, Math.max(day, lastByExercise.get(s.exerciseId) ?? -Infinity))
    const lift = liftFamily(s.exerciseId)
    if (lift) lastByLift.set(lift, Math.max(day, lastByLift.get(lift) ?? -Infinity))
    if (!comparable(s)) continue
    const list = byExercise.get(s.exerciseId)
    if (list) list.push(s)
    else byExercise.set(s.exerciseId, [s])
  }
  const of = (id: string) => byExercise.get(id) ?? []
  const estimateKg = (id: string) => (carriesNoLoad(getExercise(id)) ? null : planningEstimate(of(id), asOf))
  const last = (id: string, reps: number, q?: LastSetQuery) => {
    const ex = getExercise(id)
    return lastWork(carriesNoLoad(ex) ? of(id) : of(id).filter((s) => s.loadKg !== null), reps, asOf, q)
  }
  const hold = (id: string) => lastHold(of(id), asOf)
  const daysSinceTrained = (id: string) => {
    const lift = liftFamily(id)
    const day = Math.max(lastByExercise.get(id) ?? -Infinity, lift ? (lastByLift.get(lift) ?? -Infinity) : -Infinity)
    return Number.isFinite(day) ? today - day : null
  }
  return {
    estimateKg,
    estimateSessions: (id) => (carriesNoLoad(getExercise(id)) ? [] : estimateSessions(of(id), asOf)),
    lastSet: last,
    lastHold: hold,
    daysSinceTrained,
    plannerFields: { lastSet: last, lastHold: hold, exerciseE1rm: estimateKg, daysSinceTrained },
  }
}

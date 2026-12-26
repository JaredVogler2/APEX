/**
 * What the log says about each exercise, in the form the planner needs. Pure: the same log always
 * gives the same answers, and the app and the long-run tests share this code.
 *
 *  - Estimated maxes follow the one rule every screen uses (strength/estimate.ts): reps left count,
 *    and a blank is taken as planned. Progression then asks for two clean sessions, not one.
 *  - Deliberately light sessions (lighter week, low readiness) are not mistaken for lost strength.
 *  - Back-offs, drop sets and warm-ups never set the next target.
 *  - A set the athlete made heavier on purpose counts for the reps it had, never for the planned ones.
 *  - One-sided work: each side has its own history, made of its own sets and those done with both.
 */
import { getExercise, liftFamily } from '../catalog/catalog'
import type { CatalogExercise } from '../catalog/types'
import { anotherSet, effortEstimate, ESTIMATE_DAYS, estimateNow, isMainWork, loggedReserve, missedReps, shownReps } from '../strength/estimate'
import { dayNumber, type LocalDate } from '../time/time'
import type { LastHold, LastSet, NewestWork } from './progression'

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
    targetLoadKg?: number | null
  } | null
}

export type OneSide = 'left' | 'right'

export interface LastSetQuery {
  repsMax?: number | null
  /** The effort this kind of set normally asks for (lighter week and low readiness not included). */
  rir?: number
  side?: OneSide
}

/** Work done with one side, or with both at once. */
const doneWith = (side: OneSide | undefined) => (s: LoggedWork) => !side || s.side === undefined || s.side === 'both' || s.side === side

/** A comparable set older than this no longer anchors the next target. */
export const ANCHOR_DAYS = 42

const isWork = (s: LoggedWork) => s.setType !== 'warmup'
/** Sets that can anchor the next target: the main work of a session, not what came after it. */
const canAnchor = (s: LoggedWork) => isMainWork(s.setType)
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

/** Workouts of the last eight weeks that say something about an exercise's max, newest first. */
function estimating(sets: readonly LoggedWork[], asOf: LocalDate): LoggedWork[][] {
  const since = dayNumber(asOf) - ESTIMATE_DAYS
  return bySession(sets.filter((s) => isWork(s) && dayNumber(s.localDate) >= since && effortEstimate(s) !== null))
}

/** An exercise's estimated max (not a record), by the rule every screen uses. */
export function planningEstimate(sets: readonly LoggedWork[], asOf: LocalDate): number | null {
  const workouts = estimating(sets, asOf).map((g) => ({
    localDate: g[0]!.localDate,
    at: Math.max(...g.map((s) => s.completedAt)),
    estimate: Math.max(...g.map((s) => effortEstimate(s)!)),
    missed: g.some((s) => canAnchor(s) && missedReps(s)),
  }))
  return estimateNow(workouts, asOf)?.estimate ?? null
}

/** The workouts an estimate rests on, oldest first. */
export const estimateSessions = (sets: readonly LoggedWork[], asOf: LocalDate): { id: string; on: LocalDate }[] =>
  estimating(sets, asOf)
    .map((g) => ({ id: g[0]!.sessionId, on: g[0]!.localDate }))
    .reverse()

interface SessionAnchor {
  loadKg: number
  reps: number
  /** Reps its best set at that weight showed, done and left. */
  shown: number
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
    shown: Math.max(...at.map(shownReps)),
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
  const eligible = sets
    .filter((s) => canAnchor(s) && s.reps !== null && dayNumber(s.localDate) >= since && doneWith(q.side)(s))
    .map((s) => (anotherSet(s) ? { ...s, planned: null } : s))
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
    ...(same[1] ? { previousDate: same[1].localDate } : {}),
    loadKg: last.loadKg,
    reps: last.reps,
    shownReps: last.shown,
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
  estimateKg: (exerciseId: string, side?: OneSide) => number | null
  /** The workouts an estimate rests on, oldest first. */
  estimateSessions: (exerciseId: string) => { id: string; on: LocalDate }[]
  lastSet: (exerciseId: string, reps: number, q?: LastSetQuery) => LastSet | null
  lastHold: (exerciseId: string, side?: OneSide) => LastHold | null
  /** Days since this exercise, or another version of the same competition lift, was trained. */
  daysSinceTrained: (exerciseId: string, side?: OneSide) => number | null
  newestWork: (exerciseId: string, side?: OneSide) => NewestWork | null
  /** The same answers under the names PlannerInput uses. */
  plannerFields: {
    lastSet: TrainingHistory['lastSet']
    lastHold: TrainingHistory['lastHold']
    exerciseE1rm: TrainingHistory['estimateKg']
    daysSinceTrained: TrainingHistory['daysSinceTrained']
    newestWork: TrainingHistory['newestWork']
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
  /** Days an exercise was trained, by side; days a competition lift was trained in any version. */
  const daysOf = new Map<string, Set<number>>()
  const liftDays = new Map<string, Set<number>>()
  const add = <T>(to: Map<string, Set<T>>, key: string, value: T) => void (to.get(key)?.add(value) ?? to.set(key, new Set([value])))
  const today = dayNumber(asOf)
  for (const s of sets) {
    const day = dayNumber(s.localDate)
    if (day > today || !isWork(s)) continue
    add(daysOf, `${s.exerciseId}|${s.side ?? 'both'}`, day)
    const lift = liftFamily(s.exerciseId)
    if (lift) add(liftDays, lift, day)
    if (!comparable(s)) continue
    const list = byExercise.get(s.exerciseId)
    if (list) list.push(s)
    else byExercise.set(s.exerciseId, [s])
  }
  const of = (id: string, side?: OneSide) => (byExercise.get(id) ?? []).filter(doneWith(side))
  /** Days with this exercise, or another version of its competition lift, oldest first. */
  const trainedDays = (id: string, side?: OneSide): number[] => {
    const lift = liftFamily(id)
    const own = (['both', 'left', 'right'] as const).filter((x) => !side || x === 'both' || x === side)
    return [...new Set([...own.flatMap((x) => [...(daysOf.get(`${id}|${x}`) ?? [])]), ...(lift ? (liftDays.get(lift) ?? []) : [])])].sort((a, b) => a - b)
  }
  const daysSinceTrained = (id: string, side?: OneSide) => {
    const last = trainedDays(id, side).at(-1)
    return last === undefined ? null : today - last
  }
  /**
   * The longest rest the exercise had before its workout on a day, counted from the last comparable
   * workout before it, and the longest one since.
   */
  const restsAround = (id: string, on: LocalDate, side?: OneSide, previous?: LocalDate) => {
    const day = dayNumber(on)
    const days = trainedDays(id, side)
    const longest = (xs: readonly number[]) => (xs.length > 1 ? Math.max(...xs.slice(1).map((d, i) => d - xs[i]!)) : null)
    const from = previous === undefined ? (days.findLast((d) => d < day) ?? day) : dayNumber(previous)
    return {
      daysBefore: longest(days.filter((d) => d >= from && d <= day)),
      restSince: longest([...days.filter((d) => d >= day), today]) ?? 0,
    }
  }
  const estimateKg = (id: string, side?: OneSide) => (carriesNoLoad(getExercise(id)) ? null : planningEstimate(of(id, side), asOf))
  const last = (id: string, reps: number, q?: LastSetQuery): LastSet | null => {
    const work = carriesNoLoad(getExercise(id)) ? of(id) : of(id).filter((s) => s.loadKg !== null)
    const found = lastWork(work, reps, asOf, q)
    return found && { ...found, ...restsAround(id, found.localDate!, q?.side, found.previousDate) }
  }
  const hold = (id: string, side?: OneSide): LastHold | null => {
    const found = lastHold(of(id, side), asOf)
    return found && { ...found, ...restsAround(id, found.localDate!, side) }
  }
  const newestWork = (id: string, side?: OneSide): NewestWork | null => {
    const work = of(id, side).filter((s) => s.loadKg !== null && s.loadKg > 0)
    const [newest, previous] = bySession(work)
    if (!newest) return null
    const shown = newest.map(effortEstimate).filter((x): x is number => x !== null)
    return {
      showedKg: shown.length && !newest.some((s) => canAnchor(s) && missedReps(s)) ? Math.max(...shown) : null,
      ...restsAround(id, newest[0]!.localDate, side, previous?.[0]!.localDate),
      heaviestKg: Math.max(...work.map((s) => s.loadKg!)),
    }
  }
  return {
    estimateKg,
    estimateSessions: (id) => (carriesNoLoad(getExercise(id)) ? [] : estimateSessions(of(id), asOf)),
    lastSet: last,
    lastHold: hold,
    daysSinceTrained,
    newestWork,
    plannerFields: { lastSet: last, lastHold: hold, exerciseE1rm: estimateKg, daysSinceTrained, newestWork },
  }
}

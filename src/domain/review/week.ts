/**
 * The facts of one training week for the weekly review: what was done against what was planned, and
 * what was new. Pure.
 */
import type { WeekMetrics } from '../load/metrics'
import type { LiftKey } from '../planner/templates'
import { detectPRs, type PRKind, type PRSet } from '../strength/prs'
import { addDays, isoWeekKey, weekStart, type LocalDate } from '../time/time'

export interface ReviewedWeek {
  /** Monday and Sunday. */
  start: LocalDate
  end: LocalDate
  /** Its workouts are done, so it is looked at before it is over. */
  running: boolean
}

/** This week once all its planned workouts are done, otherwise the one before it. */
export function reviewedWeek(asOf: LocalDate, workouts: readonly { localDate: LocalDate }[], planned: number | null): ReviewedWeek {
  const monday = weekStart(asOf)
  const running = planned !== null && planned > 0 && workouts.filter((w) => w.localDate >= monday && w.localDate <= asOf).length >= planned
  const start = running ? monday : addDays(monday, -7)
  return { start, end: addDays(start, 6), running }
}

export interface WeekWorkout {
  id: string
  title: string
  localDate: LocalDate
  /** Without pauses; null when it has no end. */
  minutes: number | null
}

export interface WeekSet extends PRSet {
  exerciseId: string
  sessionId: string
}

export type BestKind = Exclude<PRKind, 'e1rm'>
/** The best new thing an exercise showed in the week. */
export interface NewBest {
  exerciseId: string
  kind: BestKind
  setId: string
  sessionId: string
  loadKg: number
  reps: number
  /** The weight, or the reps at this weight or more, that stood before the week. */
  previous: number
}
// A heavier single says most. Records of the estimate from reps alone would be a second number next to
// the lift's one estimated max, so they stay with the workout's own review.
const BEST: readonly BestKind[] = ['single', 'weight', 'reps-at-weight']

/** One line per exercise, the three lifts first. `earlier` holds every set of these exercises before the week. */
export function newBests(week: readonly WeekSet[], earlier: readonly WeekSet[], liftOf: (exerciseId: string) => LiftKey | null): NewBest[] {
  const sets = new Map(week.map((s) => [s.id, s]))
  const best = new Map<string, { set: WeekSet; kind: BestKind }>()
  /** Below zero when `a` says more than `b`: the better kind, then more weight, then more reps. */
  const order = (a: { set: WeekSet; kind: BestKind }, b: typeof a) => BEST.indexOf(a.kind) - BEST.indexOf(b.kind) || b.set.loadKg! - a.set.loadKg! || b.set.reps! - a.set.reps!
  for (const pr of detectPRs(week, earlier)) {
    const set = sets.get(pr.setId)!
    const kind = BEST.find((k) => k === pr.kind)
    const now = best.get(set.exerciseId)
    if (kind && (!now || order({ set, kind }, now) < 0)) best.set(set.exerciseId, { set, kind })
  }
  const lines = [...best.values()].map(({ set, kind }): NewBest => {
    const before = earlier.filter((s) => s.key === set.key && s.completed && s.setType !== 'warmup' && s.loadKg !== null && s.reps !== null)
    const previous =
      kind === 'reps-at-weight'
        ? Math.max(0, ...before.filter((s) => s.loadKg! >= set.loadKg! - 1e-6).map((s) => s.reps!))
        : Math.max(0, ...before.filter((s) => kind === 'weight' || s.reps === 1).map((s) => s.loadKg!))
    return { exerciseId: set.exerciseId, kind, setId: set.id, sessionId: set.sessionId, loadKg: set.loadKg!, reps: set.reps!, previous }
  })
  const rank = (b: NewBest) => (liftOf(b.exerciseId) ? 0 : 1)
  return lines.filter((b) => b.previous > 0).sort((a, b) => rank(a) - rank(b) || BEST.indexOf(a.kind) - BEST.indexOf(b.kind) || a.exerciseId.localeCompare(b.exerciseId))
}

export interface WeekFacts extends ReviewedWeek {
  workouts: WeekWorkout[]
  /** Workouts the plan had for the week; null without a plan, or when it started during the week. */
  planned: number | null
  /** Average minutes of a workout, next to what the athlete plans for one. */
  minutes: { average: number; usual: number } | null
  sets: number
  /** Sets in an ordinary week before it; null without two of them. */
  usualSets: number | null
  /** Average reps left, and how many sets have it logged. */
  repsLeft: { average: number; sets: number } | null
  /** Days with tendon work for each lift. */
  tendonDays: Record<LiftKey, number>
  /** The plan's lighter week. */
  lighter: boolean
  bests: NewBest[]
}

const USUAL_WEEKS = 4
const LEAST_USUAL = 2
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

export interface WeekInput {
  week: ReviewedWeek
  /** Finished workouts, any order. */
  workouts: readonly WeekWorkout[]
  /** Workouts a week, and the first day this counted from. */
  target: { perWeek: number; since: LocalDate } | null
  usualMin: number
  weeks: readonly WeekMetrics[]
  lighterWeeks: readonly { from: LocalDate; to: LocalDate }[]
  bests: readonly NewBest[]
}

/** A plan can start on any weekday, so its lighter week can lie across two; the one with most of it counts. */
export const isLighterWeek = (monday: LocalDate, lighterWeeks: WeekInput['lighterWeeks']): boolean => lighterWeeks.some((w) => w.from <= addDays(monday, 3) && addDays(monday, 3) <= w.to)

export function weekFacts(i: WeekInput): WeekFacts {
  const { start, end } = i.week
  const lighterIn = (monday: LocalDate) => isLighterWeek(monday, i.lighterWeeks)
  const workouts = i.workouts.filter((w) => w.localDate >= start && w.localDate <= end).sort((a, b) => a.localDate.localeCompare(b.localDate) || a.id.localeCompare(b.id))
  const timed = workouts.flatMap((w) => w.minutes ?? [])
  const own = i.weeks.find((w) => w.week === isoWeekKey(start))
  const before = i.weeks.filter((w) => w.start < start && w.start >= addDays(start, -7 * USUAL_WEEKS) && w.workSets > 0 && !lighterIn(w.start)).map((w) => w.workSets)
  return {
    ...i.week,
    workouts,
    planned: i.target && i.target.since <= start ? i.target.perWeek : null,
    minutes: timed.length ? { average: Math.round(mean(timed)), usual: Math.round(i.usualMin) } : null,
    sets: Math.round(own?.workSets ?? 0),
    usualSets: before.length >= LEAST_USUAL ? Math.round(mean(before)) : null,
    repsLeft: own && own.avgRir !== null ? { average: own.avgRir, sets: Math.round(own.workSets - own.effortUnknown) } : null,
    tendonDays: own?.tendonDays ?? { squat: 0, bench: 0, deadlift: 0 },
    lighter: lighterIn(start),
    bests: [...i.bests],
  }
}

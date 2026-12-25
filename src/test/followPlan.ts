/**
 * Follows a weekly plan for many weeks in memory: the planner writes a session, the simulated
 * athlete does it, the log grows, and the planner writes the next one from that log. Uses the same
 * history rules as the app (domain/planner/history.ts), so it catches drift that single-session
 * tests cannot see.
 */
import { allExercises, getExercise } from '../domain/catalog/catalog'
import { planSession, type PlannerInput, type SessionPlan } from '../domain/planner/generate'
import { trainingHistory, type LoggedWork } from '../domain/planner/history'
import { templateById, type LiftKey } from '../domain/planner/templates'
import { tendonLog } from '../domain/planner/tendon'
import { planTendonWork } from '../domain/planner/tendonWeek'
import { doneLately, lastTimes, weekContext } from '../domain/planner/week'
import { weekReview, type ProgramSessionLike } from '../domain/planner/weekly'
import { evaluateSafety } from '../domain/resilience/safety'
import { tissueExposure } from '../domain/resilience/exposure'
import { COMPETITION } from '../domain/planner/prescribe'
import { addDays, dayNumber } from '../domain/time/time'
import { pacedWorkouts, realPace, type PaceSet, type TimedWorkout } from '../domain/timing/pace'
import { estimateItem } from '../domain/timing/timeModel'
import type { SimAthlete } from './athlete'

const LB = 0.45359237
export const START = '2026-10-05' // a Monday
const WEEKDAYS: Record<number, number[]> = { 1: [0], 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 3, 4], 6: [0, 1, 2, 3, 4, 5] }

export interface FollowOptions {
  templateId: string
  athlete: SimAthlete
  weeks?: number
  minutes?: number
  /** Skip a planned training day (0-based session number). */
  skip?: (session: number) => boolean
  readiness?: (session: number) => 'low' | 'normal'
  /** Minutes for one session, when different from `minutes`. */
  minutesFor?: (session: number) => number | undefined
  /** Even out the week, as the app does by default. */
  balance?: boolean
  /** Workouts take this many times as long as the time model says. */
  pace?: number
  overrides?: Partial<PlannerInput>
}

export interface FollowedSession {
  n: number
  week: number
  date: string
  plan: SessionPlan
  sets: LoggedWork[]
  startedAt: number
  endedAt: number
}

export interface Followed {
  sessions: FollowedSession[]
  log: LoggedWork[]
}

/** Seconds from the start of a workout to the end of each set, and to the end of the workout. */
function timeline(plan: SessionPlan, pace: number): { sets: number[]; end: number } {
  const { generalWarmup, setup, work, rest, buffer } = plan.estimate
  const scale = pace * (1 + buffer / Math.max(1, generalWarmup + setup + work + rest))
  const sets: number[] = []
  let at = generalWarmup
  for (const slot of plan.slots) {
    const { typical } = getExercise(slot.exerciseId)!
    const timed = slot.prescription.map((s) => ({ reps: s.targetReps ?? typical.repRange[0], durationSec: s.targetDurationSec, restSec: s.restSec, tempo: s.tempo }))
    timed.forEach((_, i) => sets.push((at + estimateItem({ ...typical, sets: timed.slice(0, i + 1) }).total) * scale))
    at += estimateItem({ ...typical, sets: timed }).total
  }
  return { sets, end: at * scale }
}

export function followPlan(o: FollowOptions): Followed {
  const template = templateById(o.templateId)!
  const days = WEEKDAYS[template.daysPerWeek]!
  const log: LoggedWork[] = []
  const done: ProgramSessionLike[] = []
  const sessions: FollowedSession[] = []
  const increment = (id: string) => (getExercise(id)?.increments.lb ?? 5) * LB
  let n = -1
  for (let week = 0; week < (o.weeks ?? 8); week++) {
    for (const weekday of days) {
      n++
      if (o.skip?.(n)) continue
      const date = addDays(START, week * 7 + weekday)
      const review = weekReview(template, { id: 'p', startedOn: START }, done, date)
      const history = trainingHistory(log, date)
      const input: PlannerInput = {
        template,
        dayKey: review.nextDay.key,
        weekIndex: review.weekIndex,
        budgetMin: o.minutesFor?.(n) ?? o.minutes ?? 50,
        pool: allExercises(),
        inventory: null,
        constraints: evaluateSafety([], [], date),
        exposure: tissueExposure(log.map((s, i) => ({ ...s, id: String(i), side: s.side ?? 'both', durationMeasured: true, tempo: null })) as never, getExercise, date),
        lifts: Object.fromEntries(
          (['bench', 'squat', 'deadlift'] as LiftKey[]).map((l) => [l, { e1rmKg: history.estimateKg({ bench: 'bench-press', squat: 'back-squat', deadlift: 'deadlift' }[l]), baseline: null }]),
        ),
        ...history.plannerFields,
        incrementKg: increment,
        barKg: (id) => (getExercise(id)?.equipment.includes('barbell') ? 45 * LB : null),
        interventions: [],
        readiness: o.readiness?.(n) ?? 'normal',
        ...o.overrides,
      }
      const dayOf = (sessionId: string) => done.find((s) => s.id === sessionId)?.dayKey ?? null
      const lately = doneLately(log, { asOf: date, dayOf, exerciseOf: getExercise })
      input.lastTimes = lastTimes(log, dayOf)
      const began = log.length ? Math.max(...log.map((s) => dayNumber(date) - dayNumber(s.localDate))) : null
      if (began !== null) input.waited = Object.fromEntries((['bench', 'squat', 'deadlift'] as const).map((l) => [l, input.daysSinceTrained?.(COMPETITION[l]) ?? began]))
      input.tendon = { ...planTendonWork(input, o.minutes ?? 50), log: tendonLog(log, { asOf: date, trained: lately.days, exerciseOf: getExercise }) }
      if (o.balance) input.week = weekContext(input, o.minutes ?? 50, lately)
      const workouts = sessions.map((s): TimedWorkout & { status: string } => ({ id: `s${s.n}`, localDate: s.date, startedAt: s.startedAt, endedAt: s.endedAt, pauses: [], status: 'completed' }))
      const pace = realPace(pacedWorkouts(workouts, date), log as PaceSet[], [], getExercise)
      if (pace && pace.factor !== 1) input.timeModel = { pace: pace.factor }
      const plan = planSession(input)
      const sets: LoggedWork[] = []
      const startedAt = Date.parse(`${date}T18:00:00Z`)
      const times = timeline(plan, o.pace ?? 1)
      const endedAt = startedAt + Math.round(times.end) * 1000
      for (const slot of plan.slots) {
        const hard: Record<string, number> = {}
        const ex = getExercise(slot.exerciseId)!
        for (const planned of slot.prescription) {
          const at = startedAt + Math.round(times.sets[sets.length]!) * 1000
          const did = o.athlete.perform(ex.id, planned, week + weekday / 7, hard[planned.side] ?? 0, increment(ex.id))
          if (planned.setType !== 'warmup') hard[planned.side] = (hard[planned.side] ?? 0) + 1
          sets.push({
            sessionId: `s${n}`, localDate: date, completedAt: at, exerciseId: ex.id, setType: planned.setType, side: planned.side,
            loadKg: did.loadKg, reps: did.reps, durationSec: did.durationSec, rir: planned.setType === 'warmup' ? null : did.rir, rpe: null,
            completed: did.completed, failedReps: did.failedReps, painScore: null, planned,
          })
        }
      }
      log.push(...sets)
      sessions.push({ n, week, date, plan, sets, startedAt, endedAt })
      done.push({ id: `s${n}`, programId: 'p', title: plan.title, dayKey: plan.dayKey, localDate: date, status: 'completed', startedAt, endedAt, pauses: [], planEstimateSec: plan.estimate.total, deletedAt: null })
    }
  }
  return { sessions, log }
}

export interface PlannedLoad {
  week: number
  kg: number
  reps: number
  /** How the exercise is done that day: its scheme, or 'support' for accessories and tendon work. */
  kind: string
  why: string
  phase: string
}

/** The planned (not logged) top or straight-set load of an exercise, session by session. */
export function plannedLoads(f: Followed, exerciseId: string): PlannedLoad[] {
  return f.sessions.flatMap((s) => {
    const slot = s.plan.slots.find((x) => x.exerciseId === exerciseId)
    const set = slot?.prescription.find((x) => x.setType === 'top' || x.setType === 'working')
    if (!slot || !set || set.targetLoadKg === null) return []
    return [{ week: s.week, kg: set.targetLoadKg, reps: set.targetReps ?? 0, kind: slot.scheme ?? 'support', why: slot.rationale, phase: s.plan.phase }]
  })
}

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
import { doneLately, weekContext } from '../domain/planner/week'
import { weekReview, type ProgramSessionLike } from '../domain/planner/weekly'
import { evaluateSafety } from '../domain/resilience/safety'
import { tissueExposure } from '../domain/resilience/exposure'
import { addDays } from '../domain/time/time'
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
  overrides?: Partial<PlannerInput>
}

export interface FollowedSession {
  n: number
  week: number
  date: string
  plan: SessionPlan
  sets: LoggedWork[]
}

export interface Followed {
  sessions: FollowedSession[]
  log: LoggedWork[]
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
      if (o.balance) {
        const dayOf = (sessionId: string) => done.find((s) => s.id === sessionId)?.dayKey ?? null
        input.week = weekContext(input, o.minutes ?? 50, doneLately(log, { asOf: date, dayOf, exerciseOf: getExercise }))
      }
      const plan = planSession(input)
      const sets: LoggedWork[] = []
      let at = Date.parse(`${date}T18:00:00Z`)
      for (const slot of plan.slots) {
        const hard: Record<string, number> = {}
        const ex = getExercise(slot.exerciseId)!
        for (const planned of slot.prescription) {
          at += 180_000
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
      sessions.push({ n, week, date, plan, sets })
      done.push({ id: `s${n}`, programId: 'p', title: plan.title, dayKey: plan.dayKey, localDate: date, status: 'completed', startedAt: Date.parse(`${date}T18:00:00Z`), endedAt: at, pauses: [], planEstimateSec: plan.estimate.total, deletedAt: null })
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

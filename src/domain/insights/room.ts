/**
 * Room for the work: how much of each lift a normal week really fits, the shortest workout length
 * that solves a problem, and the plan for the days an athlete really trains. Pure.
 */
import type { PlanContext } from '../planner/fixes'
import { workSets } from '../planner/fit'
import { recommendedTemplate, SESSION_MINUTES, type Level, type LiftKey, type ProgramTemplate } from '../planner/templates'
import { placeTendonWork } from '../planner/tendonWeek'
import { plannedWeek, type PlannedWeek } from '../planner/week'

/** Long enough for every written plan. */
const AMPLE_MIN = 150

export interface LiftRoom {
  lift: LiftKey
  /** Work sets in a normal week, and in the same plan without a time limit. */
  sets: number
  full: number
}

/** Work sets of a lift, its variations included, in a week. */
export const liftSets = (w: PlannedWeek, lift: LiftKey) => w.days.flatMap((d) => d.slots).reduce((t, s) => t + (s.lift === lift ? workSets(s.prescription) : 0), 0)

/** How many of its planned sets each lift gets in the time there is. */
export function liftRoom(c: PlanContext): LiftRoom[] {
  const ample = plannedWeek(c.input, AMPLE_MIN)
  return (['bench', 'squat', 'deadlift'] as const).map((lift) => ({ lift, sets: liftSets(c.week, lift), full: liftSets(ample, lift) })).filter((x) => x.full > 0)
}

/** The athlete's plan as it would be with longer workouts. */
export function withMinutes(c: PlanContext, minutes: number): PlanContext {
  const longer = { ...c.input, budgetMin: minutes }
  const input = longer.tendon ? placeTendonWork(longer, minutes) : longer
  return { ...c, input, usualMin: minutes, week: plannedWeek(input, minutes) }
}

/** The shortest longer workout for which something works out, if there is one. */
export const enoughMinutes = (c: PlanContext, works: (c: PlanContext) => boolean): number | null =>
  SESSION_MINUTES.find((m) => m > c.usualMin && works(withMinutes(c, m))) ?? null

/** A plan with fewer days, for an athlete who trains less often than planned. Two days is the least. */
export function planForDays(level: Level | 'unknown', planned: number, usual: number): ProgramTemplate | null {
  const days = Math.max(2, Math.round(usual))
  return days < planned ? recommendedTemplate(level, days).template : null
}

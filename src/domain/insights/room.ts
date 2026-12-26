/**
 * Room for the work: how much of each lift a normal week really fits, the shortest workout length
 * that solves a problem, and the plan for the days an athlete really trains. Pure.
 */
import type { PlanContext } from '../planner/fixes'
import { recommendedTemplate, SESSION_MINUTES, type Level, type LiftKey, type ProgramTemplate } from '../planner/templates'
import { placeTendonWork } from '../planner/tendonWeek'
import { liftSets, plannedWeek } from '../planner/week'

/** Long enough for every written plan. */
const AMPLE_MIN = 150

export interface LiftRoom {
  lift: LiftKey
  /** Work sets in a normal week, and in the same plan without a time limit. */
  sets: number
  full: number
}

/** How many of its planned sets each lift gets in the time there is. */
export function liftRoom(c: PlanContext): LiftRoom[] {
  const ample = plannedWeek(c.input, AMPLE_MIN)
  return (['bench', 'squat', 'deadlift'] as const).map((lift) => ({ lift, sets: liftSets(c.week, lift), full: liftSets(ample, lift) })).filter((x) => x.full > 0)
}

/** The athlete's week with other minutes, or on another plan. */
export function withMinutes(c: PlanContext, minutes: number, template: ProgramTemplate = c.input.template): PlanContext {
  const next = { ...c.input, template, budgetMin: minutes }
  const input = next.tendon ? placeTendonWork(next, minutes) : next
  return { ...c, input, usualMin: minutes, week: plannedWeek(input, minutes) }
}

/** The shortest longer workout for which something works out, if there is one. */
export const enoughMinutes = (c: PlanContext, works: (c: PlanContext) => boolean): number | null =>
  SESSION_MINUTES.find((m) => m > c.usualMin && works(withMinutes(c, m))) ?? null

/** Less than ten minutes off makes no difference to a busy week. */
const WORTH_CUTTING = 10

/** The shortest shorter workout for which something still works out, if there is one. */
export const fewestMinutes = (c: PlanContext, works: (c: PlanContext) => boolean): number | null =>
  SESSION_MINUTES.find((m) => m <= c.usualMin - WORTH_CUTTING && works(withMinutes(c, m))) ?? null

/** The minutes another plan needs for something to work out: the usual ones where they will do. */
export const minutesOn = (c: PlanContext, template: ProgramTemplate, works: (c: PlanContext) => boolean): number | null =>
  [c.usualMin, ...SESSION_MINUTES.filter((m) => m > c.usualMin)].find((m) => works(withMinutes(c, m, template))) ?? null

/** A plan with fewer days, for an athlete who trains less often than planned. Two days is the least. */
export function planForDays(level: Level | 'unknown', planned: number, usual: number): ProgramTemplate | null {
  const days = Math.max(2, Math.round(usual))
  return days < planned ? recommendedTemplate(level, days).template : null
}

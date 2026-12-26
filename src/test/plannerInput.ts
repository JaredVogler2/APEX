import { allExercises, getExercise } from '../domain/catalog/catalog'
import type { PlannerInput } from '../domain/planner/generate'
import { templateById } from '../domain/planner/templates'
import { planTendonWork } from '../domain/planner/tendonWeek'
import { weekContext } from '../domain/planner/week'
import { evaluateSafety } from '../domain/resilience/safety'

const LB = 0.45359237

/** A plain planner input: no log, no symptoms, a typical gym. */
export function plannerInput(over: Partial<PlannerInput> & { templateId?: string } = {}): PlannerInput {
  const { templateId = 'novice-3', ...rest } = over
  const template = rest.template ?? templateById(templateId)!
  return {
    template,
    dayKey: template.days[0]!.key,
    weekIndex: 0,
    budgetMin: 50,
    pool: allExercises(),
    inventory: null,
    constraints: evaluateSafety([], [], '2026-10-05'),
    exposure: new Map(),
    lifts: { bench: { e1rmKg: 100, baseline: null }, squat: { e1rmKg: 140, baseline: null }, deadlift: { e1rmKg: 170, baseline: null } },
    lastSet: () => null,
    exerciseE1rm: () => null,
    incrementKg: (id) => (getExercise(id)?.increments.lb ?? 5) * LB,
    barKg: (id) => (getExercise(id)?.equipment.includes('barbell') ? 45 * LB : null),
    interventions: [],
    readiness: 'normal',
    ...rest,
  }
}

/** The same input as the app would build it, with the week and its tendon work worked out. */
export function withWeek(input: PlannerInput, done?: Parameters<typeof weekContext>[2], usualMin = 50): PlannerInput {
  const own = { ...input, tendon: input.tendon ?? planTendonWork(input, usualMin) }
  return { ...own, week: weekContext(own, usualMin, done) }
}

/**
 * What a plan change should move, and by how much. Every suggested change states this before it
 * starts, so its review can check it against the log. Pure; the numbers are planning targets, not
 * promises.
 */
import { REGION_INFO, regionOfExercise, regionWeeklySets, type BodyRegionId } from '../body/muscleBalance'
import { TISSUE_LABEL } from '../body/regions'
import type { CatalogExercise } from '../catalog/types'
import { addDays, isoWeekKey, weekStart, type LocalDate } from '../time/time'
import type { MeasureSources } from './changes'
import type { PlanPrediction } from './editReview'
import type { EditPurpose, EditSource, PlanEdit } from './edits'
import { SCHEMES, type ProgramTemplate } from './templates'

export interface SuggestedEdit extends PlanEdit {
  purpose: EditPurpose
  origin: EditSource
  title: string
  /** Why, from the log. */
  reason: string
  /** What it takes: minutes, or an exercise that gives way. Empty when neither. */
  cost: string
  suggestionKey: string
  /** The numbers behind it, for display and for the record. */
  evidence: { label: string; value: string }[]
  prediction: PlanPrediction | null
  reviewDays: number
}

/** Days until a change is judged: a month of training for volume, longer for strength and tendons. */
export const REVIEW_DAYS: Record<EditPurpose, number> = { preference: 28, muscle: 28, tendon: 42, weakness: 42, side: 42, plateau: 28, goal: 42, comfort: 28 }

const r1 = (x: number) => Math.round(x * 10) / 10

/** The four full weeks before this one, oldest first. */
export const lastFullWeeks = (asOf: LocalDate): string[] => [4, 3, 2, 1].map((k) => isoWeekKey(addDays(weekStart(asOf), -7 * k)))

/** Sets an exercise gets on each plan day that has it; accessories without a number get three. */
const setsPerDay = (template: ProgramTemplate, exerciseId: string) =>
  new Map(template.days.flatMap((d) => d.slots.flatMap((s) => (s.exerciseId === exerciseId ? [[d.key, s.sets ?? SCHEMES[s.scheme].straight?.sets ?? 3] as const] : []))))

/** Work sets a week that adding an exercise really adds; 0 when the plan already has that much. */
export function addedSets(template: ProgramTemplate, exerciseId: string, sets: number, days: readonly string[]): number {
  const before = setsPerDay(template, exerciseId)
  return days.reduce((t, d) => t + Math.max(0, sets - (before.get(d) ?? 0)), 0)
}

/**
 * What an accepted change should move. Muscle work is counted in sets, tendon work in days a week,
 * everything else by the lift itself. `days` are the plan days the change lands on; days that already
 * had the exercise only add the difference.
 */
export function predictEdit(edit: PlanEdit, purpose: EditPurpose, ex: CatalogExercise, days: readonly string[], template: ProgramTemplate, now: MeasureSources): PlanPrediction | null {
  const weeks = lastFullWeeks(now.asOf)
  const target = edit.withExerciseId ?? edit.exerciseId
  if (edit.kind === 'remove' || purpose === 'preference' || purpose === 'comfort') return null
  if (edit.side || purpose === 'side') {
    const gap = now.sideGap(target)
    return gap === null ? null : { metric: 'side-gap', target, label: `${ex.name}, left and right`, baseline: gap, expected: Math.round(gap / 2) }
  }
  const before = setsPerDay(template, target)
  const tissue = ex.resilience?.focus[0]
  if (ex.category === 'resilience' && tissue) {
    const baseline = now.tendonSessions(tissue, weeks)
    return { metric: 'tendon-sessions', target: tissue, label: TISSUE_LABEL[tissue], baseline, expected: Math.min(7, r1(Math.max(days.length, (baseline ?? 0) + days.filter((d) => !before.has(d)).length))) }
  }
  if (purpose === 'weakness' || purpose === 'plateau') {
    const estimate = now.estimateKg(target)
    // About 3% in six weeks: enough to stand out from day-to-day variation.
    return estimate === null ? null : { metric: 'e1rm', target, label: ex.name, baseline: r1(estimate), expected: r1(estimate * 1.03) }
  }
  const region = regionOfExercise(ex)
  if (!region || !edit.sets) return null
  const baseline = r1(regionWeeklySets(now.weeks, weeks, region))
  const added = addedSets(template, target, edit.sets, days)
  return added ? { metric: 'region-sets', target: region, label: REGION_INFO[region].label, baseline, expected: r1(baseline + added) } : null
}

/** One key per thing a change should move, so a "no" holds whoever asks next. */
export const suggestionKeyOf = (edit: PlanEdit, prediction: PlanPrediction | null): string =>
  prediction ? `${prediction.metric}:${prediction.target}` : `${edit.kind}:${edit.exerciseId}${edit.withExerciseId ? `:${edit.withExerciseId}` : ''}`

export const regionKey = (region: BodyRegionId) => `region-sets:${region}`
/** A test set the athlete turned down stays away as long as a turned-down change. */
export const checkKey = (exerciseId: string) => `check:${exerciseId}`

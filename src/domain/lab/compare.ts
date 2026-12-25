/**
 * Deterministic "what if" comparison of weekly plans: runs the planner for every day of each
 * scenario (template and session length) and reports time fit and workload. Pure.
 *
 * It describes what each plan asks of the athlete — minutes, sessions that do not fit, hard sets
 * per competition lift, tendon-work minutes, what gets trimmed — and never forecasts strength
 * gains as established fact.
 */
import { applyEdits, type PlanEdit } from '../planner/edits'
import { planSession, type PlannerInput } from '../planner/generate'
import { templateById } from '../planner/templates'
import { weekContext } from '../planner/week'

export type LiftKey = 'bench' | 'squat' | 'deadlift'

export interface Scenario {
  label: string
  templateId: string
  minutes: number
}

export interface ScenarioResult {
  label: string
  template: { id: string; name: string; daysPerWeek: number }
  minutes: number
  days: { day: string; estimatedMin: number; feasible: boolean; trimmed: string[] }[]
  weekly: {
    sessions: number
    totalMin: number
    /** Sessions whose safe estimate exceeds the budget even after trimming. */
    overBudget: number
    /** Planned work sets (no warm-ups) per competition lift, including its variations. */
    hardSets: Record<LiftKey, number>
    tendonMin: number
    trimmed: number
  }
}

export const COMPARISON_ASSUMPTIONS: readonly string[] = [
  'Loads and set counts come from your current estimates and plan rules; real sessions adapt to how you feel.',
  'Times use the same session model as Plan: warm-ups, setup, safe rests and transitions included.',
  'This compares what each plan asks of you. It does not predict strength gains.',
]

/** `edits` are the athlete's own plan changes: they come along to whichever plan they pick. */
export function compareScenarios(
  base: PlannerInput,
  scenarios: readonly Scenario[],
  edits: readonly PlanEdit[] = [],
): ScenarioResult[] {
  return scenarios.flatMap((sc) => {
    const published = templateById(sc.templateId)
    if (!published) return []
    const { template } = applyEdits(published, edits, (id) => base.pool.find((e) => e.id === id))
    // Every plan compared gets its own week, evened out the same way as the athlete's.
    const input = { ...base, template, ...(base.week ? { week: weekContext({ ...base, template }, sc.minutes) } : {}) }
    const hardSets: Record<LiftKey, number> = { bench: 0, squat: 0, deadlift: 0 }
    let totalSec = 0
    let tendonSec = 0
    let over = 0
    let trimmed = 0
    const days = template.days.map((d) => {
      const plan = planSession({ ...input, dayKey: d.key, budgetMin: sc.minutes })
      totalSec += plan.estimate.total
      if (!plan.feasible || plan.estimate.total > plan.budgetSec) over++
      trimmed += plan.trimmed.length
      plan.slots.forEach((s, i) => {
        if (s.lift) hardSets[s.lift] += s.prescription.filter((p) => p.setType !== 'warmup').length
        if (s.role === 'resilience') tendonSec += plan.estimate.items[i]?.total ?? 0
      })
      return {
        day: d.label,
        estimatedMin: Math.round(plan.estimate.total / 60),
        feasible: plan.feasible && plan.estimate.total <= plan.budgetSec,
        trimmed: plan.trimmed.map((t) => t.what),
      }
    })
    return [
      {
        label: sc.label,
        template: { id: template.id, name: template.name, daysPerWeek: template.daysPerWeek },
        minutes: sc.minutes,
        days,
        weekly: {
          sessions: days.length,
          totalMin: Math.round(totalSec / 60),
          overBudget: over,
          hardSets,
          tendonMin: Math.round(tendonSec / 60),
          trimmed,
        },
      },
    ]
  })
}

/**
 * The options for a stalled lift, tried on a normal week of the athlete's own plan. One the week has
 * no room for is left out, because saying yes to it would change nothing. The others say what they
 * cost. Pure.
 */
import { trialCost, type PlanContext } from '../planner/fixes'
import type { InterventionOption } from './interventions'
import { reviewDate } from './engine'
import type { PlateauReport } from './report'

/** Enough to choose from. */
const MOST = 4

/** What the option asks for, and what it costs in the athlete's week. */
export const optionDetail = (o: Pick<InterventionOption, 'detail' | 'cost'>): string => (o.cost ? `${o.detail} ${o.cost}` : o.detail)

export function fitReport(r: PlateauReport, c: PlanContext): PlateauReport {
  if (!r.recommended) return r
  const options: PlateauReport['options'] = []
  for (const o of r.options) {
    if (options.length === MOST) break
    const cost = trialCost({ liftKey: r.lift, kind: o.kind, exerciseId: o.exerciseId ?? null }, c)
    if (cost !== null) options.push(cost ? { ...o, cost } : o)
  }
  const recommended = options[0] ?? null
  return { ...r, options, recommended, reviewOn: recommended ? reviewDate(r.asOf, recommended.reviewDays) : null }
}

/**
 * The options for a stalled lift, tried on a normal week of the athlete's own plan. One the week has
 * no room for is left out, because saying yes to it would change nothing. The others say what they
 * cost, and when a better one only lacks the time, that is said too. Pure.
 */
import { enoughMinutes } from '../insights/room'
import { trialRoom, type PlanContext } from '../planner/fixes'
import { oneDayOption, type InterventionOption } from './interventions'
import { reviewDate } from './engine'
import type { PlateauReport } from './report'

/** Enough to choose from. */
const MOST = 4

/** What the option asks for, and what it costs in the athlete's week. */
export const optionDetail = (o: Pick<InterventionOption, 'detail' | 'cost'>): string => (o.cost ? `${o.detail} ${o.cost}` : o.detail)

/** What there is no room for, and how long workouts would have to be. */
export const needsTimeText = (n: Pick<NonNullable<PlateauReport['needsTime']>, 'title' | 'minutes'>, usualMin: number): string => `“${n.title}” would be the first choice, but your ${Math.round(usualMin)} minutes are full. It fits from ${n.minutes} minutes.`

/** Lifts that need all their sets themselves: only one that clearly goes up can spare some. */
export const needyLifts = (reports: readonly Pick<PlateauReport, 'lift' | 'analysis'>[]): PlateauReport['lift'][] =>
  reports.filter((r) => r.analysis.status !== 'progressing').map((r) => r.lift)

/** `needy`: lifts that can't spare a set for this one. */
export function fitReport(r: PlateauReport, c: PlanContext, needy: readonly PlateauReport['lift'][] = []): PlateauReport {
  if (!r.recommended) return r
  const room = (o: InterventionOption, plan: PlanContext) => trialRoom({ liftKey: r.lift, kind: o.kind, exerciseId: o.exerciseId ?? null, ...(o.dayKey ? { dayKey: o.dayKey } : {}) }, plan, needy)
  const options: PlateauReport['options'] = []
  let crowdedOut: InterventionOption | null = null
  for (const o of r.options) {
    if (options.length === MOST) break
    const fits = room(o, c)
    if (!fits) {
      if (!options.length) crowdedOut ??= o
      continue
    }
    const day = fits.dayKey && !o.dayKey ? c.input.template.days.find((d) => d.key === fits.dayKey) : undefined
    options.push({ ...o, ...(day ? oneDayOption(r.lift, day) : {}), ...(fits.cost ? { cost: fits.cost } : {}) })
  }
  const recommended = options[0] ?? null
  // The first choice may only lack the time.
  const first = crowdedOut
  const minutes = first && enoughMinutes(c, (longer) => !!room(first, longer))
  return {
    ...r,
    options,
    recommended,
    reviewOn: recommended ? reviewDate(r.asOf, recommended.reviewDays) : null,
    ...(first && minutes ? { needsTime: { kind: first.kind, title: first.title, minutes } } : {}),
  }
}

/**
 * Turns one finding into one plan change. The change is tried on a normal week of the athlete's plan
 * first, so the suggestion can say what it really adds, what it takes the place of, and what should
 * be different at the review. Nothing changes until the athlete accepts it. Pure.
 */
import { REGION_INFO, regionWeeklySets, VOLUME_RANGES, type BodyRegionId } from '../body/muscleBalance'
import { getExercise } from '../catalog/catalog'
import { equipmentAvailable } from '../catalog/graph'
import { checkExercise } from '../resilience/safety'
import type { SideGap } from '../strength/sideBalance'
import { directExercise } from './balance'
import type { MeasureSources } from './changes'
import { coverScore, weekTargets } from './coverage'
import { applyEdits, describeEdit, type PlanEdit } from './edits'
import type { PlannerInput } from './generate'
import { lastFullWeeks, regionKey, REVIEW_DAYS, type SuggestedEdit } from './suggest'
import { plannedWeek, type PlannedWeek } from './week'

export interface PlanContext {
  /** The athlete's own plan, with nothing chosen just for today. */
  input: PlannerInput
  /** Minutes of an ordinary session. */
  usualMin: number
  /** A normal week of that plan. */
  week: PlannedWeek
  measure: MeasureSources
  formatKg: (kg: number) => string
}

/** A muscle at three quarters of its target is close enough to leave the plan alone. */
const SHORT = 0.75
/** How much better covered the whole week must be, counting what gives way. */
const WORTH = 0.15
/** A change for fewer extra sets than this isn't worth asking about, unless it reaches the target. */
const REAL_GAIN = 2
const MOST_LOST = 2

const r1 = (n: number) => Math.round(n * 10) / 10
export const setsAWeek = (n: number) => `${r1(n)} ${r1(n) === 1 ? 'set' : 'sets'} a week`
const list = (xs: readonly string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)

/** A normal week with a change in place. */
export function weekWith(c: PlanContext, edit: PlanEdit): { week: PlannedWeek; days: string[] } {
  const { template, effects } = applyEdits(c.input.template, [{ ...edit, id: 'trial' }], (id) => c.input.pool.find((e) => e.id === id))
  return { week: plannedWeek({ ...c.input, template }, c.usualMin), days: effects[0]?.days ?? [] }
}

/** Exercises a change pushes out of a normal week. */
const lostTo = (before: PlannedWeek, after: PlannedWeek, adds: string) =>
  before.days.flatMap((d, i) =>
    d.slots
      .filter((s) => s.exerciseId !== adds && !after.days[i]!.slots.some((x) => x.exerciseId === s.exerciseId))
      .map((s) => ({ name: getExercise(s.exerciseId)?.name ?? s.exerciseId, day: d.title, tendon: s.role === 'resilience' })),
  )

/** What a change costs: exercises that no longer fit, or the minutes it adds. */
export function costOf(before: PlannedWeek, after: PlannedWeek, adds: string): string {
  const lost = lostTo(before, after, adds)
  if (lost.length) {
    const days = [...new Set(lost.map((l) => l.day))]
    return `It takes the place of ${list([...new Set(lost.map((l) => l.name))])}${days.length === 1 ? ` on ${days[0]}` : ''}.`
  }
  const minutes = after.days.flatMap((d, i) => {
    const more = Math.round((d.estimate.total - before.days[i]!.estimate.total) / 60)
    return more > 0 ? [{ more, day: d.title }] : []
  })
  if (!minutes.length) return ''
  const most = Math.max(...minutes.map((m) => m.more))
  return `It adds about ${most} ${most === 1 ? 'minute' : 'minutes'} to ${minutes.length === 1 ? minutes[0]!.day : `${minutes.length} days`}, still within your ${Math.round(after.days[0]!.budgetSec / 60)}.`
}

/** Why there is no change to offer: the plan comes close, nothing suitable exists, or it would cost more than it gives. */
export type NoFix = 'enough' | 'no-exercise' | 'no-room'

/** More work for a muscle the plan leaves short, or why there is nothing to suggest. */
export function muscleFix(region: BodyRegionId, c: PlanContext): { fix: SuggestedEdit; because?: undefined } | { fix: null; because: NoFix } {
  const planned = c.week.sets(region)
  const targets = weekTargets(c.week.muscles, { raise: c.input.moreFor })
  const target = Math.round(targets[region])
  const short = target - planned
  if (planned >= target * SHORT) return { fix: null, because: 'enough' }
  const ex = directExercise(region, c.input, new Set())
  if (!ex) return { fix: null, because: 'no-exercise' }
  const label = REGION_INFO[region].label
  const has = c.week.days.filter((d) => d.slots.some((s) => s.exerciseId === ex.id)).length
  const most = Math.min(3, c.input.template.days.length)
  const once = Math.min(most, Math.max(1, has + Math.ceil(short / 3) - (has ? 1 : 0)))
  const score = (w: PlannedWeek) => coverScore(w.muscles, { targets, raise: c.input.moreFor })
  // The version that leaves the whole week best covered wins; the smaller one when it is close.
  const tries = [{ times: once, sets: 3 }, { times: Math.min(most, once + 1), sets: 3 }, { times: most, sets: 4 }]
  let best: { edit: PlanEdit; week: PlannedWeek; sets: number; gain: number } | null = null
  for (const t of tries) {
    const edit: PlanEdit = { kind: 'add', exerciseId: ex.id, sets: t.sets, timesPerWeek: t.times }
    const { week, days } = weekWith(c, edit)
    // What it promises must happen: the exercise makes it into every day it was put on.
    if (!days.every((k) => week.days.some((d) => d.dayKey === k && d.slots.some((s) => s.exerciseId === ex.id)))) continue
    const lost = lostTo(c.week, week, ex.id)
    // Tendon work never pays for it, and a change that reshuffles the week is no longer one change.
    if (lost.some((l) => l.tendon) || lost.length > MOST_LOST) continue
    if (week.sets(region) - planned < REAL_GAIN && week.sets(region) < target) continue
    const gain = score(week) - score(c.week)
    if (gain > (best?.gain ?? 0) + 0.05) best = { edit, week, sets: week.sets(region), gain }
  }
  if (!best || best.gain < WORTH) return { fix: null, because: 'no-room' }
  const lately = r1(regionWeeklySets(c.measure.weeks, lastFullWeeks(c.measure.asOf), region))
  const range = VOLUME_RANGES[REGION_INFO[region].tier]
  const fix: SuggestedEdit = {
    ...best.edit,
    purpose: c.input.moreFor?.[region] ? 'goal' : 'muscle',
    origin: c.input.moreFor?.[region] ? 'goal' : 'balance',
    title: describeEdit(best.edit, (id) => getExercise(id)?.name ?? id),
    reason: `Your plan gives ${label.toLowerCase()} about ${setsAWeek(planned)}. ${c.input.moreFor?.[region] ? `Your goal asks for ${target}` : `A typical week has at least ${target}`}. ${costOf(c.week, best.week, ex.id)}`.trim(),
    suggestionKey: regionKey(region),
    evidence: [
      { label: 'Last four weeks', value: setsAWeek(lately) },
      { label: 'In your plan', value: setsAWeek(planned) },
      { label: 'With this change', value: setsAWeek(best.sets) },
      { label: 'Typical range', value: `${range.low} to ${range.high} sets a week` },
    ],
    // One week in four is lighter, so an average month gets a little less than a normal week.
    prediction: { metric: 'region-sets', target: region, label, baseline: lately, expected: Math.max(r1(lately + 1), r1(best.sets * 0.9)) },
    reviewDays: REVIEW_DAYS.muscle,
  }
  return { fix }
}

export const fixMuscle = (region: BodyRegionId, c: PlanContext) => muscleFix(region, c).fix

export const sideKey = (exerciseId: string) => `side-gap:${exerciseId}`

/** How a side did, in the units it was compared in. */
export function sideValue(g: SideGap, side: 'left' | 'right', formatKg: (kg: number) => string): string {
  const v = g[side]
  return g.by === 'load' ? `${formatKg(v)} est. max` : g.by === 'reps' ? `${r1(v)} ${v === 1 ? 'rep' : 'reps'}` : `${Math.round(v)} s`
}

/**
 * One extra set for a side that is clearly behind, on the exercise that showed it. Null while the
 * gap is small or already closing, or when the exercise isn't an option right now.
 */
export function fixSide(g: SideGap, c: PlanContext): SuggestedEdit | null {
  const ex = c.input.pool.find((e) => e.id === g.exerciseId)
  if (g.status !== 'act' || g.trend === 'closing' || !ex || c.input.avoid?.has(ex.id)) return null
  if (c.input.inventory?.kinds.size && !equipmentAvailable(ex, c.input.inventory)) return null
  if (checkExercise(ex, c.input.constraints).mode !== 'ok') return null
  const inPlan = c.input.template.days.some((d) => d.slots.some((s) => s.exerciseId === ex.id))
  const edit: PlanEdit = inPlan ? { kind: 'sets', exerciseId: ex.id, side: g.weaker } : { kind: 'add', exerciseId: ex.id, sets: 2, timesPerWeek: 1, side: g.weaker }
  const { week, days } = weekWith(c, edit)
  if (!days.length) return null
  return {
    ...edit,
    purpose: 'side',
    origin: 'sides',
    title: describeEdit(edit, (id) => getExercise(id)?.name ?? id),
    reason: `Your ${g.weaker} side was behind in ${g.behind} of ${g.sessions} workouts, by about ${Math.round(g.gapPct)}%. ${costOf(c.week, week, ex.id)}`.trim(),
    suggestionKey: sideKey(ex.id),
    evidence: [
      { label: 'Left', value: sideValue(g, 'left', c.formatKg) },
      { label: 'Right', value: sideValue(g, 'right', c.formatKg) },
      { label: 'Workouts compared', value: String(g.sessions) },
    ],
    prediction: { metric: 'side-gap', target: ex.id, label: `${ex.name}, left and right`, baseline: g.gapPct, expected: Math.round(g.gapPct / 2) },
    reviewDays: REVIEW_DAYS.side,
  }
}

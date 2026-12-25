/**
 * Turns one finding into one plan change. The change is tried on a normal week of the athlete's plan
 * first, so the suggestion can say what it really adds, what it takes the place of, and what should
 * be different at the review. Nothing changes until the athlete accepts it. Pure.
 */
import { BODY_REGIONS, REGION_INFO, regionWeeklySets, VOLUME_RANGES, type BodyRegionId } from '../body/muscleBalance'
import { getExercise, liftFamily } from '../catalog/catalog'
import { equipmentAvailable } from '../catalog/graph'
import type { CatalogExercise } from '../catalog/types'
import { checkExercise } from '../resilience/safety'
import { comparedName, comparisonText, typicalRange, type LiftCheck, type LiftComparison } from '../strength/ratios'
import type { SideGap } from '../strength/sideBalance'
import { directExercise } from './balance'
import type { MeasureSources } from './changes'
import { coverScore, weekTargets, type RegionTargets } from './coverage'
import { applyEdits, describeEdit, type PlanEdit } from './edits'
import { workSets } from './fit'
import { planSession, type PlannerInput, type SessionPlan } from './generate'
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
/** Below this share of its target a muscle is clearly short. Closing one gap may not open another. */
const GAP = 0.6
/** A lift that is behind matters more than a small muscle at a little less than its target, but no muscle drops below half. */
const HALF = 0.5

const r1 = (n: number) => Math.round(n * 10) / 10
export const setsAWeek = (n: number) => `${r1(n)} ${r1(n) === 1 ? 'set' : 'sets'} a week`
export const inWords = (xs: readonly string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)

/** A normal week with a change in place. */
export function weekWith(c: PlanContext, edit: PlanEdit): { week: PlannedWeek; days: string[] } {
  const { template, effects } = applyEdits(c.input.template, [{ ...edit, id: 'trial' }], (id) => c.input.pool.find((e) => e.id === id))
  return { week: plannedWeek({ ...c.input, template }, c.usualMin), days: effects[0]?.days ?? [] }
}

/** What a change is about: the exercise it adds, and the one it openly replaces. */
const about = (e: PlanEdit) => [e.exerciseId, e.withExerciseId ?? '']

/** Exercises a change pushes out of a normal week. */
const lostTo = (before: PlannedWeek, after: PlannedWeek, edit: PlanEdit) =>
  before.days.flatMap((d, i) => {
    const now = after.days[i]!.slots
    const tendon = (slots: PlannedWeek['days'][number]['slots']) => slots.filter((s) => s.role === 'resilience').length
    // As much tendon work with a different exercise is not a loss.
    const exchanged = tendon(now) >= tendon(d.slots)
    return d.slots
      .filter((s) => !about(edit).includes(s.exerciseId) && !now.some((x) => x.exerciseId === s.exerciseId) && !(exchanged && s.role === 'resilience'))
      .map((s) => ({ name: getExercise(s.exerciseId)?.name ?? s.exerciseId, day: d.title, tendon: s.role === 'resilience', lift: s.lift ?? null }))
  })

/** What a change costs: exercises that no longer fit, or the minutes it adds. */
export function costOf(before: PlannedWeek, after: PlannedWeek, edit: PlanEdit): string {
  const lost = lostTo(before, after, edit)
  if (lost.length) {
    const days = [...new Set(lost.map((l) => l.day))]
    return `It takes the place of ${inWords([...new Set(lost.map((l) => l.name))])}${days.length === 1 ? ` on ${days[0]}` : ''}.`
  }
  const minutes = after.days.flatMap((d, i) => {
    const more = Math.round((d.estimate.total - before.days[i]!.estimate.total) / 60)
    return more > 0 ? [{ more, day: d.title }] : []
  })
  if (!minutes.length) return ''
  const most = Math.max(...minutes.map((m) => m.more))
  return `It adds about ${most} ${most === 1 ? 'minute' : 'minutes'} to ${minutes.length === 1 ? minutes[0]!.day : `${minutes.length} days`}, still within your ${Math.round(after.days[0]!.budgetSec / 60)} minutes.`
}

/** Changes for one lift that must show in the week's sets to be worth offering. */
const SHOWS: ReadonlySet<string> = new Set(['add-backoff', 'heavy-single', 'technique-practice', 'variation', 'accessory', 'redistribute-frequency', 'rep-range-lower'])

/**
 * What a change for one lift costs in a normal week, or null when the week has no room for it: saying
 * yes would change nothing, or push out too much.
 */
export function trialCost(change: { liftKey: LiftComparison['lift']; kind: string; exerciseId: string | null }, c: PlanContext): string | null {
  if (!SHOWS.has(change.kind)) return ''
  const week = plannedWeek({ ...c.input, interventions: [...c.input.interventions, change] }, c.usualMin)
  const work = (w: PlannedWeek) => w.days.flatMap((d) => d.slots.flatMap((s) => (s.lift === change.liftKey ? s.prescription.filter((p) => p.setType !== 'warmup') : [])))
  const reps = (w: PlannedWeek) => work(w).map((p) => p.targetReps).join()
  const happens = change.exerciseId
    ? week.days.some((d) => d.slots.some((s) => s.exerciseId === change.exerciseId))
    : change.kind === 'rep-range-lower' || change.kind === 'redistribute-frequency'
      ? reps(week) !== reps(c.week)
      : work(week).length > work(c.week).length
  if (!happens) return null
  const edit: PlanEdit = { kind: 'add', exerciseId: change.exerciseId ?? '' }
  // The lift's own second exercise may make way: that is what a variation is for.
  const lost = lostTo(c.week, week, edit).filter((l) => l.lift !== change.liftKey)
  if (lost.some((l) => l.tendon) || lost.length > MOST_LOST) return null
  return costOf(c.week, week, edit)
}

export interface CheckOffer extends LiftCheck {
  /** The change to today's workout. */
  edit: PlanEdit
  /** Minutes the test itself takes, warm-up sets included. */
  minutes: number
  /** What it takes the place of, this once. */
  instead: string[]
}

/** A test the way it would fit into today's workout, or null when too much would have to give way. */
export function checkOffer(input: PlannerInput, check: LiftCheck): CheckOffer | null {
  const edit: PlanEdit = { kind: 'add', exerciseId: check.exerciseId, sets: 1, check: true }
  const before = planSession(input)
  const { template } = applyEdits(input.template, [{ ...edit, dayKey: before.dayKey }], (id) => input.pool.find((e) => e.id === id))
  const after = planSession({ ...input, template })
  const at = after.slots.findIndex((s) => s.exerciseId === check.exerciseId)
  const lost = before.slots.filter((s) => !after.slots.some((x) => x.exerciseId === s.exerciseId))
  const tendon = (p: SessionPlan) => p.slots.some((s) => s.role === 'resilience')
  // A test is worth an extra or two, once. It never costs a lift or the day's last tendon work.
  if (at === -1 || !after.feasible || lost.length > MOST_LOST || lost.some((s) => s.role === 'main' || s.role === 'secondary') || (tendon(before) && !tendon(after))) return null
  return { ...check, edit, minutes: Math.round(after.estimate.items[at]!.total / 60), instead: lost.map((s) => getExercise(s.exerciseId)?.name ?? s.exerciseId) }
}

/** Available, wanted, and clear of anything that hurts. */
export function canTrain(ex: CatalogExercise | undefined, input: Pick<PlannerInput, 'avoid' | 'inventory' | 'constraints'>): ex is CatalogExercise {
  if (!ex || ex.deprecated || input.avoid?.has(ex.id)) return false
  if (input.inventory?.kinds.size && !equipmentAvailable(ex, input.inventory)) return false
  const check = checkExercise(ex, input.constraints)
  return check.mode === 'ok' && check.maxLoadKg === null
}

/** Why there is no change to offer: the plan comes close, nothing suitable exists, or it would cost more than it gives. */
export type NoFix = 'enough' | 'no-exercise' | 'no-room'

const opensGap = (before: PlannedWeek, after: PlannedWeek, targets: RegionTargets, share: number) =>
  BODY_REGIONS.some((r) => before.sets(r) >= targets[r] * share && after.sets(r) < targets[r] * share)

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
  const tries = [{ times: Math.max(1, once - 1), sets: 3 }, { times: once, sets: 3 }, { times: Math.min(most, once + 1), sets: 3 }, { times: most, sets: 4 }]
  let best: { edit: PlanEdit; week: PlannedWeek; sets: number; gain: number } | null = null
  for (const t of tries) {
    const edit: PlanEdit = { kind: 'add', exerciseId: ex.id, sets: t.sets, timesPerWeek: t.times }
    const { week, days } = weekWith(c, edit)
    // What it promises must happen: the exercise makes it into every day it was put on.
    if (!days.every((k) => week.days.some((d) => d.dayKey === k && d.slots.some((s) => s.exerciseId === ex.id)))) continue
    const lost = lostTo(c.week, week, edit)
    // Tendon work never pays for it, and a change that reshuffles the week is no longer one change.
    if (lost.some((l) => l.tendon) || lost.length > MOST_LOST) continue
    if (week.sets(region) - planned < REAL_GAIN && week.sets(region) < target) continue
    if (opensGap(c.week, week, targets, GAP)) continue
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
    reason: `Your plan gives ${label.toLowerCase()} about ${setsAWeek(planned)}. ${c.input.moreFor?.[region] ? `Your goal asks for ${target}` : `A typical week has at least ${target}`}.`,
    cost: costOf(c.week, best.week, best.edit),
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

/** How many more sets one side gets than the other. */
function extraFor(p: SessionPlan['slots'][number]['prescription'], side: 'left' | 'right'): number {
  const count = (x: 'left' | 'right') => p.filter((s) => s.setType !== 'warmup' && s.side === x).length
  return count(side) - count(side === 'left' ? 'right' : 'left')
}

/** How a side did, in the units it was compared in. */
export function sideValue(g: SideGap, side: 'left' | 'right', formatKg: (kg: number) => string): string {
  const v = g[side]
  return g.by === 'load' ? `${formatKg(v)} est. max` : g.by === 'reps' ? `${r1(v)} ${v === 1 ? 'rep' : 'reps'}` : `${Math.round(v)} s`
}

/**
 * More work for a side that is clearly behind, on the exercise that showed it: one extra set, or on a
 * full day one set less for the stronger side. Null while the gap is small or already closing, when
 * the exercise isn't an option right now, or when too much would have to give way.
 */
export function fixSide(g: SideGap, c: PlanContext): SuggestedEdit | null {
  const ex = c.input.pool.find((e) => e.id === g.exerciseId)
  if (g.status !== 'act' || g.trend === 'closing' || !canTrain(ex, c.input)) return null
  const inPlan = c.input.template.days.some((d) => d.slots.some((s) => s.exerciseId === ex.id))
  const now = c.week.days.flatMap((d) => d.slots.flatMap((s) => (s.exerciseId === ex.id ? [workSets(s.prescription)] : [])))
  const more: PlanEdit = { kind: 'sets', exerciseId: ex.id, side: g.weaker }
  const options: PlanEdit[] = inPlan
    ? [more, ...(now.length && Math.max(...now) > 1 ? [{ ...more, sets: Math.max(...now) - 1 }] : [])]
    : [2, 1].map((sets) => ({ kind: 'add', exerciseId: ex.id, sets, timesPerWeek: 1, side: g.weaker }))
  const best = options
    .flatMap((edit) => {
      const { week, days } = weekWith(c, edit)
      const done = days.length > 0 && days.every((k) => week.days.some((d) => d.dayKey === k && d.slots.some((s) => s.exerciseId === ex.id && extraFor(s.prescription, g.weaker) === 1)))
      const lost = lostTo(c.week, week, edit)
      return done && !lost.some((l) => l.tendon) && lost.length < MOST_LOST ? [{ edit, week, lost: lost.length }] : []
    })
    .sort((a, b) => a.lost - b.lost)[0]
  if (!best) return null
  const { edit, week } = best
  return {
    ...edit,
    purpose: 'side',
    origin: 'sides',
    title: describeEdit(edit, (id) => getExercise(id)?.name ?? id),
    reason: `Your ${g.weaker} side was behind in ${g.behind} of ${g.sessions} workouts, by about ${Math.round(g.gapPct)}%.`,
    cost: costOf(c.week, week, edit),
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

/** The same muscles one side at a time, the easiest exchange first. */
const ONE_SIDED: Record<string, string> = {
  'chest-supported-row': 'db-row',
  'seated-cable-row': 'db-row',
  'barbell-row': 'db-row',
  'standing-calf-raise': 'single-leg-calf-raise-slow',
  plank: 'side-plank',
  'farmer-carry': 'suitcase-carry',
  'leg-press': 'bulgarian-split-squat',
  'hack-squat': 'bulgarian-split-squat',
  'goblet-squat': 'bulgarian-split-squat',
}
export const SIDE_START_KEY = 'side-gap:start'

/** An athlete who trains both sides together gives APEX nothing to compare. One swap changes that. */
export function sideStart(c: PlanContext): SuggestedEdit | null {
  const { days, id: templateId } = c.input.template
  const slots = days.flatMap((d) => d.slots.map((s) => ({ day: d, id: s.exerciseId })))
  if (slots.some((s) => getExercise(s.id)?.laterality === 'unilateral')) return null
  for (const [from, to] of Object.entries(ONE_SIDED)) {
    const slot = slots.find((s) => s.id === from)
    if (!slot || !canTrain(c.input.pool.find((e) => e.id === to), c.input)) continue
    const edit: PlanEdit = { kind: 'swap', exerciseId: from, withExerciseId: to, dayKey: slot.day.key, templateId }
    const { week } = weekWith(c, edit)
    if (!week.days.some((d) => d.dayKey === slot.day.key && d.slots.some((s) => s.exerciseId === to)) || lostTo(c.week, week, edit).length) continue
    return {
      ...edit,
      purpose: 'side',
      origin: 'sides',
      title: describeEdit(edit, (id) => getExercise(id)?.name ?? id, slot.day.label),
      reason: 'The same muscles, one side at a time. After three workouts APEX can compare your left and right.',
      cost: costOf(c.week, week, edit),
      suggestionKey: SIDE_START_KEY,
      evidence: [],
      prediction: null,
      reviewDays: REVIEW_DAYS.side,
    }
  }
  return null
}

export const liftKey = (exerciseId: string) => `e1rm:${exerciseId}`
/** How much worse covered the other muscles may be for a weak lift: more for the lift itself, which the goals are about. */
const LIFT_COST = 0.1
const OWN_LIFT_COST = 0.4
/** More days than this for the same lift leaves too little recovery. */
const MOST_DAYS: Record<LiftComparison['lift'], number> = { bench: 3, squat: 3, deadlift: 2 }

/** One change for a lift that is clearly behind: more practice of it, or work for what it points to. */
export function liftFix(w: LiftComparison, c: PlanContext): { fix: SuggestedEdit; because?: undefined } | { fix: null; because: NoFix } {
  if (w.status !== 'low' || !w.sure || w.kg === null || w.againstKg === null) return { fix: null, because: 'enough' }
  const { days, id: templateId } = c.input.template
  const daysWith = (pred: (id: string) => boolean) => days.filter((d) => d.slots.some((s) => pred(s.exerciseId))).map((d) => d.key)
  const lifts = daysWith((id) => liftFamily(id) === w.lift)
  const targets = weekTargets(c.week.muscles, { raise: c.input.moreFor })
  const score = (week: PlannedWeek) => coverScore(week.muscles, { targets, raise: c.input.moreFor })
  const options = w.train.flatMap((id) => c.input.pool.find((e) => e.id === id && canTrain(e, c.input)) ?? [])

  /** Ways to train an exercise more, the one that changes least first. */
  function ways(ex: CatalogExercise): PlanEdit[] {
    const exerciseId = ex.id
    const had = daysWith((id) => id === exerciseId)
    if (had.length) {
      const now = c.week.days.flatMap((d) => d.slots.flatMap((s) => (s.exerciseId === exerciseId ? [{ dayKey: d.dayKey, sets: workSets(s.prescription) }] : [])))
      return [
        ...(had.length < Math.min(3, days.length) ? [{ kind: 'add' as const, exerciseId, sets: 3, timesPerWeek: had.length + 1 }] : []),
        ...now.filter((x) => x.sets < 5).sort((a, b) => a.sets - b.sets).map((x) => ({ kind: 'sets' as const, exerciseId, sets: x.sets + 1, dayKey: x.dayKey, templateId })),
      ]
    }
    // Another version of the same lift already has a place: use it, and nothing else has to give.
    const place = ex.category === 'variation' ? days.flatMap((d) => d.slots.flatMap((s) => (s.role === 'secondary' && s.lift === w.lift && !s.editId && getExercise(s.exerciseId)?.category === 'variation' ? [{ dayKey: d.key, exerciseId: s.exerciseId }] : [])))[0] : undefined
    return [
      ...(place ? [{ kind: 'swap' as const, ...place, withExerciseId: exerciseId, templateId }] : []),
      ...(ex.fatigue === 'low' && days.length > 1 ? [{ kind: 'add' as const, exerciseId, sets: 3, timesPerWeek: 2 }] : []),
      { kind: 'add', exerciseId, sets: 3, timesPerWeek: 1 },
    ]
  }

  /** The first change that really gets done and costs the rest of the week little. */
  function firstThatFits() {
    for (const ex of options)
      for (const edit of ways(ex)) {
        const { week, days: on } = weekWith(c, edit)
        // The competition lift itself only gets a day that doesn't train it yet.
        const added = edit.kind === 'add' ? on.filter((k) => !daysWith((id) => id === ex.id).includes(k)) : []
        if (ex.category === 'competition' && (added.some((k) => lifts.includes(k)) || lifts.length + added.length > MOST_DAYS[w.lift])) continue
        if (!on.length || !on.every((k) => week.days.some((d) => d.dayKey === k && d.slots.some((s) => s.exerciseId === ex.id && (edit.kind !== 'sets' || workSets(s.prescription) >= edit.sets!))))) continue
        const lost = lostTo(c.week, week, edit)
        if (lost.some((l) => l.tendon) || lost.length > MOST_LOST || opensGap(c.week, week, targets, HALF)) continue
        if (score(c.week) - score(week) > (ex.category === 'competition' ? OWN_LIFT_COST : LIFT_COST)) continue
        return { edit, week }
      }
    return null
  }
  const best = firstThatFits()
  if (!best) return { fix: null, because: options.length ? 'no-room' : 'no-exercise' }
  const day = best.edit.dayKey ? days.find((d) => d.key === best.edit.dayKey)?.label : null
  const name = comparedName(w)
  return {
    fix: {
      ...best.edit,
      purpose: 'weakness',
      origin: 'limiter',
      title: describeEdit(best.edit, (id) => getExercise(id)?.name ?? id, day),
      reason: comparisonText(w),
      cost: costOf(c.week, best.week, best.edit),
      suggestionKey: liftKey(w.exerciseId),
      evidence: [
        { label: name, value: `${c.formatKg(w.kg)} est.` },
        { label: w.kind === 'total' ? 'Three lifts together' : comparedName({ ...w, kind: 'total' }), value: `${c.formatKg(w.againstKg)} est.` },
        { label: w.kind === 'total' ? 'Share of the total' : 'Compared', value: `${Math.round(w.pct!)}%` },
        { label: 'Typical', value: typicalRange(w) },
      ],
      prediction: { metric: 'e1rm', target: w.exerciseId, label: name, baseline: r1(w.kg), expected: r1(w.kg * 1.03) },
      reviewDays: REVIEW_DAYS.weakness,
    },
  }
}

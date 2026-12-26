/**
 * Turns one finding into one plan change. The change is tried on a normal week of the athlete's plan
 * first, so the suggestion can say what it really adds, what it takes the place of, and what should
 * be different at the review. Nothing changes until the athlete accepts it. Pure.
 */
import { BODY_REGIONS, lastWeeks, recentWeeks, REGION_INFO, regionWeeklySets, VOLUME_RANGES, type BodyRegionId } from '../body/muscleBalance'
import { getExercise, inSentence, liftFamily } from '../catalog/catalog'
import { equipmentAvailable } from '../catalog/graph'
import type { CatalogExercise } from '../catalog/types'
import { checkExercise } from '../resilience/safety'
import { comparedName, comparisonText, typicalRange, type LiftCheck, type LiftComparison } from '../strength/ratios'
import type { SideGap } from '../strength/sideBalance'
import { capitalized, inWords } from '../words'
import { directExercise } from './balance'
import type { MeasureSources } from './changes'
import { coverRules, coverScore, type RegionTargets } from './coverage'
import { applyEdits, describeEdit, type PlanEdit } from './edits'
import { workSets } from './fit'
import { planSession, type LiftChange, type PlannedSlot, type PlannerInput, type SessionPlan } from './generate'
import { regionKey, REVIEW_DAYS, type SuggestedEdit } from './suggest'
import { liftSets, plannedWeek, type PlannedWeek } from './week'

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
/** A lift that is behind matters more than a muscle at a little less than its target, but none drops below half. */
const HALF = 0.5

const r1 = (n: number) => Math.round(n * 10) / 10
export const setsAWeek = (n: number) => `${r1(n)} ${r1(n) === 1 ? 'set' : 'sets'} a week`

/** A normal week with a change in place. */
export function weekWith(c: PlanContext, edit: PlanEdit): { week: PlannedWeek; days: string[] } {
  const { template, effects } = applyEdits(c.input.template, [{ ...edit, id: 'trial' }], (id) => c.input.pool.find((e) => e.id === id))
  return { week: plannedWeek({ ...c.input, template }, c.usualMin), days: effects[0]?.days ?? [] }
}

/** What a change promises must happen in a normal week: the exercise, with all its sets, on every day it was put on. */
const happens = (week: PlannedWeek, days: readonly string[], exerciseId: string, sets = 1) =>
  days.length > 0 && days.every((k) => week.days.some((d) => d.dayKey === k && d.slots.some((s) => s.exerciseId === exerciseId && workSets(s.prescription) >= sets)))

/** What a change is about: the exercise it adds, and the one it openly replaces. */
const about = (e: PlanEdit) => [e.exerciseId, e.withExerciseId ?? '']

interface Loss {
  name: string
  day: string
  tendon: boolean
  /** The lift this is work for, and whether it is the lift itself. */
  lift: LiftComparison['lift'] | null
  itself: boolean
  /** The day no longer has it at all, though another day may. */
  off: boolean
}

/**
 * What a change takes from a normal week: exercises that no longer have a place, and ones that stay
 * with fewer sets. Moving to another day is no loss, and neither are extras for spare minutes.
 */
function losses(before: PlannedWeek, after: PlannedWeek, edit: PlanEdit): { gone: Loss[]; fewer: Loss[] } {
  const slots = (w: PlannedWeek) => w.days.flatMap((d) => d.slots.map((s) => ({ ...s, day: d })))
  const sets = (w: PlannedWeek, id: string) => slots(w).reduce((n, s) => n + (s.exerciseId === id ? workSets(s.prescription) : 0), 0)
  const due = (w: PlannedWeek) => slots(w).filter((s) => s.due)
  const dueSets = (w: PlannedWeek) => due(w).reduce((n, s) => n + workSets(s.prescription), 0)
  // As much tendon work with a different exercise is not a loss, but fewer sets of it are worth naming.
  const tendonKept = due(after).length >= due(before).length
  const sameTendon = tendonKept && dueSets(after) >= dueSets(before)
  const gone: Loss[] = []
  const fewer: Loss[] = []
  for (const s of slots(before)) {
    if (s.from === 'suggested' || about(edit).includes(s.exerciseId)) continue
    const [was, is] = [sets(before, s.exerciseId), sets(after, s.exerciseId)]
    if (is >= was || (s.due && (is ? sameTendon : tendonKept))) continue
    // Sets that went on another day of the same exercise are not this day's loss.
    const now = after.days.find((d) => d.dayKey === s.day.dayKey)?.slots.find((x) => x.exerciseId === s.exerciseId)
    if (is > 0 && now && workSets(now.prescription) >= workSets(s.prescription)) continue
    const ex = getExercise(s.exerciseId)
    ;(is === 0 ? gone : fewer).push({ name: ex?.name ?? s.exerciseId, day: s.day.title, tendon: !!s.due, lift: s.lift ?? null, itself: ex?.category === 'competition', off: !now })
  }
  return { gone, fewer }
}

/**
 * Too much for one change: tendon work the week needs, sets of any lift, or more than two exercises.
 * `fine` are losses the change is meant to cause.
 */
function tooMuch(before: PlannedWeek, after: PlannedWeek, edit: PlanEdit, fine: (l: Loss) => boolean = () => false): boolean {
  const { gone, fewer } = losses(before, after, edit)
  const lost = gone.filter((l) => !fine(l))
  return lost.length > MOST_LOST || lost.some((l) => l.tendon) || [...lost, ...fewer].some((l) => l.lift !== null && !fine(l))
}

/** What a change costs: exercises that no longer fit or get fewer sets, or the minutes it adds. */
export function costOf(before: PlannedWeek, after: PlannedWeek, edit: PlanEdit): string {
  const names = (xs: Loss[]) => {
    const days = [...new Set(xs.map((x) => x.day))]
    return `${inWords([...new Set(xs.map((x) => inSentence(x.name)))])}${days.length === 1 ? ` on ${days[0]}` : ''}`
  }
  const { gone, fewer } = losses(before, after, edit)
  const off = [...gone, ...fewer.filter((l) => l.off)]
  if (off.length) return `It takes the place of ${names(off)}.`
  if (fewer.length) return `It means fewer sets of ${names(fewer)}.`
  const minutes = after.days.flatMap((d, i) => {
    const more = Math.round((d.estimate.total - before.days[i]!.estimate.total) / 60)
    return more > 0 ? [{ more, day: d.title }] : []
  })
  if (!minutes.length) return ''
  const most = Math.max(...minutes.map((m) => m.more))
  return `It adds about ${most} ${most === 1 ? 'minute' : 'minutes'} to ${minutes.length === 1 ? minutes[0]!.day : `${minutes.length} days`}, still within your ${Math.round(after.days[0]!.budgetSec / 60)} minutes.`
}

/** A lift with this many sets a week can spare one for a lift that stopped improving. */
const PLENTY = 10

/** Changes for one lift that must show in the week's sets to be worth offering. */
const SHOWS: ReadonlySet<string> = new Set(['add-backoff', 'heavy-single', 'technique-practice', 'variation', 'accessory', 'redistribute-frequency', 'rep-range-lower'])

export interface TrialRoom {
  /** What it takes the place of, or the minutes it adds. Empty when it costs nothing. */
  cost: string
  /** The one plan day it has room on, when it doesn't fit every day with the lift. */
  dayKey?: string
}

/**
 * How a change for one lift fits a normal week, or null when the week has no room for it: saying yes
 * would change nothing, or push out too much. `needy` are lifts that can't spare a set themselves.
 */
export function trialRoom(change: LiftChange & { liftKey: LiftComparison['lift'] }, c: PlanContext, needy: readonly string[] = []): TrialRoom | null {
  if (!SHOWS.has(change.kind)) return { cost: '' }
  const reps = (w: PlannedWeek) => w.days.flatMap((d) => d.slots.flatMap((s) => (s.lift === change.liftKey ? s.prescription.filter((p) => p.setType !== 'warmup').map((p) => p.targetReps) : []))).join()
  const edit: PlanEdit = { kind: 'add', exerciseId: change.exerciseId ?? '' }
  const tried = (dayKey: string | undefined) => {
    const week = plannedWeek({ ...c.input, interventions: [...c.input.interventions, { ...change, ...(dayKey ? { dayKey } : {}) }] }, c.usualMin)
    const shows = change.exerciseId
      ? week.days.some((d) => d.slots.some((s) => s.exerciseId === change.exerciseId))
      : change.kind === 'rep-range-lower' || change.kind === 'redistribute-frequency'
        ? reps(week) !== reps(c.week)
        : liftSets(week, change.liftKey) > liftSets(c.week, change.liftKey)
    // A variation takes over other work for the same lift: that is what it is for.
    const fine = (l: Loss) => l.lift === change.liftKey || (change.kind === 'add-backoff' && l.lift !== null && !l.off && !needy.includes(l.lift) && liftSets(week, l.lift) >= PLENTY)
    return shows && !tooMuch(c.week, week, edit, fine) ? { cost: costOf(c.week, week, edit), lost: losses(c.week, week, edit).gone.length, ...(dayKey ? { dayKey } : {}) } : null
  }
  const everywhere = tried(change.dayKey)
  if (everywhere || change.dayKey || change.kind !== 'add-backoff') return everywhere && { cost: everywhere.cost, ...(change.dayKey ? { dayKey: change.dayKey } : {}) }
  // One more set on every day with the lift is too much. On the day where it costs least it may not be.
  const days = c.input.template.days.filter((d) => d.slots.some((s) => s.lift === change.liftKey))
  const best = days.length > 1 ? days.flatMap((d) => tried(d.key) ?? []).sort((a, b) => a.lost - b.lost)[0] : undefined
  return best ? { cost: best.cost, dayKey: best.dayKey } : null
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
  const shorter = (s: PlannedSlot) => workSets(after.slots.find((x) => x.exerciseId === s.exerciseId)?.prescription ?? []) < workSets(s.prescription)
  // A test is worth an extra or two, once. It never costs a lift, a set of one, or tendon work the week needs.
  if (at === -1 || !after.feasible || lost.length > MOST_LOST || lost.some((s) => s.role === 'secondary' || s.due) || before.slots.some((s) => s.role === 'main' && shorter(s))) return null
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

const opensGap = (before: PlannedWeek, after: PlannedWeek, targets: RegionTargets, share: number, regions: readonly BodyRegionId[] = BODY_REGIONS) =>
  regions.some((r) => before.sets(r) >= targets[r] * share && after.sets(r) < targets[r] * share)
const MAJOR = BODY_REGIONS.filter((r) => REGION_INFO[r].tier === 'major')

const rulesFor = (c: PlanContext) => coverRules(c.week.muscles, { raise: c.input.moreFor })
/** Whether a normal week comes close to what a muscle needs. */
export const covers = (region: BodyRegionId, c: PlanContext): boolean => c.week.sets(region) >= Math.round(rulesFor(c).targets[region]) * SHORT

/** More work for a muscle the plan leaves short, or why there is nothing to suggest. */
export function muscleFix(region: BodyRegionId, c: PlanContext): { fix: SuggestedEdit; because?: undefined } | { fix: null; because: NoFix } {
  if (covers(region, c)) return { fix: null, because: 'enough' }
  const planned = c.week.sets(region)
  const rules = rulesFor(c)
  const { targets } = rules
  const target = Math.round(targets[region])
  const short = target - planned
  const ex = directExercise(region, c.input, new Set())
  if (!ex) return { fix: null, because: 'no-exercise' }
  const label = REGION_INFO[region].label
  const has = c.week.days.filter((d) => d.slots.some((s) => s.exerciseId === ex.id)).length
  const most = Math.min(3, c.input.template.days.length)
  const once = Math.min(most, Math.max(1, has + Math.ceil(short / 3) - (has ? 1 : 0)))
  const score = (w: PlannedWeek) => coverScore(w.muscles, rules)
  interface Version { edit: PlanEdit; week: PlannedWeek; sets: number; gain: number }
  // The version that leaves the whole week best covered wins; an earlier, smaller one when it is close.
  const bestOf = (edits: readonly (PlanEdit & { sets: number })[]): Version | null => {
    let best: Version | null = null
    const seen = new Set<string>()
    const full = new Map<string, number>()
    for (const edit of edits) {
      const where = edit.dayKey ?? `${edit.timesPerWeek}x`
      // The same version again, or more sets where fewer didn't fit.
      if (seen.has(`${where} ${edit.sets}`) || edit.sets >= (full.get(where) ?? Infinity)) continue
      seen.add(`${where} ${edit.sets}`)
      const { week, days } = weekWith(c, edit)
      if (!happens(week, days, ex.id, edit.sets)) {
        full.set(where, edit.sets)
        continue
      }
      if (tooMuch(c.week, week, edit)) continue
      if (week.sets(region) - planned < REAL_GAIN && week.sets(region) < target) continue
      if (opensGap(c.week, week, targets, GAP)) continue
      const gain = score(week) - score(c.week)
      if (gain >= WORTH && gain > (best?.gain ?? 0) + 0.05) best = { edit, week, sets: week.sets(region), gain }
    }
    return best
  }
  const add = { kind: 'add', exerciseId: ex.id } as const
  const best =
    bestOf([
      { ...add, timesPerWeek: Math.max(1, once - 1), sets: 3 },
      { ...add, timesPerWeek: once, sets: 2 },
      { ...add, timesPerWeek: once, sets: 3 },
      { ...add, timesPerWeek: Math.min(most, once + 1), sets: 3 },
      { ...add, timesPerWeek: most, sets: 4 },
    ]) ??
    // The week doesn't have it yet and the days that suit it best are full: perhaps another one has room.
    (has ? null : bestOf(c.week.days.flatMap((d) => [2, 3].map((sets) => ({ ...add, dayKey: d.dayKey, sets })))))
  if (!best) return { fix: null, because: 'no-room' }
  const weeks = recentWeeks(c.measure.weeks, c.measure.asOf)
  const lately = r1(regionWeeklySets(c.measure.weeks, weeks, region))
  const range = VOLUME_RANGES[REGION_INFO[region].tier]
  const fix: SuggestedEdit = {
    ...best.edit,
    purpose: c.input.moreFor?.[region] ? 'goal' : 'muscle',
    origin: c.input.moreFor?.[region] ? 'goal' : 'balance',
    title: describeEdit(best.edit, (id) => getExercise(id)?.name ?? id, c.week.days.find((d) => d.dayKey === best.edit.dayKey)?.title),
    reason: `Your plan gives ${label.toLowerCase()} about ${setsAWeek(planned)}. ${c.input.moreFor?.[region] ? `Your goal asks for ${target}` : `A typical week has at least ${target}`}.`,
    cost: costOf(c.week, best.week, best.edit),
    suggestionKey: regionKey(region),
    evidence: [
      ...(weeks.length ? [{ label: capitalized(lastWeeks(weeks.length)), value: setsAWeek(lately) }] : []),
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

/** Whether the weaker side already gets its extra set wherever the plan has the exercise. */
export function hasExtraSet(g: Pick<SideGap, 'exerciseId' | 'weaker'>, c: PlanContext): boolean {
  const slots = c.input.template.days.flatMap((d) => d.slots.filter((s) => s.exerciseId === g.exerciseId))
  return slots.length > 0 && slots.every((s) => s.extraSide === g.weaker)
}

/**
 * More work for a side that is clearly behind, on the exercise that showed it: one extra set, or on a
 * full day one set less for the stronger side. Null while the gap is small or already closing, when
 * the exercise isn't an option right now, when that side has its extra set, or when too much would
 * have to give way.
 */
export function fixSide(g: SideGap, c: PlanContext): SuggestedEdit | null {
  const ex = c.input.pool.find((e) => e.id === g.exerciseId)
  if (g.status !== 'act' || g.trend === 'closing' || !canTrain(ex, c.input) || hasExtraSet(g, c)) return null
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
      const lost = losses(c.week, week, edit).gone.length
      return done && lost < MOST_LOST && !tooMuch(c.week, week, edit) ? [{ edit, week, lost }] : []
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
    if (!week.days.some((d) => d.dayKey === slot.day.key && d.slots.some((s) => s.exerciseId === to)) || losses(c.week, week, edit).gone.length) continue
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
/**
 * How much worse covered the other muscles may be for a weak lift. The competition lifts are what the
 * goals are about, so more of one may cost a small muscle its work, never a major one.
 */
const LIFT_COST = 0.1
const OWN_LIFT_COST = 1.5
/** More days than this for the same lift leaves too little recovery. */
const MOST_DAYS: Record<LiftComparison['lift'], number> = { bench: 3, squat: 3, deadlift: 2 }

/** One change for a lift that is clearly behind: more practice of it, or work for what it points to. */
export function liftFix(w: LiftComparison, c: PlanContext): { fix: SuggestedEdit; because?: undefined } | { fix: null; because: NoFix } {
  if (w.status !== 'low' || !w.sure || w.kg === null || w.againstKg === null) return { fix: null, because: 'enough' }
  const { days, id: templateId } = c.input.template
  const daysWith = (pred: (id: string) => boolean) => days.filter((d) => d.slots.some((s) => pred(s.exerciseId))).map((d) => d.key)
  const lifts = daysWith((id) => liftFamily(id) === w.lift)
  const rules = coverRules(c.week.muscles, { raise: c.input.moreFor })
  const { targets } = rules
  const score = (week: PlannedWeek) => coverScore(week.muscles, rules)
  const options = w.train.flatMap((id) => c.input.pool.find((e) => e.id === id && canTrain(e, c.input)) ?? [])

  /** Ways to train an exercise more, the one that changes least first. */
  function ways(ex: CatalogExercise): PlanEdit[] {
    const exerciseId = ex.id
    const had = daysWith((id) => id === exerciseId)
    if (had.length) {
      const now = c.week.days.flatMap((d) => d.slots.flatMap((s) => (s.exerciseId === exerciseId ? [{ dayKey: d.dayKey, sets: workSets(s.prescription) }] : [])))
      return [
        ...(had.length < Math.min(3, days.length) ? [3, 2].map((sets) => ({ kind: 'add' as const, exerciseId, sets, timesPerWeek: had.length + 1 })) : []),
        ...now.filter((x) => x.sets < 5).sort((a, b) => a.sets - b.sets).map((x) => ({ kind: 'sets' as const, exerciseId, sets: x.sets + 1, dayKey: x.dayKey, templateId })),
      ]
    }
    // Another version of the same lift already has a place: use it, and nothing else has to give. A
    // competition lift that is behind needs more work, not other work.
    const place = ex.category === 'variation' && w.kind !== 'total' ? days.flatMap((d) => d.slots.flatMap((s) => (s.role === 'secondary' && s.lift === w.lift && !s.editId && getExercise(s.exerciseId)?.category === 'variation' ? [{ dayKey: d.key, exerciseId: s.exerciseId }] : [])))[0] : undefined
    return [
      ...(place ? [{ kind: 'swap' as const, ...place, withExerciseId: exerciseId, templateId }] : []),
      ...(ex.fatigue === 'low' && days.length > 1 ? [3, 2].map((sets) => ({ kind: 'add' as const, exerciseId, sets, timesPerWeek: 2 })) : []),
      ...[3, 2].map((sets) => ({ kind: 'add' as const, exerciseId, sets, timesPerWeek: 1 })),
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
        if (!happens(week, on, ex.id, edit.sets ?? undefined)) continue
        const own = ex.category === 'competition'
        // More work for a lift may replace another version of it, never sets of the lift itself.
        if (tooMuch(c.week, week, edit, (l) => l.lift === w.lift && !l.itself) || opensGap(c.week, week, targets, HALF, own ? MAJOR : BODY_REGIONS)) continue
        if (score(c.week) - score(week) > (own ? OWN_LIFT_COST : LIFT_COST)) continue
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

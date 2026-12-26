/**
 * Spends optional minutes where the week needs them. After a day is fitted to the time available,
 * this adds up to two accessories for muscles the other days leave well short, when there is time or
 * when they matter more than a third accessory set or the least needed optional exercise.
 *
 * A muscle the athlete has a goal for comes first: any optional work gives way to it, until its
 * weekly sets are reached. Main and supporting lifts, accepted changes, goal work and tendon work are
 * never touched. What a
 * day always gets is decided from a normal week (see week.ts), and what it had last time stays unless
 * something else helps clearly more. The log also adds back what was cut short. Pure.
 */
import { BODY_REGIONS, REGION_INFO, regionSets, type BodyRegionId } from '../body/muscleBalance'
import { inSentence } from '../catalog/catalog'
import { equipmentAvailable, TYPICAL_GYM } from '../catalog/graph'
import type { CatalogExercise } from '../catalog/types'
import type { MuscleSets } from '../load/metrics'
import { checkExercise } from '../resilience/safety'
import type { TimeBreakdown } from '../timing/timeModel'
import { inWords } from '../words'
import { coverRules, coverScore, regionCredit, regionWeight, withPlanned } from './coverage'
import { dropLastSet, workSets, type Trim } from './fit'
import type { PlannedSlot, PlannerInput, SessionPlan } from './generate'
import { reviewSets, supportWork } from './prescribe'
import type { ExtraWork, RestOfWeek } from './week'

const MAX_ITEMS = 2
/** More than this many exercises is a long session however short each one is. */
export const MAX_EXERCISES = 8
/** How much better covered the week must get: with minutes to spare, and when other work gives way. */
const WORTH = { spare: 0.08, trade: 0.15 }
/** Work a day always has stays unless it no longer helps at all. */
const KEEP = 0.02
/** Another exercise only takes its place when it helps this much more. */
const CLEARLY_BETTER = 1.5
/** A heavier week can take a minute or two longer. That can cost it a turn, not its place. */
const SLACK_SEC = 120
/** For a goal, the next best exercises get a try when the first takes too long for the minutes left. */
const GOAL_TRIES = 3
/** An exercise done this recently keeps its place, so progress carries on. */
const RECENT_DAYS = 42
/** Fewer missing sets than this isn't worth catching up on. */
const MISSED_SETS = 1.5

const r1 = (n: number) => Math.round(n * 10) / 10
const setCount = (n: number) => `${r1(n)} ${r1(n) === 1 ? 'set' : 'sets'}`

type Slots = readonly PlannedSlot[]
type Estimate = (slots: Slots) => TimeBreakdown

/** Optional work chosen by the plan itself; everything else was chosen by the athlete or for a goal. */
const flexible = (s: PlannedSlot) => s.role === 'accessory' && !s.editId && !s.today && !s.focusId && !s.from

/** The best direct exercise for a muscle group. */
export const directExercise = (region: BodyRegionId, input: PlannerInput, exclude: ReadonlySet<string>): CatalogExercise | null => directExercises(region, input, exclude)[0] ?? null

/**
 * Direct exercises for a muscle group, best first: one the athlete is already progressing on, then a
 * favourite, then one that can be loaded in small steps and takes little time.
 */
function directExercises(region: BodyRegionId, input: PlannerInput, exclude: ReadonlySet<string>): CatalogExercise[] {
  const inventory = input.inventory?.kinds.size ? input.inventory : TYPICAL_GYM
  const muscles = REGION_INFO[region].muscles
  const planned = new Set(input.template.days.flatMap((d) => d.slots.map((s) => s.exerciseId)))
  const value = (ex: CatalogExercise) => {
    const days = input.daysSinceTrained?.(ex.id) ?? null
    const seconds = ex.typical.setupSec + 3 * (ex.typical.secPerRep * (ex.tracking === 'time' ? 1 : ex.typical.repRange[0]) * (ex.laterality === 'unilateral' ? 2 : 1) + ex.typical.restSec[0])
    return (
      (days !== null && days <= RECENT_DAYS ? 3 : 0) +
      (input.prefer?.has(ex.id) ? 2 : 0) +
      (planned.has(ex.id) ? 2 : 0) +
      (muscles.includes(ex.primary[0]!) ? 1 : 0) +
      (ex.loadConvention === 'none' || ex.loadConvention === 'band' ? 0 : 1) -
      (ex.fatigue === 'low' ? 0 : 1) -
      seconds / 300
    )
  }
  return input.pool.filter((ex) => ex.primary.some((m) => muscles.includes(m)) && !exclude.has(ex.id) && canAdd(ex, input, inventory)).sort((a, b) => value(b) - value(a) || a.id.localeCompare(b.id))
}

/** Easy to recover from, wanted, available, and clear of anything that hurts. */
function canAdd(ex: CatalogExercise, input: PlannerInput, inventory = input.inventory?.kinds.size ? input.inventory : TYPICAL_GYM): boolean {
  if (ex.deprecated || ex.fatigue === 'high' || (ex.category !== 'accessory' && ex.category !== 'compound')) return false
  if (input.avoid?.has(ex.id) || input.skip?.has(ex.id) || !equipmentAvailable(ex, inventory)) return false
  const check = checkExercise(ex, input.constraints)
  return check.mode === 'ok' && check.maxLoadKg === null
}

function balancer(input: PlannerInput, plan: SessionPlan, estimate: Estimate, rest: MuscleSets) {
  const exerciseOf = (id: string) => input.pool.find((e) => e.id === id)
  const nameOf = (id: string) => exerciseOf(id)?.name ?? id
  // A lighter week needs less of everything.
  const scale = plan.phase === 'review' ? 0.6 : 1
  const rules = coverRules(withPlanned(rest, plan.slots, exerciseOf), { raise: input.moreFor, scale, ignore: input.leaveAsIs })
  const week = (slots: Slots) => withPlanned(rest, slots, exerciseOf)
  const score = (slots: Slots) => coverScore(week(slots), rules)
  /** The same for the muscles with a goal alone. */
  const goals = BODY_REGIONS.filter((r) => input.moreFor?.[r])
  const goalScore = (slots: Slots) => goals.reduce((t, r) => t + regionCredit(week(slots), r, rules), 0)
  const time = (slots: Slots) => estimate(slots).total

  function itemFor(region: BodyRegionId, ex: CatalogExercise, sets: number, slots: Slots, why?: string): PlannedSlot {
    const have = regionSets(week(slots), region)
    const work = supportWork(ex, input, plan.phase, { sets: reviewSets(sets, plan.phase), role: 'accessory', hold: false, maxLoadKg: null })
    const reason = why ?? `${REGION_INFO[region].label}: ${have < 0.25 ? 'no work' : setCount(have)} in the rest of your week; ${input.moreFor?.[region] ? 'your goal asks for' : 'a typical week has at least'} ${Math.round(rules.targets[region] / scale)}.`
    return { exerciseId: ex.id, role: 'accessory', priority: 3, optional: true, from: 'balance', region, ...work, rationale: `${reason} ${work.rationale}`.trim() }
  }

  /** Fits one more exercise in, giving up third sets and then the least needed optional work. */
  function makeRoom(slots: Slots, item: PlannedSlot, slackSec = 0): { slots: PlannedSlot[]; traded: boolean } | null {
    const at = slots.findIndex((s) => s.role === 'resilience')
    let next = at === -1 ? [...slots, item] : [...slots.slice(0, at), item, ...slots.slice(at)]
    let traded = false
    while (time(next) > plan.budgetSec + slackSec) {
      const options = next.flatMap((s) => {
        if (s === item || !flexible(s)) return []
        const shorter = workSets(s.prescription) > 2 ? dropLastSet(s.prescription) : null
        if (shorter) return [next.map((x) => (x === s ? { ...s, prescription: shorter } : x))]
        return s.optional ? [next.filter((x) => x !== s)] : []
      })
      if (!options.length) return null
      next = options.reduce((best, o) => ((score(o) - score(best) || time(best) - time(o)) > 1e-9 ? o : best))
      traded = true
    }
    return { slots: next, traded }
  }

  const missing = (slots: Slots, r: BodyRegionId) => (input.leaveAsIs?.has(r) ? 0 : regionWeight(r, input.moreFor) - regionCredit(week(slots), r, rules))

  /** Says what gave way, so nothing disappears without a word. */
  function done(slots: Slots, left: readonly Trim[] = []): SessionPlan {
    const added = slots.filter((s) => s.from === 'balance')
    if (!added.length && !left.length) return plan
    const reason = `Made room for ${inWords(added.map((s) => inSentence(nameOf(s.exerciseId))))}, which your week needs more`
    const gaveWay = plan.slots.flatMap((was): Trim[] => {
      const is = slots.find((s) => s.exerciseId === was.exerciseId)
      const name = nameOf(was.exerciseId)
      if (!is) return [{ exerciseId: was.exerciseId, what: name, reason }]
      const [n, of] = [workSets(is.prescription), workSets(was.prescription)]
      return n < of ? [{ exerciseId: was.exerciseId, what: `${name}: ${n} of ${of} sets`, reason }] : []
    })
    const changed = new Set([...gaveWay, ...left, ...added].map((t) => t.exerciseId))
    return { ...plan, slots: [...slots], estimate: estimate(slots), trimmed: [...plan.trimmed.filter((t) => !changed.has(t.exerciseId)), ...gaveWay, ...left] }
  }

  return { rules, week, score, goalScore, itemFor, makeRoom, missing, done, exerciseOf, nameOf }
}

const canBalance = (input: PlannerInput, plan: SessionPlan) => plan.feasible && !plan.blocked && input.readiness !== 'low'

/** Picks the extra work a plan day should always have, given what the other days hold. Goals come first. */
export function chooseExtraWork(input: PlannerInput, plan: SessionPlan, estimate: Estimate, others: MuscleSets): SessionPlan {
  if (!canBalance(input, plan)) return plan
  const b = balancer(input, plan, estimate, others)
  const usual = input.lastTimes?.get(plan.dayKey)
  let slots: PlannedSlot[] = [...plan.slots]
  for (let n = 0; n < MAX_ITEMS && slots.length < MAX_EXERCISES; n++) {
    const [before, goalBefore] = [b.score(slots), b.goalScore(slots)]
    const used = new Set(slots.map((s) => s.exerciseId))
    const bestFor = (goal: boolean) =>
      BODY_REGIONS.filter((r) => (input.moreFor?.[r] || !(goal || input.goalsOnly)) && b.missing(slots, r) >= WORTH.spare)
        .sort((x, y) => b.missing(slots, y) - b.missing(slots, x) || BODY_REGIONS.indexOf(x) - BODY_REGIONS.indexOf(y))
        .slice(0, 5)
        .flatMap((region) => directExercises(region, input, used).slice(0, goal ? GOAL_TRIES : 1).map((ex, rank) => ({ region, ex, rank })))
        .flatMap(({ region, ex, rank }) => {
          const short = b.rules.targets[region] - regionSets(b.week(slots), region)
          const stays = usual?.has(ex.id)
          // Two sets when three don't fit, or cost more than they are worth.
          return (short > 2 ? [3, 2] : [2]).flatMap((sets) => {
            const next = b.makeRoom(slots, b.itemFor(region, ex, sets, slots), stays ? SLACK_SEC : 0)
            if (!next) return []
            // A goal has to come closer; what gives way for it only decides between two ways to get there.
            const toGoal = goal ? b.goalScore(next.slots) - goalBefore : 0
            const all = b.score(next.slots) - before
            const gain = goal ? toGoal : all
            return gain >= (next.traded ? (stays ? WORTH.spare : WORTH.trade) : stays ? KEEP : WORTH.spare) ? [{ slots: next.slots, gain: (toGoal + all) * (stays ? CLEARLY_BETTER : 1) * (1 - rank / 10) }] : []
          })
        })
        .reduce<{ slots: PlannedSlot[]; gain: number } | null>((x, y) => (!x || y.gain > x.gain + 1e-9 ? y : x), null)
    const best = bestFor(true) ?? bestFor(false)
    if (!best) break
    slots = best.slots
  }
  return b.done(slots)
}

/** Adds a day's own extra work, then catches up on work cut short this week if there are minutes left. */
export function addBalanceWork(input: PlannerInput, plan: SessionPlan, estimate: Estimate, extra: readonly ExtraWork[], rest: RestOfWeek): SessionPlan {
  if (!canBalance(input, plan)) return plan
  const b = balancer(input, plan, estimate, rest.muscles)
  let slots: PlannedSlot[] = [...plan.slots]
  const left: Trim[] = []
  const settled = new Set<BodyRegionId>(input.leaveAsIs)
  for (const x of extra) {
    settled.add(x.region)
    const ex = b.exerciseOf(x.exerciseId)
    if (!ex || slots.some((s) => s.exerciseId === ex.id) || !canAdd(ex, input)) continue
    // Two sets when three don't fit this time.
    const gain = input.moreFor?.[x.region] ? b.goalScore : b.score
    const next = [x.sets, ...(x.sets > 2 ? [2] : [])].flatMap((sets) => b.makeRoom(slots, b.itemFor(x.region, ex, sets, slots)) ?? []).find((n) => !n.traded || gain(n.slots) - gain(slots) >= KEEP)
    if (next) slots = next.slots
    else left.push({ exerciseId: ex.id, what: ex.name, reason: 'Time: optional accessory left out' })
  }
  if (plan.phase !== 'review') {
    const missed = (r: BodyRegionId) => regionSets(rest.planned, r) - regionSets(rest.muscles, r)
    const behind = BODY_REGIONS.filter((r) => !settled.has(r) && (!input.goalsOnly || input.moreFor?.[r]) && regionWeight(r, input.moreFor) >= 1 && missed(r) >= MISSED_SETS).sort((x, y) => b.missing(slots, y) - b.missing(slots, x) || BODY_REGIONS.indexOf(x) - BODY_REGIONS.indexOf(y))
    for (const region of behind) {
      if (slots.filter((s) => s.from === 'balance').length >= MAX_ITEMS || slots.length >= MAX_EXERCISES) break
      if (b.missing(slots, region) < WORTH.spare) continue
      const ex = directExercise(region, input, new Set(slots.map((s) => s.exerciseId)))
      const item = ex && b.itemFor(region, ex, missed(region) > 2 ? 3 : 2, slots, `${REGION_INFO[region].label}: work was cut short earlier this week.`)
      const next = item && b.makeRoom(slots, item)
      if (next && !next.traded) slots = next.slots
    }
  }
  return b.done(slots, left)
}

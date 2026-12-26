/**
 * What goals change in the weekly plan. A muscle goal raises that muscle's weekly target, so the
 * plan's optional work goes there first; a tendon goal puts that lift's tendon work on two days a
 * week. Strength goals already decide which lifts and helpers come first. Time limits, rests, warm-ups
 * and safety rules stay as they are, so a goal can ask for more than fits, and the app says so. Pure.
 */
import { BODY_REGIONS, REGION_INFO, type BodyRegionId } from '../body/muscleBalance'
import { enoughMinutes } from '../insights/room'
import type { RegionTargets } from '../planner/coverage'
import type { PlanContext } from '../planner/fixes'
import { workSets } from '../planner/fit'
import type { PlannerInput } from '../planner/generate'
import type { LiftKey } from '../planner/templates'
import { placeTendonWork } from '../planner/tendonWeek'
import { plannedWeek, weekContext, type PlannedWeek } from '../planner/week'
import { isHabit, wantedPerWeek, type Habit } from './types'

export interface PlanWishes {
  /** Weekly sets to reach, by muscle. */
  muscles: Partial<RegionTargets>
  /** Lifts whose tendons get two days a week. */
  tendons: ReadonlySet<LiftKey>
}

export function planWishes(goals: readonly { kind: string }[]): PlanWishes {
  const muscles: Partial<RegionTargets> = {}
  const tendons = new Set<LiftKey>()
  for (const g of goals.filter(isHabit)) {
    if (g.kind === 'muscle') muscles[g.region] = Math.max(muscles[g.region] ?? 0, g.setsPerWeek)
    if (g.kind === 'tendon' && g.daysPerWeek > 1) tendons.add(g.lift)
  }
  return { muscles, tendons }
}

/** Muscles that get no extra work because the athlete said no. A goal is a newer and clearer wish. */
export const leftAsIs = (declined: (r: BodyRegionId) => boolean, wishes: PlanWishes): ReadonlySet<BodyRegionId> => new Set(BODY_REGIONS.filter((r) => !wishes.muscles[r] && declined(r)))

export const hasMuscleGoal = (w: PlanWishes) => Object.keys(w.muscles).length > 0

/** More than this much work for one muscle is hard to recover from next to the big lifts. */
const MOST_SETS = 20
/** A sensible weekly number of sets for a muscle goal: clearly more than the least a muscle needs, and more than it gets now. */
export const usualGoalSets = (r: BodyRegionId, now = 0): number => Math.min(MOST_SETS, Math.max(REGION_INFO[r].tier === 'major' ? 12 : 10, Math.round(now) + 3))

type Own = Pick<PlanContext, 'input' | 'usualMin'>

/** The planner's input with a habit in place of another one, or without it. */
export function withHabit({ input, usualMin }: Own, add: Habit | null, remove: Habit | null = null): PlannerInput {
  let next = input
  const muscles = [add, remove].some((h) => h?.kind === 'muscle')
  const tendons = [add, remove].some((h) => h?.kind === 'tendon')
  if (tendons) {
    const wishes = input.tendon?.wishes
    const more = new Set(wishes?.more)
    const declined = new Set(wishes?.declined)
    if (remove?.kind === 'tendon') more.delete(remove.lift)
    if (add?.kind === 'tendon' && add.daysPerWeek > 1) {
      more.add(add.lift)
      declined.delete(add.lift)
    }
    next = placeTendonWork(next, usualMin, { more, declined })
  }
  if (muscles) {
    const moreFor = { ...next.moreFor }
    if (remove?.kind === 'muscle') delete moreFor[remove.region]
    if (add?.kind === 'muscle') moreFor[add.region] = add.setsPerWeek
    const own = Object.keys(moreFor).length > 0
    // Without a week the athlete keeps the plan as written, and the goal is the only extra work.
    const goalsOnly = next.goalsOnly || !next.week
    next = { ...next, moreFor, goalsOnly, leaveAsIs: new Set([...(next.leaveAsIs ?? [])].filter((r) => !moreFor[r])) }
    if (goalsOnly && !own) return { ...next, week: undefined }
    return { ...next, week: weekContext(next, usualMin, input.week?.done) }
  }
  return next.week ? { ...next, week: weekContext(next, usualMin, next.week.done) } : next
}

/** Days of the week that hold targeted work for a lift's tendons. */
export const tendonDays = (week: PlannedWeek, input: Pick<PlannerInput, 'tendon'>, lift: LiftKey): number =>
  new Set((input.tendon?.items ?? []).filter((i) => i.lift === lift && week.days.some((d) => d.dayKey === i.dayKey && d.slots.some((s) => s.exerciseId === i.exerciseId))).map((i) => i.dayKey)).size

/** What a normal week holds for a habit: sets, days with tendon work, or workouts. */
export const heldFor = (h: Habit, week: PlannedWeek, input: Pick<PlannerInput, 'tendon'>): number =>
  h.kind === 'muscle' ? week.sets(h.region) : h.kind === 'tendon' ? tendonDays(week, input, h.lift) : week.days.length

/** Close enough: half a set short is no reason to change anything. */
const NEARLY = 0.5
const holds = (h: Habit, held: number) => held >= wantedPerWeek(h) - (h.kind === 'muscle' ? NEARLY : 0)

export interface GoalEffect {
  /** Weekly sets or days of a normal week, without the goal and with it. */
  before: number
  after: number
  wanted: number
  /** The plan can't hold all of it in the time there is. */
  short: boolean
  /** Exercises that come in or get more sets for it, by plan day. */
  adds: { dayKey: string; day: string; exerciseId: string; sets: number; from: number }[]
  /** Muscles that end up with clearly less, the most affected first. */
  less: { region: BodyRegionId; from: number; to: number }[]
  /** Minutes a week it adds. */
  minutes: number
  /** The shortest longer workout that holds all of it. */
  enoughAt: number | null
}

/** A muscle that loses less than this keeps enough. */
const NOTICED = 1.5

/** The normal week with a habit goal, compared with the same week without it. */
export function goalEffect(goal: Habit, c: PlanContext, replaces: Habit | null = null): GoalEffect | null {
  if (goal.kind === 'consistency') return null
  const without = replaces ? withHabit(c, null, replaces) : c.input
  const own: Own = { input: without, usualMin: c.usualMin }
  const was = replaces ? plannedWeek(without, c.usualMin) : c.week
  const next = withHabit(own, goal)
  const week = plannedWeek(next, c.usualMin)
  const mine = (day: PlannedWeek['days'][number], id: string) => {
    const ex = next.pool.find((e) => e.id === id)
    return goal.kind === 'muscle' ? !!ex?.primary.some((m) => REGION_INFO[goal.region].muscles.includes(m)) : (next.tendon?.items ?? []).some((i) => i.lift === goal.lift && i.dayKey === day.dayKey && i.exerciseId === id)
  }
  const adds = week.days.flatMap((d, i) => {
    const setsIn = (day: typeof d | undefined, id: string) => workSets(day?.slots.find((s) => s.exerciseId === id)?.prescription ?? [])
    return d.slots.flatMap((s) => {
      const [from, sets] = [setsIn(was.days[i], s.exerciseId), workSets(s.prescription)]
      return sets > from && mine(d, s.exerciseId) ? [{ dayKey: d.dayKey, day: d.title, exerciseId: s.exerciseId, sets, from }] : []
    })
  })
  const less = BODY_REGIONS.filter((r) => goal.kind !== 'muscle' || r !== goal.region)
    .map((region) => ({ region, from: was.sets(region), to: week.sets(region) }))
    .filter((x) => x.from - x.to >= NOTICED)
    .sort((a, b) => a.to / a.from - b.to / b.from)
  const seconds = (w: PlannedWeek) => w.days.reduce((t, d) => t + d.estimate.total, 0)
  const after = heldFor(goal, week, next)
  const short = !holds(goal, after)
  return {
    before: heldFor(goal, was, without),
    after,
    wanted: wantedPerWeek(goal),
    short,
    adds,
    less,
    minutes: Math.round((seconds(week) - seconds(was)) / 60),
    enoughAt: short ? enoughMinutes({ ...c, input: next, week }, (longer) => holds(goal, heldFor(goal, longer.week, longer.input))) : null,
  }
}

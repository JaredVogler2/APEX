/**
 * Goals worth setting next. Few, and only with a reason in the athlete's own data: a first strength
 * goal, a nearer step to one that is far away, training as often as planned, and steady tendon work
 * after a sore area has settled. The athlete decides; nothing here starts on its own. Pure.
 */
import type { LiftSummary } from '../analytics/dashboard'
import { REGION_TISSUES, REGION_WORD, type RegionId } from '../body/regions'
import type { LiftKey } from '../planner/templates'
import { LIFT_TISSUES } from '../resilience/conditioning'
import type { SafetyConstraints } from '../resilience/safety'
import type { TypicalYear } from '../strength/typicalGains'
import { addDays, dayNumber, formatLocalDate, type LocalDate } from '../time/time'
import { floorToStep, fromKg, toKg, type MassUnit } from '../units/mass'
import type { GoalView, StrengthView } from './board'
import { outlook, weeksToChance, type Outlook } from './outlook'
import type { GoalContent } from './types'
import { LIFT_WORD } from './words'

export interface GoalIdea {
  /** Stable, so that a "not now" holds. */
  key: string
  goal: GoalContent
  /** A day by which it is likely. */
  targetDate: LocalDate | null
  why: string
}

export interface IdeaInput {
  asOf: LocalDate
  unit: MassUnit
  views: readonly GoalView[]
  lifts: readonly Pick<LiftSummary, 'lift' | 'now'>[]
  /** What the athlete's level usually gains in a year. */
  typical: (lift: LiftKey | 'total') => TypicalYear
  /** Days a week the plan has, and how many were trained in each of the last full weeks. */
  trained: { planned: number; weeks: readonly number[] } | null
  /** Areas that were sore lately and have settled, with the lifts whose tendons they hold. */
  settled: readonly { region: RegionId; lifts: readonly LiftKey[]; lastSoreOn: LocalDate }[]
}

const SORE = 3
const SORE_WITHIN = 120
const QUIET_FOR = 14
/** Areas that hurt in the last months, have been quiet for two weeks and are under no limit now. */
export function settledAreas(symptoms: readonly { region: RegionId; pain: number; localDate: LocalDate }[], constraints: Pick<SafetyConstraints, 'regions' | 'trainingBlocked'>, asOf: LocalDate): IdeaInput['settled'] {
  if (constraints.trainingBlocked) return []
  const last = new Map<RegionId, LocalDate>()
  for (const s of symptoms) if (s.pain >= SORE && (last.get(s.region) ?? '') < s.localDate) last.set(s.region, s.localDate)
  return [...last].flatMap(([region, lastSoreOn]) => {
    const days = dayNumber(asOf) - dayNumber(lastSoreOn)
    const lifts = (Object.keys(LIFT_TISSUES) as LiftKey[]).filter((l) => LIFT_TISSUES[l].some((t) => REGION_TISSUES[region].includes(t)))
    return days >= QUIET_FOR && days <= SORE_WITHIN && lifts.length && !constraints.regions.some((r) => r.region === region) ? [{ region, lifts, lastSoreOn }] : []
  })
}

/** Full and half plates a side, as lifters count them. */
const LB_LIFT = [65, 95, 115, 135, 155, 185, 205, 225, 250, 275, 300, 315, 335, 365, 385, 405, 425, 455, 475, 495, 525, 545, 585, 635, 675, 725, 765, 815, 855]
/** Round numbers lifters aim for. */
export const milestones = (unit: MassUnit, total: boolean): number[] => {
  if (unit === 'lb' && !total) return LB_LIFT
  const step = unit === 'lb' ? 50 : total ? 25 : 10
  return Array.from({ length: 60 }, (_, i) => (i + 2) * step)
}

const FIRST_WEEKS = 52
const STEP_WEEKS = 26
/** A step has to be worth taking. */
const LEAST_GAIN = 0.02

/** The biggest round number that is likely within these weeks, or simply what to expect by then. */
export function reachable(o: { nowKg: number; unit: MassUnit; total: boolean; below?: number; weeks: number; at: (targetKg: number) => Outlook }): { value: number; weeks: number } | null {
  const weeksFor = (value: number) => weeksToChance(o.at(toKg(value, o.unit)), 0.5)
  const fits = (value: number) => {
    const kg = toKg(value, o.unit)
    if (kg < o.nowKg * (1 + LEAST_GAIN) || (o.below !== undefined && kg >= o.below)) return null
    const weeks = weeksFor(value)
    return weeks !== null && weeks <= o.weeks ? { value, weeks } : null
  }
  const round = milestones(o.unit, o.total).flatMap((v) => fits(v) ?? []).at(-1)
  if (round) return round
  // No round number in between: the usual smallest jump.
  const step = o.unit === 'lb' ? 5 : 2.5
  for (let v = floorToStep(fromKg(o.nowKg, o.unit) * 1.3, step); toKg(v, o.unit) > o.nowKg; v -= step) {
    const fit = fits(v)
    if (fit) return fit
  }
  return null
}

const NEAR_YEAR = 365
/** A bit of room after the likely day. */
const SPARE_WEEKS = 4

function strengthIdea(c: IdeaInput): GoalIdea | null {
  const mine = c.views.filter((v): v is StrengthView => !v.habit && v.state !== 'reached')
  const lifts = c.lifts.filter((l) => l.now)
  if (!mine.length) {
    // The total once all three lifts are known, else the lift that is.
    const all = lifts.length === 3
    const one = lifts.sort((a, b) => Number(b.now!.recent) - Number(a.now!.recent) || Number(b.lift === 'bench') - Number(a.lift === 'bench'))[0]
    if (!one) return null
    const nowKg = all ? lifts.reduce((t, l) => t + l.now!.kg, 0) : one.now!.kg
    const typical = c.typical(all ? 'total' : one.lift)
    const next = reachable({ nowKg, unit: c.unit, total: all, weeks: FIRST_WEEKS, at: (targetKg) => outlook({ nowKg, targetKg, trend: null, typical }) })
    if (!next) return null
    const entered = { value: next.value, unit: c.unit }
    return {
      key: all ? 'first-total' : `first-${one.lift}`,
      goal: all ? { kind: 'total', entered } : { kind: 'lift', lift: one.lift, entered },
      targetDate: addDays(c.asOf, (next.weeks + SPARE_WEEKS) * 7),
      why: `Likely within ${next.weeks + SPARE_WEEKS <= STEP_WEEKS ? 'half a year' : 'a year'} at the pace of lifters at your level. A goal decides what your plan puts first.`,
    }
  }
  // A goal more than a year away gets a nearer step, unless there is one already.
  for (const v of mine) {
    const { outlook: o, pace, nowKg } = v
    if (!o || !pace || nowKg === null || v.state === 'ready') continue
    const far = !pace.expectedOn || dayNumber(pace.expectedOn) - dayNumber(c.asOf) > NEAR_YEAR
    const nearer = mine.some((x) => x !== v && x.goal.kind === v.goal.kind && x.goal.lifts.join() === v.goal.lifts.join() && x.goal.targetKg < v.goal.targetKg)
    if (!far || nearer) continue
    const next = reachable({ nowKg, unit: c.unit, total: v.goal.kind === 'total', below: v.goal.targetKg, weeks: STEP_WEEKS, at: (targetKg) => ({ ...o, targetKg }) })
    if (!next) continue
    const entered = { value: next.value, unit: c.unit }
    return {
      key: `step:${v.goal.id}`,
      goal: v.goal.kind === 'total' ? { kind: 'total', entered } : { kind: 'lift', lift: v.goal.lifts[0]!, entered },
      targetDate: addDays(c.asOf, (next.weeks + SPARE_WEEKS) * 7),
      why: `A nearer step on the way to your ${v.goal.title}, which is likely more than a year away.`,
    }
  }
  return null
}

const WEEKS_NEEDED = 3
/** Trained on fewer than four in five planned days. */
const OFTEN = 0.8

function consistencyIdea(c: IdeaInput): GoalIdea | null {
  if (!c.trained || c.views.some((v) => v.habit && v.goal.kind === 'consistency')) return null
  const { planned, weeks } = c.trained
  const enough = weeks.length >= WEEKS_NEEDED
  const average = enough ? weeks.reduce((a, b) => a + b, 0) / weeks.length : null
  if (average !== null && average >= planned * OFTEN) return null
  if (average === null && c.views.length) return null
  return {
    key: 'consistency',
    goal: { kind: 'consistency', daysPerWeek: planned },
    targetDate: null,
    why: average === null ? 'Training as often as planned is what every other goal builds on.' : `You trained about ${Math.round(average * 2) / 2} of ${planned} planned days a week lately. Nothing helps your other goals more.`,
  }
}

function tendonIdea(c: IdeaInput): GoalIdea | null {
  const taken = new Set(c.views.flatMap((v) => (v.habit && v.goal.kind === 'tendon' ? [v.goal.lift] : [])))
  const s = c.settled.find((x) => x.lifts.some((l) => !taken.has(l)))
  const lift = s?.lifts.find((l) => !taken.has(l))
  if (!s || !lift) return null
  return {
    key: `tendon:${lift}`,
    goal: { kind: 'tendon', lift, daysPerWeek: 2 },
    targetDate: null,
    why: `Your ${REGION_WORD[s.region]} was sore until ${formatLocalDate(s.lastSoreOn)} and has settled. Two days a week with slow or held work build the tendons your ${LIFT_WORD[lift]} loads.`,
  }
}

const MOST = 2
/** At most two, the most useful first. */
export const goalIdeas = (c: IdeaInput): GoalIdea[] => [consistencyIdea(c), strengthIdea(c), tendonIdea(c)].flatMap((x) => x ?? []).slice(0, MOST)

/**
 * The training week around a session. Plans follow each other in order rather than by weekday, so a
 * week is one round of the plan days, and "lately" is the last six days.
 *
 * Which extra work evens out the week is decided once, from a normal week of the plan. The same
 * exercise then comes back on the same day every week, so its weight can go up. The log only shows
 * what was missed. Pure.
 */
import { regionSets, type BodyRegionId } from '../body/muscleBalance'
import { countMuscleSet, type MuscleSets } from '../load/metrics'
import { dayNumber, type LocalDate } from '../time/time'
import { withPlanned } from './coverage'
import { workSets } from './fit'
import { planSession, type PlannerInput, type SessionPlan } from './generate'
import { WEEK_DAYS, type ProgramTemplate } from './templates'
import { withTendonWork } from './tendonWeek'

/** Work a plan day always has on top of the written plan, for a muscle the week leaves short. */
export interface ExtraWork {
  region: BodyRegionId
  exerciseId: string
  sets: number
}

export interface WeekContext {
  /** Each plan day of a normal week: sets by muscle, and its extra work. */
  days: ReadonlyMap<string, { muscles: MuscleSets; extra: readonly ExtraWork[] }>
  /** Trained in the last six days: sets by muscle, and the plan days they belong to. */
  done?: { muscles: MuscleSets; days: ReadonlySet<string> }
}

export interface DoneWork {
  sessionId: string
  exerciseId: string
  setType: string
  side?: 'both' | 'left' | 'right'
  completed: boolean
  localDate: LocalDate
}

/** Work sets of a lift, its variations included, in a week. */
export const liftSets = (w: { days: readonly Pick<SessionPlan, 'slots'>[] }, lift: string) => w.days.flatMap((d) => d.slots).reduce((t, s) => t + (s.lift === lift ? workSets(s.prescription) : 0), 0)

const add = (into: MuscleSets, from: MuscleSets): MuscleSets => {
  for (const [m, n] of Object.entries(from) as [keyof MuscleSets, number][]) into[m] = (into[m] ?? 0) + n
  return into
}

/** An ordinary session: the usual minutes, a build week, nothing chosen just for today or read from the last few days. */
export const ordinary = (input: PlannerInput, dayKey: string, budgetMin: number): PlannerInput => ({
  ...input,
  dayKey,
  budgetMin,
  weekIndex: 0,
  readiness: 'normal',
  skip: undefined,
  recentHeavyLifts: [],
  waited: undefined,
  exposure: new Map(),
  week: undefined,
  ...(input.tendon ? { tendon: { ...input.tendon, log: undefined } } : {}),
  interventions: input.interventions.filter((i) => i.kind !== 'deload' && i.kind !== 'reduce-volume'),
  ...(input.goalFocus ? { goalFocus: { ...input.goalFocus, weeklyDoseReached: false } } : {}),
  ...(input.autoGoalWork ? { autoGoalWork: { ...input.autoGoalWork, weeklyDoseReached: false } } : {}),
})

/** Works out a normal week of the plan. `input.template` should hold no changes made just for today. */
export function weekContext(input: PlannerInput, usualMin: number, done?: WeekContext['done']): WeekContext {
  const exerciseOf = (id: string) => input.pool.find((e) => e.id === id)
  const keys = input.template.days.map((d) => d.key)
  const plain = keys.map((k) => planSession(ordinary(input, k, usualMin)).slots)
  const days = new Map<string, { muscles: MuscleSets; extra: ExtraWork[] }>()
  keys.forEach((k, i) => {
    const others = [...days.values()].reduce((m, d) => add(m, d.muscles), withPlanned({}, plain.slice(i + 1).flat(), exerciseOf))
    const { slots } = planSession(ordinary(input, k, usualMin), others)
    days.set(k, {
      muscles: withPlanned({}, slots, exerciseOf),
      extra: slots.flatMap((s) => (s.from === 'balance' && s.region ? [{ region: s.region, exerciseId: s.exerciseId, sets: workSets(s.prescription) }] : [])),
    })
  })
  return { days, ...(done ? { done } : {}) }
}

/** What was trained in the last six days. `dayOf` is null for a workout outside the plan. */
export function doneLately(sets: readonly DoneWork[], o: { asOf: LocalDate; dayOf: (sessionId: string) => string | null; exerciseOf: (id: string) => Parameters<typeof countMuscleSet>[1] | undefined }): NonNullable<WeekContext['done']> {
  const muscles: MuscleSets = {}
  const days = new Set<string>()
  for (const s of sets) {
    const ago = dayNumber(o.asOf) - dayNumber(s.localDate)
    if (ago < 0 || ago > WEEK_DAYS || !s.completed || s.setType === 'warmup') continue
    const ex = o.exerciseOf(s.exerciseId)
    if (ex) countMuscleSet(muscles, ex, s.side ?? 'both')
    const day = o.dayOf(s.sessionId)
    if (day) days.add(day)
  }
  return { muscles, days }
}

/** The exercises of each plan day, from the last two times it was trained. */
export function lastTimes(sets: readonly DoneWork[], dayOf: (sessionId: string) => string | null): Map<string, Set<string>> {
  const byDay = new Map<string, Map<string, { date: LocalDate; ids: Set<string> }>>()
  for (const s of sets) {
    const day = s.completed && s.setType !== 'warmup' ? dayOf(s.sessionId) : null
    if (!day) continue
    const sessions = byDay.get(day) ?? new Map<string, { date: LocalDate; ids: Set<string> }>()
    const session = sessions.get(s.sessionId) ?? { date: s.localDate, ids: new Set<string>() }
    session.ids.add(s.exerciseId)
    byDay.set(day, sessions.set(s.sessionId, session))
  }
  return new Map([...byDay].map(([day, sessions]) => [day, new Set([...sessions.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 2).flatMap((x) => [...x.ids]))]))
}

export interface RestOfWeek {
  /** What the other plan days give in a normal week. */
  planned: MuscleSets
  /** The same, less what was missed. */
  muscles: MuscleSets
}

/**
 * Sets each muscle gets on the other days. A day that was trained counts as planned unless less than
 * half of a muscle's work got done, so lighter weeks and small differences change nothing.
 */
export function restOfWeek(week: WeekContext, dayKey: string): RestOfWeek {
  const sum = (pick: (key: string) => boolean) => [...week.days].reduce<MuscleSets>((m, [k, d]) => (k !== dayKey && pick(k) ? add(m, d.muscles) : m), {})
  const planned = sum(() => true)
  const { done } = week
  if (!done) return { planned, muscles: planned }
  const expected = sum((k) => done.days.has(k))
  const muscles = sum((k) => !done.days.has(k))
  for (const [m, n] of Object.entries(expected) as [keyof MuscleSets, number][]) {
    const got = done.muscles[m] ?? 0
    muscles[m] = (muscles[m] ?? 0) + (got >= n / 2 ? n : got)
  }
  return { planned, muscles }
}

export interface PlannedWeek {
  days: SessionPlan[]
  muscles: MuscleSets
  sets: (region: BodyRegionId) => number
}

/** The planner's input for another version of the plan: its own week, and its own days for tendon work. */
export function inputFor(input: PlannerInput, template: ProgramTemplate, usualMin: number): PlannerInput {
  const next = withTendonWork({ ...input, template }, usualMin)
  return next.week ? { ...next, week: weekContext(next, usualMin, next.week.done) } : next
}

/** The sessions of a normal week, as the athlete would see them. */
export function plannedWeek(own: PlannerInput, usualMin: number): PlannedWeek {
  const input = withTendonWork(own, usualMin)
  const exerciseOf = (id: string) => input.pool.find((e) => e.id === id)
  const week = input.week ? weekContext(input, usualMin) : undefined
  const days = input.template.days.map((d) => planSession({ ...ordinary(input, d.key, usualMin), week }))
  const muscles = withPlanned({}, days.flatMap((d) => d.slots), exerciseOf)
  return { days, muscles, sets: (r) => Math.round(regionSets(muscles, r) * 10) / 10 }
}

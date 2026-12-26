import { describe, expect, it } from 'vitest'
import { plannerInput, withWeek } from '../../test/plannerInput'
import { BODY_REGIONS, REGION_INFO, regionOfExercise } from '../body/muscleBalance'
import { getExercise } from '../catalog/catalog'
import { applyEdits } from '../planner/edits'
import { workSets } from '../planner/fit'
import type { PlanContext } from '../planner/fixes'
import type { PlannedSlot } from '../planner/generate'
import { templateById, TEMPLATES } from '../planner/templates'
import { TENDON_LIFTS } from '../planner/tendon'
import { plannedWeek } from '../planner/week'
import { goalEffect, heldFor, leftAsIs, planWishes, tendonDays, usualGoalSets, withHabit } from './plan'
import type { Habit } from './types'

const context = (templateId: string, minutes: number, over: Parameters<typeof plannerInput>[0] = {}): PlanContext => {
  const input = withWeek(plannerInput({ templateId, budgetMin: minutes, ...over }), undefined, minutes)
  return { input, usualMin: minutes, week: plannedWeek(input, minutes), measure: { asOf: '2026-10-05', weeks: [], estimateKg: () => null, tendonSessions: () => 0, sideGap: () => null }, formatKg: String } as unknown as PlanContext
}
const say = (s: PlannedSlot) => `${s.exerciseId}:${workSets(s.prescription)}`
const MINUTES = [40, 50, 60]
const fixed = (s: PlannedSlot) => s.role === 'main' || s.role === 'secondary' || s.from === 'tendon'

describe('what goals ask of the plan', () => {
  it('reads muscles and tendons from weekly goals and leaves strength goals to the lifts', () => {
    const goals: ({ kind: string } | Habit)[] = [
      { kind: 'lift' },
      { kind: 'muscle', region: 'biceps', setsPerWeek: 10 },
      { kind: 'muscle', region: 'biceps', setsPerWeek: 14 },
      { kind: 'tendon', lift: 'squat', daysPerWeek: 2 },
      { kind: 'tendon', lift: 'bench', daysPerWeek: 1 },
      { kind: 'consistency', daysPerWeek: 4 },
    ]
    const w = planWishes(goals)
    expect(w.muscles).toEqual({ biceps: 14 })
    // Once a week is what the plan does anyway.
    expect([...w.tendons]).toEqual(['squat'])
  })
  it('a goal overrides an earlier no for its own muscle only', () => {
    const left = leftAsIs((r) => r === 'biceps' || r === 'calves', { muscles: { biceps: 10 }, tendons: new Set() })
    expect([...left]).toEqual(['calves'])
  })
  it('suggests clearly more than now, within what can be recovered from', () => {
    expect(usualGoalSets('chest')).toBe(12)
    expect(usualGoalSets('biceps')).toBe(10)
    expect(usualGoalSets('biceps', 9.6)).toBe(13)
    expect(usualGoalSets('quads', 25)).toBe(20)
  })
})

describe('a muscle goal in the week', () => {
  it.each(TEMPLATES.map((t) => [t.id]))('%s: every muscle gets more or stays, and nothing that matters more gives way', (id) => {
    for (const minutes of MINUTES) {
      const c = context(id, minutes)
      let [missing, added] = [0, 0]
      for (const region of BODY_REGIONS) {
        const goal = { kind: 'muscle', region, setsPerWeek: REGION_INFO[region].tier === 'major' ? 12 : 10 } as const
        const input = withHabit(c, goal)
        const week = plannedWeek(input, minutes)
        const label = `${region} at ${minutes} min`
        const [was, now] = [c.week.sets(region), week.sets(region)]
        // Once a goal is met, a set more or less no longer matters.
        expect(now, label).toBeGreaterThanOrEqual(Math.min(was, goal.setsPerWeek) - 0.01)
        missing += Math.max(0, goal.setsPerWeek - was)
        added += Math.max(0, Math.min(goal.setsPerWeek, now) - was)
        week.days.forEach((d, i) => {
          const before = c.week.days[i]!
          expect(d.slots.filter(fixed).map(say), label).toEqual(before.slots.filter(fixed).map(say))
          expect(d.estimate.total, label).toBeLessThanOrEqual(Math.max(d.budgetSec, before.estimate.total) + 1)
        })
      }
      // From fifty minutes there is room for most of what a goal asks, except in two days that hold all the heavy work.
      if (minutes >= 50 && !(id === 'apex-2' && minutes === 50)) expect(added / missing, `${id} at ${minutes} min`).toBeGreaterThan(0.6)
    }
  })
  it('leaves an accepted change where it is', () => {
    const edit = { id: 'e1', kind: 'add', exerciseId: 'lateral-raise', dayKey: 'A', sets: 3, timesPerWeek: 1 } as const
    const base = templateById('apex-3')!
    const { template } = applyEdits(base, [edit], getExercise)
    const c = context('apex-3', 50, { template })
    const has = (p: PlanContext['week']) => p.days.flatMap((d) => d.slots.filter((s) => s.exerciseId === 'lateral-raise').map(say))
    expect(has(c.week).length).toBeGreaterThan(0)
    expect(has(plannedWeek(withHabit(c, { kind: 'muscle', region: 'calves', setsPerWeek: 10 }), 50))).toEqual(has(c.week))
  })
  it('is gone again without the goal', () => {
    const c = context('apex-3', 50)
    const goal = { kind: 'muscle', region: 'biceps', setsPerWeek: 12 } as const
    const back = withHabit({ input: withHabit(c, goal), usualMin: 50 }, null, goal)
    expect(plannedWeek(back, 50).days.map((d) => d.slots.map(say))).toEqual(c.week.days.map((d) => d.slots.map(say)))
  })
  it('is the only extra work when the athlete turned evening out off', () => {
    const plain = plannerInput({ templateId: 'apex-3', budgetMin: 60 })
    const was = plannedWeek(plain, 60)
    const c = { input: plain, usualMin: 60 }
    const goal = { kind: 'muscle', region: 'calves', setsPerWeek: 10 } as const
    const week = plannedWeek(withHabit(c, goal), 60)
    const known = new Set(was.days.flatMap((d) => d.slots.map((s) => d.dayKey + s.exerciseId)))
    const extra = week.days.flatMap((d) => d.slots.filter((s) => !known.has(d.dayKey + s.exerciseId)))
    expect(extra.length).toBeGreaterThan(0)
    expect([...new Set(extra.map((s) => regionOfExercise(getExercise(s.exerciseId)!)))]).toEqual(['calves'])
    expect(withHabit({ input: withHabit(c, goal), usualMin: 60 }, null, goal).week).toBeUndefined()
  })
})

describe('a tendon goal in the week', () => {
  it.each(TEMPLATES.map((t) => [t.id]))('%s: two days, and the lifts, their own tendon work and the time limit stay', (id) => {
    for (const minutes of MINUTES) {
      const c = context(id, minutes)
      for (const lift of TENDON_LIFTS) {
        const input = withHabit(c, { kind: 'tendon', lift, daysPerWeek: 2 })
        const week = plannedWeek(input, minutes)
        const label = `${lift} at ${minutes} min`
        expect(tendonDays(week, input, lift), label).toBe(2)
        // The other lifts keep theirs.
        for (const other of TENDON_LIFTS) if (other !== lift) expect(tendonDays(week, input, other), `${label}, ${other}`).toBeGreaterThanOrEqual(tendonDays(c.week, c.input, other))
        week.days.forEach((d, i) => {
          const lifts = (p: PlanContext['week']['days'][number], role: string) => p.slots.filter((s) => s.role === role).map((s) => [s.exerciseId, workSets(s.prescription)] as const)
          const before = c.week.days[i]!
          // In a short workout a fourth set of the main lift may make way for it, but never one of the first three.
          const main = lifts(before, 'main')
          expect(lifts(d, 'main').map(([ex]) => ex), label).toEqual(main.map(([ex]) => ex))
          lifts(d, 'main').forEach(([, sets], n) => expect(sets, label).toBeGreaterThanOrEqual(minutes < 50 ? Math.min(3, main[n]![1]) : main[n]![1]))
          // And the second lift may give up one set for it, as it does for any tendon work that is due.
          const second = lifts(before, 'secondary')
          expect(lifts(d, 'secondary').map(([ex]) => ex), label).toEqual(second.map(([ex]) => ex))
          lifts(d, 'secondary').forEach(([, sets], n) => expect(sets, label).toBeGreaterThanOrEqual(second[n]![1] - (minutes < 50 ? 1 : 0)))
          expect(d.estimate.total, label).toBeLessThanOrEqual(Math.max(d.budgetSec, c.week.days[i]!.estimate.total) + 1)
        })
      }
    }
  })
})

describe('more tendon goals than the week can hold', () => {
  it.each(['novice-2', 'apex-2'])('%s: every lift keeps its one day', (id) => {
    for (const minutes of MINUTES) {
      let c = context(id, minutes)
      for (const lift of TENDON_LIFTS) {
        const input = withHabit(c, { kind: 'tendon', lift, daysPerWeek: 2 })
        c = { ...c, input, week: plannedWeek(input, minutes) }
      }
      const held = TENDON_LIFTS.map((l) => tendonDays(c.week, c.input, l))
      expect(Math.min(...held), `at ${minutes} min`).toBe(1)
      expect(Math.max(...held), `at ${minutes} min`).toBe(2)
    }
  })
  it('says so when workouts are too short for it, and how long they need to be', () => {
    const goal = { kind: 'tendon', lift: 'bench', daysPerWeek: 2 } as const
    const e = goalEffect(goal, context('novice-2', 30))!
    expect(e).toMatchObject({ before: 1, after: 1, short: true, enoughAt: 40 })
    expect(goalEffect(goal, context('novice-2', 40))).toMatchObject({ after: 2, short: false, enoughAt: null })
  })
})

describe('what a goal costs, shown before it is saved', () => {
  it('names what comes in, what gives way and the minutes', () => {
    const c = context('apex-3', 50)
    const goal = { kind: 'muscle', region: 'biceps', setsPerWeek: 10 } as const
    const e = goalEffect(goal, c)!
    const week = plannedWeek(withHabit(c, goal), 50)
    expect(e.before).toBeCloseTo(c.week.sets('biceps'), 6)
    expect(e.after).toBeCloseTo(week.sets('biceps'), 6)
    expect(e.after).toBeGreaterThan(e.before)
    expect(e.adds.length).toBeGreaterThan(0)
    for (const a of e.adds) expect(REGION_INFO.biceps.muscles.some((m) => getExercise(a.exerciseId)!.primary.includes(m))).toBe(true)
    const lost = BODY_REGIONS.filter((r) => r !== 'biceps' && c.week.sets(r) - week.sets(r) >= 1.5)
    expect(e.less.map((l) => l.region).sort()).toEqual([...lost].sort())
  })
  it.each([['apex-3', 40], ['apex-2', 50]] as const)('%s at %i minutes: says how long workouts need to be when it doesn’t fit', (id, minutes) => {
    const c = context(id, minutes)
    const goal = { kind: 'muscle', region: 'biceps', setsPerWeek: 14 } as const
    const e = goalEffect(goal, c)!
    expect(e.short).toBe(true)
    expect(e.enoughAt).toBeGreaterThan(minutes)
    const longer = context(id, e.enoughAt!)
    expect(goalEffect(goal, longer)!.short).toBe(false)
  })
  it('compares an edited goal with the week without the old one', () => {
    const c = context('apex-3', 60)
    const old = { kind: 'muscle', region: 'biceps', setsPerWeek: 8 } as const
    const input = withHabit(c, old)
    const with8: PlanContext = { ...c, input, week: plannedWeek(input, 60) }
    const e = goalEffect({ ...old, setsPerWeek: 12 }, with8, old)!
    expect(e.before).toBeCloseTo(c.week.sets('biceps'), 6)
    expect(e.after).toBeGreaterThan(heldFor(old, with8.week, input) - 0.01)
  })
  it('has nothing to show for training days', () => {
    expect(goalEffect({ kind: 'consistency', daysPerWeek: 3 }, context('novice-3', 50))).toBeNull()
  })
})


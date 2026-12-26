import { describe, expect, it } from 'vitest'
import { plannerInput, withWeek } from '../../test/plannerInput'
import type { PlanContext } from '../planner/fixes'
import { templateById, TEMPLATES } from '../planner/templates'
import { plannedWeek } from '../planner/week'
import { enoughMinutes, fewestMinutes, liftRoom, minutesOn, planForDays, withMinutes } from './room'

const context = (templateId: string, usualMin = 50): PlanContext => {
  const input = withWeek(plannerInput({ templateId }), undefined, usualMin)
  return { input, usualMin, week: plannedWeek(input, usualMin), measure: { asOf: '2026-10-05', weeks: [], estimateKg: () => null, tendonSessions: () => null, sideGap: () => null }, formatKg: String }
}
/** Every lift gets most of the sets it has when time is no limit. */
const fits = (c: PlanContext) => liftRoom(c).every((x) => x.sets / x.full >= 0.7)

describe('how much of a plan fits', () => {
  it('in 50 minutes, every plan has room for its lifts', () => {
    for (const t of TEMPLATES) expect(fits(context(t.id)), t.id).toBe(true)
  })

  it('the shortest workout that still has it is at least ten minutes shorter', () => {
    const shortest = Object.fromEntries(TEMPLATES.map((t) => [t.id, fewestMinutes(context(t.id), fits)]))
    for (const [id, minutes] of Object.entries(shortest)) if (minutes) expect(fits(withMinutes(context(id), minutes)), id).toBe(true)
    // With two days, a lift has only one or two chances a week, so little can go.
    expect(shortest).toMatchObject({ 'novice-2': 40, 'apex-2': null, 'apex-6': 30 })
    expect(fewestMinutes(context('novice-2', 45), fits)).toBeNull()
    expect(fewestMinutes(context('apex-6', 20), () => true)).toBeNull()
  })

  it('another plan keeps the usual minutes where they will do, and asks for more where they won’t', () => {
    const two = templateById('apex-2')!
    expect(minutesOn(context('apex-4', 50), two, fits)).toBe(50)
    expect(minutesOn(context('apex-4', 55), two, fits)).toBe(55)
    expect(minutesOn(context('apex-4', 30), two, fits)).toBe(50)
    expect(minutesOn(context('apex-4', 30), two, () => false)).toBeNull()
    expect(withMinutes(context('apex-4', 30), 50, two).week.days.map((d) => d.dayKey)).toEqual(two.days.map((d) => d.key))
  })

  it('longer workouts are only tried above the usual ones', () => {
    expect(enoughMinutes(context('apex-3', 50), () => true)).toBe(60)
    expect(enoughMinutes(context('apex-3', 75), () => true)).toBeNull()
  })

  it('a plan with fewer days, but never fewer than two', () => {
    expect(planForDays('intermediate', 4, 2.2)?.id).toBe('apex-2')
    expect(planForDays('intermediate', 4, 3.6)).toBeNull()
    expect(planForDays('novice', 3, 0.5)?.id).toBe('novice-2')
    expect(planForDays('intermediate', 2, 1)).toBeNull()
  })
})

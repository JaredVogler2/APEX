import { describe, expect, it } from 'vitest'
import { SimAthlete } from '../../test/athlete'
import { followPlan } from '../../test/followPlan'
import { getExercise } from '../catalog/catalog'
import { trainingHistory } from '../planner/history'
import { addDays } from '../time/time'
import { LIFT_SHARE, NORM_PERCENTILES, sharePercentile, typicalShare } from './norms'
import { comparisonText, compareLifts, nextCheck, SUPPORT_LIFTS, weakLifts, type CompareInput, type LiftEvidence } from './ratios'

const asOf = '2026-12-01'
const logged = (kg: number, workouts = 4, lastAgo = 2): LiftEvidence => ({
  kg,
  sessions: Array.from({ length: workouts }, (_, i) => ({ id: `s${kg}-${i}`, on: addDays(asOf, -lastAgo - 7 * (workouts - 1 - i)) })),
})
const input = (over: Partial<CompareInput> & { lifts?: Record<string, LiftEvidence> } = {}): CompareInput => {
  const { lifts = {}, ...rest } = over
  return { asOf, sex: 'male', benchPaused: false, main: { squat: logged(150), bench: logged(100), deadlift: logged(180) }, support: (id) => lifts[id] ?? null, ...rest }
}
const find = (i: CompareInput, id: string) => compareLifts(i).find((c) => c.exerciseId === id)

describe('typical shares of the total', () => {
  it('every row rises and the medians of the three lifts add up to one', () => {
    for (const sex of ['male', 'female'] as const) {
      for (const row of Object.values(LIFT_SHARE[sex])) {
        expect(row).toHaveLength(NORM_PERCENTILES.length)
        expect([...row].sort((a, b) => a - b)).toEqual(row)
      }
      const middle = NORM_PERCENTILES.indexOf(50)
      expect(Object.values(LIFT_SHARE[sex]).reduce((t, row) => t + row[middle]!, 0)).toBeCloseTo(1, 1)
    }
  })

  it('reads a percentile between the known points and stays inside them', () => {
    expect(sharePercentile('bench', 'male', 0.233)).toBe(50)
    expect(sharePercentile('bench', 'male', 0.24)).toBe(60)
    expect(sharePercentile('bench', 'male', 0.1)).toBe(5)
    expect(sharePercentile('bench', 'male', 0.4)).toBe(95)
    expect(sharePercentile('bench', null, 0.233)).toBeNull()
  })

  it('covers men and women when the category is unknown', () => {
    expect(typicalShare('bench', null)).toEqual({ low: typicalShare('bench', 'female').low, high: typicalShare('bench', 'male').high })
  })
})

describe('comparing lifts', () => {
  it('finds a competition lift that is behind the other two', () => {
    const c = find(input({ main: { squat: logged(200), bench: logged(90), deadlift: logged(230) } }), 'bench-press')!
    expect(c).toMatchObject({ kind: 'total', status: 'low', sure: true, basis: 'meets', percentile: 5, againstKg: 520 })
    expect(c.pct).toBeCloseTo(17.3, 1)
    expect(c.behindPct).toBeGreaterThan(10)
    // The same numbers are ordinary for a woman.
    expect(find(input({ sex: 'female', main: { squat: logged(200), bench: logged(90), deadlift: logged(230) } }), 'bench-press')!.status).toBe('typical')
  })

  it('finds a supporting lift that is behind the lift it helps', () => {
    const rows = compareLifts(input({ lifts: { 'close-grip-bench': logged(78), 'front-squat': logged(120) } }))
    expect(rows[0]).toMatchObject({ exerciseId: 'close-grip-bench', status: 'low', pct: 78, kg: 78, againstKg: 100, region: 'triceps', basis: 'study' })
    expect(rows.find((c) => c.exerciseId === 'front-squat')).toMatchObject({ status: 'typical', pct: 80, behindPct: 0 })
    expect(weakLifts(rows).map((c) => c.exerciseId)).toEqual(['close-grip-bench'])
  })

  it('leaves room for the error in an estimate', () => {
    expect(find(input({ lifts: { 'close-grip-bench': logged(88) } }), 'close-grip-bench')!.status).toBe('typical')
    expect(find(input({ lifts: { 'close-grip-bench': logged(87) } }), 'close-grip-bench')!.status).toBe('low')
    expect(find(input({ lifts: { 'close-grip-bench': logged(108) } }), 'close-grip-bench')!.status).toBe('high')
  })

  it('one workout is a first look, not a finding', () => {
    const c = find(input({ lifts: { 'front-squat': logged(90, 1) } }), 'front-squat')!
    expect(c).toMatchObject({ status: 'low', sure: false })
    expect(weakLifts([c])).toEqual([])
  })

  it('counts a max the athlete entered, says so, and lets it lapse', () => {
    const entered = (enteredOn: string): LiftEvidence => ({ kg: 100, sessions: [], enteredOn })
    const fresh = compareLifts(input({ main: { squat: logged(150), bench: entered('2026-10-01'), deadlift: logged(180) } }))
    expect(fresh.find((c) => c.exerciseId === 'bench-press')).toMatchObject({ entered: true, sure: true, status: 'typical' })
    const old = compareLifts(input({ main: { squat: logged(150), bench: entered('2026-01-01'), deadlift: logged(180) } }))
    expect(old.some((c) => c.kind === 'total')).toBe(false)
    expect(old.find((c) => c.exerciseId === 'close-grip-bench')).toMatchObject({ status: 'untested', againstKg: null })
  })

  it('with nothing logged there is nothing to say, only what could be tested', () => {
    const rows = compareLifts(input({ main: { squat: null, bench: null, deadlift: null } }))
    expect(rows.map((c) => c.exerciseId)).toEqual(SUPPORT_LIFTS.filter((s) => s.check).map((s) => s.exerciseId))
    expect(rows.every((c) => c.status === 'untested' && c.pct === null && !c.sure)).toBe(true)
  })

  it('a paused bench is not compared with itself', () => {
    const lifts = { 'paused-bench': logged(80) }
    expect(find(input({ lifts }), 'paused-bench')?.status).toBe('low')
    expect(find(input({ lifts, benchPaused: true }), 'paused-bench')).toBeUndefined()
  })

  it('says it in words, and never calls a number inside a range it is not in', () => {
    const said = (kg: number) => comparisonText(find(input({ lifts: { 'romanian-deadlift': logged(kg) } }), 'romanian-deadlift')!)
    expect(said(130)).toBe('Your Romanian deadlift is 72% of your deadlift. That is within the typical 65 to 85%.')
    expect(said(115)).toBe('Your Romanian deadlift is 64% of your deadlift. That is close to the typical 65 to 85%.')
    expect(said(90)).toBe('Your Romanian deadlift is 50% of your deadlift. Typical is 65 to 85%. That usually points to the hamstrings and hips.')
    expect(said(170)).toBe('Your Romanian deadlift is 94% of your deadlift. Typical is 65 to 85%, so this is a strong point.')
    expect(comparisonText(find(input({ main: { squat: logged(200), bench: logged(90), deadlift: logged(230) } }), 'bench-press')!)).toMatch(/^Your bench press is 17% of your total\. For 8 in 10 lifters it is 21 to 27%, so it has the most room to grow\.$/)
    expect(comparisonText(find(input(), 'close-grip-bench')!)).toBe('')
  })

  it('every supporting lift and every exercise it asks for is in the library', () => {
    for (const s of SUPPORT_LIFTS) {
      expect(getExercise(s.exerciseId), s.exerciseId).toBeDefined()
      expect(s.low).toBeLessThan(s.high)
      for (const id of s.train) expect(getExercise(id), id).toBeDefined()
    }
  })
})

describe('choosing a test', () => {
  const check = (over: Parameters<typeof input>[0] = {}, o: Partial<Parameters<typeof nextCheck>[1]> = {}) => {
    const i = input(over)
    return nextCheck(compareLifts(i), { asOf, main: i.main, liftsToday: new Set(), canDo: () => true, ...o })
  }

  it('starts with a lift that isn’t trained today, so it is fresh', () => {
    expect(check()).toEqual({ exerciseId: 'close-grip-bench', lift: 'bench', again: false })
    expect(check({}, { liftsToday: new Set(['bench']) })).toMatchObject({ exerciseId: 'front-squat' })
    // A full-body day trains everything; a tired test still beats none.
    expect(check({}, { liftsToday: new Set(['bench', 'squat', 'deadlift']) })).toMatchObject({ exerciseId: 'close-grip-bench' })
  })

  it('looks at the lift that is behind first', () => {
    expect(check({ main: { squat: logged(110), bench: logged(100), deadlift: logged(200) } })).toMatchObject({ exerciseId: 'front-squat' })
  })

  it('repeats a low first test after a week, before anything else', () => {
    const lifts = { 'overhead-press': logged(45, 1, 7) }
    expect(check({ lifts })).toEqual({ exerciseId: 'overhead-press', lift: 'bench', again: true })
    expect(check({ lifts: { 'overhead-press': logged(45, 1, 3) } })).toBeNull()
    // A normal result needs no second test.
    expect(check({ lifts: { 'overhead-press': logged(62, 1, 7) } })).toMatchObject({ exerciseId: 'close-grip-bench', again: false })
  })

  it('at most one a week, only what can be done, and only against a steady number', () => {
    expect(check({ lifts: { 'front-squat': logged(120, 1, 4) } })).toBeNull()
    expect(check({}, { canDo: (id) => id === 'barbell-row' })).toMatchObject({ exerciseId: 'barbell-row' })
    expect(check({}, { canDo: () => false })).toBeNull()
    expect(check({ main: { squat: logged(150, 2), bench: logged(100, 2), deadlift: logged(180, 2) } })).toBeNull()
  })
})

describe('a lift that was always weak', () => {
  // Everything gets stronger at the same rate, so no trend, plateau or prior best can show it.
  const follow = (maxKg: Record<string, number>, logging: 'honest' | 'blank' = 'honest') => {
    const { log, sessions } = followPlan({ templateId: 'apex-4', weeks: 8, minutes: 60, athlete: new SimAthlete({ maxKg, logging }) })
    const date = addDays(sessions.at(-1)!.date, 1)
    const h = trainingHistory(log, date)
    const evidence = (id: string) => (h.estimateKg(id) === null ? null : { kg: h.estimateKg(id)!, sessions: h.estimateSessions(id) })
    return compareLifts({ asOf: date, sex: 'male', benchPaused: false, main: { squat: evidence('back-squat'), bench: evidence('bench-press'), deadlift: evidence('deadlift') }, support: evidence })
  }
  const even = { 'bench-press': 100, 'back-squat': 150, deadlift: 180, 'close-grip-bench': 95, 'overhead-press': 63, 'romanian-deadlift': 135, 'paused-squat': 134 }

  it('stands out next to the others', () => {
    for (const logging of ['honest', 'blank'] as const) {
      expect(weakLifts(follow(even, logging)), logging).toEqual([])
      expect(weakLifts(follow({ ...even, 'close-grip-bench': 78 }, logging)).map((c) => c.exerciseId), logging).toEqual(['close-grip-bench'])
      expect(weakLifts(follow({ ...even, 'romanian-deadlift': 100 }, logging)).map((c) => c.exerciseId), logging).toEqual(['romanian-deadlift'])
      const squat = weakLifts(follow({ ...even, 'back-squat': 115, 'paused-squat': 103 }, logging))
      expect(squat.map((c) => c.exerciseId), logging).toEqual(['back-squat'])
    }
  })
})

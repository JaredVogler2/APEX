import { describe, expect, it } from 'vitest'
import { addDays, type LocalDate } from '../time/time'
import { checkLifts, expectAt, trackRecord, type ExpectationInput } from './expectation'

const START = '2026-06-01'
type Point = ExpectationInput['lifts'][number]['points'][number]
/** One workout a week with this estimated max. */
const lift = (name: 'bench' | 'squat' | 'deadlift', kg: number[], start: LocalDate = START) => ({
  lift: name,
  now: null,
  points: kg.map((estimate, k) => ({ localDate: addDays(start, 7 * k), at: k, estimate, missed: false, avgRir: 2, estimateSetId: `${name}${k}` }) as unknown as Point),
})
const input = (...lifts: ExpectationInput['lifts']): ExpectationInput => ({ lifts, bodyKg: 80, category: 'male', experience: 'intermediate' })
const steady = (from: number, perWeek: number, weeks: number) => Array.from({ length: weeks }, (_, k) => from + perWeek * k)
/** The last workout's day of a log with this many weeks. */
const day = (weeks: number) => addDays(START, 7 * (weeks - 1))

describe('what the next four weeks should bring', () => {
  it('follows the athlete’s own trend, inside a range', () => {
    const [e] = expectAt(input(lift('bench', steady(100, 0.4, 12))), day(12))
    expect(e).toMatchObject({ lift: 'bench', from: day(12), on: addDays(day(12), 28) })
    expect(e!.thenKg).toBeCloseTo(104.4)
    // A little under the 1.6 kg the trend alone gives, because the usual gain counts too.
    expect(e!.kg - e!.thenKg).toBeGreaterThan(0.9)
    expect(e!.kg - e!.thenKg).toBeLessThan(1.7)
    expect(e!.high - e!.kg).toBeCloseTo(e!.kg - e!.low)
    expect(e!.high - e!.low).toBeGreaterThan(4)
    expect(e!.high - e!.low).toBeLessThan(12)
  })

  it('knows only the log up to that day', () => {
    const kg = [...steady(100, 0.4, 12), 130, 140, 150]
    const all = input(lift('bench', kg), lift('squat', kg))
    const then = input(lift('bench', kg.slice(0, 12)), lift('squat', kg.slice(0, 12)))
    expect(expectAt(all, day(12))).toEqual(expectAt(then, day(12)))
  })

  it('needs three workouts to rest on', () => {
    expect(expectAt(input(lift('bench', [100, 101])), day(2))).toEqual([])
    expect(expectAt(input(lift('bench', [100, 101, 102])), day(3))).toHaveLength(1)
    // Two months without the lift: nothing to expect from it.
    expect(expectAt(input(lift('bench', [100, 101, 102])), addDays(day(3), 70))).toEqual([])
  })
})

describe('did it go as expected', () => {
  const check = (kg: number[], weeks = kg.length) => checkLifts(input(lift('bench', kg)), day(weeks))[0]

  it('steady progress, a jump and a drop', () => {
    expect(check(steady(100, 0.4, 16))).toMatchObject({ result: 'as-expected', workouts: 4, from: day(12), on: day(16) })
    expect(check([...steady(100, 0.4, 12), 110, 113, 115, 116])).toMatchObject({ result: 'above', nowKg: 116 })
    expect(check([...steady(100, 0.4, 12), 100, 97, 95, 94])).toMatchObject({ result: 'below', nowKg: 97 })
  })

  it('says nothing without at least two workouts since', () => {
    const kg = steady(100, 0.4, 13)
    expect(checkLifts(input(lift('bench', kg)), addDays(day(13), 21))).toEqual([])
    expect(checkLifts(input(lift('bench', steady(100, 0.4, 14))), addDays(day(14), 14))).toHaveLength(1)
  })

  it('keeps a record once there are enough checks', () => {
    const twenty = input(lift('bench', steady(100, 0.4, 20)), lift('squat', steady(150, 0.6, 20)))
    expect(trackRecord(twenty, day(20))).toEqual({ checks: 8, held: 8 })
    // Nothing is counted twice: every period starts where the one before ended.
    expect(trackRecord(input(lift('bench', steady(100, 0.4, 20))), day(20))).toBeNull()
    const jumped = input(lift('bench', [...steady(100, 0.4, 16), 115, 116, 117, 118]), lift('squat', steady(150, 0.6, 20)))
    expect(trackRecord(jumped, day(20))).toEqual({ checks: 8, held: 7 })
  })
})

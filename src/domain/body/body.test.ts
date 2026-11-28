import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { bodyMassOn, bodyTrend, type BodyEntry } from './trend'
import { dots, dotsCoefficient } from './dots'

const DAY = 86_400_000
const E = (i: number, kg: number, day = i): BodyEntry => ({
  id: `b${i}`,
  at: day * DAY,
  localDate: new Date(day * DAY).toISOString().slice(0, 10),
  kg,
})

describe('body-mass trend', () => {
  it('needs three entries before showing a trend', () => {
    expect(bodyTrend([E(0, 90), E(1, 91)]).enoughData).toBe(false)
    expect(bodyTrend([E(0, 90), E(1, 91)]).change7Kg).toBeNull()
  })
  it('smooths with daily weight 0.1 (hand-calculated)', () => {
    // trend0 = 90; day1: 90 + 0.1·(91 − 90) = 90.1; day3 (2-day gap): w = 1 − 0.9² = 0.19 → 90.1 + 0.19·(89 − 90.1) = 89.891
    const t = bodyTrend([E(0, 90), E(1, 91), E(2, 89, 3)])
    expect(t.points[1]!.trendKg).toBeCloseTo(90.1, 9)
    expect(t.points[2]!.trendKg).toBeCloseTo(89.891, 9)
  })
  it('reports trend change over 7 and 28 days', () => {
    const entries = Array.from({ length: 40 }, (_, i) => E(i, 100 - i * 0.1))
    const t = bodyTrend(entries)
    expect(t.change7Kg!).toBeLessThan(0)
    expect(t.change28Kg!).toBeLessThan(t.change7Kg!)
    expect(bodyMassOn(t, entries[10]!.localDate)).toBeCloseTo(t.points[10]!.trendKg, 9)
  })
  it('is invariant to entry order (property)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 50, max: 150, noNaN: true }), { minLength: 3, maxLength: 20 }),
        (kgs) => {
          const entries = kgs.map((kg, i) => E(i, kg))
          expect(bodyTrend([...entries].reverse()).currentKg).toBeCloseTo(
            bodyTrend(entries).currentKg!,
            9,
          )
        },
      ),
    )
  })
})

describe('DOTS', () => {
  it('matches the published formula (hand-calculated)', () => {
    // Men's set at 100 kg: denominator = −0.000001093·10⁸ + 0.0007391293·10⁶ − 0.1918759221·10⁴ + 24.0900756·100 − 307.75076
    //   = −109.3 + 739.1293 − 1918.759221 + 2409.00756 − 307.75076 = 812.326879; coefficient = 500 / 812.326879
    expect(dotsCoefficient(100, 'male')).toBeCloseTo(500 / 812.326879, 9)
    expect(dots(700, 100, 'male')).toBeCloseTo(430.865, 2)
  })
  it('clamps body weight to the published bounds', () => {
    expect(dotsCoefficient(250, 'male')).toBeCloseTo(dotsCoefficient(210, 'male'), 12)
    expect(dotsCoefficient(30, 'female')).toBeCloseTo(dotsCoefficient(40, 'female'), 12)
  })
  it('requires a chosen coefficient set and body mass', () => {
    expect(dots(500, 80, null)).toBeNull()
    expect(dots(500, null, 'female')).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { bootstrapCI, mad, median, quantile, theilSen } from './robust'

describe('robust statistics', () => {
  it('median / MAD / quantile (hand-checked)', () => {
    expect(median([5, 1, 3])).toBe(3)
    expect(median([1, 2, 3, 4])).toBe(2.5)
    expect(median([])).toBeNull()
    expect(mad([1, 1, 2, 2, 4, 6, 9])).toBe(1) // median 2; |dev| = 1,1,0,0,2,4,7 → median 1
    expect(quantile([1, 2, 3, 4, 5], 0.25)).toBe(2)
  })
  it('Theil–Sen recovers a clean slope and resists one outlier', () => {
    const pts = [0, 1, 2, 3, 4, 5, 6].map((x) => ({ x, y: 100 + 2 * x }))
    expect(theilSen(pts)!.slope).toBeCloseTo(2, 9)
    pts[3] = { x: 3, y: 60 } // one bad day
    const r = theilSen(pts)!
    expect(r.slope).toBeCloseTo(2, 9)
    expect(r.low).not.toBeNull()
    expect(r.low!).toBeLessThanOrEqual(r.slope)
    expect(r.high!).toBeGreaterThanOrEqual(r.slope)
  })
  it('slope is invariant to point order (property)', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(fc.integer({ min: 0, max: 200 }), fc.double({ min: 0, max: 500, noNaN: true })),
          { minLength: 2, maxLength: 15 },
        ),
        (rows) => {
          const pts = rows.map(([x, y]) => ({ x, y }))
          const a = theilSen(pts)
          const b = theilSen([...pts].reverse())
          expect(a?.slope ?? null).toEqual(b?.slope ?? null)
        },
      ),
    )
  })
  it('bootstrap is seeded and deterministic', () => {
    const xs = [1, 2, 3, 4, 5, 6, 7, 8]
    const a = bootstrapCI(xs, (s) => median(s)!, { seed: 7 })
    const b = bootstrapCI(xs, (s) => median(s)!, { seed: 7 })
    expect(a).toEqual(b)
    expect(a!.low).toBeLessThanOrEqual(4.5)
    expect(bootstrapCI([1, 2], (s) => s[0]!)).toBeNull()
  })
})

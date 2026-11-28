import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  pickDumbbell,
  smallestJump,
  snapToStack,
  solvePlates,
  stepDumbbell,
  type BarSetup,
} from './plates'

const LB: BarSetup = {
  barWeight: 45,
  plates: [
    { weight: 45, pairs: 8 },
    { weight: 35, pairs: 2 },
    { weight: 25, pairs: 4 },
    { weight: 10, pairs: 4 },
    { weight: 5, pairs: 4 },
    { weight: 2.5, pairs: 4 },
  ],
}
const KG: BarSetup = {
  barWeight: 20,
  plates: [
    { weight: 25, pairs: 8 },
    { weight: 20, pairs: 4 },
    { weight: 15, pairs: 2 },
    { weight: 10, pairs: 4 },
    { weight: 5, pairs: 4 },
    { weight: 2.5, pairs: 4 },
    { weight: 1.25, pairs: 4 },
  ],
}

describe('plate calculator (golden)', () => {
  it('315 lb = 45 + 3×45 per side', () => {
    expect(solvePlates(315, LB)).toMatchObject({ perSide: [45, 45, 45], total: 315, exact: true })
  })
  it('230 lb = 45 bar + (45, 25, 2.5... ) → 92.5 per side', () => {
    // (230 − 45) / 2 = 92.5 = 45 + 45 + 2.5 (fewest plates)
    expect(solvePlates(230, LB).perSide).toEqual([45, 45, 2.5])
  })
  it('rounds down when exact is impossible', () => {
    // 233 lb: per side 94 → best ≤ 94 is 92.5 → 230 total
    const s = solvePlates(233, LB)
    expect(s.total).toBe(230)
    expect(s.delta).toBe(-3)
    expect(s.exact).toBe(false)
  })
  it('nearest mode may round up', () => {
    expect(solvePlates(234, LB, 'nearest').total).toBe(235)
  })
  it('140 kg = 20 + (25, 25, 10) per side', () => {
    expect(solvePlates(140, KG).perSide).toEqual([25, 25, 10])
  })
  it('below the bar returns the empty bar flagged', () => {
    expect(solvePlates(30, LB)).toMatchObject({ perSide: [], total: 45, note: 'below-bar' })
  })
  it('respects inventory limits', () => {
    const tiny: BarSetup = { barWeight: 45, plates: [{ weight: 45, pairs: 1 }] }
    const s = solvePlates(405, tiny)
    expect(s.total).toBe(135)
    expect(s.note).toBe('inventory-limit')
  })
  it('counts collars', () => {
    // (140 − 20 bar − 5 collars) / 2 = 57.5 per side = 25 + 25 + 5 + 2.5
    expect(solvePlates(140, { ...KG, collarsWeight: 5 })).toMatchObject({
      perSide: [25, 25, 5, 2.5],
      total: 140,
      exact: true,
    })
  })
})

describe('plate calculator (properties)', () => {
  it('round-down never exceeds the target and per-side plates are symmetric pairs', () => {
    fc.assert(
      fc.property(fc.integer({ min: 45, max: 900 }), (t) => {
        const s = solvePlates(t, LB)
        expect(s.total).toBeLessThanOrEqual(t + 1e-9)
        expect(s.total).toBeCloseTo(45 + 2 * s.perSide.reduce((a, b) => a + b, 0), 6)
        // Never uses more plates of a size than pairs available.
        for (const p of LB.plates)
          expect(s.perSide.filter((w) => w === p.weight).length).toBeLessThanOrEqual(p.pairs)
        // Within one smallest jump of the target when the inventory allows it.
        if (t <= 45 + 2 * LB.plates.reduce((a, p) => a + p.weight * p.pairs, 0))
          expect(t - s.total).toBeLessThan(5 + 1e-9)
      }),
    )
  })
})

describe('other equipment', () => {
  it('smallest jump', () => {
    expect(smallestJump(LB)).toBe(5)
    expect(smallestJump(KG)).toBe(2.5)
  })
  it('dumbbells round down by default', () => {
    expect(pickDumbbell(62, [50, 55, 60, 65, 70])).toBe(60)
    expect(pickDumbbell(62, [50, 55, 60, 65, 70], 'nearest')).toBe(60)
    expect(pickDumbbell(63, [50, 55, 60, 65, 70], 'nearest')).toBe(65)
    expect(stepDumbbell(60, [50, 55, 60, 65], 1)).toBe(65)
    expect(stepDumbbell(50, [50, 55, 60, 65], -1)).toBe(50)
  })
  it('machine stacks snap to pins', () => {
    expect(snapToStack(137, { min: 10, max: 300, step: 10 })).toBe(130)
    expect(snapToStack(500, { min: 10, max: 300, step: 10 })).toBe(300)
    expect(snapToStack(3, { min: 10, max: 300, step: 10 })).toBe(10)
  })
})

import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  brzycki,
  epley,
  estimate1rm,
  estimate1rmWithRir,
  loadForReps,
  rirToRpe,
  rpeToRir,
} from './e1rm'

describe('e1RM (hand-calculated)', () => {
  it('Epley: 225 × 5 = 225 × (1 + 5/30) = 262.5', () => {
    expect(epley(225, 5)).toBeCloseTo(262.5, 9)
    expect(estimate1rm(225, 5, 'epley')).toBeCloseTo(262.5, 9)
  })
  it('Brzycki: 225 × 5 = 225 × 36 / 32 = 253.125', () => {
    expect(brzycki(225, 5)).toBeCloseTo(253.125, 9)
  })
  it('mean of both: (262.5 + 253.125) / 2 = 257.8125', () => {
    expect(estimate1rm(225, 5, 'mean')).toBeCloseTo(257.8125, 9)
  })
  it('a single is its own value', () => {
    expect(estimate1rm(315, 1)).toBe(315)
  })
  it('refuses to extrapolate outside the rep window', () => {
    expect(estimate1rm(135, 15)).toBeNull()
    expect(estimate1rm(135, 9, 'epley', 8)).toBeNull()
    expect(estimate1rm(135, 9, 'epley', 10)).toBeCloseTo(175.5, 9)
    expect(estimate1rm(135, 0)).toBeNull()
    expect(estimate1rm(0, 5)).toBeNull()
  })
  it('RIR-adjusted: 225 × 5 @ RIR 2 → Epley(225, 7) = 277.5', () => {
    expect(estimate1rmWithRir(225, 5, 2)).toBeCloseTo(277.5, 9)
    expect(estimate1rmWithRir(225, 5, null)).toBeNull()
  })
  it('inverse recovers load', () => {
    expect(loadForReps(262.5, 5, 0, 'epley')).toBeCloseTo(225, 9)
    expect(loadForReps(300, 1)).toBe(300)
  })
  it('RPE/RIR conversion', () => {
    expect(rpeToRir(8)).toBe(2)
    expect(rirToRpe(0)).toBe(10)
  })
})

describe('e1RM properties', () => {
  it('more reps at the same load never lowers the estimate; heavier load never lowers it', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 10, max: 400, noNaN: true }),
        fc.integer({ min: 1, max: 7 }),
        fc.constantFrom('epley' as const, 'brzycki' as const, 'mean' as const),
        (w, r, m) => {
          const a = estimate1rm(w, r, m)!
          const b = estimate1rm(w, r + 1, m)!
          expect(b).toBeGreaterThanOrEqual(a - 1e-9)
          expect(estimate1rm(w * 1.1, r, m)!).toBeGreaterThan(a)
          expect(a).toBeGreaterThanOrEqual(w - 1e-9)
        },
      ),
    )
  })
  it('is unit invariant (scales linearly)', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 10, max: 400, noNaN: true }),
        fc.integer({ min: 1, max: 8 }),
        (w, r) => {
          expect(estimate1rm(w * 0.45359237, r)!).toBeCloseTo(estimate1rm(w, r)! * 0.45359237, 6)
        },
      ),
    )
  })
})

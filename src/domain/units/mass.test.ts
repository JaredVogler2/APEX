import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  KG_PER_LB,
  ceilToStep,
  cleanFloat,
  displayMass,
  floorToStep,
  formatMass,
  formatTrend,
  fromKg,
  massGte,
  roundToStep,
  toKg,
} from './mass'

describe('mass conversion', () => {
  it('uses the exact international pound', () => {
    expect(KG_PER_LB).toBe(0.45359237)
    // 315 lb = 315 × 0.45359237 = 142.88159655 kg (hand-calculated)
    expect(toKg(315, 'lb')).toBeCloseTo(142.88159655, 10)
    // 1000 lb = 453.59237 kg
    expect(toKg(1000, 'lb')).toBeCloseTo(453.59237, 10)
  })

  it('round-trips lb ↔ kg for display', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 2000, noNaN: true }), (lb) => {
        const back = fromKg(toKg(lb, 'lb'), 'lb')
        expect(Math.abs(back - lb)).toBeLessThan(1e-9)
      }),
    )
  })

  it('shows the exact entered value when units match', () => {
    const kg = toKg(315, 'lb')
    expect(displayMass(kg, 'lb', { value: 315, unit: 'lb' })).toBe(315)
    expect(formatMass(kg, 'lb')).toBe('315 lb')
    expect(formatMass(kg, 'kg')).toBe('142.9 kg')
    expect(formatMass(null, 'kg')).toBe('—')
  })

  it('a weekly trend never reads as plus or minus zero', () => {
    expect(formatTrend(0.86, 'lb')).toBe('+1.9 lb/week')
    expect(formatTrend(-0.86, 'kg')).toBe('−0.9 kg/week')
    expect(formatTrend(0.02, 'lb')).toBe('steady')
    expect(formatTrend(-0.02, 'lb')).toBe('steady')
  })

  it('compares with epsilon so 3 × 333.33… style sums do not fail goal checks', () => {
    const total = toKg(315, 'lb') + toKg(405, 'lb') + toKg(280, 'lb')
    expect(massGte(total, toKg(1000, 'lb'))).toBe(true)
  })

  it('rounds to steps without float noise', () => {
    expect(roundToStep(142.88, 2.5)).toBe(142.5)
    expect(floorToStep(229.9, 5)).toBe(225)
    expect(ceilToStep(225.0000000001, 5)).toBe(225)
    expect(cleanFloat(0.1 + 0.2)).toBe(0.3)
    expect(() => roundToStep(1, 0)).toThrow()
  })
})

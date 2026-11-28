import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  cmToFtIn,
  composition,
  compositionSeries,
  ffmi,
  ffmiContext,
  formatHeight,
  ftInToCm,
  leanMassKg,
  navyBodyFatPct,
  normalizedFfmi,
} from './composition'

const LB = 0.45359237

describe('imperial conversions', () => {
  it('converts feet/inches to cm and back', () => {
    expect(ftInToCm(5, 11)).toBeCloseTo(180.34, 9)
    expect(cmToFtIn(180.34)).toEqual({ ft: 5, inch: 11 })
    expect(cmToFtIn(182.88)).toEqual({ ft: 6, inch: 0 })
    expect(cmToFtIn(ftInToCm(5, 11.5))).toEqual({ ft: 5, inch: 11.5 })
    expect(formatHeight(180.34, 'imperial')).toBe('5′11″')
    expect(formatHeight(180.34, 'metric')).toBe('180 cm')
  })
  it('round-trips any height to the nearest half inch', () => {
    fc.assert(
      fc.property(fc.integer({ min: 48 * 2, max: 90 * 2 }), (halfInches) => {
        const totalIn = halfInches / 2
        const { ft, inch } = cmToFtIn(totalIn * 2.54)
        expect(ft * 12 + inch).toBeCloseTo(totalIn, 9)
        expect(inch).toBeGreaterThanOrEqual(0)
        expect(inch).toBeLessThan(12)
      }),
    )
  })
})

describe('FFMI', () => {
  it('golden: 200 lb, 15% body fat, 5′11″', () => {
    const r = composition({ weightKg: 200 * LB, bodyFatPct: 15, heightCm: ftInToCm(5, 11) })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    // lean = 90.718474 × 0.85 = 77.11070 kg; height² = 1.8034² = 3.252252 m²
    expect(r.value.leanKg).toBeCloseTo(77.1107029, 6)
    expect(r.value.fatKg).toBeCloseTo(13.6077711, 6)
    expect(r.value.ffmi).toBeCloseTo(23.70994, 4)
    // normalized: + 6.3 × (1.80 − 1.8034) = −0.02142
    expect(r.value.normalizedFfmi).toBeCloseTo(23.68852, 4)
  })
  it('normalization is zero at 1.80 m and raises shorter athletes', () => {
    expect(normalizedFfmi(22, 180)).toBeCloseTo(22, 12)
    expect(normalizedFfmi(22, 170)).toBeCloseTo(22.63, 12)
    expect(normalizedFfmi(22, 190)).toBeCloseTo(21.37, 12)
  })
  it('rejects implausible inputs instead of guessing', () => {
    expect(composition({ weightKg: 90, bodyFatPct: 15, heightCm: null })).toEqual({ ok: false, error: 'height' })
    expect(composition({ weightKg: 10, bodyFatPct: 15, heightCm: 180 })).toEqual({ ok: false, error: 'weight' })
    expect(composition({ weightKg: 90, bodyFatPct: 80, heightCm: 180 })).toEqual({ ok: false, error: 'bodyFat' })
    expect(composition({ weightKg: 90, bodyFatPct: Number.NaN, heightCm: 180 })).toEqual({ ok: false, error: 'bodyFat' })
  })
  it('properties: lean + fat = weight; FFMI rises with lean mass and falls with height', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 40, max: 200, noNaN: true }),
        fc.double({ min: 4, max: 50, noNaN: true }),
        fc.double({ min: 150, max: 210, noNaN: true }),
        (w, bf, h) => {
          const r = composition({ weightKg: w, bodyFatPct: bf, heightCm: h })
          expect(r.ok).toBe(true)
          if (!r.ok) return
          expect(r.value.leanKg + r.value.fatKg).toBeCloseTo(w, 9)
          expect(ffmi(leanMassKg(w + 1, bf), h)).toBeGreaterThan(r.value.ffmi)
          expect(ffmi(r.value.leanKg, h + 1)).toBeLessThan(r.value.ffmi)
        },
      ),
    )
  })
  it('context text uses population reference points, never grades', () => {
    expect(ffmiContext(18.9, 'male')).toMatch(/About the young-adult men's median/)
    expect(ffmiContext(21.4, 'male')).toMatch(/2\.5 above the young-adult men's median/)
    expect(ffmiContext(24.6, 'male')).toMatch(/reference point, not a hard limit/)
    expect(ffmiContext(16.4, 'female')).toMatch(/1\.0 above the young-adult women's median \(15\.4\)/)
    expect(ffmiContext(24.6, 'female')).not.toMatch(/1995/)
    expect(ffmiContext(20, null)).toMatch(/Set your category/)
  })
})

describe('U.S. Navy tape estimate', () => {
  it('golden values (inches)', () => {
    // 86.010·log10(34 − 15) − 70.041·log10(71) + 36.76 = 17.08
    expect(navyBodyFatPct({ sex: 'male', heightIn: 71, neckIn: 15, waistIn: 34 })).toBe(17.1)
    // 163.205·log10(28 + 38 − 13) − 97.684·log10(65) − 78.387 = 25.93
    expect(navyBodyFatPct({ sex: 'female', heightIn: 65, neckIn: 13, waistIn: 28, hipIn: 38 })).toBe(25.9)
  })
  it('returns null for impossible measurements', () => {
    expect(navyBodyFatPct({ sex: 'male', heightIn: 71, neckIn: 16, waistIn: 15 })).toBeNull()
    expect(navyBodyFatPct({ sex: 'female', heightIn: 65, neckIn: 13, waistIn: 28 })).toBeNull()
    expect(navyBodyFatPct({ sex: 'male', heightIn: 0, neckIn: 15, waistIn: 34 })).toBeNull()
  })
})

describe('composition series', () => {
  const day = 86_400_000
  const E = (id: string, t: number, bf: number, weightKg: number | null = null, muscleMassKg: number | null = null) => ({
    id, localDate: new Date(t).toISOString().slice(0, 10), measuredAt: t, bodyFatPct: bf, weightKg, muscleMassKg, method: 'bia-scale',
  })
  it('uses the entry weight, else the nearest weigh-in within 3 days, never inventing one', () => {
    const t0 = Date.UTC(2026, 10, 1, 7)
    const weighIns = [
      { localDate: '2026-11-01', measuredAt: t0 + 1 * day, kg: 90 },
      { localDate: '2026-11-04', measuredAt: t0 + 4 * day, kg: 91 },
    ]
    const s = compositionSeries([E('c', t0 + 20 * day, 14), E('a', t0, 15, 92), E('b', t0 + 3.5 * day, 16)], weighIns, 180)
    expect(s.map((p) => [p.id, p.weightSource, p.weightKg])).toEqual([
      ['a', 'entry', 92],
      ['b', 'weigh-in', 91],
      ['c', null, null],
    ])
    expect(s[0]!.ffmi).toBeCloseTo((92 * 0.85) / 3.24, 9)
    expect(s[2]!.ffmi).toBeNull()
    expect(s[2]!.bodyFatPct).toBe(14)
  })
  it('without height shows fat/lean mass but no FFMI', () => {
    const s = compositionSeries([E('a', 1, 20, 80, 36)], [], null)
    expect(s[0]).toMatchObject({ fatKg: 16, leanKg: 64, ffmi: null, muscleMassKg: 36 })
  })
})

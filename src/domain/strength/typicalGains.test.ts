import { describe, expect, it } from 'vitest'
import { GAIN_EXPONENT, LEVEL_OF, shareOfYear, typicalPctPerWeek, typicalYear, weeksFor, type GainLift } from './typicalGains'

const LIFTS: GainLift[] = ['total', 'squat', 'bench', 'deadlift']

describe('how fast lifters usually get stronger', () => {
  it('stronger lifters gain less, and the quarters keep their order at every level', () => {
    for (const lift of LIFTS) {
      let before = Infinity
      for (let dots = 100; dots <= 600; dots += 10) {
        const y = typicalYear(dots, lift)
        // A plateau of the data near the top may rise by a hair; it never jumps.
        expect(y.mid).toBeLessThanOrEqual(before + 0.0035)
        expect(y.high).toBeGreaterThan(y.mid)
        expect(y.top).toBeGreaterThan(y.high)
        expect(y.spread).toBeGreaterThan(0)
        before = y.mid
      }
    }
  })
  it('gives the measured numbers at the middle of a group, and nothing beyond the ends', () => {
    expect(typicalYear(325, 'total')).toMatchObject({ mid: 0.078, high: 0.129, top: 0.184 })
    expect(typicalYear(300, 'bench').mid).toBeCloseTo((0.098 + 0.077) / 2, 9)
    expect(typicalYear(50, 'total')).toEqual(typicalYear(175, 'total'))
    expect(typicalYear(700, 'total')).toEqual(typicalYear(525, 'total'))
  })
  it('gains slow down with time, and the way back gives the same weeks', () => {
    expect(shareOfYear(52)).toBe(1)
    expect(shareOfYear(26)).toBeCloseTo(0.5 ** GAIN_EXPONENT, 9)
    expect(shareOfYear(26)).toBeGreaterThan(0.65)
    // Steady within the first quarter, and no jump at its end.
    expect(shareOfYear(4) * 2).toBeCloseTo(shareOfYear(8), 9)
    expect(shareOfYear(13)).toBeCloseTo(shareOfYear(12.9999), 4)
    expect(shareOfYear(0)).toBe(0)
    for (const w of [1, 4, 13, 26, 52, 104]) expect(weeksFor(shareOfYear(w))).toBeCloseTo(w, 6)
    expect(weeksFor(0)).toBe(0)
  })
  it('matches the pace a training level is judged by', () => {
    expect(typicalPctPerWeek(LEVEL_OF.novice)).toBeCloseTo(0.39, 2)
    expect(typicalPctPerWeek(LEVEL_OF.intermediate)).toBeCloseTo(0.25, 2)
    expect(typicalPctPerWeek(LEVEL_OF.advanced)).toBeCloseTo(0.13, 2)
  })
})

import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { warmupDurationSec, warmupRamp } from './warmup'

const round5 = (x: number) => Math.floor(x / 5) * 5
const round2_5 = (x: number) => Math.floor(x / 2.5) * 2.5

describe('warm-up ramp (golden)', () => {
  it('bench 225 × 5: bar, 90, 120, 155 (rounded down to 5 lb)', () => {
    const w = warmupRamp({ working: 225, bar: 45, round: round5, workingReps: 5 })
    // 40% = 90, 55% = 123.75→120, 70% = 157.5→155; 82%+ only for heavy work.
    expect(w.map((s) => [s.load, s.reps])).toEqual([
      [45, 8],
      [90, 5],
      [120, 3],
      [155, 2],
    ])
  })
  it('heavy single adds closer singles', () => {
    // 40% 126→125, 55% 173.25→170, 70% 220.5→220, 82% 258.3→255, 90% 283.5→280
    const w = warmupRamp({ working: 315, bar: 45, round: round5, workingReps: 1, heavy: true })
    expect(w.map((s) => s.load)).toEqual([45, 125, 170, 220, 255, 280])
  })
  it('trims the lightest steps first when capped', () => {
    const w = warmupRamp({
      working: 315,
      bar: 45,
      round: round5,
      workingReps: 1,
      heavy: true,
      maxSets: 4,
    })
    expect(w.map((s) => s.load)).toEqual([45, 220, 255, 280])
  })
  it('light working weight needs few steps', () => {
    expect(
      warmupRamp({ working: 65, bar: 45, round: round5, workingReps: 8 }).map((s) => s.load),
    ).toEqual([45])
    expect(warmupRamp({ working: 45, bar: 45, round: round5, workingReps: 8 })).toEqual([])
  })
  it('dumbbells get feeder sets only', () => {
    expect(
      warmupRamp({ working: 80, bar: null, round: round5, workingReps: 8 }).map((s) => [
        s.load,
        s.reps,
      ]),
    ).toEqual([
      [40, 8],
      [60, 3],
    ])
  })
  it('estimates duration', () => {
    expect(warmupDurationSec([{ load: 45, reps: 8, pct: 0.2, restSec: 45 }])).toBe(69)
  })
})

describe('warm-up ramp (properties)', () => {
  it('strictly increasing, below working load, capped', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 20, max: 400, noNaN: true }),
        fc.boolean(),
        fc.integer({ min: 1, max: 6 }),
        (working, heavy, maxSets) => {
          const w = warmupRamp({
            working,
            bar: 20,
            round: round2_5,
            workingReps: 3,
            heavy,
            maxSets,
          })
          expect(w.length).toBeLessThanOrEqual(maxSets)
          for (let i = 0; i < w.length; i++) {
            expect(w[i]!.load).toBeLessThan(working)
            if (i > 0) expect(w[i]!.load).toBeGreaterThan(w[i - 1]!.load)
          }
        },
      ),
    )
  })
})

import { describe, expect, it } from 'vitest'
import { toKg } from '../units/mass'
import { shortSets, summarize } from './setText'
import type { PlannedSetLike } from './state'

const set = (over: Partial<PlannedSetLike> = {}): PlannedSetLike => ({
  setType: 'working', targetReps: 5, targetRepsMax: null, targetLoadKg: null, targetRir: null, targetDurationSec: null, restSec: 120, tempo: null, side: 'both', ...over,
})
const lb = (n: number) => toKg(n, 'lb')
const times = (n: number, s: PlannedSetLike) => Array.from({ length: n }, () => s)

describe('planned sets as text', () => {
  const bench = [
    ...times(4, set({ setType: 'warmup', targetReps: 3, targetLoadKg: lb(95) })),
    set({ setType: 'top', targetReps: 3, targetLoadKg: lb(190), targetRir: 2 }),
    ...times(3, set({ setType: 'backoff', targetLoadKg: lb(170), targetRir: 3 })),
  ]

  it('lists every group on the plan', () => {
    expect(summarize(bench, 'lb')).toEqual(['Warm-up × 4', 'Top 1 × 3 @ 190 lb · RIR 2', 'Back-off 3 × 5 @ 170 lb · RIR 3'])
  })

  it('fits the work sets on one line', () => {
    expect(shortSets(bench, 'lb')).toBe('1 × 3 @ 190 lb, 3 × 5 @ 170 lb')
    expect(shortSets(times(2, set({ targetReps: 8, targetRepsMax: 12, targetLoadKg: lb(50) })), 'lb')).toBe('2 × 8–12 @ 50 lb')
    expect(shortSets(times(2, set({ setType: 'timed', targetReps: null, targetDurationSec: 35 })), 'lb')).toBe('2 × 35 s')
    // No weight yet: nothing is made up.
    expect(shortSets(times(3, set()), 'lb')).toBe('3 × 5')
  })

  it('says how hard each group is when asked, and keeps half a kilo', () => {
    expect(shortSets(bench, 'lb', { effort: true })).toBe('1 × 3 @ 190 lb (RIR 2), 3 × 5 @ 170 lb (RIR 3)')
    expect(shortSets(times(3, set({ targetLoadKg: 62.5, targetRir: 2 })), 'kg', { effort: true })).toBe('3 × 5 @ 62.5 kg (RIR 2)')
  })

  it('counts sides once, and names the side that gets more', () => {
    const [left, right] = [set({ side: 'left', targetReps: 10, targetLoadKg: lb(45) }), set({ side: 'right', targetReps: 10, targetLoadKg: lb(45) })]
    expect(shortSets([left, right, left, right], 'lb')).toBe('2 × 10 each side @ 45 lb')
    expect(shortSets([left, right, left, right, left], 'lb')).toBe('3 × 10 left and 2 × 10 right @ 45 lb')
  })
})

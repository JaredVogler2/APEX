import { describe, expect, it } from 'vitest'
import { durationBreakdown, workSummary, type ReviewSet } from './review'

const R = (id: string, slotId: string, at: number, over: Partial<ReviewSet> = {}): ReviewSet => ({
  id,
  slotId,
  exerciseId: slotId,
  setType: 'working',
  loadKg: 100,
  reps: 5,
  rir: 2,
  rpe: null,
  completed: true,
  completedAt: at,
  key: slotId,
  countsVolume: true,
  ...over,
})

describe('session review', () => {
  it('derives blocks and transitions from measured timestamps', () => {
    const t0 = 0
    const sets = [
      R('1', 'a', 400_000),
      R('2', 'a', 600_000),
      R('3', 'b', 780_000),
      R('4', 'b', 900_000),
    ]
    const d = durationBreakdown(t0, 1_000_000, 1000, sets)
    expect(d.untilFirstSetSec).toBe(400)
    expect(d.blocks.map((b) => [b.exerciseId, b.sets, b.spanSec])).toEqual([
      ['a', 2, 200],
      ['b', 2, 120],
    ])
    expect(d.transitionsSec).toBe(180)
    expect(d.afterLastSetSec).toBe(100)
  })
  it('counts hard sets and volume per comparable key only', () => {
    const s = workSummary([
      R('1', 'a', 1, { rir: 1 }),
      R('2', 'a', 2, { rir: 4 }),
      R('3', 'a', 3, { rir: null, rpe: 8 }),
      R('4', 'a', 4, { rir: null }),
      R('5', 'a', 5, { setType: 'warmup' }),
      R('6', 'b', 6, { countsVolume: false }),
    ])
    expect(s).toMatchObject({ totalSets: 6, workSets: 5, hardSets: 3, effortUnknown: 1 })
    expect(s.volumeByKey).toEqual({ a: 2000 })
  })
})

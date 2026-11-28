import { describe, expect, it } from 'vitest'
import { estimateItem, estimateSession, setWorkSec } from './timeModel'

describe('time model (golden)', () => {
  it('counts setup, work and rest between sets (not after the last)', () => {
    // Bench: setup 120 s; 3 × 5 reps @ 3.5 s/rep = 17.5 s each; 2 rests × 180 s.
    const item = estimateItem({
      setupSec: 120,
      secPerRep: 3.5,
      sets: [1, 2, 3].map(() => ({ reps: 5, durationSec: null, restSec: 180 })),
    })
    expect(item).toEqual({ setup: 120, work: 52.5, rest: 360, total: 532.5 })
  })
  it('timed holds use their duration; tempo overrides sec/rep', () => {
    expect(setWorkSec({ reps: null, durationSec: 30, restSec: 60 }, 1)).toBe(30)
    expect(
      setWorkSec(
        {
          reps: 5,
          durationSec: null,
          restSec: 60,
          tempo: { ecc: 3, pauseBottom: 1, con: 1, pauseTop: 0 },
        },
        3,
      ),
    ).toBe(25)
  })
  it('unilateral sets double work and add a side switch', () => {
    const one = estimateItem({
      setupSec: 30,
      secPerRep: 3,
      sets: [{ reps: 10, durationSec: null, restSec: 60 }],
      perSide: true,
    })
    expect(one.work).toBe(70)
  })
  it('adds general warm-up and a buffer of at least 60 s', () => {
    const s = estimateSession([
      { setupSec: 60, secPerRep: 3, sets: [{ reps: 10, durationSec: null, restSec: 90 }] },
    ])
    // 240 warm-up + 60 setup + 30 work + 0 rest = 330 → buffer max(60, 16.5) = 60 → 390
    expect(s.total).toBe(390)
    expect(estimateSession([]).total).toBe(0)
  })
})

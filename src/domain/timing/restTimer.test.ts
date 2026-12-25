import { describe, expect, it } from 'vitest'
import { adjustRest, elapsedRestSec, remainingSec, restProgress, startRest } from './restTimer'

describe('rest timer', () => {
  const t0 = 1_800_000_000_000
  it('is deadline based and survives arbitrary gaps (reload, lock)', () => {
    const t = startRest(t0, 180, 'set-1')
    expect(remainingSec(t, t0)).toBe(180)
    expect(remainingSec(t, t0 + 61_000)).toBe(119)
    // After 10 minutes "asleep", it reports overtime rather than a stale countdown.
    expect(remainingSec(t, t0 + 600_000)).toBe(-420)
    expect(elapsedRestSec(t, t0 + 600_000)).toBe(600)
    expect(restProgress(t, t0 + 90_000)).toBe(0.5)
  })
  it('adjusts by ±15 s without going before now', () => {
    const t = startRest(t0, 60, null)
    expect(adjustRest(t, 15, t0).durationSec).toBe(75)
    const later = t0 + 50_000
    expect(remainingSec(adjustRest(t, -30, later), later)).toBe(0)
  })
  it('counts more time from now once the rest is over, and has nothing left to take away', () => {
    const t = startRest(t0, 60, 'set-1')
    const later = t0 + 150_000
    const more = adjustRest(t, 15, later)
    expect(remainingSec(more, later)).toBe(15)
    expect(restProgress(more, later)).toBe(0)
    expect(more.afterSetId).toBe('set-1')
    expect(adjustRest(t, -15, later)).toBe(t)
  })
  it('caps duration', () => {
    expect(startRest(t0, 99999, null).durationSec).toBe(1800)
  })
})

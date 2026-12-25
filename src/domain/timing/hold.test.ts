import { describe, expect, it } from 'vitest'
import { heldSec, holdClock } from './hold'

describe('timed holds', () => {
  const t = 1_000_000

  it('counts down first, then up from the moment the hold starts', () => {
    expect(holdClock(null, t)).toEqual({ phase: 'idle', lead: 0, elapsed: 0 })
    expect(holdClock(t + 5000, t)).toEqual({ phase: 'ready', lead: 5, elapsed: 0 })
    expect(holdClock(t + 5000, t + 4200)).toEqual({ phase: 'ready', lead: 1, elapsed: 0 })
    expect(holdClock(t + 5000, t + 5000)).toEqual({ phase: 'running', lead: 0, elapsed: 0 })
    expect(holdClock(t + 5000, t + 35_500)).toEqual({ phase: 'running', lead: 0, elapsed: 30.5 })
  })

  it('leaves the time to get into position out of the logged seconds', () => {
    expect(heldSec(t + 5000, t + 35_249)).toBe(30.2)
    expect(heldSec(t, t)).toBe(0)
    expect(heldSec(t + 5000, t)).toBe(0)
  })
})

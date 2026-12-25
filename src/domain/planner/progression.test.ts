import { describe, expect, it } from 'vitest'
import { holdTarget, topTarget, type HoldInput, type LastSet, type TargetInput } from './progression'
import { SCHEMES } from './templates'

const INC = 2.5
const last = (over: Partial<LastSet> = {}): LastSet => ({ loadKg: 100, reps: 3, rir: 2, missed: false, plannedRir: 2, cleanSessions: 1, missedSessions: 0, ...over })
const run = (over: Partial<TargetInput> = {}) =>
  topTarget({
    strategy: 'top-set-backoff', scheme: SCHEMES.heavy, e1rmKg: 116, baseline: null, last: last(), incrementKg: INC,
    hold: false, maxLoadKg: null, readinessLow: false, phase: 'build', daysSinceTrained: 4, ...over,
  })

describe('top and straight sets follow the log', () => {
  it('goes up after a set that went to plan, by one jump', () => {
    expect(run()).toMatchObject({ loadKg: 102.5, change: 'up' })
  })
  it('takes a bigger step when it was easier than planned, never more than 5%', () => {
    const t = run({ last: last({ rir: 5 }) })
    expect(t.loadKg).toBe(105)
    expect(t.reasons.join(' ')).toMatch(/Easier than planned/)
  })
  it('repeats the weight when it was a little harder, and steps down when it was much harder', () => {
    expect(run({ last: last({ rir: 1 }) })).toMatchObject({ loadKg: 100, change: 'same' })
    const hard = run({ last: last({ rir: 0 }) })
    expect(hard).toMatchObject({ loadKg: 97.5, change: 'down' })
    expect(hard.reasons.join(' ')).toMatch(/harder than planned/)
  })
  it('steps down when it was a little harder two sessions in a row, except for beginners', () => {
    const twice = run({ last: last({ rir: 1, harderSessions: 2 }) })
    expect(twice).toMatchObject({ loadKg: 97.5, change: 'down' })
    expect(twice.reasons.join(' ')).toMatch(/Harder than planned two sessions in a row: one step lighter/)
    expect(run({ strategy: 'linear', scheme: SCHEMES.light, last: last({ reps: 5, rir: 2, plannedRir: 3, harderSessions: 2 }) })).toMatchObject({ loadKg: 100, change: 'same' })
  })
  it('asks for a second clean session when reps left were not logged', () => {
    expect(run({ last: last({ rir: null }) })).toMatchObject({ loadKg: 100, change: 'same' })
    expect(run({ last: last({ rir: null }) }).reasons.join(' ')).toMatch(/Log reps left/)
    expect(run({ last: last({ rir: null, cleanSessions: 2 }) })).toMatchObject({ loadKg: 102.5, change: 'up' })
  })
  it('lets a beginner retry a missed weight once, then backs off about 10%', () => {
    const beginner = { strategy: 'linear', scheme: SCHEMES.light } as const
    expect(run({ ...beginner, last: last({ reps: 4, missed: true, missedSessions: 1 }) })).toMatchObject({ loadKg: 100 })
    expect(run({ ...beginner, last: last({ reps: 4, missed: true, missedSessions: 2 }) })).toMatchObject({ loadKg: 90, change: 'down' })
  })
  it('returns to the weight that was completed in the same session as a miss', () => {
    expect(run({ last: last({ missed: true, reps: 2, cleanLoadKg: 97.5 }) }).loadKg).toBe(97.5)
    expect(run({ last: last({ missed: true, reps: 2, cleanLoadKg: 80 }) }).loadKg).toBe(95)
  })
  it('starts lighter after a break and does not add weight after two quiet weeks', () => {
    expect(run({ daysSinceTrained: 15 })).toMatchObject({ loadKg: 100, change: 'same' })
    expect(run({ daysSinceTrained: 25 })).toMatchObject({ loadKg: 95, change: 'down' })
    expect(run({ daysSinceTrained: 50 })).toMatchObject({ loadKg: 90, change: 'down' })
  })
  it('never steps up on a lighter day, after a hard light session, or on a hold', () => {
    expect(run({ phase: 'review' }).loadKg).toBeLessThan(100)
    expect(run({ readinessLow: true }).loadKg).toBeLessThan(100)
    expect(run({ last: last({ lighterSessionWasHard: true }) }).loadKg).toBe(100)
    expect(run({ hold: true }).loadKg).toBe(100)
  })
  it('repeats an odd weight exactly instead of rounding it down', () => {
    expect(run({ last: last({ loadKg: 101.3, rir: 1 }) }).loadKg).toBe(101.3)
  })
  it('gives a reason for every single lighter weight (all combinations)', () => {
    const reasons = /Lighter week|Low readiness|Missed reps|harder than planned|since you trained|Capped/
    let checked = 0
    for (const strategy of ['linear', 'double-progression', 'top-set-backoff', 'undulating'] as const)
      for (const scheme of Object.values(SCHEMES))
        for (const rir of [null, 0, 1, 2, 3, 4, 6])
          for (const missed of [false, true])
            for (const streak of [1, 2, 4])
              for (const phase of ['build', 'review'] as const)
                for (const readinessLow of [false, true])
                  for (const daysSinceTrained of [2, 16, 30, 60])
                    for (const load of [5, 22.5, 60, 181.4]) {
                      const reps = scheme.top?.reps ?? scheme.straight!.reps
                      const t = run({ strategy, scheme, phase, readinessLow, daysSinceTrained, last: last({ loadKg: load, reps: missed ? reps - 1 : reps, rir, missed, cleanSessions: missed ? 0 : streak, missedSessions: missed ? streak : 0 }) })
                      checked++
                      expect(t.loadKg).not.toBeNull()
                      if (t.loadKg! < load - 1e-6) expect(t.reasons.join(' ')).toMatch(reasons)
                      if (t.loadKg! > load + 1e-6) expect(t.loadKg! <= load * 1.05 + 1e-6 || t.loadKg! <= load + INC + 1e-6).toBe(true)
                      expect(t.change).toBe(t.loadKg! > load + 1e-6 ? 'up' : t.loadKg! < load - 1e-6 ? 'down' : 'same')
                    }
    expect(checked).toBeGreaterThan(15_000)
  })
})

describe('accessories add reps, then weight', () => {
  const accessory = (l: Partial<LastSet>, over: Partial<TargetInput> = {}) =>
    run({ strategy: 'double-progression', scheme: SCHEMES.accessory, repRange: [8, 12], last: last({ loadKg: 60, reps: 10, ...l }), ...over })
  it('keeps the weight and aims for one more rep', () => {
    const t = accessory({})
    expect(t).toMatchObject({ loadKg: 60, change: 'same', repsMax: 12 })
    expect(t.reasons.join(' ')).toMatch(/aim for 11/)
  })
  it('adds the smallest jump once every set reaches the top of the range', () => {
    expect(accessory({ reps: 12 })).toMatchObject({ loadKg: 62.5, change: 'up' })
  })
  it('stretches the rep range before a big jump on light dumbbells', () => {
    const t = accessory({ loadKg: 5, reps: 12 })
    expect(t).toMatchObject({ loadKg: 5, change: 'same' })
    expect(t.repsMax).toBeGreaterThan(12)
    expect(t.repsMax).toBeLessThanOrEqual(20)
    expect(accessory({ loadKg: 5, reps: 20 })).toMatchObject({ loadKg: 7.5, change: 'up' })
  })
  it('does not halve a light dumbbell in a lighter week', () => {
    expect(accessory({ loadKg: 5 }, { phase: 'review' }).loadKg).toBe(5)
  })
  it('talks about reps, not weight, for body-weight work', () => {
    const t = run({ strategy: 'double-progression', scheme: SCHEMES.accessory, repRange: [8, 12], last: null, e1rmKg: null, unloaded: 'other' })
    expect(t.loadKg).toBeNull()
    expect(t.reasons.join(' ')).not.toMatch(/weight/i)
  })
})

describe('holds and carries', () => {
  const hold = (over: Partial<HoldInput> = {}) =>
    holdTarget({ range: [30, 45], last: null, loadable: true, incrementKg: 5, hold: false, easier: false, ...over })
  const did = (sec: number, over = {}) => ({ durationSec: sec, loadKg: null, plannedSec: sec, completed: true, painScore: null, ...over })
  it('adds five seconds at a time, then weight', () => {
    expect(hold()).toMatchObject({ durationSec: 30, change: 'new' })
    expect(hold({ last: did(30) })).toMatchObject({ durationSec: 35, change: 'up' })
    expect(hold({ last: did(45) })).toMatchObject({ durationSec: 30, loadKg: 5, change: 'up' })
    expect(hold({ last: did(45), loadable: false })).toMatchObject({ durationSec: 45, change: 'same' })
  })
  it('does not progress after pain, a short hold, a hold rule or on an easier day', () => {
    expect(hold({ last: did(35, { painScore: 5 }) })).toMatchObject({ durationSec: 35, change: 'same' })
    expect(hold({ last: did(25, { plannedSec: 35 }) })).toMatchObject({ durationSec: 30, change: 'same' })
    expect(hold({ last: did(35), hold: true })).toMatchObject({ durationSec: 35, change: 'same' })
    expect(hold({ last: did(35), easier: true })).toMatchObject({ durationSec: 35, change: 'same' })
  })
})

import { describe, expect, it } from 'vitest'
import { addDays } from '../time/time'
import { lastHold, lastWork, planningEstimate, trainingHistory, type LoggedWork } from './history'

const DAY = '2026-06-01'
let n = 0
/** One logged set, `daysAgo` before DAY. Fabricated numbers. */
function set(daysAgo: number, over: Partial<LoggedWork> & { plan?: [reps: number, rir: number, max?: number] } = {}): LoggedWork {
  const { plan, ...rest } = over
  n++
  return {
    sessionId: `s${daysAgo}`,
    localDate: addDays(DAY, -daysAgo),
    completedAt: Date.parse(`${addDays(DAY, -daysAgo)}T18:00:00Z`) + n,
    exerciseId: 'bench-press',
    setType: 'top',
    loadKg: 100,
    reps: 5,
    durationSec: null,
    rir: null,
    rpe: null,
    completed: true,
    failedReps: null,
    planned: plan ? { targetReps: plan[0], targetRir: plan[1], targetRepsMax: plan[2] ?? null, targetDurationSec: null } : null,
    ...rest,
  }
}

describe('last comparable work', () => {
  it('ignores back-offs, warm-ups and drop sets', () => {
    const sets = [set(3, { plan: [5, 2] }), set(3, { setType: 'backoff', loadKg: 90 }), set(3, { setType: 'warmup', loadKg: 60 }), set(3, { setType: 'drop', loadKg: 70 })]
    expect(lastWork(sets, 5, DAY)?.loadKg).toBe(100)
  })

  it('judges a session by its weakest set at the heaviest weight', () => {
    const sets = [set(3, { setType: 'working', reps: 5, rir: 3 }), set(3, { setType: 'working', reps: 5, rir: 1 })]
    expect(lastWork(sets, 5, DAY)).toMatchObject({ loadKg: 100, reps: 5, rir: 1, missed: false })
  })

  it('prefers sets planned for exactly these reps over a nearby top set', () => {
    const sets = [set(2, { plan: [5, 2], loadKg: 105 }), set(6, { plan: [6, 2], setType: 'working', reps: 6, loadKg: 95 })]
    expect(lastWork(sets, 6, DAY, { rir: 2 })?.loadKg).toBe(95)
    expect(lastWork(sets.slice(0, 1), 6, DAY, { rir: 2 })?.loadKg).toBe(105)
  })

  it('does not treat a lighter planned session as the new normal', () => {
    const sets = [set(2, { plan: [5, 3], loadKg: 95, rir: 3 }), set(9, { plan: [5, 2], loadKg: 100, rir: 2 })]
    expect(lastWork(sets, 5, DAY, { rir: 2 })).toMatchObject({ loadKg: 100 })
    const hard = [set(2, { plan: [5, 3], loadKg: 95, rir: 0 }), set(9, { plan: [5, 2], loadKg: 100, rir: 2 })]
    expect(lastWork(hard, 5, DAY, { rir: 2 })?.lighterSessionWasHard).toBe(true)
  })

  it('counts clean and missed sessions in a row at the same weight', () => {
    const clean = [set(2, { plan: [5, 2] }), set(5, { plan: [5, 2] }), set(8, { plan: [5, 2], loadKg: 97.5 })]
    expect(lastWork(clean, 5, DAY, { rir: 2 })?.cleanSessions).toBe(2)
    const missed = [set(2, { plan: [5, 2], reps: 3, completed: false }), set(5, { plan: [5, 2], reps: 4, completed: false })]
    expect(lastWork(missed, 5, DAY, { rir: 2 })).toMatchObject({ missed: true, missedSessions: 2, cleanSessions: 0 })
  })

  it('forgets work older than six weeks', () => {
    expect(lastWork([set(43, { plan: [5, 2] })], 5, DAY)).toBeNull()
  })

  it('goes on from the sets of five after a day the athlete did a heavy single instead', () => {
    const plan = (kg: number) => ({ targetReps: 5, targetRir: 2, targetRepsMax: null, targetDurationSec: null, targetLoadKg: kg })
    const sets = [set(3, { loadKg: 120, reps: 1, rir: 1, planned: plan(102.5) }), set(7, { rir: 2, planned: plan(100) })]
    expect(lastWork(sets, 5, DAY, { rir: 2 })).toMatchObject({ loadKg: 100, reps: 5, missed: false })
    // The single is still the best sign of a max there is.
    expect(planningEstimate(sets, DAY)).toBeCloseTo(120 * (1 + 2 / 30), 5)
    // It does steer the next single.
    expect(lastWork(sets, 1, DAY)).toMatchObject({ loadKg: 120, reps: 1 })
  })

  it('keeps each side separate for one-sided exercises', () => {
    const sets = [set(3, { side: 'left', loadKg: 20 }), set(3, { side: 'right', loadKg: 30 })]
    expect(lastWork(sets, 5, DAY, { side: 'left' })?.loadKg).toBe(20)
    expect(lastWork(sets, 5, DAY, { side: 'right' })?.loadKg).toBe(30)
  })
})

describe('planning estimate', () => {
  it('counts reps left, so following the plan never lowers it', () => {
    const easy = planningEstimate([set(3, { reps: 3, rir: 2, plan: [3, 2] })], DAY)!
    const allOut = planningEstimate([set(3, { reps: 3, rir: 0, plan: [3, 2] })], DAY)!
    expect(easy).toBeGreaterThan(allOut)
    expect(easy).toBeCloseTo(100 * (1 + 5 / 30), 5)
  })
  it('assumes a clean set with blank effort went as planned, and a miss had nothing left', () => {
    expect(planningEstimate([set(3, { reps: 3, plan: [3, 2] })], DAY)).toBeCloseTo(100 * (1 + 5 / 30), 5)
    expect(planningEstimate([set(3, { reps: 2, plan: [3, 2], completed: false })], DAY)).toBeCloseTo(100 * (1 + 2 / 30), 5)
  })
  it('drops to the newest session after a miss, and ignores anything older than eight weeks', () => {
    const sets = [set(2, { loadKg: 90, reps: 2, plan: [3, 2], completed: false }), set(9, { loadKg: 110, reps: 5, rir: 2 })]
    expect(planningEstimate(sets, DAY)).toBeCloseTo(90 * (1 + 2 / 30), 5)
    expect(planningEstimate([set(57)], DAY)).toBeNull()
  })
  it('never trusts a huge reserve or a very high-rep set', () => {
    expect(planningEstimate([set(1, { reps: 3, rir: 10 })], DAY)).toBeCloseTo(100 * (1 + 8 / 30), 5)
    expect(planningEstimate([set(1, { reps: 25 })], DAY)).toBeCloseTo(100 * (1 + 12 / 30), 5)
  })
})

describe('training history', () => {
  it('uses the shortest hold of the last session that has one', () => {
    const hold = (daysAgo: number, sec: number) => set(daysAgo, { setType: 'timed', exerciseId: 'plank', loadKg: null, reps: null, durationSec: sec })
    expect(lastHold([hold(2, 40), hold(2, 35), hold(9, 60)], DAY)).toMatchObject({ durationSec: 35, loadKg: null, completed: true })
  })
  it('counts days since any version of a competition lift was trained', () => {
    const h = trainingHistory([set(4, { exerciseId: 'paused-bench' }), set(20)], DAY)
    expect(h.daysSinceTrained('bench-press')).toBe(4)
    expect(h.daysSinceTrained('deadlift')).toBeNull()
  })
  it('never estimates a max for body-weight or band work', () => {
    expect(trainingHistory([set(2, { exerciseId: 'pull-up', loadKg: 0, reps: 8 })], DAY).estimateKg('pull-up')).toBeNull()
  })
  it('knows the rest before and since the work a weight comes from', () => {
    const plan = { plan: [5, 2] as [number, number], rir: 2 }
    // Every three weeks, with a light day in between that is no comparable work.
    const h = trainingHistory([set(21, plan), set(42, plan), set(9, { exerciseId: 'paused-bench', reps: 8 })], DAY)
    expect(h.lastSet('bench-press', 5, { rir: 2 })).toMatchObject({ loadKg: 100, daysBefore: 21, restSince: 12 })
    expect(trainingHistory([set(30, plan)], DAY).lastSet('bench-press', 5, { rir: 2 })).toMatchObject({ daysBefore: null, restSince: 30 })
  })
  it('answers for one side from its own sets', () => {
    const row = (daysAgo: number, side: 'left' | 'right', loadKg: number, reps = 8) => set(daysAgo, { exerciseId: 'db-row', setType: 'working', side, loadKg, reps, rir: 2 })
    const h = trainingHistory([row(50, 'left', 20), row(5, 'right', 30), row(12, 'right', 27.5)], DAY)
    expect(h.estimateKg('db-row', 'left')).toBeCloseTo(20 * (1 + 10 / 30), 5)
    expect(h.estimateKg('db-row', 'right')).toBeCloseTo(30 * (1 + 10 / 30), 5)
    expect([h.daysSinceTrained('db-row', 'left'), h.daysSinceTrained('db-row', 'right'), h.daysSinceTrained('db-row')]).toEqual([50, 5, 5])
    expect(h.newestWork('db-row', 'right')).toEqual({ showedKg: 30 * (1 + 10 / 30), daysBefore: 7, restSince: 5, heaviestKg: 30 })
  })
  it('takes no strength from a newest workout that missed its reps', () => {
    const missed = set(4, { reps: 3, rir: 0, planned: { targetReps: 5, targetRir: 2, targetRepsMax: null, targetDurationSec: null, targetLoadKg: 100 } })
    const h = trainingHistory([missed, set(11, { plan: [5, 2], loadKg: 102.5 })], DAY)
    expect(h.newestWork('bench-press')).toMatchObject({ showedKg: null, heaviestKg: 102.5, daysBefore: 7, restSince: 4 })
    expect(h.newestWork('deadlift')).toBeNull()
  })
  it('does not look into the future', () => {
    expect(trainingHistory([set(-1)], DAY).daysSinceTrained('bench-press')).toBeNull()
  })
})

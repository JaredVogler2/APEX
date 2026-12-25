import { describe, expect, it } from 'vitest'
import { getExercise } from '../catalog/catalog'
import { comparableKey } from '../lifts/comparable'
import {
  activeElapsedSec,
  initialDraft,
  isPaused,
  lastComparableSet,
  nextOpenSlot,
  setBefore,
  remainingPlanSec,
  restLeft,
  slotProgress,
  type LoggedSetLike,
  type PlannedSetLike,
  type SlotLike,
} from './state'

const P = (over: Partial<PlannedSetLike> = {}): PlannedSetLike => ({
  setType: 'working',
  targetReps: 5,
  targetRepsMax: null,
  targetLoadKg: null,
  targetRir: 2,
  targetDurationSec: null,
  restSec: 180,
  tempo: null,
  side: 'both',
  ...over,
})
const slot = (id: string, order: number, n: number, over: Partial<SlotLike> = {}): SlotLike => ({
  id,
  exerciseId: 'bench-press',
  order,
  status: 'pending',
  prescription: Array.from({ length: n }, () => P()),
  role: 'main',
  ...over,
})
const logged = (slotId: string, over: Partial<LoggedSetLike> = {}): LoggedSetLike => ({
  id: Math.random().toString(36),
  slotId,
  exerciseId: 'bench-press',
  setType: 'working',
  side: 'both',
  loadKg: 100,
  reps: 5,
  durationSec: null,
  rir: 2,
  completed: true,
  completedAt: 1,
  ...over,
})

describe('session state', () => {
  it('tracks per-slot progress and the next planned set', () => {
    const s = slot('a', 0, 3)
    expect(slotProgress(s, [logged('a')])).toMatchObject({
      logged: 1,
      planned: 3,
      nextIndex: 1,
      complete: false,
    })
    expect(slotProgress(s, [logged('a'), logged('a'), logged('a')])).toMatchObject({
      nextIndex: null,
      complete: true,
    })
  })

  it('finds the next open slot, wrapping to earlier unfinished ones', () => {
    const slots = [slot('a', 0, 1), slot('b', 1, 1), slot('c', 2, 1, { status: 'skipped' })]
    expect(nextOpenSlot(slots, [logged('a')], 'a')?.id).toBe('b')
    expect(nextOpenSlot(slots, [logged('b')], 'b')?.id).toBe('a')
    expect(nextOpenSlot(slots, [logged('a'), logged('b')], 'b')).toBeNull()
  })

  it('excludes paused time from elapsed time', () => {
    const t0 = 1_000_000
    expect(activeElapsedSec(t0, [{ start: t0 + 60_000, end: t0 + 120_000 }], t0 + 600_000)).toBe(
      540,
    )
    expect(activeElapsedSec(t0, [{ start: t0 + 60_000, end: null }], t0 + 600_000)).toBe(60)
    expect(activeElapsedSec(t0, [{ start: t0 + 60_000, end: null }], t0 + 59_500)).toBe(60)
    expect(isPaused([{ end: null }])).toBe(true)
  })

  it('estimates remaining planned time without the general warm-up', () => {
    // Bench, 2 sets left of 3: no setup (started), work 2 × 17.5 = 35, one rest 180 → 215 + round(5% = 10.75) = 226
    const sec = remainingPlanSec([slot('a', 0, 3)], [logged('a')], getExercise)
    expect(sec).toBe(226)
    expect(remainingPlanSec([slot('a', 0, 1)], [logged('a')], getExercise)).toBe(0)
  })

  it('chooses initial values by trust order and never invents loads', () => {
    const toUnit = (kg: number) => kg / 0.45359237
    const roundDown = (v: number) => Math.floor(v / 5) * 5
    expect(
      initialDraft({
        planned: P({ targetLoadKg: 102.0582833 }),
        lastInSession: null,
        lastComparable: null,
        baseline: null,
        toUnit,
        roundDown,
      }),
    ).toMatchObject({ load: 225, source: 'plan' })
    expect(
      initialDraft({
        planned: P(),
        lastInSession: logged('a', { loadKg: 100 }),
        lastComparable: null,
        baseline: null,
        toUnit,
        roundDown,
      }).source,
    ).toBe('this-session')
    expect(
      initialDraft({
        planned: null,
        lastInSession: null,
        lastComparable: logged('x', { loadKg: 90 }),
        baseline: null,
        toUnit,
        roundDown,
      }).source,
    ).toBe('last-time')
    // Baseline 245 × 5 → e1RM 285.83; 5 reps @ RIR 2 → 285.83/(1+7/30) = 231.8 → 230 (round down)
    const b = initialDraft({
      planned: P(),
      lastInSession: null,
      lastComparable: null,
      baseline: { loadKg: 245 * 0.45359237, reps: 5 },
      toUnit,
      roundDown,
    })
    expect(b).toMatchObject({ load: 230, source: 'baseline' })
    expect(
      initialDraft({
        planned: P(),
        lastInSession: null,
        lastComparable: null,
        baseline: null,
        toUnit,
        roundDown,
      }),
    ).toMatchObject({ load: null, source: 'none' })
  })

  it('a first workout goes on from what was just lifted', () => {
    const kg = (v: number) => v
    const draft = (planned: Partial<PlannedSetLike>, last: Partial<LoggedSetLike>) =>
      initialDraft({ planned: P(planned), lastInSession: logged('a', last), lastComparable: null, baseline: null, toUnit: kg, roundDown: (v) => Math.floor(v / 2.5) * 2.5 })
    // The last warm-up is where the first work set starts.
    expect(draft({ setType: 'top' }, { setType: 'warmup', loadKg: 60, reps: 3, rir: null })).toMatchObject({ load: 60, source: 'this-session' })
    // 80 × 5 with 1 left shows about 96; five reps with three left is then 75.8.
    expect(draft({ setType: 'backoff', targetRir: 3 }, { setType: 'top', loadKg: 80, reps: 5, rir: 1 })).toMatchObject({ load: 75, source: 'this-session' })
    // An easy first set never plans a heavier one by itself.
    expect(draft({ setType: 'backoff', targetRir: 3 }, { setType: 'top', loadKg: 80, reps: 5, rir: 6 })).toMatchObject({ load: 80 })
  })

  it('a weight the athlete changed stays for the other sets planned at that weight', () => {
    const at = (planned: Partial<PlannedSetLike>, last: Partial<LoggedSetLike>) =>
      initialDraft({ planned: P(planned), lastInSession: logged('a', last), lastComparable: null, baseline: null, toUnit: (v) => v, roundDown: (v) => Math.floor(v / 2.5) * 2.5 })
    const was = { planned: { targetLoadKg: 100, targetReps: 5, targetRir: 2 } }
    expect(at({ targetLoadKg: 100 }, { ...was, loadKg: 95 })).toMatchObject({ load: 95, source: 'this-session' })
    expect(at({ targetLoadKg: 100 }, { ...was, loadKg: 105 })).toMatchObject({ load: 105 })
    expect(at({ targetLoadKg: 100 }, { ...was, loadKg: 100 })).toMatchObject({ load: 100, source: 'plan' })
    // Rounding to the plates at hand isn't a change.
    expect(at({ targetLoadKg: 101 }, { planned: { ...was.planned, targetLoadKg: 101 }, loadKg: 100 })).toMatchObject({ load: 100, source: 'plan' })
    // A set planned at another weight follows the plan, and a warm-up never sets the work weight.
    expect(at({ setType: 'backoff', targetLoadKg: 90 }, { ...was, setType: 'top', loadKg: 95 })).toMatchObject({ load: 90, source: 'plan' })
    expect(at({ targetLoadKg: 60 }, { planned: { ...was.planned, targetLoadKg: 60 }, setType: 'warmup', loadKg: 50 })).toMatchObject({ load: 60, source: 'plan' })
    expect(at({ targetLoadKg: 100 }, { loadKg: 95 })).toMatchObject({ load: 100, source: 'plan' })
    // A heavy single instead of the five planned reps never becomes the weight for the next five.
    expect(at({ targetLoadKg: 100 }, { ...was, loadKg: 120, reps: 1, rir: 1 })).toMatchObject({ load: 100, reps: 5, source: 'plan' })
  })

  it('an open weight that was far too heavy for the reps comes down for the next set', () => {
    const next = (last: Partial<LoggedSetLike>) =>
      initialDraft({ planned: P(), lastInSession: logged('a', { planned: { targetLoadKg: null, targetReps: 5, targetRir: 2 }, ...last }), lastComparable: null, baseline: null, toUnit: (v) => v, roundDown: (v) => Math.floor(v / 2.5) * 2.5 })
    // One at 100 with nothing left: five with two left are 81.
    expect(next({ loadKg: 100, reps: 1, rir: 0 })).toMatchObject({ load: 80, reps: 5, source: 'this-session' })
    expect(next({ loadKg: 100, reps: 5, rir: 0 })).toMatchObject({ load: 100 })
    expect(next({ loadKg: 101, reps: 4, rir: 0 })).toMatchObject({ load: 101 })
  })

  it('one-sided work goes on from its own side', () => {
    const sets = [logged('a', { side: 'left', loadKg: 20 }), logged('a', { side: 'right', loadKg: 30 })]
    expect(setBefore(sets, 'left')?.loadKg).toBe(20)
    expect(setBefore(sets, 'right')?.loadKg).toBe(30)
    expect(setBefore(sets, 'both')?.loadKg).toBe(30)
    expect(setBefore(sets, undefined)?.loadKg).toBe(30)
    // The first set of a side starts where the other side is.
    expect(setBefore(sets.slice(0, 1), 'right')?.loadKg).toBe(20)
    expect(setBefore([], 'left')).toBeNull()
  })

  it('counts a running rest only while its exercise has more sets', () => {
    const now = 1_000_000
    const slots = [slot('a', 0, 2), slot('b', 1, 1)]
    const timer = (afterSetId: string | null) => ({ restTimer: { deadlineAt: now + 90_000, afterSetId } })
    const one = [logged('a', { id: 's1' })]
    expect(restLeft(timer('s1'), slots, one, now)).toBe(90)
    expect(restLeft(timer('s1'), slots, one, now + 120_000)).toBe(0)
    expect(restLeft({ restTimer: null }, slots, one, now)).toBe(0)
    // After the last set of an exercise, resting and setting up the next one overlap.
    expect(restLeft(timer('s2'), slots, [...one, logged('a', { id: 's2' })], now)).toBe(0)
    // The set was deleted meanwhile.
    expect(restLeft(timer('gone'), slots, one, now)).toBe(0)
  })
})

describe('lastComparableSet', () => {
  const bench = getExercise('bench-press')!
  const legPress = getExercise('leg-press-slow')!
  const mk = (over: Partial<{ id: string; exerciseId: string; sessionId: string; setType: string; completed: boolean; completedAt: number; equipmentId: string | null }>) => ({
    id: 'x', exerciseId: 'bench-press', sessionId: 'old', setType: 'working', completed: true, completedAt: 1, equipmentId: null, standard: null, ...over,
  })
  it('looks at the same side only, and at every side when the next set is two-sided', () => {
    const row = getExercise('db-row')!
    const key = comparableKey(row, { exerciseId: row.id, equipmentId: null, standard: null })
    const history = [
      { ...mk({ id: 'l', exerciseId: row.id, completedAt: 5 }), side: 'left' as const },
      { ...mk({ id: 'r', exerciseId: row.id, completedAt: 9 }), side: 'right' as const },
    ]
    expect(lastComparableSet(history, row, key, 'now', 'left')?.id).toBe('l')
    expect(lastComparableSet(history.slice(1), row, key, 'now', 'left')).toBeNull()
    expect(lastComparableSet(history, row, key, 'now')?.id).toBe('r')
  })
  it('never returns a set of another exercise, even if its key would collide', () => {
    const history = [mk({ id: 'b1', completedAt: 5 })]
    // Keys are built from the exercise passed in; a stray bench set must not pass as leg press.
    const key = comparableKey(legPress, { exerciseId: legPress.id, equipmentId: null, standard: null })
    expect(lastComparableSet(history, legPress, key, 'now')).toBeNull()
  })
  it('picks the latest completed working set from other sessions with the same key', () => {
    const key = comparableKey(bench, { exerciseId: bench.id, equipmentId: null, standard: null })
    const history = [
      mk({ id: 'a', completedAt: 1 }),
      mk({ id: 'b', completedAt: 3 }),
      mk({ id: 'warm', completedAt: 9, setType: 'warmup' }),
      mk({ id: 'undone', completedAt: 8, completed: false }),
      mk({ id: 'same-session', completedAt: 10, sessionId: 'now' }),
    ]
    expect(lastComparableSet(history, bench, key, 'now')?.id).toBe('b')
  })
})


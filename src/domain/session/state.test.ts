import { describe, expect, it } from 'vitest'
import { getExercise } from '../catalog/catalog'
import { comparableKey } from '../lifts/comparable'
import {
  activeElapsedSec,
  initialDraft,
  isPaused,
  lastComparableSet,
  nextOpenSlot,
  remainingPlanSec,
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
})

describe('lastComparableSet', () => {
  const bench = getExercise('bench-press')!
  const legPress = getExercise('leg-press-slow')!
  const mk = (over: Partial<{ id: string; exerciseId: string; sessionId: string; setType: string; completed: boolean; completedAt: number; equipmentId: string | null }>) => ({
    id: 'x', exerciseId: 'bench-press', sessionId: 'old', setType: 'working', completed: true, completedAt: 1, equipmentId: null, standard: null, ...over,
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


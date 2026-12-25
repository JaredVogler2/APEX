import { describe, expect, it } from 'vitest'
import { getExercise } from '../catalog/catalog'
import type { PlannedSetLike } from '../session/state'
import { addDays } from '../time/time'
import { pacedWorkouts, paceOf, realPace, type PaceSet, type PaceSlot, type TimedWorkout } from './pace'
import { estimateSession } from './timeModel'

const TODAY = '2026-12-01'
const bench = getExercise('bench-press')!
const row = getExercise('barbell-row')!

const set = (over: Partial<PlannedSetLike> = {}): PlannedSetLike => ({
  setType: 'working', targetReps: 5, targetRepsMax: null, targetLoadKg: 80, targetRir: 2, targetDurationSec: null, restSec: 180, tempo: null, side: 'both', ...over,
})
const WARM = [set({ setType: 'warmup', restSec: 60 }), set({ setType: 'warmup', targetReps: 3, restSec: 90 })]
const WORK = [set(), set(), set(), set(), set()]
/** What the model gives for five sets of bench press and five of rows, warm-ups included. */
const items = (warm: PlannedSetLike[]) =>
  [bench, row].map((ex) => ({
    setupSec: ex.typical.setupSec,
    secPerRep: ex.typical.secPerRep,
    sets: [...(ex === bench ? warm : []), ...WORK].map((s) => ({ reps: s.targetReps, durationSec: null, restSec: s.restSec, tempo: null })),
  }))
const MODEL = estimateSession(items(WARM)).total

/** A workout that took `ratio` times as long as the model says. */
function workout(n: number, ratio: number, o: { logWarmups?: boolean; leftOpenSec?: number; pauseSec?: number } = {}) {
  const startedAt = Date.parse(`${addDays(TODAY, -n * 3)}T18:00:00Z`)
  const id = `s${n}`
  const end = startedAt + (MODEL * ratio + (o.pauseSec ?? 0)) * 1000
  const session: TimedWorkout & { status: string } = {
    id, localDate: addDays(TODAY, -n * 3), startedAt, endedAt: end + (o.leftOpenSec ?? 0) * 1000, status: 'completed',
    pauses: o.pauseSec ? [{ start: startedAt + 600_000, end: startedAt + (600 + o.pauseSec) * 1000 }] : [],
  }
  const log = (exerciseId: string, planned: PlannedSetLike): PaceSet => ({ sessionId: id, exerciseId, setType: planned.setType, side: 'both', reps: planned.targetReps, durationSec: null, completedAt: end - 120_000, planned })
  const sets = [...(o.logWarmups === false ? [] : WARM.map((p) => log(bench.id, p))), ...WORK.map((p) => log(bench.id, p)), ...WORK.map((p) => log(row.id, p))]
  const slots: PaceSlot[] = [{ sessionId: id, exerciseId: bench.id, prescription: [...WARM, ...WORK] }, { sessionId: id, exerciseId: row.id, prescription: WORK }]
  return { session, sets, slots }
}
type Workout = ReturnType<typeof workout>
const pace = (list: Workout[]) => realPace(pacedWorkouts(list.map((w) => w.session), TODAY), list.flatMap((w) => w.sets), list.flatMap((w) => w.slots), getExercise)
const ratio = (w: Workout) => paceOf(w.session, w.sets, w.slots, getExercise)

describe('how long this athlete’s workouts take', () => {
  it('is measured against the model for the work that was really done', () => {
    expect(ratio(workout(1, 1))).toBeCloseTo(1, 2)
    expect(ratio(workout(1, 1.3))).toBeCloseTo(1.3, 2)
    // Half the workout in half the time is still a normal pace.
    const half = workout(1, 1)
    half.sets = half.sets.filter((s) => s.exerciseId === bench.id)
    const model = estimateSession(items(WARM).slice(0, 1)).total
    half.session.endedAt = half.session.startedAt + model * 1000
    half.sets = half.sets.map((s) => ({ ...s, completedAt: half.session.endedAt! - 60_000 }))
    expect(ratio(half)).toBeCloseTo(1, 2)
  })

  it('doesn’t take unlogged warm-up sets for a slow pace', () => {
    const w = workout(1, 1, { logWarmups: false })
    expect(ratio(w)).toBeCloseTo(1, 2)
    expect(paceOf(w.session, w.sets, [], getExercise)!).toBeGreaterThan(1.05)
  })

  it('leaves out pauses, and time after the last set when the workout was left open', () => {
    expect(ratio(workout(1, 1, { pauseSec: 1200 }))).toBeCloseTo(1, 2)
    expect(ratio(workout(1, 1, { leftOpenSec: 5400 }))).toBeCloseTo(1, 1)
  })

  it('ignores workouts whose times can’t be right', () => {
    // Logged in one go afterwards.
    expect(ratio(workout(1, 0.1))).toBeNull()
    expect(ratio(workout(1, 4))).toBeNull()
    const tiny = workout(1, 1)
    tiny.sets = tiny.sets.slice(0, 1)
    tiny.slots = []
    expect(ratio(tiny)).toBeNull()
    expect(paceOf({ ...workout(1, 1).session, endedAt: null }, workout(1, 1).sets, [], getExercise)).toBeNull()
  })

  it('needs three workouts, goes by the middle one, and rounds to 5%', () => {
    expect(pace([workout(1, 1.3), workout(2, 1.3)])).toBeNull()
    expect(pace([workout(1, 1.21), workout(2, 1.18), workout(3, 1.2)])).toEqual({ factor: 1.2, workouts: 3 })
    // One long talk doesn't change the plan.
    expect(pace([workout(1, 1), workout(2, 2.2), workout(3, 1.02)])).toEqual({ factor: 1, workouts: 3 })
  })

  it('calls small differences noise and stays within safe limits', () => {
    expect(pace([1, 2, 3].map((n) => workout(n, 1.04)))!.factor).toBe(1)
    expect(pace([1, 2, 3].map((n) => workout(n, 0.6)))!.factor).toBe(0.85)
    expect(pace([1, 2, 3].map((n) => workout(n, 2)))!.factor).toBe(1.4)
  })

  it('looks at the last eight finished workouts of the last eight weeks', () => {
    const slowLongAgo = [21, 22, 23].map((n) => workout(n, 1.4))
    expect(pace(slowLongAgo)).toBeNull()
    const recent = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => workout(n, 1))
    const older = [9, 10, 11, 12, 13, 14, 15, 16, 17].map((n) => workout(n, 1.4))
    expect(pace([...older, ...recent])).toEqual({ factor: 1, workouts: 8 })
    const w = workout(1, 1).session
    expect(pacedWorkouts([{ ...w, status: 'in-progress' }, { ...w, status: 'abandoned' }], TODAY)).toEqual([])
    expect(pacedWorkouts([{ ...w, deletedAt: 5 }], TODAY)).toEqual([])
  })
})

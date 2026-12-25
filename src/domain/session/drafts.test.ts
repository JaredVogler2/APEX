import { describe, expect, it } from 'vitest'
import { getExercise } from '../catalog/catalog'
import { defaultPrescription, expandUnilateral, roleFor, swappedSets, withOneMore } from './drafts'
import type { PlannedSetLike } from './state'

describe('default prescriptions', () => {
  it('main lifts get long rests and an RIR target; no invented loads', () => {
    const p = defaultPrescription(getExercise('bench-press')!, { role: 'main' })
    expect(p).toHaveLength(3)
    expect(p.every((s) => s.targetLoadKg === null && s.restSec === 240 && s.targetRir === 2)).toBe(
      true,
    )
  })
  it('non-competition work defaults to its typical rep range; competition lifts stay open', () => {
    expect(defaultPrescription(getExercise('leg-press-slow')!)[0]).toMatchObject({ targetReps: 6, targetRepsMax: 10, tempo: { ecc: 3, con: 3 } })
    expect(defaultPrescription(getExercise('bench-press')!)[0]).toMatchObject({ targetReps: null, targetRepsMax: null })
    expect(defaultPrescription(getExercise('face-pull')!, { reps: 15 })[0]).toMatchObject({ targetReps: 15, targetRepsMax: null })
    expect(defaultPrescription(getExercise('face-pull')!, { reps: null })[0]).toMatchObject({ targetReps: null })
  })
  it('timed resilience work uses holds and its default duration', () => {
    const p = defaultPrescription(getExercise('spanish-squat')!)
    expect(p[0]).toMatchObject({ setType: 'timed', targetDurationSec: 30, targetReps: null })
  })
  it('expands unilateral exercises into left/right sets with a short switch rest', () => {
    const p = defaultPrescription(getExercise('bulgarian-split-squat')!, { sets: 2 })
    expect(p.map((s) => [s.side, s.restSec])).toEqual([
      ['left', 15],
      ['right', 60],
      ['left', 15],
      ['right', 60],
    ])
    expect(expandUnilateral([{ ...p[0]!, side: 'right' }])).toHaveLength(1)
  })
  it('assigns roles by category', () => {
    expect(roleFor(getExercise('deadlift')!)).toBe('main')
    expect(roleFor(getExercise('close-grip-bench')!)).toBe('secondary')
    expect(roleFor(getExercise('face-pull')!)).toBe('accessory')
    expect(roleFor(getExercise('nordic-curl')!)).toBe('resilience')
  })
})

describe('sets an exercise takes over from another one', () => {
  const ex = (id: string) => getExercise(id)!
  const bench: PlannedSetLike[] = [
    { setType: 'warmup', targetReps: 5, targetRepsMax: null, targetLoadKg: 60, targetRir: null, targetDurationSec: null, restSec: 60, tempo: null, side: 'both' },
    ...[{ setType: 'top' as const, targetReps: 3 }, { setType: 'backoff' as const, targetReps: 5 }, { setType: 'backoff' as const, targetReps: 5 }].map((s) => ({ ...s, targetRepsMax: null, targetLoadKg: 100, targetRir: 2, targetDurationSec: null, restSec: 240, tempo: null, side: 'both' as const })),
  ]
  const brief = (sets: readonly PlannedSetLike[]) => sets.map((s) => [s.side, s.targetReps ?? s.targetDurationSec, s.restSec])

  it('a one-sided exercise gets a set for each side, with a short rest between them', () => {
    const sets = swappedSets(ex('db-row'), defaultPrescription(ex('barbell-row'), { sets: 3 }))
    expect(sets.map((s) => s.side)).toEqual(['left', 'right', 'left', 'right', 'left', 'right'])
    expect(sets.map((s) => s.restSec)).toEqual([15, 90, 15, 90, 15, 90])
    expect(sets.every((s) => s.targetLoadKg === null)).toBe(true)
  })
  it('a left and a right set become one, with a whole rest after it', () => {
    const sets = swappedSets(ex('barbell-row'), defaultPrescription(ex('db-row'), { sets: 3 }))
    expect(sets.map((s) => s.side)).toEqual(['both', 'both', 'both'])
    expect(Math.min(...sets.map((s) => s.restSec))).toBeGreaterThanOrEqual(ex('barbell-row').typical.restSec[0])
  })
  it('takes over the sets that are still to do', () => {
    // The warm-up and the top set are done.
    expect(swappedSets(ex('close-grip-bench'), bench, 2)).toHaveLength(2)
    const split = defaultPrescription(ex('bulgarian-split-squat'), { sets: 3 })
    expect(swappedSets(ex('leg-press'), split, 2)).toHaveLength(2)
    // One side of a pair is still to do.
    expect(swappedSets(ex('leg-press'), split, 3)).toHaveLength(2)
    // Swapped when everything is done: one set to do at least.
    expect(brief(swappedSets(ex('leg-press'), split, 6))).toEqual([['both', ex('leg-press').typical.repRange[0], ex('leg-press').typical.restSec[0]]])
    expect(swappedSets(ex('leg-press'), [])).toHaveLength(1)
  })
  it('a variation keeps the heavy sets; anything else gets its own rep range', () => {
    expect(swappedSets(ex('close-grip-bench'), bench).map((s) => [s.setType, s.targetReps])).toEqual([['top', 3], ['backoff', 5], ['backoff', 5]])
    const raise = swappedSets(ex('lateral-raise'), bench)
    const [lo, hi] = ex('lateral-raise').typical.repRange
    expect(raise.every((s) => s.setType === 'working' && s.targetReps === lo && s.targetRepsMax === hi && s.targetRir === 2)).toBe(true)
    // Nobody needs four minutes between lateral raises.
    expect(Math.max(...raise.map((s) => s.restSec))).toBeLessThanOrEqual(ex('lateral-raise').typical.restSec[1])
  })
  it('a hold gets its own time, and slow work stays slow', () => {
    const plank = swappedSets(ex('copenhagen-plank'), defaultPrescription(ex('plank')))
    expect(plank.every((s) => s.setType === 'timed' && s.targetReps === null && s.targetRir === null && s.targetDurationSec === (ex('copenhagen-plank').resilience?.holdSec ?? ex('copenhagen-plank').typical.repRange[0]))).toBe(true)
    const slow = swappedSets(ex('leg-press'), defaultPrescription(ex('leg-press-slow')))
    expect(slow[0]).toMatchObject({ tempo: { ecc: 3, con: 3 }, setType: 'working' })
    expect(swappedSets(ex('leg-press'), defaultPrescription(ex('plank')))[0]).toMatchObject({ targetDurationSec: null, setType: 'working', targetReps: ex('leg-press').typical.repRange[0] })
  })
})

describe('one more set', () => {
  const ex = (id: string) => getExercise(id)!
  const sides = (sets: readonly PlannedSetLike[]) => sets.map((s) => s.side)
  const logged = (...list: PlannedSetLike['side'][]) => list.map((side) => ({ side }))

  it('repeats the last set of an exercise for both sides', () => {
    const plan = defaultPrescription(ex('bench-press'), { sets: 3, reps: 5 })
    const more = withOneMore(ex('bench-press'), plan, logged('both', 'both'))
    expect(more).toEqual([...plan, plan[2]])
  })
  it('adds a set for each side of one-sided work, in the order they are done', () => {
    const plan = defaultPrescription(ex('db-row'), { sets: 2 })
    const more = withOneMore(ex('db-row'), plan, logged('left', 'right', 'left', 'right'))
    expect(sides(more)).toEqual(['left', 'right', 'left', 'right', 'left', 'right'])
    // The short rest is between the sides, not between the sets.
    expect(more.slice(-2).map((s) => s.restSec)).toEqual([15, plan[1]!.restSec])
  })
  it('adds one set for the side that got an extra one', () => {
    const plan = defaultPrescription(ex('db-row'), { sets: 1 })
    expect(sides(withOneMore(ex('db-row'), [...plan, plan[0]!, plan[0]!], logged()))).toEqual(['left', 'right', 'left', 'left', 'left'])
  })
  it('comes right after what is logged, also when that is more than was planned', () => {
    const plan = defaultPrescription(ex('bench-press'), { sets: 2, reps: 5 })
    expect(withOneMore(ex('bench-press'), plan, logged('both', 'both', 'both', 'both'))).toHaveLength(5)
    const row = defaultPrescription(ex('db-row'), { sets: 1 })
    expect(sides(withOneMore(ex('db-row'), row, logged('left', 'right', 'right')))).toEqual(['left', 'right', 'right', 'left', 'right'])
  })
  it('has a work set to add when only warm-ups are planned, or nothing', () => {
    const warmup = { ...defaultPrescription(ex('db-row'), { sets: 1 })[0]!, setType: 'warmup' as const, side: 'both' as const }
    expect(withOneMore(ex('db-row'), [warmup], logged('both')).map((s) => [s.setType, s.side])).toEqual([['warmup', 'both'], ['working', 'left'], ['working', 'right']])
    expect(withOneMore(ex('bench-press'), [], logged())).toHaveLength(1)
  })
})

import { describe, expect, it } from 'vitest'
import { getExercise } from '../catalog/catalog'
import { defaultPrescription, expandUnilateral, roleFor } from './drafts'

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

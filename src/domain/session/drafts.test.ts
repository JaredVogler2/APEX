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

import { describe, expect, it } from 'vitest'
import { allExercises, getExercise } from '../catalog/catalog'
import { parseSetText, type ParseContext } from './parseSet'

const pool = allExercises()
const ctx = (current = 'bench-press', unit: 'lb' | 'kg' = 'lb'): ParseContext => ({
  unit,
  exercises: pool,
  current: getExercise(current) ?? null,
})

describe('natural-language set entry', () => {
  it('parses the canonical example: "bench 245 for five, one left"', () => {
    const p = parseSetText('bench 245 for five, one left', ctx('back-squat'))
    expect(p).toMatchObject({
      exerciseId: 'bench-press',
      load: { kind: 'mass', value: 245, unit: 'lb', unitStated: false },
      reps: 5,
      rir: 1,
      side: null,
    })
    expect(p.issues).toEqual([])
    expect(p.assumptions).toContain('Weight in lb (your unit).')
  })

  it('understands gym shorthand and symbols', () => {
    expect(parseSetText('two twenty five x 5', ctx())).toMatchObject({
      load: { value: 225 },
      reps: 5,
    })
    expect(parseSetText('three fifteen for a single', ctx()).load).toMatchObject({ value: 315 })
    expect(parseSetText('four oh five for 3', ctx('deadlift'))).toMatchObject({
      load: { value: 405 },
      reps: 3,
    })
    expect(parseSetText('one thirty five times eight', ctx())).toMatchObject({
      load: { value: 135 },
      reps: 8,
    })
    expect(parseSetText('100kg×5 @ 8 rpe', ctx('bench-press', 'kg'))).toMatchObject({
      load: { value: 100, unit: 'kg', unitStated: true },
      reps: 5,
      rpe: 8,
    })
    expect(parseSetText('two hundred and five for six', ctx())).toMatchObject({
      load: { value: 205 },
      reps: 6,
    })
    expect(parseSetText('102.5 kilos for 4 2 rir', ctx('bench-press', 'kg'))).toMatchObject({
      load: { value: 102.5, unit: 'kg' },
      reps: 4,
      rir: 2,
    })
  })

  it('separates "one left" (effort) from "left side" (side) and finds exercises by alias', () => {
    const uni = parseSetText('dumbbell row left 30 for 12', ctx('bench-press'))
    expect(uni.side).toBe('left')
    expect(uni.rir).toBeNull()
    expect(uni.reps).toBe(12)
    expect(uni.load).toMatchObject({ value: 30 })
    expect(parseSetText('squat 315 for 3 two in the tank', ctx('bench-press'))).toMatchObject({
      exerciseId: 'back-squat',
      rir: 2,
    })
    expect(parseSetText('deadlift 405 for 2', ctx('bench-press')).exerciseId).toBe('deadlift')
  })

  it('set types, body weight and "same weight"', () => {
    expect(parseSetText('warm up 135 for 8', ctx()).setType).toBe('warmup')
    expect(parseSetText('back off 205 for 6', ctx()).setType).toBe('backoff')
    expect(parseSetText('top set 255 for 3', ctx()).setType).toBe('top')
    const dip = parseSetText('dips bodyweight plus 45 for 8', ctx('bench-press'))
    expect(dip.load).toEqual({ kind: 'bodyweight', added: { value: 45, unit: 'lb' } })
    expect(dip.reps).toBe(8)
    expect(parseSetText('same weight for 4', ctx()).load).toEqual({ kind: 'same' })
  })

  it('timed holds read seconds; missing pieces become questions, never guesses', () => {
    const hold = parseSetText('45 seconds', ctx('spanish-squat'))
    expect(hold.durationSec).toBe(45)
    expect(hold.issues).toEqual([])
    expect(parseSetText('245', ctx()).issues).toContain('How many reps?')
    expect(parseSetText('for 5', ctx()).issues).toContain('What weight?')
    expect(parseSetText('bench 9000 for 5', ctx()).issues).toContain(
      'That weight looks off — check it.',
    )
    expect(parseSetText('bench 245 for 5 rir 15', ctx()).issues).toContain(
      'Reps in reserve should be 0–10.',
    )
    const odd = parseSetText('bench 245 for 5 banana', ctx())
    expect(odd.leftover).toEqual(['banana'])
    expect(odd.assumptions.join(' ')).toMatch(/Ignored/)
  })

  it('reads a comma as the athlete meant it', () => {
    const kg = (t: string) => {
      const p = parseSetText(t, ctx('bench-press', 'kg'))
      return [p.load?.kind === 'mass' ? p.load.value : null, p.reps, p.rir, p.leftover]
    }
    expect(kg('82,5 x 5')).toEqual([82.5, 5, null, []])
    expect(kg('82,5x5')).toEqual([82.5, 5, null, []])
    expect(kg('bench 82,5 kg for 5, one left')).toEqual([82.5, 5, 1, []])
    expect(kg('102,25kg 3')).toEqual([102.25, 3, null, []])
    expect(kg('82,5 5')).toEqual([82.5, 5, null, []])
    expect(kg('1,000 x 1')[0]).toBe(1000)
    // Here it only separates.
    expect(kg('245,5')).toEqual([245, 5, null, []])
    expect(kg('245,5,2 left')).toEqual([245, 5, 2, []])
    expect(kg('245, 5 reps')).toEqual([245, 5, null, []])
    expect(kg('100,5 reps')).toEqual([100, 5, null, []])
  })

  it('a bare second number is read as reps, and says so', () => {
    const p = parseSetText('245 5', ctx())
    expect(p).toMatchObject({ load: { value: 245 }, reps: 5 })
    expect(p.assumptions).toContain('Read the second number as reps.')
  })

  it('is deterministic', () => {
    const t = 'bench two forty five for five one left'
    expect(parseSetText(t, ctx())).toEqual(parseSetText(t, ctx()))
  })
})

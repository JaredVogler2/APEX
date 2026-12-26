import { describe, expect, it } from 'vitest'
import type { PlannedSet, SetLog } from '../../data/records'
import { getExercise } from '../../domain/catalog/catalog'
import { toKg } from '../../domain/units/mass'
import { chipCaption, draftWords, loggedChip, missing, plannedChip, targetLabel, type Draft } from './draft'

const planned = (over: Partial<PlannedSet> = {}): PlannedSet => ({
  setType: 'working', targetReps: 5, targetRepsMax: null, targetLoadKg: toKg(225, 'lb'), targetRir: 2,
  targetDurationSec: null, restSec: 180, tempo: null, side: 'both', ...over,
})
const draft = (over: Partial<Draft> = {}): Draft => ({
  key: 'k', opId: 'o', load: 225, reps: 5, hold: { sec: null, measured: false }, rir: null,
  setType: 'working', side: 'both', assistance: null, band: null, source: 'plan', ...over,
})
const logged = (over: Partial<SetLog>) =>
  ({ setType: 'working', side: 'both', loadConvention: 'total', loadKg: toKg(225, 'lb'), entered: { value: 225, unit: 'lb' }, assistanceKg: null, reps: 5, durationSec: null, ...over }) as SetLog
const ex = (id: string) => getExercise(id)!

describe('the row of sets', () => {
  it('shows a planned set in a few characters', () => {
    expect(plannedChip(planned(), 'total', 'lb')).toBe('225×5')
    expect(plannedChip(planned({ targetLoadKg: null, targetReps: 8, targetRepsMax: 12 }), 'per-hand', 'lb')).toBe('8–12 reps')
    expect(plannedChip(planned({ targetLoadKg: 20, side: 'left', targetReps: 10 }), 'per-hand', 'kg')).toBe('L 20×10')
    expect(plannedChip(planned({ targetLoadKg: 0, targetReps: 8 }), 'bodyweight-plus', 'kg')).toBe('8 reps')
    expect(plannedChip(planned({ targetLoadKg: 10, targetReps: 8 }), 'bodyweight-plus', 'kg')).toBe('+10×8')
    expect(plannedChip(planned({ setType: 'timed', targetLoadKg: null, targetReps: null, targetDurationSec: 45 }), 'none', 'kg')).toBe('45 s')
    expect(plannedChip(planned({ setType: 'timed', targetLoadKg: 40, targetReps: null, targetDurationSec: 30 }), 'per-hand', 'kg')).toBe('40, 30 s')
  })

  it('shows what was really done once it is logged', () => {
    expect(loggedChip(logged({}), 'lb')).toBe('225×5')
    // Typed in pounds: back in pounds exactly, whatever the rounding in between.
    expect(loggedChip(logged({ loadKg: toKg(47.5, 'lb'), entered: { value: 47.5, unit: 'lb' }, reps: 10 }), 'lb')).toBe('47.5×10')
    expect(loggedChip(logged({ loadConvention: 'assistance', loadKg: null, assistanceKg: 20, entered: null, reps: 6 }), 'kg')).toBe('−20×6')
    expect(loggedChip(logged({ loadConvention: 'none', loadKg: null, entered: null, reps: 12, side: 'right' }), 'kg')).toBe('R 12 reps')
    expect(loggedChip(logged({ setType: 'timed', loadConvention: 'none', loadKg: null, entered: null, reps: null, durationSec: 31.6 }), 'kg')).toBe('32 s')
    expect(loggedChip(logged({ reps: 0 }), 'lb')).toBe('225×0')
  })

  it('numbers the work and names the rest', () => {
    expect(chipCaption('warmup', 0)).toBe('Warm-up')
    expect(chipCaption('top', 3)).toBe('Top set')
    expect(chipCaption('backoff', 4)).toBe('Set 5')
    expect(chipCaption('timed', 0)).toBe('Set 1')
  })
})

describe('the set being entered', () => {
  it('says exactly what will be saved', () => {
    expect(draftWords(draft(), ex('bench-press'), 'lb')).toBe('225 lb × 5')
    expect(draftWords(draft({ load: 40, reps: 10, side: 'left' }), ex('db-row'), 'lb')).toBe('40 lb per hand × 10, left')
    expect(draftWords(draft({ load: 0, reps: 8 }), ex('pull-up'), 'lb')).toBe('Body weight × 8')
    expect(draftWords(draft({ setType: 'timed', load: 0, reps: null, hold: { sec: 32, measured: true } }), ex('wall-sit'), 'lb')).toBe('Body weight · 32 s')
  })

  it('asks for what is missing, and allows a missed attempt', () => {
    expect(missing(draft(), ex('bench-press'))).toBeNull()
    expect(missing(draft({ reps: 0 }), ex('bench-press'))).toBeNull()
    expect(missing(draft({ load: null }), ex('bench-press'))).toBe('Enter the weight.')
    expect(missing(draft({ reps: null }), ex('bench-press'))).toMatch(/Enter reps/)
    expect(missing(draft({ load: 0 }), ex('pull-up'))).toBeNull()
    expect(missing(draft({ setType: 'timed', load: null, reps: null }), ex('wall-sit'))).toMatch(/Time the hold/)
  })

  it('reads the target the way a coach would say it', () => {
    expect(targetLabel(planned(), 'lb')).toBe('225 lb × 5 · RIR 2')
    expect(targetLabel(planned({ targetLoadKg: null, targetReps: 6, targetRepsMax: 10, targetRir: null }), 'lb')).toBe('6–10 reps')
    expect(targetLabel(planned({ setType: 'timed', targetLoadKg: null, targetReps: null, targetRir: null, targetDurationSec: 30, side: 'left' }), 'lb')).toBe('30 s hold · left')
    expect(targetLabel(planned({ targetLoadKg: null, targetReps: null, targetRir: null }), 'lb')).toBeNull()
  })
})

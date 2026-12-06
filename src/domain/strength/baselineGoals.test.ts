import { expect, it } from 'vitest'
import { qualifyingSingles, type GoalLike } from './goals'

it('requires a dated baseline inside the rolling window and honors stronger verification', () => {
  const standards = {
    benchPause: 'paused',
    squatDepth: 'competition',
    gear: 'raw',
    deadliftStyle: 'conventional',
    deadliftStrapsAllowed: false,
  } as const
  const goal: GoalLike = {
    id: 'g',
    kind: 'lift',
    title: 'Bench',
    lifts: ['bench'],
    targetKg: 100,
    minVerification: 'self-confirmed',
    includeBaselines: true,
    window: { kind: 'rolling-days', days: 30 },
  }
  const baseline = {
    id: 'b',
    liftGroup: 'bench',
    exerciseId: 'bench-press',
    loadKg: 100,
    reps: 1,
    standard: { pause: 'paused', gear: 'raw' },
  } as const
  const match = (performedOn: string | null, config = goal) =>
    qualifyingSingles([], [{ ...baseline, performedOn }], config, standards, '2026-11-30')
  expect(match('2026-11-01')).toHaveLength(1)
  expect(match('2026-10-31')).toHaveLength(0)
  expect(match(null)).toHaveLength(0)
  expect(match('2026-11-01', { ...goal, minVerification: 'witnessed' })).toHaveLength(0)
  expect(match('2026-11-01', { ...goal, window: { kind: 'same-day' } })).toHaveLength(0)
})

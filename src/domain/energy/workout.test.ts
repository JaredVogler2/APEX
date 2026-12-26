import { describe, expect, it } from 'vitest'
import { getExercise } from '../catalog/catalog'
import type { SessionPlan } from '../planner/generate'
import {
  energyBodyMassOn,
  estimateLoggedEnergy,
  estimatePlanEnergy,
  estimateReferenceEnergy,
  formatEnergyRange,
} from './workout'

const bench = getExercise('bench-press')!
const plank = getExercise('plank')!
const at = (seconds: number) => seconds * 1000

function plan(
  exercises = [bench.id, plank.id],
): Pick<SessionPlan, 'blocked' | 'slots' | 'estimate'> {
  return {
    blocked: false,
    slots: exercises.map((exerciseId) => ({
      exerciseId,
      role: 'accessory',
      priority: 3,
      optional: true,
      rationale: '',
      prescription: [],
    })),
    estimate: {
      generalWarmup: 240,
      pace: 0,
      setup: 60,
      work: 180,
      rest: 210,
      buffer: 120,
      total: 810,
      items: [
        { work: 120, rest: 180, setup: 60, total: 360 },
        { work: 60, rest: 30, setup: 0, total: 90 },
      ],
    },
  }
}

function session(overrides: Partial<Parameters<typeof estimateLoggedEnergy>[0]> = {}) {
  return {
    id: 'workout',
    deletedAt: null,
    status: 'completed' as const,
    startedAt: at(0),
    endedAt: at(500),
    pauses: [],
    ...overrides,
  }
}

function logged(
  order: number,
  seconds: number,
  overrides: Partial<Parameters<typeof estimateLoggedEnergy>[1][number]> = {},
) {
  return {
    sessionId: 'workout',
    slotId: 'bench-slot',
    exerciseId: bench.id,
    order,
    completed: true,
    deletedAt: null,
    completedAt: at(seconds),
    startedAt: null,
    reps: 5,
    durationSec: null,
    tempo: { ecc: 1, pauseBottom: 0, con: 1, pauseTop: 0 },
    restBeforeSec: null,
    planned: { restSec: 30 },
    ...overrides,
  }
}

describe('workout energy', () => {
  it('counts prescribed rest and warm-up once and leaves the scheduling buffer out', () => {
    const workout = plan()
    const result = estimatePlanEnergy(workout, 72)!
    expect(result.exercises[0]?.range.low).toBeCloseTo(15)
    expect(result.exercises[0]?.range.high).toBeCloseTo(31.56)
    expect(result.exercises[1]?.range.low).toBeCloseTo(3.24)
    expect(result.generalWarmup?.low).toBeCloseTo(6.24)
    expect(result.range.low).toBeCloseTo(24.48)
    expect(result.range.high).toBeCloseTo(48.06)
    expect(formatEnergyRange(result.range, 10)).toBe('20–50')
    workout.estimate.buffer += 3600
    expect(estimatePlanEnergy(workout, 72)).toEqual(result)
  })

  it('updates after swapping an exercise and scales with body weight', () => {
    const initial = estimatePlanEnergy(plan(), 72)!
    const swapped = estimatePlanEnergy(plan([plank.id, plank.id]), 72)!
    expect(swapped.range.high).toBeLessThan(initial.range.high)
    expect(estimatePlanEnergy(plan(), 144)?.range.high).toBeCloseTo(initial.range.high * 2)
  })

  it('marks unknown blocks and keeps missing measurements out of the estimate', () => {
    expect(estimatePlanEnergy(plan(), null)).toBeNull()
    expect(estimatePlanEnergy({ ...plan(), blocked: true }, 72)).toBeNull()
    const incomplete = estimatePlanEnergy(plan(['unknown', plank.id]), 72)!
    expect(incomplete.exercises[0]).toBeNull()
    expect(incomplete.unestimatedBlocks).toBe(1)
    expect(estimateReferenceEnergy(bench, null).range).toBeNull()
    const carry = estimateReferenceEnergy(getExercise('suitcase-carry')!, 72)
    expect(carry).toMatchObject({ sets: 3, timed: true, perSide: true })
    expect(carry.range!.high).toBeGreaterThan(0)
  })

  it('uses the latest dated weigh-in as of the workout and flags old values', () => {
    const entries = [
      { at: 1, localDate: '2026-09-12', kg: 75 },
      { at: 2, localDate: '2026-10-21', kg: 73 },
      { at: 3, localDate: '2026-10-21', kg: 72 },
    ]
    expect(energyBodyMassOn(entries, '2026-09-11')).toBeNull()
    expect(energyBodyMassOn(entries, '2026-10-20')).toEqual({
      kg: 75,
      localDate: '2026-09-12',
      stale: true,
    })
    expect(energyBodyMassOn(entries, '2026-10-21')).toEqual({
      kg: 72,
      localDate: '2026-10-21',
      stale: false,
    })
    expect(energyBodyMassOn(entries, '2026-10-21', 2)?.kg).toBe(73)
  })

  it('counts completed work and bounded rests without assigning idle time to lifting', () => {
    const lookup = () => ({ ...bench, typical: { ...bench.typical, setupSec: 0 } })
    const workout = session({
      pauses: [
        { start: at(40), end: at(60) },
        { start: at(50), end: at(70) },
      ],
    })
    const sets = [
      logged(0, 30, { reps: null, durationSec: 20 }),
      logged(1, 100),
      logged(2, 250, { completed: false }),
      logged(3, 300, { deletedAt: at(301) }),
      logged(4, 520),
    ]
    const estimate = estimateLoggedEnergy(workout, sets, 72, lookup)!
    // 20 + 10 seconds of work, plus 30 seconds of rest after clipping overlapping pauses.
    expect(estimate.range.low).toBeCloseTo(3)
    expect(estimate.range.high).toBeCloseTo(6)
    expect(estimate.exercises[0]).toMatchObject({ slotId: 'bench-slot', exerciseId: bench.id })
    expect(
      estimateLoggedEnergy({ ...workout, endedAt: at(9000) }, sets.slice(0, -1), 72, lookup),
    ).toEqual(estimate)
    expect(estimateLoggedEnergy({ ...workout, status: 'abandoned' }, sets, 72, lookup)).toBeNull()
  })

  it('caps work by pause-adjusted intervals and leaves out excessive between-set time', () => {
    const lookup = () => ({ ...bench, typical: { ...bench.typical, setupSec: 0 } })
    const sets = [logged(0, 30), logged(1, 330)]
    const ordinary = estimateLoggedEnergy(session(), sets, 72, lookup)!
    expect(ordinary.range.high).toBeCloseTo(5)
    const paused = estimateLoggedEnergy(
      session({ pauses: [{ start: at(31), end: at(329) }] }),
      sets,
      72,
      lookup,
    )!
    expect(paused.range.high).toBeCloseTo(1.2)
  })
})

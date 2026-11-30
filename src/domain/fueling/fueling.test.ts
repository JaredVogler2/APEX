import { describe, expect, it } from 'vitest'
import { addDays } from '../time/time'
import {
  fuelingSummary,
  fuelingWeightTrend,
  proteinSuggestion,
  reviewFueling,
  startingBalance,
  startingMaintenance,
  type DatedIntake,
  type FuelingGoal,
  type FuelingWeighIn,
} from './fueling'

const day0 = '2026-01-01'
const checkOn = addDays(day0, 28)
const gain: FuelingGoal = {
  version: 1,
  mode: 'gain',
  targetKg: 90,
  pacePctPerWeek: 0.25,
  startedOn: day0,
  reviewedFrom: day0,
  referenceKg: 80,
  maintenance: { source: 'entered', dailyKcal: 2500 },
  maintenanceKcal: 2500,
  calibrationKcal: 0,
  balanceKcal: 200,
  proteinG: 130,
}

function morningWeights(kgPerWeek: number): FuelingWeighIn[] {
  return Array.from({ length: 14 }, (_, index) => ({
    id: `weight-${index}`,
    localDate: addDays(day0, index * 2),
    at: index * 2 * 86_400_000,
    kg: 80 + (kgPerWeek * index * 2) / 7,
    morning: true,
  }))
}

function daysOfIntake(kcal: number | null): DatedIntake[] {
  return Array.from({ length: 28 }, (_, index) => ({
    localDate: addDays(day0, index),
    kcal,
    proteinG: 130,
  }))
}

describe('fueling targets', () => {
  it('uses the adult equation and total activity once, while supporting an entered maintenance', () => {
    expect(
      startingMaintenance(80, {
        source: 'estimated',
        age: 30,
        heightCm: 180,
        sex: 'male',
        activity: 'moderate',
      }),
    ).toBe(2850)
    expect(startingMaintenance(80, gain.maintenance)).toBe(2500)
    expect(fuelingSummary(gain, 80, 3).dailyKcal).toBe(2700)
  })

  it('keeps daily protein steady and uses training cadence for a starting suggestion', () => {
    expect(proteinSuggestion(82, 'gain', 3)).toBe(130)
    expect(proteinSuggestion(82, 'gain', 4)).toBe(150)
    expect(proteinSuggestion(82, 'lose', 3)).toBe(165)
    expect(fuelingSummary(gain, 85, 4).proteinG).toBe(130)
    expect(startingBalance('lose', 110, 0.75, 1500)).toBe(-300)
  })

  it('prefers a morning weigh-in, suppresses a stale weight, and needs a trend to mark the goal reached', () => {
    const [first, second] = morningWeights(0)
    const later = { ...first!, at: first!.at + 1000, id: 'evening', kg: 85, morning: false }
    expect(fuelingWeightTrend([first!, later, second!], day0)).toEqual({
      currentKg: 80,
      enoughData: false,
    })
    expect(fuelingWeightTrend([first!], addDays(day0, 29)).currentKg).toBeNull()
    expect(fuelingSummary(gain, 90.1, 3).reached).toBeNull()
    expect(fuelingSummary(gain, 90.1, 3, true).reached).toBe(true)
  })
})

describe('fueling review', () => {
  const summary = fuelingSummary(gain, 80, 3, true)

  it('suggests a small increase when four weeks of intake are close to target and weight is flat', () => {
    expect(
      reviewFueling(gain, summary, checkOn, morningWeights(0), daysOfIntake(2700)),
    ).toMatchObject({
      status: 'adjust',
      deltaKcal: 100,
      kcalAverage: 2700,
    })
  })

  it('holds the target on pace and suggests a decrease when weight is rising too quickly', () => {
    expect(
      reviewFueling(gain, summary, checkOn, morningWeights(0.2), daysOfIntake(2700)),
    ).toMatchObject({
      status: 'on-pace',
      deltaKcal: null,
    })
    expect(
      reviewFueling(gain, summary, checkOn, morningWeights(0.65), daysOfIntake(2700)),
    ).toMatchObject({
      status: 'adjust',
      deltaKcal: -100,
    })
  })

  it('surfaces a stable trend outside a saved maintenance band for review', () => {
    const maintain: FuelingGoal = {
      ...gain,
      mode: 'maintain',
      targetKg: 80,
      pacePctPerWeek: 0,
      balanceKcal: 0,
    }
    const result = reviewFueling(
      maintain,
      fuelingSummary(maintain, 85, 3, true),
      checkOn,
      morningWeights(0).map((weighIn) => ({ ...weighIn, kg: 85 })),
      daysOfIntake(2500),
    )
    expect(result).toMatchObject({ status: 'outside-weight-band', deltaKcal: null })
  })

  it('keeps protein-only days and duplicate weigh-ins out of review coverage', () => {
    const repeated = Array.from({ length: 14 }, () => morningWeights(0)[0]!)
    expect(reviewFueling(gain, summary, checkOn, repeated, daysOfIntake(null))).toMatchObject({
      status: 'collecting',
      morningWeighIns: 1,
      daysWithIntake: 0,
      deltaKcal: null,
    })
  })

  it('does not adjust on sparse, off-target, or pre-change records', () => {
    const intake = daysOfIntake(2700)
    const weights = morningWeights(0)
    expect(reviewFueling(gain, summary, checkOn, weights, intake.slice(0, 20)).status).toBe(
      'collecting',
    )
    expect(reviewFueling(gain, summary, checkOn, weights, daysOfIntake(2200)).status).toBe(
      'follow-target',
    )
    expect(
      reviewFueling({ ...gain, reviewedFrom: addDays(day0, 2) }, summary, checkOn, weights, intake)
        .status,
    ).toBe('collecting')
    expect(
      reviewFueling(gain, { ...summary, reached: true }, checkOn, weights, intake).status,
    ).toBe('goal-reached')
  })
})

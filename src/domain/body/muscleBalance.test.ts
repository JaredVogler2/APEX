import { describe, expect, it } from 'vitest'
import type { MuscleId } from '../catalog/types'
import { addDays, isoWeekKey } from '../time/time'
import { lastWeeks, muscleBalance, recentWeeks } from './muscleBalance'

const AS_OF = '2026-11-28'
const wk = (weeksAgo: number) => isoWeekKey(addDays(AS_OF, -7 * weeksAgo))
const W = (weeksAgo: number, muscleSets: Partial<Record<MuscleId, number>>) => ({ week: wk(weeksAgo), muscleSets })
/** A balanced week: most regions inside their typical range. */
const BALANCED: Partial<Record<MuscleId, number>> = {
  'pec-sternal': 12, 'front-delt': 10, 'side-delt': 6, 'rear-delt': 6, 'upper-traps': 5, 'mid-traps-rhomboids': 10, lats: 12,
  biceps: 6, triceps: 12, 'forearm-flexors': 5, abs: 6, erectors: 10, 'glute-max': 12, quads: 14, hamstrings: 10, adductors: 9, gastrocnemius: 5,
}

describe('muscle balance', () => {
  it('needs two weeks with data in the window; the current week alone is not enough', () => {
    const b = muscleBalance({ weeks: [W(0, BALANCED)], asOf: AS_OF })
    expect(b.status).toBe('insufficient')
    expect(b.regions.chest).toMatchObject({ tone: 'none', weeklySets: null })
    expect(muscleBalance({ weeks: [W(1, BALANCED)], asOf: AS_OF }).status).toBe('insufficient')
  })

  it('classifies weekly volume against wide typical ranges', () => {
    const weeks = [1, 2, 3, 4].map((k) => W(k, { ...BALANCED, biceps: 1, 'side-delt': 3, quads: 25 }))
    const b = muscleBalance({ weeks, asOf: AS_OF })
    expect(b.status).toBe('ok')
    expect(b.weeksUsed).toBe(4)
    expect(b.regions.chest).toMatchObject({ tone: 'green', weeklySets: 12 })
    expect(b.regions.biceps.tone).toBe('red') // 1 set/week (minor: red < 2)
    expect(b.regions.biceps.reasons[0]).toMatch(/Very low/)
    expect(b.regions['side-delts'].tone).toBe('yellow') // 3 < 4
    expect(b.regions.quads.tone).toBe('yellow') // 25 > 22
    expect(b.regions.quads.reasons[0]).toMatch(/Above the typical range/)
  })

  it('counts weeks only from the first logged week; later gaps count as zero', () => {
    // Started two weeks ago: averages over 2 weeks, not 4.
    const started = muscleBalance({ weeks: [W(2, BALANCED), W(1, BALANCED)], asOf: AS_OF })
    expect(started.weeksUsed).toBe(2)
    expect(started.regions.chest.weeklySets).toBe(12)
    // Logged four weeks ago and last week only: the two empty weeks in between count.
    const gap = muscleBalance({ weeks: [W(4, BALANCED), W(1, BALANCED)], asOf: AS_OF })
    expect(gap.weeksUsed).toBe(4)
    expect(gap.regions.chest.weeklySets).toBe(6)
  })

  it('names the weeks it counts, from the first with a workout on', () => {
    expect(recentWeeks([W(6, BALANCED), W(1, BALANCED)], AS_OF)).toEqual([wk(1)])
    expect(recentWeeks([W(3, BALANCED), W(1, BALANCED)], AS_OF)).toEqual([wk(3), wk(2), wk(1)])
    expect(recentWeeks([W(3, { 'side-delt': 0 }), W(0, BALANCED)], AS_OF)).toEqual([])
    expect([1, 2, 3, 4].map(lastWeeks)).toEqual(['last week', 'last two weeks', 'last three weeks', 'last four weeks'])
  })

  it('balance checks only make regions worse: pulling vs pressing, rear vs front delts, hamstrings vs quads', () => {
    const weeks = [1, 2].map((k) => W(k, { ...BALANCED, lats: 4, 'mid-traps-rhomboids': 3, 'rear-delt': 2, hamstrings: 4 }))
    const b = muscleBalance({ weeks, asOf: AS_OF })
    // pull/push = 4/12 = 33% (< 35%) → red
    expect(b.regions.lats.tone).toBe('red')
    expect(b.regions['upper-back'].reasons.some((r) => /Pulling is 33% of pressing/.test(r))).toBe(true)
    // rear/front = 2/10 = 20% (< 35%) → at least yellow (volume 2 is already yellow for minor)
    expect(b.regions['rear-delts'].tone).toBe('yellow')
    expect(b.regions['rear-delts'].reasons.some((r) => /20% of front-delt/.test(r))).toBe(true)
    // hamstrings/quads = 4/14 = 29% (< 30%) → red
    expect(b.regions.hamstrings.tone).toBe('red')
    // Balanced regions stay green.
    expect(b.regions.chest.tone).toBe('green')
  })

  it('a dominant sticking point marks associated muscles as a weak-spot hypothesis', () => {
    const weeks = [1, 2, 3].map((k) => W(k, BALANCED))
    const b = muscleBalance({ weeks, asOf: AS_OF, sticking: { bench: { lockout: 3, 'off-chest': 1 }, squat: { bottom: 1, midrange: 1 } } })
    expect(b.regions.triceps).toMatchObject({ tone: 'yellow', weakSpot: true })
    expect(b.regions.triceps.reasons.at(-1)).toMatch(/Bench often slows at lockout \(3 of 4 notes\).*hypothesis/)
    // Too few or split notes: no flag.
    expect(b.regions.quads.weakSpot).toBe(false)
    expect(b.regions.chest.weakSpot).toBe(false)
  })

  it('lift strength compares the recent estimated max with the goal or planning target', () => {
    const b = muscleBalance({
      weeks: [],
      asOf: AS_OF,
      lifts: [
        { lift: 'bench', currentKg: 116, targetKg: 142.9, targetBasis: 'goal' },
        { lift: 'squat', currentKg: 150, targetKg: 145, targetBasis: 'supporting' },
        { lift: 'deadlift', currentKg: 172, targetKg: 185, targetBasis: 'supporting' },
      ],
    })
    expect(b.lifts.map((l) => [l.lift, l.tone])).toEqual([
      ['bench', 'red'], // 116 / 142.9 = 81%
      ['squat', 'green'], // 150 / 145 ≥ 100%
      ['deadlift', 'yellow'], // 172 / 185 = 93%
    ])
    expect(b.lifts[0]!.ratio).toBeCloseTo(116 / 142.9, 9)
  })
})

import { describe, expect, it } from 'vitest'
import { addDays } from '../time/time'
import { anotherSet, effortEstimate, estimateNow, estimateWorkouts, missedReps, shownReps } from './estimate'
import { liftNow, type BaselineLike } from './goals'
import type { SeriesPoint } from './series'

const DAY = '2026-06-01'
const set = (over: Partial<Parameters<typeof effortEstimate>[0]> = {}) => ({ loadKg: 100, reps: 5, rir: null, rpe: null, completed: true, failedReps: null, planned: null, ...over })
const workout = (daysAgo: number, estimate: number | null, missed = false): SeriesPoint => ({
  key: 'bench', sessionId: `s${daysAgo}`, localDate: addDays(DAY, -daysAgo), at: -daysAgo, estimate, estimateSetId: `set${daysAgo}`, missed,
  repsOnly: null, bestSingle: null, bestSingleSetId: null, topLoad: null, topSetId: null, workSets: 1, avgRir: null, topRir: null, setIds: [],
})

describe('what one set shows', () => {
  it('counts the reps left, logged as RIR or RPE, and takes a blank as planned', () => {
    expect(effortEstimate(set({ rir: 2 }))).toBeCloseTo(100 * (1 + 7 / 30), 9)
    expect(effortEstimate(set({ rpe: 8 }))).toBeCloseTo(100 * (1 + 7 / 30), 9)
    expect(effortEstimate(set({ planned: { targetReps: 5, targetRir: 3 } }))).toBeCloseTo(100 * (1 + 8 / 30), 9)
    expect(effortEstimate(set())).toBeCloseTo(100 * (1 + 5 / 30), 9)
  })
  it('gives a set that missed reps nothing extra, and a single to failure its own weight', () => {
    expect(effortEstimate(set({ reps: 3, planned: { targetReps: 5, targetRir: 2 } }))).toBeCloseTo(100 * (1 + 3 / 30), 9)
    expect(effortEstimate(set({ reps: 1, rir: 0 }))).toBe(100)
    expect(effortEstimate(set({ reps: 0, completed: false }))).toBeNull()
    expect(effortEstimate(set({ loadKg: null }))).toBeNull()
  })
})

describe('fewer reps than planned', () => {
  const planned = { targetReps: 5, targetRir: 2, targetLoadKg: 80 }
  it('at a clearly heavier weight is another set: a single counts as a single', () => {
    const single = set({ loadKg: 97.5, reps: 1, rir: 1, planned })
    expect([anotherSet(single), missedReps(single), shownReps(single)]).toEqual([true, false, 2])
    expect(effortEstimate(single)).toBeCloseTo(97.5 * (1 + 2 / 30), 9)
    // Blank effort: nothing says two were left, as the plan had it for the set of five.
    expect(effortEstimate(set({ loadKg: 97.5, reps: 1, planned }))).toBe(97.5)
  })
  it('at about the planned weight is a miss, and so is any failed attempt', () => {
    expect(missedReps(set({ loadKg: 82.5, reps: 3, rir: 0, planned }))).toBe(true)
    expect(missedReps(set({ loadKg: 80, reps: 3, planned }))).toBe(true)
    expect(missedReps(set({ loadKg: 97.5, reps: 0, completed: false, failedReps: 1, planned }))).toBe(true)
  })
  it('is no miss when the athlete stopped with the planned reps in hand', () => {
    expect(missedReps(set({ loadKg: 80, reps: 4, rir: 1, planned }))).toBe(false)
    expect(missedReps(set({ loadKg: 80, reps: 4, rir: 0, planned }))).toBe(true)
    expect(missedReps(set({ loadKg: 80, reps: 4, rpe: 9, planned }))).toBe(false)
  })
  it('is another set at an open weight when it is two or more short, but never for body weight', () => {
    const open = { targetReps: 8, targetRir: 2, targetLoadKg: null }
    expect(anotherSet(set({ reps: 5, rir: 1, planned: open }))).toBe(true)
    expect(missedReps(set({ reps: 7, rir: 0, planned: open }))).toBe(true)
    for (const loadKg of [null, 0]) expect([anotherSet(set({ loadKg, reps: 5, planned: open })), missedReps(set({ loadKg, reps: 5, planned: open }))]).toEqual([false, true])
  })
})

describe('the one estimated max of a lift', () => {
  it('is the best of the last three workouts in eight weeks', () => {
    const w = [workout(40, 130), workout(20, 118), workout(12, 121), workout(3, 119)]
    expect(estimateNow(w, DAY)?.estimate).toBe(121)
    expect(estimateNow([workout(57, 130)], DAY)).toBeNull()
    expect(estimateWorkouts([...w, workout(-2, 200), workout(5, null)].reverse(), DAY).map((x) => x.estimate)).toEqual([130, 118, 121, 119])
  })
  it('is the newest workout alone after missed reps', () => {
    expect(estimateNow([workout(12, 121), workout(3, 108, true)], DAY)?.estimate).toBe(108)
    expect(estimateNow([workout(12, 108, true), workout(3, 118)], DAY)?.estimate).toBe(118)
  })
  it('says where it comes from', () => {
    expect(liftNow('bench', [workout(12, 121), workout(3, 119)], [], DAY)).toEqual({ kg: 121, on: addDays(DAY, -12), from: 'log', recent: true, setId: 'set12' })
    // Not trained in eight weeks: what the last workouts showed, marked as old.
    expect(liftNow('bench', [workout(100, 118), workout(90, 116), workout(200, 150)], [], DAY)).toMatchObject({ kg: 118, from: 'log', recent: false })
    expect(liftNow('bench', [], [], DAY)).toBeNull()
  })
  it('uses the newest set the athlete entered only until the lift is logged', () => {
    const entered = (over: Partial<BaselineLike>): BaselineLike => ({ id: 'b', liftGroup: 'bench', exerciseId: 'bench-press', loadKg: 100, reps: 5, performedOn: null, standard: null as never, createdAt: Date.parse('2026-05-01'), ...over })
    const both = [entered({}), entered({ loadKg: 110, reps: 1, createdAt: Date.parse('2026-05-20') }), entered({ liftGroup: 'squat', loadKg: 200 })]
    expect(liftNow('bench', [], both, DAY)).toEqual({ kg: 110, on: '2026-05-20', from: 'entered', recent: true, setId: null })
    expect(liftNow('bench', [workout(3, 105)], both, DAY)).toMatchObject({ kg: 105, from: 'log' })
  })
})

import { describe, expect, it } from 'vitest'
import { getExercise } from '../catalog/catalog'
import type { AnalyticsSet } from '../strength/series'
import { weeklyMetrics } from './metrics'

let n = 0
const set = (exerciseId: string, over: Partial<AnalyticsSet> = {}): AnalyticsSet => ({
  id: `set-${++n}`, sessionId: 's1', exerciseId, key: exerciseId, liftGroup: null, setType: 'working', loadKg: 80, reps: 5, rir: 2, rpe: null, completed: true, completedAt: n, localDate: '2026-11-03',
  verification: 'none', standard: null, loadMeaningful: true, side: 'both', durationSec: null, ...over,
})
const week = (sets: AnalyticsSet[]) => weeklyMetrics(sets, (id) => getExercise(id), () => null)[0]!

describe('work for a lift in a week', () => {
  it('counts its variations: a paused bench press is bench work', () => {
    const w = week([set('bench-press'), set('paused-bench'), set('close-grip-bench', { sessionId: 's2' }), set('back-squat'), set('lat-pulldown')])
    expect(w.liftWork.bench).toEqual({ sets: 3, unrated: 0, days: 2 })
    expect(w.liftWork.squat).toEqual({ sets: 1, unrated: 0, days: 1 })
    expect(w.liftWork.deadlift).toEqual({ sets: 0, unrated: 0, days: 0 })
    expect(w.hardSetsByLift).toEqual({ bench: 3, squat: 1, deadlift: 0, other: 1 })
  })

  it('tells easy sets from sets without a rating, and leaves out warm-ups and missed sets', () => {
    const w = week([set('bench-press', { rir: 5 }), set('bench-press', { rir: null }), set('bench-press', { rir: null, rpe: 8 }), set('bench-press', { setType: 'warmup' }), set('bench-press', { completed: false })])
    expect(w.liftWork.bench).toEqual({ sets: 3, unrated: 1, days: 1 })
    expect(w.hardSetsByLift.bench).toBe(1)
    expect(w.effortUnknown).toBe(1)
  })

  it('counts a set for one side as half', () => {
    expect(week([set('db-row', { side: 'left' }), set('db-row', { side: 'right' })]).hardSetsByLift.other).toBe(1)
  })
})

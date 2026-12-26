import { describe, expect, it } from 'vitest'
import type { WeekMetrics } from '../load/metrics'
import { isoWeekKey } from '../time/time'
import { newBests, reviewedWeek, weekFacts, type WeekInput, type WeekSet } from './week'

const on = (...dates: string[]) => dates.map((localDate) => ({ localDate }))

describe('which week is reviewed', () => {
  it('the last full week, until this week’s workouts are done', () => {
    // Wednesday.
    expect(reviewedWeek('2026-11-18', on('2026-11-10', '2026-11-16', '2026-11-18'), 3)).toEqual({ start: '2026-11-09', end: '2026-11-15', running: false })
    expect(reviewedWeek('2026-11-20', on('2026-11-16', '2026-11-18', '2026-11-20'), 3)).toEqual({ start: '2026-11-16', end: '2026-11-22', running: true })
    // On Monday the finished week is the one before; nothing new to look at.
    expect(reviewedWeek('2026-11-23', on('2026-11-16', '2026-11-18', '2026-11-20'), 3).start).toBe('2026-11-16')
  })

  it('without a number of workouts to aim for, always the last full week', () => {
    expect(reviewedWeek('2026-11-22', on('2026-11-16', '2026-11-17', '2026-11-18'), null).start).toBe('2026-11-09')
  })
})

let n = 0
const set = (exerciseId: string, loadKg: number, reps: number, over: Partial<WeekSet> = {}): WeekSet => ({
  id: `s${++n}`, sessionId: 'w', exerciseId, key: exerciseId, loadKg, reps, completed: true, setType: 'working', completedAt: 100 + n, loadIncreasesDifficulty: true, ...over,
})
/** A set from before the week. */
const old = (exerciseId: string, loadKg: number, reps: number, over: Partial<WeekSet> = {}) => set(exerciseId, loadKg, reps, { completedAt: 0, ...over })
const liftOf = (id: string) => (id === 'bench-press' ? 'bench' : id === 'back-squat' ? 'squat' : null)

describe('what was new in the week', () => {
  it('one line per exercise with what it beats, the three lifts first', () => {
    const earlier = [old('barbell-row', 60, 8), old('bench-press', 90, 5), old('bench-press', 80, 8), old('back-squat', 140, 3)]
    const week = [set('barbell-row', 62.5, 8), set('bench-press', 92.5, 5), set('bench-press', 95, 3), set('back-squat', 130, 5)]
    expect(newBests(week, earlier, liftOf)).toMatchObject([
      // Two records in one week: the heavier one, against the best from before the week.
      { exerciseId: 'bench-press', kind: 'weight', loadKg: 95, reps: 3, previous: 90 },
      // Five reps with less weight than the best triple: more reps at this weight or more.
      { exerciseId: 'back-squat', kind: 'reps-at-weight', loadKg: 130, reps: 5, previous: 3 },
      { exerciseId: 'barbell-row', kind: 'weight', loadKg: 62.5, previous: 60 },
    ])
  })

  it('a heavier single comes before everything else of that lift', () => {
    const [best] = newBests([set('bench-press', 105, 1), set('bench-press', 90, 8)], [old('bench-press', 100, 1), old('bench-press', 90, 5)], liftOf)
    expect(best).toMatchObject({ kind: 'single', loadKg: 105, previous: 100 })
  })

  it('nothing the first time, for warm-ups, or on another machine', () => {
    expect(newBests([set('leg-press', 200, 10)], [], liftOf)).toEqual([])
    expect(newBests([set('bench-press', 95, 3, { setType: 'warmup' })], [old('bench-press', 90, 5)], liftOf)).toEqual([])
    expect(newBests([set('leg-press', 220, 10, { key: 'leg-press@b' })], [old('leg-press', 200, 10, { key: 'leg-press@a' })], liftOf)).toEqual([])
  })
})

const metrics = (start: string, workSets: number, over: Partial<WeekMetrics> = {}) => ({ week: isoWeekKey(start), start, workSets, effortUnknown: 0, avgRir: 2, tendonDays: { squat: 1, bench: 2, deadlift: 0 }, ...over }) as WeekMetrics
const input = (over: Partial<WeekInput> = {}): WeekInput => ({
  week: { start: '2026-11-16', end: '2026-11-22', running: false },
  workouts: [{ id: 'b', title: 'B', localDate: '2026-11-18', minutes: 52 }, { id: 'a', title: 'A', localDate: '2026-11-16', minutes: 47 }, { id: 'x', title: 'X', localDate: '2026-11-23', minutes: 90 }],
  target: { perWeek: 3, since: '2026-10-05' },
  usualMin: 50,
  weeks: [metrics('2026-10-26', 40), metrics('2026-11-02', 44), metrics('2026-11-09', 24), metrics('2026-11-16', 45)],
  lighterWeeks: [{ from: '2026-11-09', to: '2026-11-15' }],
  bests: [],
  ...over,
})

describe('the facts of the week', () => {
  it('done against planned, with only its own workouts', () => {
    expect(weekFacts(input())).toMatchObject({
      workouts: [{ id: 'a' }, { id: 'b' }],
      planned: 3,
      minutes: { average: 50, usual: 50 },
      sets: 45,
      // The lighter week isn't what is usual.
      usualSets: 42,
      repsLeft: { average: 2, sets: 45 },
      tendonDays: { squat: 1, bench: 2, deadlift: 0 },
      lighter: false,
    })
  })

  it('no target for a week the plan began in, and nothing usual after one week', () => {
    const f = weekFacts(input({ target: { perWeek: 3, since: '2026-11-17' }, weeks: [metrics('2026-11-02', 44), metrics('2026-11-16', 45, { avgRir: null, effortUnknown: 45 })] }))
    expect(f).toMatchObject({ planned: null, usualSets: null, repsLeft: null })
  })

  it('knows a lighter week, also when it doesn’t begin on a Monday', () => {
    const lighter = (from: string, to: string) => weekFacts(input({ lighterWeeks: [{ from, to }] })).lighter
    expect(lighter('2026-11-16', '2026-11-22')).toBe(true)
    expect(lighter('2026-11-18', '2026-11-24')).toBe(true)
    expect(lighter('2026-11-21', '2026-11-27')).toBe(false)
  })

  it('an empty week says so', () => {
    expect(weekFacts(input({ workouts: [], weeks: [] }))).toMatchObject({ workouts: [], minutes: null, sets: 0, usualSets: null, tendonDays: { squat: 0, bench: 0, deadlift: 0 } })
  })
})

import { describe, expect, it } from 'vitest'
import { getExercise } from '../catalog/catalog'
import { addDays } from '../time/time'
import { currentGap, sideGaps, type SideSet } from './sideBalance'

const ASOF = '2026-12-20'
const set = (exerciseId: string, daysAgo: number, side: 'left' | 'right' | 'both', o: Partial<SideSet> = {}): SideSet => ({
  sessionId: `s${daysAgo}`,
  localDate: addDays(ASOF, -daysAgo),
  exerciseId,
  setType: 'working',
  side,
  loadKg: 20,
  reps: 10,
  durationSec: null,
  rir: null,
  rpe: null,
  completed: true,
  ...o,
})
/** Both sides of a dumbbell row, in kg, on each day. */
const rows = (days: readonly number[], left: number, right: number, o: Partial<SideSet> = {}) =>
  days.flatMap((d) => [set('db-row', d, 'left', { loadKg: left, ...o }), set('db-row', d, 'right', { loadKg: right, ...o })])
const gaps = (sets: SideSet[]) => sideGaps(sets, getExercise, ASOF)

describe('left and right', () => {
  it('finds a weaker side that has been behind for weeks', () => {
    // 40 lb against 70 lb: 1 − 18.1/31.8 = 43%.
    const [g] = gaps(rows([50, 40, 30, 20, 10, 3], 18.1, 31.8))
    expect(g).toMatchObject({ exerciseId: 'db-row', weaker: 'left', by: 'load', sessions: 6, behind: 6, status: 'act', trend: 'steady' })
    expect(g!.gapPct).toBeCloseTo(43.1, 1)
  })

  it('says who is weaker the other way round too, and grades the size of the gap', () => {
    expect(gaps(rows([20, 10, 3], 22, 20))[0]).toMatchObject({ weaker: 'right', status: 'even' }) // 9.1%
    expect(gaps(rows([20, 10, 3], 22.7, 20))[0]).toMatchObject({ weaker: 'right', status: 'watch' }) // 11.9%
    expect(gaps(rows([20, 10, 3], 24, 20))[0]).toMatchObject({ weaker: 'right', status: 'act' }) // 16.7%
  })

  it('needs three workouts with both sides', () => {
    expect(gaps(rows([10, 3], 18, 30))).toEqual([])
    expect(gaps([...rows([10, 3], 18, 30), set('db-row', 1, 'left')])).toEqual([])
    expect(gaps([20, 10, 3].map((d) => set('db-row', d, 'both')))).toEqual([])
  })

  it('a gap that switches sides is variation, not a weaker side', () => {
    const sets = [...rows([40, 20], 24, 20), ...rows([30, 10, 3], 20, 24)]
    expect(gaps(sets)[0]).toMatchObject({ status: 'even', behind: 3, sessions: 5 })
  })

  it('uses effort only when both sides logged it', () => {
    const days = [20, 10, 3]
    const same = (l: Partial<SideSet>, r: Partial<SideSet>) => days.flatMap((d) => [set('db-row', d, 'left', l), set('db-row', d, 'right', r)])
    // Same weight and reps, but the right side had four more in it: 20×(1+10/30) against 20×(1+14/30).
    expect(gaps(same({ rir: 0 }, { rir: 4 }))[0]!.gapPct).toBeCloseTo(9.1, 1)
    expect(gaps(same({ rir: null }, { rir: 4 }))[0]!.gapPct).toBe(0)
    expect(gaps(same({ rpe: 10 }, { rpe: 6 }))[0]!.gapPct).toBeCloseTo(9.1, 1)
  })

  it('compares holds by time at the same load, and unloaded work by reps', () => {
    const hold = (l: number, r: number, load: { l: number; r: number } = { l: 0, r: 0 }) =>
      [20, 10, 3].flatMap((d) => [set('side-plank', d, 'left', { reps: null, durationSec: l, loadKg: load.l }), set('side-plank', d, 'right', { reps: null, durationSec: r, loadKg: load.r })])
    expect(gaps(hold(24, 40))[0]).toMatchObject({ by: 'time', weaker: 'left', gapPct: 40, status: 'act', left: 24, right: 40 })
    expect(gaps(hold(24, 40, { l: 5, r: 10 }))).toEqual([])
    const reps = [20, 10, 3].flatMap((d) => [set('step-up', d, 'left', { loadKg: null, reps: 8 }), set('step-up', d, 'right', { loadKg: null, reps: 10 })])
    expect(gaps(reps)[0]).toMatchObject({ by: 'reps', weaker: 'left', gapPct: 20 })
  })

  it('leaves out workouts that hurt, warm-ups, missed sets and old work', () => {
    const good = rows([20, 10, 3], 20, 20)
    expect(gaps([...good, ...rows([15, 8], 5, 20, { painScore: 4 })])[0]).toMatchObject({ sessions: 3, gapPct: 0 })
    expect(gaps([...good, ...rows([15, 8], 5, 20, { setType: 'warmup' })])[0]!.sessions).toBe(3)
    expect(gaps([...good, ...rows([15, 8], 5, 20, { completed: false })])[0]!.sessions).toBe(3)
    expect(gaps([...good, ...rows([57, 80], 5, 20)])[0]!.sessions).toBe(3)
  })

  it('sees a gap closing or widening', () => {
    const drift = (ls: number[]) => ls.flatMap((l, i) => rows([50 - i * 9], l, 30))
    expect(gaps(drift([20, 21, 22, 25, 26, 27]))[0]!.trend).toBe('closing')
    expect(gaps(drift([27, 26, 25, 22, 21, 20]))[0]!.trend).toBe('widening')
    expect(gaps(drift([20, 21, 22]))[0]!.trend).toBeNull()
  })

  it('the current gap follows the last four weeks when there is enough of them', () => {
    const sets = [...rows([50, 45, 40], 20, 30), ...rows([20, 10, 3], 27, 30)]
    expect(currentGap(sets, getExercise, ASOF, 'db-row')).toBeCloseTo(10, 5)
    expect(currentGap(rows([50, 45, 40], 20, 30), getExercise, ASOF, 'db-row')).toBeCloseTo(33.3, 1)
    expect(currentGap(sets, getExercise, ASOF, 'step-up')).toBeNull()
  })

  it('does not depend on the order of the log, and puts the biggest gap first', () => {
    const sets = [...rows([20, 10, 3], 20, 26), ...[20, 10, 3].flatMap((d) => [set('step-up', d, 'left', { loadKg: 10 }), set('step-up', d, 'right', { loadKg: 20 })])]
    const a = gaps(sets)
    expect(a.map((g) => g.exerciseId)).toEqual(['step-up', 'db-row'])
    expect(gaps([...sets].reverse())).toEqual(a)
  })
})

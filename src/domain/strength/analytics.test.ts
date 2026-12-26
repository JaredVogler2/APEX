import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { addDays } from '../time/time'
import { buildSeries, e1rmTrend, type AnalyticsSet } from './series'
import {
  goalStatus,
  liftNow,
  meetsStandard,
  supportingTargets,
  type AthleteStandards,
  type GoalLike,
  type LiftGroup,
} from './goals'
import { recentTrainingWeeks, weeklyMetrics, weekStreak } from '../load/metrics'
import { getExercise } from '../catalog/catalog'

const LB = 0.45359237
const STD: AthleteStandards = {
  benchPause: 'paused',
  squatDepth: 'competition',
  deadliftStyle: 'either',
  gear: 'raw',
  deadliftStrapsAllowed: false,
}
let n = 0
function S(over: Partial<AnalyticsSet> & { localDate: string }): AnalyticsSet {
  n++
  return {
    id: `set-${String(n).padStart(4, '0')}`,
    sessionId: `ses-${over.localDate}`,
    exerciseId: 'bench-press',
    key: 'bench-press#paused',
    liftGroup: 'bench',
    setType: 'working',
    loadKg: 100,
    reps: 5,
    rir: 2,
    rpe: null,
    completed: true,
    completedAt: n,
    verification: 'none',
    standard: { pause: 'paused', gear: 'raw' },
    loadMeaningful: true,
    side: 'both',
    durationSec: null,
    ...over,
  }
}

describe('series and trends', () => {
  it('one point per session with best e1RM, single and top load (golden)', () => {
    const sets = [
      S({ localDate: '2026-10-01', loadKg: 100, reps: 5 }),
      S({ localDate: '2026-10-01', loadKg: 105, reps: 3 }),
      S({ localDate: '2026-10-01', loadKg: 110, reps: 1 }),
      S({ localDate: '2026-10-01', setType: 'warmup', loadKg: 140, reps: 1 }),
    ]
    const p = buildSeries(sets).get('bench-press#paused')![0]!
    // 100×5 → 116.67; 105×3 → 115.5; 110×1 → 110 (single is its own value). Warm-up ignored.
    expect(p.repsOnly).toBeCloseTo(116.6667, 3)
    // With the 2 reps left on each set: 100 × 7 → 123.33, 105 × 5 → 122.5, 110 × 3 → 121.
    expect(p.estimate).toBeCloseTo(123.3333, 3)
    expect(sets.findIndex((x) => x.id === p.estimateSetId)).toBe(0)
    expect(p.bestSingle).toBe(110)
    expect(p.topLoad).toBe(110)
    // Reps left on the heaviest set, for judging how heavy the training really was.
    expect(buildSeries([S({ localDate: '2026-10-02', loadKg: 90, rir: 4 }), S({ localDate: '2026-10-02', loadKg: 100, rir: 1 })]).get('bench-press#paused')![0]!.topRir).toBe(1)
    expect(p.workSets).toBe(3)
  })

  it('trend requires minimum comparable data, then reports kg/week with an interval', () => {
    const few = buildSeries([S({ localDate: '2026-10-01' }), S({ localDate: '2026-10-08' })]).get(
      'bench-press#paused',
    )!
    expect(e1rmTrend(few, '2026-10-10').status).toBe('insufficient')
    const sets = Array.from({ length: 8 }, (_, i) =>
      S({ localDate: addDays('2026-09-01', i * 7), loadKg: 100 + i, reps: 5 }),
    )
    const t = e1rmTrend(buildSeries(sets).get('bench-press#paused')!, '2026-10-30')
    expect(t.status).toBe('ok')
    // +1 kg/week at 5 reps with 2 left → estimated max +1.2333 kg/week (Epley factor 37/30)
    expect(t.slopePerWeek!).toBeCloseTo(37 / 30, 6)
    expect(t.evidence).toHaveLength(8)
  })

  it('the same weight with fewer reps left each week is no progress', () => {
    // A training block asks for 3, then 2, then 1 rep left. Reps alone would call this a rise.
    const sets = Array.from({ length: 8 }, (_, i) => S({ localDate: addDays('2026-09-01', i * 7), loadKg: 100, reps: 3 + (i % 4), rir: 4 - (i % 4) }))
    expect(e1rmTrend(buildSeries(sets).get('bench-press#paused')!, '2026-10-30').slopePerWeek!).toBeCloseTo(0, 6)
  })

  it('analytics are invariant to record order and scale with units (properties)', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(
            fc.integer({ min: 0, max: 60 }),
            fc.integer({ min: 40, max: 200 }),
            fc.integer({ min: 1, max: 8 }),
          ),
          { minLength: 1, maxLength: 20 },
        ),
        (rows) => {
          const sets = rows.map(([d, kg, r], i) => ({
            ...S({ localDate: addDays('2026-09-01', d), loadKg: kg, reps: r }),
            id: `p${i}`,
          }))
          const a = buildSeries(sets)
            .get('bench-press#paused')!
            .map((p) => p.repsOnly)
          const b = buildSeries([...sets].reverse())
            .get('bench-press#paused')!
            .map((p) => p.repsOnly)
          expect(a).toEqual(b)
          const scaled = buildSeries(sets.map((s) => ({ ...s, loadKg: s.loadKg! * LB })))
            .get('bench-press#paused')!
            .map((p) => p.repsOnly)
          scaled.forEach((v, i) => expect(v!).toBeCloseTo(a[i]! * LB, 6))
        },
      ),
    )
  })
})

describe('goal status and the 1,000 lb club', () => {
  const total: GoalLike = {
    id: 'g1',
    kind: 'total',
    title: '1,000 lb total',
    lifts: ['squat', 'bench', 'deadlift'],
    targetKg: 1000 * LB,
    window: { kind: 'rolling-days', days: 365 },
    minVerification: 'self-confirmed',
    includeBaselines: false,
  }
  const benchGoal: GoalLike = {
    ...total,
    id: 'g2',
    kind: 'lift',
    title: '315 bench',
    lifts: ['bench'],
    targetKg: 315 * LB,
  }
  const single = (
    lift: 'squat' | 'bench' | 'deadlift',
    lb: number,
    date: string,
    over: Partial<AnalyticsSet> = {},
  ) =>
    S({
      localDate: date,
      liftGroup: lift,
      exerciseId: lift === 'squat' ? 'back-squat' : lift === 'bench' ? 'bench-press' : 'deadlift',
      key: `${lift}-key`,
      loadKg: lb * LB,
      reps: 1,
      rir: 0,
      verification: 'self-confirmed',
      standard:
        lift === 'bench'
          ? { pause: 'paused', gear: 'raw' }
          : lift === 'squat'
            ? { depth: 'competition', gear: 'raw' }
            : { gear: 'raw', straps: false },
      sessionId: `day-${date}`,
      ...over,
    })
  const args = (sets: AnalyticsSet[], goal = total) => ({
    goal,
    sets,
    baselines: [],
    standards: STD,
    now: (l: LiftGroup) => liftNow(l, buildSeries(sets).get(`${l}-key`) ?? [], [], '2026-11-28'),
    asOf: '2026-11-28',
  })

  it('rolling best total vs same-day total (golden)', () => {
    const sets = [
      single('squat', 365, '2026-10-01'),
      single('bench', 295, '2026-10-05'),
      single('deadlift', 405, '2026-10-10'),
      single('squat', 345, '2026-11-01'),
      single('bench', 285, '2026-11-01'),
      single('deadlift', 395, '2026-11-01'),
    ]
    const st = goalStatus(args(sets))
    expect(st.rollingTotalKg! / LB).toBeCloseTo(365 + 295 + 405, 6) // 1065
    expect(st.sameDayTotal!.kg / LB).toBeCloseTo(345 + 285 + 395, 6) // 1025
    expect(st.achieved).toBe(true)
    expect(st.remainingKg).toBe(0)
  })

  it('unverified, warm-up, failed, wrong-standard or estimated lifts never count', () => {
    const sets = [
      single('bench', 330, '2026-11-01', { verification: 'none' }),
      single('bench', 330, '2026-11-02', { setType: 'warmup' }),
      single('bench', 330, '2026-11-03', { completed: false }),
      single('bench', 330, '2026-11-04', { standard: { pause: 'touch-and-go', gear: 'raw' } }),
      S({ localDate: '2026-11-05', key: 'bench-key', loadKg: 300 * LB, reps: 5, rir: 0 }),
    ]
    const st = goalStatus(args(sets, benchGoal))
    expect(st.lines[0]!.best).toBeNull()
    expect(st.achieved).toBe(false)
    expect(st.lines[0]!.estimatedKg! / LB).toBeCloseTo(350, 3) // 300 × (1 + 5/30): shown separately as an estimate
  })

  it('old singles fall out of the rolling window', () => {
    const st = goalStatus(args([single('bench', 320, '2025-06-01')], benchGoal))
    expect(st.lines[0]!.best).toBeNull()
  })

  it('standards: TnG athlete accepts paused; wraps do not count for raw; straps blocked', () => {
    const tng = { ...STD, benchPause: 'touch-and-go' as const }
    expect(meetsStandard('bench', 'bench-press', { pause: 'paused', gear: 'raw' }, tng)).toBe(true)
    expect(meetsStandard('squat', 'back-squat', { depth: 'competition', gear: 'wraps' }, STD)).toBe(
      false,
    )
    expect(meetsStandard('deadlift', 'deadlift', { gear: 'raw', straps: true }, STD)).toBe(false)
    expect(
      meetsStandard(
        'deadlift',
        'sumo-deadlift',
        { gear: 'raw' },
        { ...STD, deadliftStyle: 'conventional' },
      ),
    ).toBe(false)
    expect(meetsStandard('bench', 'close-grip-bench', { pause: 'paused', gear: 'raw' }, STD)).toBe(
      false,
    )
  })

  it('supporting targets protect the bench goal', () => {
    // 1000 − 315 = 685 split by 365:455 → 304.9 / 380.1
    const t = supportingTargets({
      totalTargetKg: 1000,
      benchTargetKg: 315,
      benchBestKg: 285,
      squatKg: 365,
      deadliftKg: 455,
    })!
    expect(t.squatKg).toBeCloseTo(685 * (365 / 820), 9)
    expect(t.basis).toBe('your-ratio')
    expect(
      supportingTargets({
        totalTargetKg: 1000,
        benchTargetKg: 315,
        benchBestKg: null,
        squatKg: null,
        deadliftKg: null,
      })!.squatKg,
    ).toBeCloseTo(685 * 0.45, 9)
  })
})

describe('weekly metrics', () => {
  const muscles = (id: string) => {
    const e = getExercise(id)
    return e ? { primary: e.primary, secondary: e.secondary } : undefined
  }
  it('counts hard sets, unknown effort, muscle proxies and relative intensity (golden)', () => {
    const sets = [
      S({ localDate: '2026-11-23', rir: 1, loadKg: 90 }),
      S({ localDate: '2026-11-23', rir: 4, loadKg: 80 }),
      S({ localDate: '2026-11-24', rir: null, loadKg: 60 }),
      S({
        localDate: '2026-11-24',
        exerciseId: 'bulgarian-split-squat',
        key: 'bss',
        liftGroup: null,
        side: 'left',
        rir: 2,
        loadKg: 20,
        reps: 8,
      }),
      S({
        localDate: '2026-11-24',
        exerciseId: 'bulgarian-split-squat',
        key: 'bss',
        liftGroup: null,
        side: 'right',
        rir: 2,
        loadKg: 20,
        reps: 8,
      }),
    ]
    const [w] = weeklyMetrics(sets, muscles, (key) => (key === 'bench-press#paused' ? 100 : null))
    expect(w!.workSets).toBe(4) // 3 bench + (0.5 + 0.5) split squat
    expect(w!.hardSets).toBe(2) // RIR 1 bench + split-squat pair
    expect(w!.effortUnknown).toBe(1)
    expect(w!.muscleSets['pec-sternal']).toBe(3)
    expect(w!.muscleSets['quads']).toBe(1)
    expect(w!.intensity).toMatchObject({ from80to90: 1, lt70: 1, gte90: 1 })
    expect(w!.volumeByKey['bench-press#paused']).toBe(90 * 5 + 80 * 5 + 60 * 5)
  })
  it('week streak tolerates an in-progress week', () => {
    expect(weekStreak(['2026-11-10', '2026-11-17', '2026-11-03'], '2026-11-28')).toBe(3)
    expect(weekStreak(['2026-11-24', '2026-11-17'], '2026-11-28')).toBe(2)
    expect(weekStreak([], '2026-11-28')).toBe(0)
  })
})


it('keeps missing calendar weeks and the current partial week visible across a year boundary', () => {
  const metrics = weeklyMetrics([
    S({ localDate: '2026-12-20', side: 'left' }),
    S({ localDate: '2026-12-21', rir: null, rpe: null }),
    S({ localDate: '2027-01-11' }),
  ], () => undefined, () => null)
  const weeks = recentTrainingWeeks(metrics, '2027-01-05')
  expect(weeks).toHaveLength(8)
  expect(weeks[4]).toMatchObject({ start: '2026-12-14', metrics: { hardSets: 0.5 } })
  expect(weeks[5]).toMatchObject({ start: '2026-12-21', metrics: { hardSets: 0, effortUnknown: 1 } })
  expect(weeks[6]).toEqual({ start: '2026-12-28', metrics: undefined })
  expect(weeks[7]).toEqual({ start: '2027-01-04', metrics: undefined })
})

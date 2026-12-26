import { describe, expect, it } from 'vitest'
import { computeDashboard, type RawSession, type RawSet } from '../analytics/dashboard'
import { getExercise } from '../catalog/catalog'
import { addDays } from '../time/time'
import { investigateWeaknesses, type WeaknessInvestigationHistory } from './weaknessInvestigation'

const asOf = '2026-11-29'

function set(exerciseId: string, age: number, load: number, extra: Partial<RawSet> = {}): RawSet {
  const sessionId = `session-${age}`
  return {
    id: `${exerciseId}-${age}`,
    sessionId,
    exerciseId,
    equipmentId: null,
    setType: 'working',
    loadKg: load,
    reps: 6,
    rir: 2,
    rpe: null,
    completed: true,
    completedAt: Date.parse(addDays(asOf, -age)),
    localDate: addDays(asOf, -age),
    verification: 'none',
    standard: null,
    loadConvention: getExercise(exerciseId)!.loadConvention,
    side: 'both',
    durationSec: null,
    deletedAt: null,
    ...extra,
  }
}

function plank(age: number, sec: number) {
  return set('plank', age, 0, {
    setType: 'timed',
    reps: null,
    rir: null,
    durationSec: sec,
    durationMeasured: true,
  })
}

function dashboard(sets: RawSet[], goalNames = ['total', 'bench']) {
  const sessions: RawSession[] = [
    ...new Map(
      sets.map(({ sessionId, localDate, completedAt }) => [
        sessionId,
        {
          id: sessionId,
          status: 'completed' as const,
          localDate,
          startedAt: completedAt,
          endedAt: completedAt,
          pauses: [],
          timeBudgetMin: 40,
          deletedAt: null,
        },
      ]),
    ).values(),
  ]
  return computeDashboard({
    sets,
    sessions,
    body: [],
    baselines: [],
    dotsCategory: null,
    goals: goalNames.map((id) => ({
      id,
      title: id === 'total' ? '1,000 lb club' : '315 lb bench',
      kind: id === 'total' ? 'total' : 'lift',
      lifts: id === 'total' ? ['bench', 'squat', 'deadlift'] : ['bench'],
      targetKg: id === 'total' ? 453.6 : 142.9,
      window: { kind: 'rolling-days', days: 90 },
      minVerification: 'none',
      includeBaselines: false,
      deletedAt: null,
      status: 'active',
    })),
    standards: {
      gear: 'raw',
      benchPause: 'paused',
      squatDepth: 'competition',
      deadliftStyle: 'conventional',
      deadliftStrapsAllowed: false,
    },
    method: 'epley',
    maxReps: 8,
    asOf,
  })
}

const plankHistory = [plank(45, 60), plank(7, 38), plank(3, 40)]
const rowHistory = [
  set('barbell-row', 45, 80),
  set('barbell-row', 8, 66),
  set('barbell-row', 6, 67),
  ...[45, 8, 6].map((age) => set('chest-supported-row', age, 34, { equipmentId: 'bench-A' })),
]
const benchVariationHistory = [
  set('paused-bench', 48, 90),
  set('paused-bench', 10, 70),
  set('paused-bench', 6, 74),
]
const targetPhases = [
  ...[9, 4].map((age) =>
    set('bench-press', age, 98, {
      standard: { pause: 'paused' },
      phaseAssessment: { phase: 'off-chest', outcome: 'limited' },
    }),
  ),
  ...[9, 5].map((age) =>
    set('back-squat', age, 134, {
      standard: { depth: 'competition' },
      phaseAssessment: { phase: 'bottom', outcome: 'limited' },
    }),
  ),
  ...[8, 4].map((age) =>
    set('deadlift', age, 164, {
      phaseAssessment: { phase: 'floor', outcome: 'limited' },
    }),
  ),
]

function core(
  dash: ReturnType<typeof dashboard>,
  history?: readonly WeaknessInvestigationHistory[],
) {
  return investigateWeaknesses(dash, {}, history).candidates.find(
    ({ id }) => id === 'trunk-bracing',
  )
}

describe('goal weakness investigation', () => {
  it('follows an upstream pattern through intermediate positions, distinct goal lifts and overlapping goals', () => {
    const dash = dashboard([
      ...plankHistory,
      ...rowHistory,
      ...benchVariationHistory,
      ...targetPhases,
    ])
    const result = investigateWeaknesses(dash, {})
    const candidate = result.candidates[0]!
    expect(candidate.id).toBe('trunk-bracing')
    expect(candidate.evidenceLevel).toBe('corroborated')
    expect(candidate.observedLifts.toSorted()).toEqual(['bench', 'deadlift', 'squat'])
    expect(candidate.corroboratedLifts.toSorted()).toEqual(['bench', 'deadlift', 'squat'])
    expect(new Set(candidate.priority.lifts).size).toBe(3)
    const bench = candidate.priority.paths.find(({ lift }) => lift === 'bench')!
    const squat = candidate.priority.paths.find(({ lift }) => lift === 'squat')!
    expect(bench.goalIds).toEqual(['total', 'bench'])
    expect(squat.goalIds).toEqual(['total'])
    expect(squat.links.map(({ to, rank }) => [to, rank])).toEqual([
      ['Abdominal bracing capacity', 'measured'],
      ['Support the torso without a bench', 'curated'],
      ['Maintain torso position as the bar starts', 'measured'],
      ['Out of the bottom', 'curated'],
      ['Squat', 'observed'],
      ['1,000 lb club', 'observed'],
    ])
    expect(result.nextCheck?.stage).toBe('transfer')
    expect(new Set(candidate.evidenceSessionIds).size).toBe(candidate.evidenceSessionIds.length)

    const benchOnly = core(
      dashboard(
        [...plankHistory, ...rowHistory, ...benchVariationHistory, ...targetPhases],
        ['bench'],
      ),
    )!
    expect(benchOnly.priority.lifts).toEqual(['bench'])
    expect(benchOnly.priority.goalLinks.map(({ id }) => id)).toEqual(['bench'])
  })

  it('distinguishes observed lifts from mapped reach and asks for the independent contrast first', () => {
    const dash = dashboard([
      ...plankHistory,
      ...targetPhases.filter(({ exerciseId }) => exerciseId === 'back-squat'),
    ])
    const candidate = core(dash)!
    expect(candidate.evidenceLevel).toBe('possible')
    expect(candidate.priority.lifts.toSorted()).toEqual(['bench', 'deadlift', 'squat'])
    expect(candidate.observedLifts).toEqual(['squat'])
    expect(candidate.corroboratedLifts).toEqual([])
    expect(candidate.check).toMatchObject({
      stage: 'link',
      exerciseId: 'barbell-row',
      comparisonExerciseId: 'chest-supported-row',
    })
    expect(candidate.check.decision).toBeUndefined()
  })

  it('keeps claimed transfer provisional when phase observations mix load, effort or lift standard', () => {
    const squat = targetPhases.filter(({ exerciseId }) => exerciseId === 'back-squat')
    const invalid = [
      squat[0]!,
      { ...squat[1]!, loadKg: 170, rir: 4 },
      set('back-squat', 7, 134, {
        standard: { depth: 'unspecified' },
        phaseAssessment: { phase: 'bottom', outcome: 'limited' },
      }),
    ]
    const candidate = core(dashboard([...plankHistory, ...rowHistory, ...invalid]))!
    expect(candidate.corroboratedLifts).toEqual([])
    expect(candidate.observedLifts).toEqual(['squat'])
    expect(candidate.check.stage).toBe('phase')
    const phase = candidate.priority.paths
      .find(({ lift }) => lift === 'squat')!
      .links.find(({ to }) => to === 'Squat')!
    expect(phase.explanation).not.toContain('comparable recorded load')
    expect(phase.evidenceIds).not.toContain('session-7')
  })

  it('does not treat shorter loaded holds using another load as falling short of the previous baseline', () => {
    const carry = (age: number, loadKg: number, durationSec: number) =>
      set('farmer-carry', age, loadKg, {
        setType: 'timed',
        reps: null,
        durationSec,
        durationMeasured: true,
        rir: null,
      })
    const dash = dashboard([carry(49, 24, 45), carry(3, 32, 25), carry(1, 32, 20)])
    const benchmark = dash.assessments!.duration.find(
      ({ exerciseId }) => exerciseId === 'farmer-carry',
    )!
    expect(benchmark).toMatchObject({ previousValue: null, recentValue: 25, fixedLoadKg: 32 })
    expect(
      investigateWeaknesses(dash, {}).candidates.some(({ id }) => id === 'grip-capacity'),
    ).toBe(false)
  })

  it('excludes prescribed timer values and easy work from a diagnostic strength reference', () => {
    const dash = dashboard([
      { ...plank(45, 60), durationMeasured: false },
      plank(3, 40),
      set('barbell-row', 45, 80, { rir: 2 }),
      set('barbell-row', 3, 55, { rir: 6 }),
    ])
    expect(
      dash.assessments?.duration.find(({ exerciseId }) => exerciseId === 'plank'),
    ).toMatchObject({ previousValue: null, recentValue: 40 })
    expect(dash.assessments?.load.some(({ exerciseId }) => exerciseId === 'barbell-row')).toBe(
      false,
    )
  })

  it('holds a reviewed candidate and check until independent fresh matching observations exist', () => {
    const baseline = [
      ...plankHistory,
      ...targetPhases.filter(({ exerciseId }) => exerciseId === 'back-squat'),
    ]
    const candidate = core(dashboard(baseline))!
    const history: WeaknessInvestigationHistory[] = [
      {
        trialNumber: 1,
        previousTrials: [],
        investigation: {
          candidateId: candidate.id,
          checkId: candidate.check.id,
          stage: 'check',
          measurementIds: candidate.check.measurements.map(({ id }) => id),
        },
        reviews: [
          { trialNumber: 1, reviewedOn: addDays(asOf, -2), investigationOutcome: 'recorded' },
        ],
      },
    ]
    expect(core(dashboard(baseline), history)).toBeUndefined()
    expect(
      core(dashboard(baseline), [
        { ...history[0]!, investigation: { ...history[0]!.investigation!, candidateId: 'other' } },
      ]),
    ).toBeTruthy()
    const newEvidence = [
      ...baseline,
      ...rowHistory,
      set('barbell-row', 1, 68),
      set('barbell-row', 0, 66),
    ]
    expect(core(dashboard(newEvidence), history)?.check.stage).toBe('transfer')
  })

  it('offers a normal-work baseline when a goal exists but no weakness has evidence', () => {
    expect(investigateWeaknesses(dashboard([], ['bench']), {})).toMatchObject({
      candidates: [],
      nextCheck: { exerciseId: 'bench-press', stage: 'phase' },
    })
    expect(investigateWeaknesses(dashboard([], []), {}).nextCheck).toBeNull()
  })

  it('does not ask for a first baseline when the lift is already in the log', () => {
    const empty = investigateWeaknesses(dashboard([], ['bench']), {})
    expect(empty.hasBaseline).toBe(false)
    expect(empty.nextCheck!.title).toBe('Log a bench press baseline')
    const logged = investigateWeaknesses(dashboard([20, 13, 6].map((age) => set('bench-press', age, 100, { standard: { pause: 'paused', gear: 'raw' } })), ['bench']), {})
    expect(logged).toMatchObject({ candidates: [], hasBaseline: true, nextCheck: { title: 'Note where a hard bench press slows down', stage: 'phase' } })
  })
})

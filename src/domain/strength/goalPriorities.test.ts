import { describe, expect, it } from 'vitest'
import { computeDashboard, type BraceObservation, type Dashboard } from '../analytics/dashboard'
import { addDays } from '../time/time'
import { toKg } from '../units/mass'
import type { BenchmarkEvidence } from './benchmarks'
import { goalPriorities, weaknessEvidenceIsFresh } from './goalPriorities'
import type { GoalLike } from './goals'

const asOf = '2026-11-29'
const total = '1,000 lb club'
const bench = '315 lb bench'
const goals: (GoalLike & { deletedAt: null; status: string })[] = [
  {
    id: 'total',
    kind: 'total',
    title: total,
    lifts: ['bench', 'squat', 'deadlift'],
    targetKg: toKg(1000, 'lb'),
    window: { kind: 'rolling-days', days: 90 },
    minVerification: 'none',
    includeBaselines: false,
    deletedAt: null,
    status: 'active',
  },
  {
    id: 'bench',
    kind: 'lift',
    title: bench,
    lifts: ['bench'],
    targetKg: toKg(315, 'lb'),
    window: { kind: 'rolling-days', days: 90 },
    minVerification: 'none',
    includeBaselines: false,
    deletedAt: null,
    status: 'active',
  },
]

function dashboard(options: Partial<Dashboard> = {}): Dashboard {
  return {
    ...computeDashboard({
      goals,
      asOf,
      sets: [],
      sessions: [],
      body: [],
      baselines: [],
      standards: {
        benchPause: 'paused',
        squatDepth: 'competition',
        deadliftStyle: 'conventional',
        gear: 'raw',
        deadliftStrapsAllowed: false,
      },
      dotsCategory: null,
      method: 'epley',
      maxReps: 8,
    }),
    ...options,
  }
}

function brace(
  lift: BraceObservation['lift'],
  age: number,
  id = `session-${age}`,
): BraceObservation {
  return { lift, sessionId: id, localDate: addDays(asOf, -age) }
}

function benchmark(
  key: string,
  reps: number,
  recentKg: number,
  previousKg: number | null,
): BenchmarkEvidence {
  return {
    id: JSON.stringify([key, 'both', reps]),
    exerciseId: key.split(/[#@]/, 1)[0]!,
    key,
    side: 'both',
    reps,
    recentKg,
    previousKg,
  }
}

describe('goal training priorities', () => {
  it('requires a repeated report in separate recent sessions and ignores future and stale reports', () => {
    const observations = [
      brace('bench', 7),
      brace('bench', 7),
      brace('bench', 28),
      brace('bench', -1),
    ]
    expect(goalPriorities(dashboard({ braceObservations: observations }), {}).priorities).toEqual(
      [],
    )
    expect(
      goalPriorities(dashboard({ braceObservations: [...observations, brace('bench', 27)] }), {})
        .priorities,
    ).toMatchObject([
      {
        region: 'abs',
        confidence: 'candidate',
        lifts: ['bench'],
        goals: [total, bench],
        exerciseId: 'plank',
      },
    ])
  })

  it('prioritizes repeated brace loss across goal lifts over a measured one-lift gap', () => {
    const braceObservations = [
      brace('bench', 1),
      brace('bench', 6),
      brace('squat', 1),
      brace('squat', 6),
      brace('deadlift', 1),
    ]
    const benchmarks = [
      benchmark('bench-press#paused', 5, 110, 100),
      benchmark('triceps-pushdown@cable', 8, 25, 30),
    ]
    const result = goalPriorities(dashboard({ braceObservations, benchmarks }), {})
    expect(result.pendingGoals).toEqual([total, bench])
    expect(result.priorities).toMatchObject([
      {
        title: 'Core bracing',
        confidence: 'supported',
        lifts: ['bench', 'squat'],
        goals: [total, bench],
        exerciseId: 'plank',
      },
      { region: 'triceps', confidence: 'candidate', lifts: ['bench'], goals: [total, bench] },
    ])
    expect(result.priorities[0]!.evidence).toEqual([
      'Bench press had reported brace loss in 2 sessions over the last 28 days.',
      'Squat had reported brace loss in 2 sessions over the last 28 days.',
    ])
    const [core, triceps] = result.priorities
    expect(core!.signals).toEqual([
      { lift: 'bench', kind: 'brace-report', summary: core!.evidence[0] },
      { lift: 'squat', kind: 'brace-report', summary: core!.evidence[1] },
    ])
    expect(core!.goalLinks).toEqual([
      { id: 'total', title: total, lifts: ['bench', 'squat'] },
      { id: 'bench', title: bench, lifts: ['bench'] },
    ])
    expect(triceps!.signals).toEqual([
      {
        lift: 'bench',
        kind: 'benchmark',
        supportExerciseId: 'triceps-pushdown',
        summary: triceps!.evidence[0],
      },
    ])
  })

  it('scopes a hypothesis to unfinished goals reached by the lift', () => {
    const dash = dashboard({ braceObservations: [brace('squat', 3), brace('squat', 7)] })
    const result = goalPriorities(dash, {})
    expect(result.priorities[0]?.goals).toEqual([total])
    const totalAchieved = {
      ...dash,
      goals: dash.goals.map((goal) => ({ ...goal, achieved: goal.kind === 'total' })),
    }
    expect(goalPriorities(totalAchieved, {})).toEqual({ pendingGoals: [bench], priorities: [] })
    const benchReports = [brace('bench', 3), brace('bench', 7), ...dash.braceObservations]
    expect(
      goalPriorities({ ...totalAchieved, braceObservations: benchReports }, {}).priorities[0],
    ).toMatchObject({
      lifts: ['bench'],
      goals: [bench],
      goalLinks: [{ id: 'bench', title: bench, lifts: ['bench'] }],
    })
  })

  it('uses exact goal standards and machine-specific targets for a curated support gap', () => {
    const pausedBench = benchmark('bench-press#paused', 5, 95, null)
    const touchAndGo = benchmark('bench-press#touch-and-go', 6, 105, null)
    const support = benchmark('triceps-pushdown@cable', 8, 20, null)
    const otherSetup = benchmark('triceps-pushdown@other-cable', 8, 20, null)
    const targets = { [pausedBench.id]: 100, [touchAndGo.id]: 100, [support.id]: 25 }

    expect(
      goalPriorities(dashboard({ benchmarks: [touchAndGo, support] }), targets).priorities,
    ).toEqual([])
    expect(
      goalPriorities(dashboard({ benchmarks: [pausedBench, otherSetup] }), targets).priorities,
    ).toEqual([])
    const ranked = goalPriorities(
      dashboard({ benchmarks: [touchAndGo, support, pausedBench] }),
      targets,
    )
    expect(ranked.priorities).toMatchObject([
      {
        region: 'triceps',
        exerciseId: 'triceps-pushdown',
        confidence: 'candidate',
        lifts: ['bench'],
      },
    ])
    expect(ranked.priorities[0]!.evidence[0]).toContain('reached 80% of its saved target')
  })

  it('uses a direct accessory for the trial and names the original movements for the retest', () => {
    const benchmarks = [
      benchmark('back-squat#competition', 5, 140, 130),
      benchmark('front-squat', 5, 70, 85),
    ]
    const [priority] = goalPriorities(dashboard({ benchmarks }), {}).priorities
    expect(priority).toMatchObject({ region: 'quads', exerciseId: 'goblet-squat', goals: [total] })
    expect(priority?.signals).toMatchObject([
      { lift: 'squat', kind: 'benchmark', supportExerciseId: 'front-squat' },
    ])
    expect(priority?.success).toContain('Front squat and Back squat')
  })

  it('does not count one supporting movement as two independent sources when it spans goals', () => {
    const benchmarks = [
      benchmark('bench-press#paused', 5, 110, 100),
      benchmark('deadlift', 5, 132, 120),
      benchmark('barbell-row', 8, 48, 50),
    ]
    expect(goalPriorities(dashboard({ benchmarks }), {}).priorities).toMatchObject([
      { region: 'upper-back', confidence: 'candidate', lifts: ['bench', 'deadlift'] },
    ])
    benchmarks.push(benchmark('chest-supported-row', 8, 20, 22))
    expect(goalPriorities(dashboard({ benchmarks }), {}).priorities).toMatchObject([
      { region: 'upper-back', confidence: 'supported', lifts: ['bench', 'deadlift'] },
    ])
  })

  it('does not infer a goal weakness from a repeated sticking point or an unrelated lighter exercise', () => {
    const dash = dashboard({
      benchmarks: [benchmark('bench-press#paused', 5, 100, 80), benchmark('db-curl', 8, 5, 7.5)],
      sticking: { squat: { bottom: 5 }, bench: { lockout: 5 }, deadlift: {} },
    })
    expect(goalPriorities(dash, {}).priorities).toEqual([])
  })

  it('traces a measured support deficit to the movement, observed lift phase and goal', () => {
    const support = {
      ...benchmark('triceps-pushdown@cable', 8, 20, 27),
      recentSource: { sessionId: 'support-latest', setId: 'support-latest-set' },
    }
    const goal = {
      ...benchmark('bench-press#paused', 5, 108, 100),
      previousSource: { sessionId: 'bench-previous', setId: 'bench-previous-set' },
    }
    const dash = dashboard({
      benchmarks: [support, goal],
      phaseObservations: [
        {
          ...brace('bench', 4, 'observed-phase'),
          key: goal.key,
          phase: 'lockout',
          outcome: 'limited',
        },
      ],
    })
    const priority = goalPriorities(dash, {}).priorities[0]!
    expect(priority.paths).toMatchObject([
      {
        lift: 'bench',
        goalIds: ['total', 'bench'],
        links: [
          { rank: 'measured', evidenceIds: ['support-latest'] },
          { rank: 'curated' },
          { rank: 'observed', evidenceIds: ['observed-phase'] },
          { rank: 'measured', evidenceIds: ['bench-previous'] },
          { to: total },
          { to: bench },
        ],
      },
    ])
    expect(priority.measurements).toMatchObject([
      { kind: 'capacity', key: support.key, reps: 8, tracking: 'load' },
      { kind: 'movement', key: goal.key, reps: 5, phase: 'lockout', tracking: 'phase' },
      { kind: 'lift', key: goal.key, reps: 5, tracking: 'e1rm' },
    ])
  })

  it('keeps a useful differential when both lifts decline, without elevating a recovery confound', () => {
    const dash = dashboard({
      benchmarks: [
        benchmark('bench-press#paused', 5, 95, 100),
        benchmark('deadlift', 5, 145, 150),
        benchmark('barbell-row', 8, 35, 45),
        benchmark('chest-supported-row', 8, 30, 40),
      ],
    })
    expect(goalPriorities(dash, {}).priorities).toMatchObject([
      {
        region: 'upper-back',
        confidence: 'candidate',
        lifts: ['bench', 'deadlift'],
        paths: [
          {
            alternatives: expect.arrayContaining([
              expect.stringContaining('Both lifts are below their prior bests'),
            ]),
          },
          expect.any(Object),
        ],
      },
    ])
  })

  it('uses a supported versus unsupported row contrast with repeated bracing observations', () => {
    const dash = dashboard({
      braceObservations: [
        brace('squat', 5),
        brace('squat', 7),
        brace('deadlift', 5),
        brace('deadlift', 7),
      ],
      benchmarks: [
        benchmark('barbell-row', 8, 35, 50),
        benchmark('chest-supported-row', 6, 40, 39),
      ],
    })
    const priority = goalPriorities(dash, {}).priorities[0]!
    expect(priority.paths[0]?.links[0]).toMatchObject({
      from: 'Unsupported and chest-supported row comparison',
      to: 'Trunk bracing endurance',
      rank: 'measured',
    })
    expect(
      priority.measurements.filter((measurement) => measurement.kind === 'capacity'),
    ).toHaveLength(1)
    expect(weaknessEvidenceIsFresh(priority, addDays(asOf, -6), dash)).toBe(false)
    expect(weaknessEvidenceIsFresh(priority, addDays(asOf, -8), dash)).toBe(true)
    const onlyOneLiftRecurs = {
      ...dash,
      braceObservations: [
        brace('squat', 4),
        brace('squat', 6),
        brace('deadlift', 18),
        brace('deadlift', 20),
      ],
    }
    expect(weaknessEvidenceIsFresh(priority, addDays(asOf, -8), onlyOneLiftRecurs)).toBe(false)
  })
})

import { describe, expect, it } from 'vitest'
import { allExercises, getExercise } from '../catalog/catalog'
import type { Inventory } from '../catalog/graph'
import { mulberry32 } from '../ids/ids'
import type { PlannerInput } from '../planner/generate'
import { templateById } from '../planner/templates'
import { evaluateSafety } from '../resilience/safety'
import { addDays, type LocalDate } from '../time/time'
import { COMPARISON_ASSUMPTIONS, compareScenarios } from './compare'
import {
  analyzeExperiment,
  defaultWindows,
  EXPERIMENT_TEMPLATES,
  experimentBlocked,
  templatesFor,
  type AnalysisInput,
  type ExperimentPoint,
} from './experiment'
import { spearman, transferAssociations } from './transfer'

const START = '2026-10-01'
const KEY = 'bench-press|competition'

/** Two sessions a week (Mon/Thu pattern) from `from` for `days`, value = f(day) + seeded noise. */
function series(
  from: LocalDate,
  days: number,
  f: (t: number) => number,
  opts: { noise?: number; seed?: number; key?: string } = {},
): ExperimentPoint[] {
  const rand = mulberry32(opts.seed ?? 7)
  const out: ExperimentPoint[] = []
  for (let t = 0; t < days; t += t % 7 === 0 ? 3 : 4) {
    const noise = ((rand() + rand() + rand()) / 3 - 0.5) * 2 * (opts.noise ?? 1)
    out.push({
      sessionId: `s-${opts.key ?? 'k'}-${from}-${t}`,
      localDate: addDays(from, t),
      e1rm: Math.round((f(t) + noise) * 10) / 10,
      key: opts.key ?? KEY,
    })
  }
  return out
}

function input(points: ExperimentPoint[], over: Partial<AnalysisInput> = {}): AnalysisInput {
  const { baseline } = defaultWindows(START, 4)
  return {
    comparableKeys: [KEY],
    points,
    baseline,
    follow: { start: START, end: addDays(START, 27) },
    ...over,
  }
}

const before = (f: (t: number) => number, o = {}) => series(addDays(START, -42), 42, f, o)
const after = (f: (t: number) => number, o = {}) => series(START, 28, f, { seed: 11, ...o })

describe('experiment analysis', () => {
  it('known improvement: a clear jump beyond the noise is reported as likely improved', () => {
    const a = analyzeExperiment(input([...before(() => 140), ...after(() => 146)]))
    expect(a.verdict).toBe('improved')
    expect(a.effectKg!).toBeGreaterThan(4.5)
    expect(a.effectKg!).toBeLessThan(7.5)
    expect(a.interval!.low).toBeGreaterThan(0)
    expect(a.baseline.n).toBeGreaterThanOrEqual(10)
    expect(a.follow.n).toBeGreaterThanOrEqual(7)
    expect(a.headline).toMatch(/^Up about/)
    expect(a.cautions.join(' ')).toMatch(/not proof/)
  })

  it('no effect: same level before and after is "no meaningful change", not a fake win', () => {
    const a = analyzeExperiment(input([...before(() => 140), ...after(() => 140)]))
    expect(a.verdict).toBe('no-clear-change')
    expect(Math.abs(a.effectKg!)).toBeLessThan(1)
    expect(a.interval!.low).toBeGreaterThanOrEqual(-a.swcKg!)
    expect(a.interval!.high).toBeLessThanOrEqual(a.swcKg!)
  })

  it('a decline is reported as worse', () => {
    expect(analyzeExperiment(input([...before(() => 140), ...after(() => 134)])).verdict).toBe(
      'worse',
    )
  })

  it('progress that was already happening is not credited to the change', () => {
    // +0.5 kg/week throughout; nothing special happens at the start.
    const trend = (t0: number) => (t: number) => 140 + ((t0 + t) / 7) * 0.5
    const a = analyzeExperiment(input([...before(trend(0)), ...after(trend(42))]))
    expect(a.rawDiffKg!).toBeGreaterThan(2)
    expect(a.baseline.trendUsed).toBe(true)
    expect(a.verdict).not.toBe('improved')
    expect(Math.abs(a.effectKg!)).toBeLessThan(1.5)
    expect(a.cautions.join(' ')).toMatch(/already improving/)
  })

  it('confounded: a jump during a 5 % body-weight gain and a plan change is inconclusive', () => {
    const bodyweight = [
      ...Array.from({ length: 10 }, (_, i) => ({ localDate: addDays(START, -10 + i), kg: 90 })),
      ...Array.from({ length: 10 }, (_, i) => ({ localDate: addDays(START, 18 + i), kg: 94.5 })),
    ]
    const a = analyzeExperiment(
      input([...before(() => 140), ...after(() => 146)], {
        bodyweight,
        programChanges: [addDays(START, 10)],
      }),
    )
    expect(a.verdict).toBe('inconclusive')
    expect(a.headline).toMatch(/can't be separated/)
    const c = a.cautions.join(' ')
    expect(c).toMatch(/body weight rose about 5%/)
    expect(c).toMatch(/weekly plan changed/)
  })

  it('reported technique change or symptoms also block a causal-sounding verdict', () => {
    const pts = [...before(() => 140), ...after(() => 146)]
    expect(analyzeExperiment(input(pts, { reported: { technique: true } })).verdict).toBe(
      'inconclusive',
    )
    expect(
      analyzeExperiment(
        input(pts, { symptoms: [{ localDate: addDays(START, 5), level: 'caution' }] }),
      ).verdict,
    ).toBe('inconclusive')
    // Sleep alone is a caution, not a veto.
    const sleep = analyzeExperiment(input(pts, { reported: { sleep: true } }))
    expect(sleep.verdict).toBe('improved')
    expect(sleep.cautions.join(' ')).toMatch(/sleep/)
  })

  it('sparse data: says exactly what is missing instead of guessing', () => {
    const a = analyzeExperiment(input([...before(() => 140).slice(-2), ...after(() => 150)]))
    expect(a.verdict).toBe('insufficient')
    expect(a.effectKg).toBeNull()
    expect(a.interval).toBeNull()
    expect(a.needs).toBe('Log 1 more before.')
  })

  it('incompatible records (another setup or standard) are excluded and counted', () => {
    const odd = after(() => 170, { key: 'bench-press|wide-grip', seed: 3 })
    const a = analyzeExperiment(input([...before(() => 140), ...after(() => 140), ...odd]))
    expect(a.excluded).toBe(odd.length)
    expect(a.verdict).toBe('no-clear-change')
    expect(a.cautions[0]).toMatch(/left out/)
  })

  it('paused days are excluded from the follow-up', () => {
    const pts = [...before(() => 140), ...after((t) => (t >= 7 && t <= 13 ? 120 : 140))]
    const a = analyzeExperiment(
      input(pts, { pauses: [{ start: addDays(START, 7), end: addDays(START, 13) }] }),
    )
    expect(a.coverage.pausedDays).toBe(7)
    expect(a.coverage.followDays).toBe(21)
    expect(a.verdict).toBe('no-clear-change')
  })

  it('warns about regression to the mean after an unusually low stretch', () => {
    const b = before(() => 140)
    b[b.length - 1]!.e1rm = 132
    b[b.length - 2]!.e1rm = 133
    const a = analyzeExperiment(input([...b, ...after(() => 140)]))
    expect(a.cautions.join(' ')).toMatch(/regression to the mean/)
  })

  it('is deterministic and never invents numbers for missing estimates', () => {
    const pts = [...before(() => 140), ...after(() => 143)]
    pts.push({ sessionId: 'x', localDate: addDays(START, 3), e1rm: null, key: KEY })
    expect(analyzeExperiment(input(pts))).toEqual(analyzeExperiment(input(pts)))
  })

  it('templates change one variable, stay safe, and blocked lifts cannot start', () => {
    for (const t of EXPERIMENT_TEMPLATES) {
      expect(t.weeks).toBeGreaterThanOrEqual(3)
      expect(t.safety.length).toBeGreaterThan(10)
      expect(t.hypothesis('bench press')).not.toMatch(/max|1RM test|until failure/i)
    }
    expect(templatesFor('squat').some((t) => t.id === 'paused-bench')).toBe(false)
    const paused = EXPERIMENT_TEMPLATES.find((t) => t.id === 'paused-bench')!
    expect(getExercise(paused.planChange!.exerciseId!)).toBeTruthy()
    expect(experimentBlocked('bench', { paused: true, holdLoads: false, reason: null })).toMatch(
      /paused/,
    )
    expect(experimentBlocked('bench', { paused: false, holdLoads: true, reason: null })).toMatch(
      /on hold/,
    )
    expect(experimentBlocked('bench', { paused: false, holdLoads: false, reason: null })).toBeNull()
  })
})

describe('transfer associations (exploratory)', () => {
  const asOf = '2026-11-28'
  const weeks = 20
  const weekDate = (w: number) => addDays('2026-07-20', w * 7)

  it('spearman handles order, reversal, ties and constants', () => {
    expect(spearman([1, 2, 3, 4], [10, 20, 30, 40])).toBeCloseTo(1)
    expect(spearman([1, 2, 3, 4], [4, 3, 2, 1])).toBeCloseTo(-1)
    expect(spearman([1, 1, 2, 2], [1, 2, 3, 4])).toBeGreaterThan(0.8)
    expect(spearman([1, 1, 1], [1, 2, 3])).toBeNull()
  })

  it('finds a lagged positive association, labels it exploratory and suggests a test', () => {
    const rand = mulberry32(5)
    const volume = Array.from({ length: weeks }, () => Math.floor(rand() * 5))
    let e = 140
    const main = Array.from({ length: weeks }, (_, w) => {
      if (w > 0) e += volume[w - 1]! * 0.6 - 1.2 + (rand() - 0.5) * 0.6
      return { localDate: weekDate(w), e1rm: e }
    })
    const sets = volume.flatMap((n, w) =>
      Array.from({ length: n }, () => ({ localDate: weekDate(w) })),
    )
    const r = transferAssociations({
      main,
      candidates: [{ exerciseId: 'close-grip-bench', name: 'Close-grip bench', sets }],
      asOf,
      weeks,
    })
    expect(r.findings).toHaveLength(1)
    expect(r.findings[0]!.direction).toBe('positive')
    expect(['weak', 'moderate']).toContain(r.findings[0]!.strength)
    expect(r.findings[0]!.testable).toMatch(/^Test it/)
    expect(r.cautions[0]).toMatch(/^Exploratory/)
  })

  it('a shared upward trend alone is not an association', () => {
    const main = Array.from({ length: weeks }, (_, w) => ({
      localDate: weekDate(w),
      e1rm: 140 + w,
    }))
    const sets = Array.from({ length: weeks }, (_, w) =>
      Array.from({ length: 1 + Math.floor(w / 4) }, () => ({ localDate: weekDate(w) })),
    ).flat()
    const r = transferAssociations({
      main,
      candidates: [{ exerciseId: 'dips', name: 'Dips', sets }],
      asOf,
      weeks,
    })
    expect(r.findings[0]!.strength).toBe('none')
    expect(r.findings[0]!.testable).toBeNull()
  })

  it('sparse candidates are listed as not enough data; many candidates add a chance caution', () => {
    const main = Array.from({ length: weeks }, (_, w) => ({
      localDate: weekDate(w),
      e1rm: 140 + (w % 3),
    }))
    const few = [{ localDate: weekDate(18) }, { localDate: weekDate(19) }]
    const varied = (k: number) =>
      Array.from({ length: weeks }, (_, w) =>
        Array.from({ length: (w * k) % 4 }, () => ({ localDate: weekDate(w) })),
      ).flat()
    const r = transferAssociations({
      main,
      candidates: [
        { exerciseId: 'a', name: 'A', sets: few },
        { exerciseId: 'b', name: 'B', sets: varied(1) },
        { exerciseId: 'c', name: 'C', sets: varied(3) },
      ],
      asOf,
      weeks,
    })
    expect(r.sparse.map((s) => s.exerciseId)).toEqual(['a'])
    expect(r.findings.map((f) => f.exerciseId).sort()).toEqual(['b', 'c'])
    expect(r.cautions.join(' ')).toMatch(/by chance/)
    for (const f of r.findings) expect(['none', 'weak', 'moderate']).toContain(f.strength)
  })
})

describe('plan comparison (deterministic, no gain forecasts)', () => {
  const FULL: Inventory = {
    kinds: new Set([
      'barbell',
      'plates',
      'rack',
      'bench',
      'dumbbells',
      'cable',
      'machine-selectorized',
      'machine-plate-loaded',
      'bodyweight-station',
      'band',
    ]) as Inventory['kinds'],
  }
  const base: PlannerInput = {
    template: templateById('apex-3')!,
    dayKey: 'A',
    weekIndex: 0,
    budgetMin: 50,
    pool: allExercises(),
    inventory: FULL,
    constraints: evaluateSafety([], [], '2026-11-28'),
    exposure: new Map(),
    lifts: {
      bench: { e1rmKg: 120, baseline: null },
      squat: { e1rmKg: 160, baseline: null },
      deadlift: { e1rmKg: 190, baseline: null },
    },
    lastSet: () => null,
    exerciseE1rm: () => null,
    incrementKg: () => 2.5,
    barKg: (id) => (getExercise(id)?.equipment.includes('barbell') ? 20 : null),
    interventions: [],
    readiness: 'normal',
  }

  it('compares weekly time fit and workload for two plans, identically on repeat', () => {
    const scenarios = [
      { label: 'Current', templateId: 'apex-3', minutes: 50 },
      { label: 'Alternative', templateId: 'apex-4', minutes: 40 },
    ]
    const [a, b] = compareScenarios(base, scenarios)
    expect(a!.weekly.sessions).toBe(3)
    expect(b!.weekly.sessions).toBe(4)
    expect(a!.weekly.hardSets.bench).toBeGreaterThan(0)
    for (const r of [a!, b!]) {
      const sum = r.days.reduce((s, d) => s + d.estimatedMin, 0)
      expect(Math.abs(r.weekly.totalMin - sum)).toBeLessThanOrEqual(r.days.length) // rounding only
      for (const d of r.days) expect(d.estimatedMin).toBeLessThanOrEqual(r.minutes + 1)
    }
    expect(compareScenarios(base, scenarios)).toEqual([a, b])
    expect(COMPARISON_ASSUMPTIONS.join(' ')).toMatch(/does not predict strength gains/)
  })

  it('the athlete’s own changes come along to every plan compared', () => {
    const scenarios = [
      { label: 'Current', templateId: 'apex-3', minutes: 75 },
      { label: 'Alternative', templateId: 'apex-4', minutes: 75 },
    ]
    const without = compareScenarios(base, scenarios)
    const withMore = compareScenarios(base, scenarios, [{ id: 'e1', kind: 'sets', exerciseId: 'deadlift', sets: 5 }])
    withMore.forEach((r, i) => expect(r.weekly.hardSets.deadlift).toBeGreaterThan(without[i]!.weekly.hardSets.deadlift))
  })

  it('a too-short budget shows trimmed work rather than cut rests', () => {
    const [short] = compareScenarios(base, [{ label: 'Short', templateId: 'apex-3', minutes: 20 }])
    expect(short!.weekly.trimmed).toBeGreaterThan(0)
    expect(compareScenarios(base, [{ label: 'x', templateId: 'nope', minutes: 50 }])).toEqual([])
  })
})

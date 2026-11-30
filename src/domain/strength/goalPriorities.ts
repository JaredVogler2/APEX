import type { Dashboard } from '../analytics/dashboard'
import { BODY_REGIONS, REGION_INFO, type BodyRegionId } from '../body/muscleBalance'
import { getExercise } from '../catalog/catalog'
import { CURATED_EDGES } from '../catalog/graph'
import type { CatalogEdge } from '../catalog/types'
import { dayNumber, type LocalDate } from '../time/time'
import {
  compareBenchmark,
  representativeBenchmark,
  strengthImbalances,
  type StrengthImbalance,
} from './benchmarks'
import type { FocusMetricSpec } from './focusReview'
import { attachGoals, bracingPath, LIFT_NAMES, strengthPath, type WeaknessPath } from './goalPaths'
import type { LiftGroup } from './goals'

export interface GoalPrioritySignal {
  lift: LiftGroup
  summary: string
  kind: 'brace-report' | 'benchmark'
  supportExerciseId?: string
}

export interface GoalPriorityLink {
  id: string
  title: string
  lifts: LiftGroup[]
}

export interface GoalPriority {
  region: BodyRegionId
  lifts: LiftGroup[]
  goals: string[]
  goalLinks: GoalPriorityLink[]
  title: string
  evidence: string[]
  signals: GoalPrioritySignal[]
  exerciseId: string
  success: string
  confidence: 'candidate' | 'supported'
  paths: WeaknessPath[]
  measurements: FocusMetricSpec[]
}

type UnlinkedPriority = Omit<GoalPriority, 'goals' | 'goalLinks' | 'evidence'>

interface RankedPriority {
  priority: UnlinkedPriority
  sources: number
  gap: number
}

const exerciseList = new Intl.ListFormat('en')

// For multi-region movements, only surface a region when the catalog's support link describes
// a specific emphasis. A single weaker compound lift cannot isolate every muscle it trains.
const SUPPORT_EMPHASIS: Readonly<Record<string, BodyRegionId>> = {
  'close-grip-bench': 'triceps',
  'floor-press': 'triceps',
  'barbell-row': 'upper-back',
  'chest-supported-row': 'upper-back',
  'front-squat': 'quads',
  'good-morning': 'lower-back',
  'romanian-deadlift': 'hamstrings',
  'back-extension': 'lower-back',
  'incline-bench': 'chest',
  'db-bench': 'chest',
  'overhead-press': 'front-delts',
  'hack-squat': 'quads',
  'leg-press': 'quads',
  'bulgarian-split-squat': 'quads',
}

const TRIAL_ACCESSORY: Partial<Record<BodyRegionId, string>> = {
  triceps: 'triceps-pushdown',
  'upper-back': 'chest-supported-row',
  quads: 'goblet-squat',
  'lower-back': 'back-extension',
  hamstrings: 'leg-curl',
  glutes: 'hip-thrust',
  forearms: 'farmer-carry',
  chest: 'cable-fly',
  'front-delts': 'db-shoulder-press',
}

function distinctMeasurements(paths: readonly { measurements: FocusMetricSpec[] }[]) {
  const metrics = new Map<string, FocusMetricSpec>()
  for (const path of paths)
    for (const metric of path.measurements)
      if (!metrics.has(metric.id)) metrics.set(metric.id, metric)
  return [...metrics.values()]
}

/** Rank hypotheses for unfinished goals using repeated observations or like-for-like lift evidence. */
export function goalPriorities(
  dash: Dashboard,
  targets: Record<string, number>,
): {
  pendingGoals: string[]
  priorities: GoalPriority[]
} {
  const pending = dash.goals.filter((goal) => !goal.achieved && goal.kind !== 'bodyweight')
  const eligible = new Set(pending.flatMap((goal) => goal.lines.map((line) => line.lift)))
  const ranked = strengthPriorities(dash, targets, eligible)
  const core = bracingPriority(dash, targets, eligible)
  if (core) ranked.push(core)

  const importance = new Map<LiftGroup, number>()
  for (const goal of pending) {
    const deficit =
      goal.remainingKg === null ? 0 : Math.max(0, Math.min(1, goal.remainingKg / goal.targetKg))
    for (const { lift } of goal.lines) {
      const weight = 1 + deficit / Math.max(1, goal.lines.length)
      importance.set(lift, Math.max(importance.get(lift) ?? 0, weight))
    }
  }
  const impact = ({ priority }: RankedPriority) =>
    priority.lifts.reduce((sum, lift) => sum + (importance.get(lift) ?? 0), 0)
  ranked.sort(
    (a, b) =>
      Number(b.priority.confidence === 'supported') -
        Number(a.priority.confidence === 'supported') ||
      b.sources - a.sources ||
      impact(b) - impact(a) ||
      b.gap - a.gap ||
      a.priority.region.localeCompare(b.priority.region),
  )
  return {
    pendingGoals: goalTitles(pending),
    priorities: ranked.map(({ priority }) => {
      const goalLinks = pending.flatMap((goal) => {
        const lifts = priority.lifts.filter((lift) => goal.lines.some((line) => line.lift === lift))
        return lifts.length ? [{ id: goal.goalId, title: goal.title, lifts }] : []
      })
      return {
        ...priority,
        evidence: priority.signals.map((signal) => signal.summary),
        goals: goalTitles(goalLinks),
        goalLinks,
        paths: priority.paths.map((path) => attachGoals(path, goalLinks)),
      }
    }),
  }
}

function goalTitles(goals: readonly { title: string }[]): string[] {
  return [...new Set(goals.map((goal) => goal.title))]
}

function bracingPriority(
  dash: Dashboard,
  targets: Record<string, number>,
  eligible: ReadonlySet<LiftGroup>,
): RankedPriority | null {
  const end = dayNumber(dash.asOf)
  const sessions: Record<LiftGroup, Set<string>> = {
    bench: new Set(),
    squat: new Set(),
    deadlift: new Set(),
  }
  for (const { lift, sessionId, localDate } of dash.braceObservations ?? []) {
    const age = end - dayNumber(localDate)
    if (eligible.has(lift) && age >= 0 && age < 28) sessions[lift].add(sessionId)
  }
  const lifts = [...eligible].filter((lift) => sessions[lift].size >= 2)
  if (!lifts.length) return null
  const contrast = rowContrast(dash, targets)
  const paths = lifts.map((lift) => bracingPath(dash, lift, [...sessions[lift]], contrast))

  return {
    priority: {
      region: 'abs',
      lifts,
      title: 'Core bracing',
      signals: lifts.map((lift) => ({
        lift,
        kind: 'brace-report',
        summary: `${LIFT_NAMES[lift]} had reported brace loss in ${sessions[lift].size} sessions over the last 28 days.`,
      })),
      exerciseId: 'plank',
      success:
        'Over four weeks, look for fewer reported losses of brace and steadier sets at similar loads and reps.',
      confidence: lifts.length > 1 ? 'supported' : 'candidate',
      paths: paths.map(({ path }) => path),
      measurements: distinctMeasurements(paths),
    },
    sources: new Set(lifts.flatMap((lift) => [...sessions[lift]])).size,
    gap: 0,
  }
}

/** A supported row holding its own baseline is a useful contrast for a trunk-support hypothesis. */
function rowContrast(dash: Dashboard, targets: Record<string, number>) {
  const row = (id: string) =>
    representativeBenchmark(
      dash.benchmarks
        .filter((item) => item.exerciseId === id)
        .map((item) => compareBenchmark(item, targets)),
    )
  const unsupported = row('barbell-row')
  const supported = row('chest-supported-row')
  if (
    !unsupported ||
    !supported ||
    unsupported.ratio === null ||
    supported.ratio === null ||
    (unsupported.personalTarget === undefined) !== (supported.personalTarget === undefined) ||
    unsupported.ratio > 0.9 ||
    supported.ratio < 1
  )
    return undefined
  return { unsupported, supported }
}

interface SupportSignal {
  lift: LiftGroup
  gap: StrengthImbalance
  edge: CatalogEdge
}

function strengthPriorities(
  dash: Dashboard,
  targets: Record<string, number>,
  eligible: ReadonlySet<LiftGroup>,
): RankedPriority[] {
  const canonical = new Map<string, LiftGroup>()
  for (const { lift, keys } of dash.lifts) {
    if (eligible.has(lift)) for (const key of keys) canonical.set(key, lift)
  }
  const targetExercises = new Set(
    dash.benchmarks.filter((row) => canonical.has(row.key)).map((row) => row.exerciseId),
  )
  const supportIds = new Set(
    CURATED_EDGES.filter((edge) => edge.type === 'supports' && targetExercises.has(edge.to)).map(
      (edge) => edge.from,
    ),
  )
  if (supportIds.size === 0) return []

  // Filter before the imbalance engine chooses a benchmark for each lift. A recent set on a
  // different standard cannot displace the benchmark for the athlete's goal standard.
  const rows = dash.benchmarks
    .filter((row) => canonical.has(row.key) || supportIds.has(row.exerciseId))
    .map((row) => compareBenchmark(row, targets))
  const byRegion = new Map<BodyRegionId, SupportSignal[]>()
  for (const gap of strengthImbalances(rows).gaps) {
    const lift = canonical.get(gap.lift.row.key)
    const edge = CURATED_EDGES.find(
      (item) =>
        item.type === 'supports' &&
        item.from === gap.support.row.exerciseId &&
        item.to === gap.lift.row.exerciseId,
    )
    if (!lift || !edge) continue
    const region =
      SUPPORT_EMPHASIS[gap.support.row.exerciseId] ??
      BODY_REGIONS.find((region) =>
        gap.muscles.every((muscle) => REGION_INFO[region].muscles.includes(muscle)),
      )
    if (!region || !TRIAL_ACCESSORY[region]) continue
    const signals = byRegion.get(region) ?? []
    signals.push({ lift, gap, edge })
    byRegion.set(region, signals)
  }

  return [...byRegion.entries()].map(([region, signals]) => {
    const byLift = new Map<LiftGroup, SupportSignal>()
    for (const signal of signals) {
      if (!byLift.has(signal.lift)) byLift.set(signal.lift, signal)
    }
    const comparisons = [...byLift.values()]
    const highest = comparisons[0]!.gap
    const sourceId = highest.support.row.exerciseId
    const sources = new Set(comparisons.map((entry) => entry.gap.support.row.exerciseId))
    if (sources.size === 1) {
      const other = signals.find((entry) => entry.gap.support.row.exerciseId !== sourceId)
      if (other) {
        comparisons.push(other)
        sources.add(other.gap.support.row.exerciseId)
      }
    }
    const retestIds = new Set(
      comparisons.flatMap(({ gap }) => [gap.support.row.exerciseId, gap.lift.row.exerciseId]),
    )
    const retest = exerciseList.format([...retestIds].map((id) => getExercise(id)!.name))
    const paths = comparisons.map(({ lift, gap, edge }) =>
      strengthPath(lift, region, gap, edge, dash),
    )
    const supported =
      byLift.size > 1 && sources.size > 1 && comparisons.every(({ gap }) => !gap.bothDeclining)
    return {
      priority: {
        region,
        lifts: [...byLift.keys()],
        title: `${REGION_INFO[region].label} strength`,
        signals: comparisons.map(({ lift, gap }) => ({
          lift,
          kind: 'benchmark',
          supportExerciseId: gap.support.row.exerciseId,
          summary: benchmarkReason(gap),
        })),
        exerciseId: TRIAL_ACCESSORY[region]!,
        success: `After four weeks, repeat ${retest} with the same setups and rep counts. Look for gains in the supporting and goal lifts.`,
        confidence: supported ? 'supported' : 'candidate',
        paths: paths.map(({ path }) => path),
        measurements: distinctMeasurements(paths),
      },
      sources: sources.size,
      gap: highest.gap,
    }
  })
}

/** Closed focuses should recur only after fresh repeated sessions support the same finding. */
export function weaknessEvidenceIsFresh(
  priority: GoalPriority,
  afterDate: LocalDate,
  dash: Dashboard,
): boolean {
  if (priority.signals.some((signal) => signal.kind === 'brace-report')) {
    const repeated = priority.lifts.filter(
      (lift) =>
        new Set(
          dash.braceObservations
            .filter(
              (item) =>
                item.lift === lift &&
                item.localDate > afterDate &&
                item.localDate <= dash.asOf &&
                dayNumber(dash.asOf) - dayNumber(item.localDate) < 28,
            )
            .map((item) => item.sessionId),
        ).size >= 2,
    )
    return repeated.length >= (priority.confidence === 'supported' ? 2 : 1)
  }
  const sessions = new Set<string>()
  for (const metric of priority.measurements) {
    if (metric.kind !== 'capacity') continue
    const row = dash.benchmarks.find(
      (item) => item.key === metric.key && item.reps === metric.reps && item.side === metric.side,
    )
    for (const item of row?.recentSessions ?? [])
      if (item.localDate > afterDate && item.localDate <= dash.asOf) sessions.add(item.sessionId)
  }
  return sessions.size >= 2
}

function benchmarkReason(gap: StrengthImbalance): string {
  const support = getExercise(gap.support.row.exerciseId)!.name
  const lift = getExercise(gap.lift.row.exerciseId)!.name
  const reference = gap.basis === 'targets' ? 'its saved target' : 'its prior best'
  const supportPct = Math.round(gap.support.ratio * 100)
  const liftPct = Math.round(gap.lift.ratio * 100)
  return `${support} (${gap.support.row.reps} reps) reached ${supportPct}% of ${reference}. ${lift} (${gap.lift.row.reps} reps) reached ${liftPct}% of ${reference}. ${gap.relationship}`
}

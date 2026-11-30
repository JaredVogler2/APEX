import type { Dashboard } from '../analytics/dashboard'
import { BODY_REGIONS, REGION_INFO, type BodyRegionId } from '../body/muscleBalance'
import { getExercise } from '../catalog/catalog'
import { CURATED_EDGES } from '../catalog/graph'
import { dayNumber } from '../time/time'
import { compareBenchmark, strengthImbalances, type StrengthImbalance } from './benchmarks'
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
}

type UnlinkedPriority = Omit<GoalPriority, 'goals' | 'goalLinks' | 'evidence'>

interface RankedPriority {
  priority: UnlinkedPriority
  sources: number
  gap: number
}

const LIFT_LABEL: Record<LiftGroup, string> = {
  bench: 'Bench press',
  squat: 'Squat',
  deadlift: 'Deadlift',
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
}

const TRIAL_ACCESSORY: Partial<Record<BodyRegionId, string>> = {
  triceps: 'triceps-pushdown',
  'upper-back': 'chest-supported-row',
  quads: 'goblet-squat',
  'lower-back': 'back-extension',
  hamstrings: 'leg-curl',
  glutes: 'hip-thrust',
  forearms: 'farmer-carry',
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
  const core = bracingPriority(dash, eligible)
  if (core) ranked.push(core)

  ranked.sort(
    (a, b) =>
      Number(b.priority.confidence === 'supported') -
        Number(a.priority.confidence === 'supported') ||
      b.priority.lifts.length - a.priority.lifts.length ||
      b.sources - a.sources ||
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
      }
    }),
  }
}

function goalTitles(goals: readonly { title: string }[]): string[] {
  return [...new Set(goals.map((goal) => goal.title))]
}

function bracingPriority(dash: Dashboard, eligible: ReadonlySet<LiftGroup>): RankedPriority | null {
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

  return {
    priority: {
      region: 'abs',
      lifts,
      title: 'Core bracing',
      signals: lifts.map((lift) => ({
        lift,
        kind: 'brace-report',
        summary: `${LIFT_LABEL[lift]} had reported brace loss in ${sessions[lift].size} sessions over the last 28 days.`,
      })),
      exerciseId: 'plank',
      success:
        'Over four weeks, look for fewer reported losses of brace and steadier sets at similar loads and reps.',
      confidence: lifts.length > 1 ? 'supported' : 'candidate',
    },
    sources: new Set(lifts.flatMap((lift) => [...sessions[lift]])).size,
    gap: 0,
  }
}

interface SupportSignal {
  lift: LiftGroup
  gap: StrengthImbalance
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
    if (!lift || !gap.curated) continue
    const region =
      SUPPORT_EMPHASIS[gap.support.row.exerciseId] ??
      BODY_REGIONS.find((region) =>
        gap.muscles.every((muscle) => REGION_INFO[region].muscles.includes(muscle)),
      )
    if (!region || !TRIAL_ACCESSORY[region]) continue
    const signals = byRegion.get(region) ?? []
    signals.push({ lift, gap })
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
        confidence: byLift.size > 1 && sources.size > 1 ? 'supported' : 'candidate',
      },
      sources: sources.size,
      gap: highest.gap,
    }
  })
}

function benchmarkReason(gap: StrengthImbalance): string {
  const support = getExercise(gap.support.row.exerciseId)!.name
  const lift = getExercise(gap.lift.row.exerciseId)!.name
  const reference = gap.basis === 'targets' ? 'its saved target' : 'its prior best'
  const supportPct = Math.round(gap.support.ratio * 100)
  const liftPct = Math.round(gap.lift.ratio * 100)
  return `${support} (${gap.support.row.reps} reps) reached ${supportPct}% of ${reference}. ${lift} (${gap.lift.row.reps} reps) reached ${liftPct}% of ${reference}. ${gap.relationship}`
}

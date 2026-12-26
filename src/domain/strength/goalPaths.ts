import type { Dashboard } from '../analytics/dashboard'
import { REGION_INFO, type BodyRegionId } from '../body/muscleBalance'
import { getExercise, inSentence } from '../catalog/catalog'
import type { CatalogEdge } from '../catalog/types'
import { dayNumber } from '../time/time'
import type { BenchmarkEvidence, StrengthImbalance } from './benchmarks'
import type { FocusMetricSpec, FocusPhase } from './focusReview'
import type { LiftGroup } from './goals'
import type { GoalPriorityLink } from './goalPriorities'

export interface WeaknessPathLink {
  from: string
  to: string
  rank: 'measured' | 'observed' | 'curated' | 'missing'
  /** Session IDs open the records behind a link. */
  evidenceIds: string[]
  explanation: string
}

export interface WeaknessPath {
  lift: LiftGroup
  goalIds: string[]
  capacity: string
  function: string
  phase: string
  links: WeaknessPathLink[]
  alternatives: string[]
  nextTest: string
}

export const LIFT_NAMES: Record<LiftGroup, string> = {
  bench: 'Bench press',
  squat: 'Squat',
  deadlift: 'Deadlift',
}

const PHASE_NAMES: Record<FocusPhase, string> = {
  bottom: 'Out of the bottom',
  'off-chest': 'Off the chest',
  midrange: 'Midrange',
  lockout: 'Lockout',
  floor: 'Off the floor',
  knee: 'At the knees',
  grip: 'Grip',
  other: 'Selected phase',
  general: 'Overall lift position',
}

const MOVEMENT_FUNCTION: Partial<Record<BodyRegionId, string>> = {
  chest: 'Press from a stable shoulder position',
  'front-delts': 'Keep the press on its path',
  'upper-back': 'Maintain upper-back position under load',
  lats: 'Keep the bar close to the body',
  triceps: 'Extend the elbow under load',
  quads: 'Drive through knee extension',
  'lower-back': 'Keep torso position under load',
  hamstrings: 'Control the hip hinge under load',
  glutes: 'Extend the hips under load',
  forearms: 'Maintain grip under load',
}

function phaseOf(phase: CatalogEdge['phase']): FocusPhase {
  return phase === 'top' ? 'lockout' : (phase ?? 'general')
}

function sessions(row: BenchmarkEvidence): string[] {
  return [
    ...new Set(
      [row.recentSource?.sessionId, row.previousSource?.sessionId].filter(
        (id): id is string => id !== undefined,
      ),
    ),
  ]
}

export function attachGoals(path: WeaknessPath, goals: GoalPriorityLink[]): WeaknessPath {
  const links = goals.filter((goal) => goal.lifts.includes(path.lift))
  return {
    ...path,
    goalIds: links.slice(0, 30).map((goal) => goal.id),
    links: [
      ...path.links,
      ...links.slice(0, 8).map((goal): WeaknessPathLink => ({
        from: LIFT_NAMES[path.lift],
        to: goal.title,
        rank: 'observed',
        evidenceIds: [],
        explanation: 'This lift is included in your saved goal.',
      })),
    ],
  }
}

export function strengthPath(
  lift: LiftGroup,
  region: BodyRegionId,
  gap: StrengthImbalance,
  edge: CatalogEdge,
  dash: Dashboard,
): { path: WeaknessPath; measurements: FocusMetricSpec[] } {
  const support = gap.support.row
  const target = gap.lift.row
  const supportName = getExercise(support.exerciseId)?.name ?? support.exerciseId
  const capacity = `${REGION_INFO[region].label} strength`
  const movement = MOVEMENT_FUNCTION[region] ?? 'Maintain position under load'
  const phase = phaseOf(edge.phase)
  const phaseName = PHASE_NAMES[phase]
  const liftName = LIFT_NAMES[lift]
  const phaseEvidence = (dash.phaseObservations ?? []).filter(
    (observation) =>
      observation.key === target.key &&
      observation.phase === phase &&
      dayNumber(dash.asOf) - dayNumber(observation.localDate) < 28 &&
      observation.localDate <= dash.asOf,
  )
  const limited = new Set(
    phaseEvidence.flatMap(({ outcome, sessionId }) => (outcome === 'limited' ? [sessionId] : [])),
  )
  const controlled = new Set(
    phaseEvidence.flatMap(({ outcome, sessionId }) =>
      outcome === 'controlled' && !limited.has(sessionId) ? [sessionId] : [],
    ),
  )
  const observedSessions = [
    ...new Set(phaseEvidence.map((observation) => observation.sessionId)),
  ].slice(0, 100)
  const recorded = observedSessions.length > 0
  const nextTest = `Repeat ${inSentence(supportName)} and ${liftName.toLowerCase()} at the saved setups and rep counts. Record a phase check for ${phaseName.toLowerCase()} at a comparable load in Set details.`
  const alternatives = [
    'Recent workload, fatigue, or a change in setup can affect both benchmarks.',
  ]
  if (gap.bothDeclining)
    alternatives.push(
      'Both lifts are below their prior bests. Check whether performance rebounds together after normal recovery.',
    )
  if (region === 'upper-back')
    alternatives.push(
      'Compare unsupported and chest-supported rows against their own baselines to test whether trunk position affects the result.',
    )
  if (controlled.size > 0)
    alternatives.push('Recent phase checks also show control. Compare at the same load and effort.')

  return {
    path: {
      lift,
      goalIds: [],
      capacity,
      function: movement,
      phase: phaseName,
      alternatives,
      nextTest,
      links: [
        {
          from: supportName,
          to: capacity,
          rank: 'measured',
          evidenceIds: sessions(support),
          explanation:
            'The supporting exercise trails its own benchmark relative to the goal lift. Several muscles contribute to the result.',
        },
        {
          from: capacity,
          to: movement,
          rank: 'curated',
          evidenceIds: [],
          explanation: edge.note,
        },
        {
          from: movement,
          to: phaseName,
          rank: recorded ? 'observed' : 'missing',
          evidenceIds: observedSessions,
          explanation: recorded
            ? `Recent phase checks show ${limited.size} limited and ${controlled.size} controlled workouts.`
            : 'Record this phase at a comparable load to see whether the proposed movement link fits.',
        },
        {
          from: phaseName,
          to: liftName,
          rank: 'measured',
          evidenceIds: sessions(target),
          explanation:
            'The goal lift is compared with its own target or prior best using the recorded standard and setup.',
        },
      ],
    },
    measurements: [
      {
        id: `capacity:${support.id}`,
        label: `${supportName} at ${support.reps} reps`,
        kind: 'capacity',
        exerciseId: support.exerciseId,
        key: support.key,
        side: support.side,
        reps: support.reps,
        target: gap.support.benchmarkKg,
        tracking: 'load',
      },
      {
        id: `movement:${target.id}:${phase}`,
        label: `${liftName} · ${phaseName}`,
        kind: 'movement',
        exerciseId: target.exerciseId,
        key: target.key,
        lift,
        reps: target.reps,
        side: target.side,
        target: 2 / 3,
        tracking: 'phase',
        phase,
      },
      {
        id: `lift:${target.key}`,
        label: `${liftName} estimated max`,
        kind: 'lift',
        exerciseId: target.exerciseId,
        lift,
        key: target.key,
        reps: target.reps,
        side: target.side,
        tracking: 'e1rm',
      },
    ],
  }
}

export function bracingPath(
  dash: Dashboard,
  lift: LiftGroup,
  sessionIds: string[],
  contrast?: { unsupported: BenchmarkEvidence; supported: BenchmarkEvidence },
): { path: WeaknessPath; measurements: FocusMetricSpec[] } {
  const liftName = LIFT_NAMES[lift]
  const capacity = 'Trunk bracing endurance'
  const movement =
    lift === 'bench' ? 'Maintain the bench setup under load' : 'Maintain torso position under load'
  const phase = lift === 'bench' ? 'Drive from the chest' : 'Position through the lift'
  const contrastSessions = contrast
    ? [...new Set([...sessions(contrast.unsupported), ...sessions(contrast.supported)])]
    : []
  const target = dash.lifts.find((item) => item.lift === lift)
  const key =
    target?.points.findLast((point) => sessionIds.includes(point.sessionId))?.key ?? target?.keys[0]
  const exerciseId =
    key?.split(/[#@]/, 1)[0] ??
    ({ bench: 'bench-press', squat: 'back-squat', deadlift: 'deadlift' } as const)[lift]
  return {
    path: {
      lift,
      goalIds: [],
      capacity,
      function: movement,
      phase,
      alternatives: ['Setup, fatigue and technique can also lead to brace loss.'],
      nextTest: `Record whether you held your brace during comparable ${liftName.toLowerCase()} work sets and repeat a timed plank under the same conditions.`,
      links: [
        {
          from: contrast ? 'Unsupported and chest-supported row comparison' : 'Timed plank check',
          to: capacity,
          rank: contrast ? 'measured' : 'missing',
          evidenceIds: contrastSessions,
          explanation: contrast
            ? 'Unsupported rows trail their own benchmark while chest-supported rows hold theirs. This can help test whether trunk support changes the pattern.'
            : 'Log a timed plank baseline under consistent conditions to assess the proposed capacity.',
        },
        {
          from: capacity,
          to: movement,
          rank: 'curated',
          evidenceIds: [],
          explanation:
            'A steady brace can help you hold your setup and transfer force during a hard set.',
        },
        {
          from: movement,
          to: phase,
          rank: 'observed',
          evidenceIds: sessionIds,
          explanation:
            'Brace loss was reported in repeated workouts. Assess held braces in future comparable sets.',
        },
        {
          from: phase,
          to: liftName,
          rank: 'curated',
          evidenceIds: [],
          explanation:
            'A stronger brace may support this lift. Compare performance before and after the focus.',
        },
      ],
    },
    measurements: [
      {
        id: 'capacity:plank',
        label: 'Plank hold',
        kind: 'capacity',
        exerciseId: 'plank',
        tracking: 'duration',
      },
      {
        id: `movement:brace:${lift}`,
        label: `${liftName} · held brace`,
        kind: 'movement',
        exerciseId,
        key,
        lift,
        tracking: 'brace',
        target: 2 / 3,
      },
      {
        id: `lift:${lift}`,
        label: `${liftName} estimated max`,
        kind: 'lift',
        exerciseId,
        key,
        lift,
        tracking: 'e1rm',
      },
    ],
  }
}

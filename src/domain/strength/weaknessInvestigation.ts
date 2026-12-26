import type { Dashboard } from '../analytics/dashboard'
import { getExercise } from '../catalog/catalog'
import { parseComparableKey } from '../lifts/comparable'
import { dayNumber } from '../time/time'
import type { ComparableAssessment } from './benchmarks'
import type { FocusMetricSpec } from './focusReview'
import { attachGoals, LIFT_NAMES, type WeaknessPathLink } from './goalPaths'
import { goalPriorities, type GoalPriority, type GoalPriorityLink } from './goalPriorities'
import type { LiftGroup } from './goals'
import {
  INVESTIGATION_EDGES,
  INVESTIGATION_NODES,
  INVESTIGATION_ROOTS,
  INVESTIGATION_TERMINALS,
  type InvestigationEdge,
  type InvestigationRoot,
  type InvestigationTerminal,
} from './investigationLibrary'

interface CheckRule {
  measurementId: string
  supportsWhen: 'below' | 'at-least'
  threshold: number
}

export interface WeaknessCheck {
  id: string
  exerciseId: string
  comparisonExerciseId?: string
  title: string
  instructions: string
  stage: 'capacity' | 'link' | 'phase' | 'transfer'
  measurements: FocusMetricSpec[]
  decision?: CheckRule & { comparison?: CheckRule }
  plan?: { tracking: 'load' | 'duration'; reps: number; targetSeconds?: number }
}

export interface WeaknessInvestigationCandidate {
  id: string
  priority: GoalPriority
  evidenceLevel: 'corroborated' | 'possible' | 'needs-data'
  check: WeaknessCheck
  competing: string[]
  evidenceSessionIds: string[]
  observedLifts: LiftGroup[]
  corroboratedLifts: LiftGroup[]
}

export interface WeaknessInvestigation {
  pendingGoals: string[]
  candidates: WeaknessInvestigationCandidate[]
  nextCheck: WeaknessCheck | null
  /** Every lift behind an open goal has a recent estimate, so "log a baseline first" would be wrong. */
  hasBaseline: boolean
}

interface StoredCheck {
  stage: 'check' | 'training'
  candidateId: string
  checkId: string
  measurementIds: readonly string[]
}

interface StoredTrial {
  trialNumber: number
  investigation?: StoredCheck
}

/** The subset of a saved TrainingFocus needed to avoid re-proposing a reviewed check. */
export interface WeaknessInvestigationHistory extends StoredTrial {
  previousTrials: readonly StoredTrial[]
  reviews: readonly {
    trialNumber: number
    reviewedOn: string
    investigationOutcome?: 'supports' | 'weakens' | 'mixed' | 'recorded'
  }[]
}

const DAYS = 28
const REPEATED = 2
const MAX_EDGES = 5
const BELOW_REFERENCE = 0.9
const MINIMUM_CONTROL = 2 / 3
const MINIMUM_CORROBORATING_SESSIONS = 3
const LIFT_EXERCISE = { bench: 'bench-press', squat: 'back-squat', deadlift: 'deadlift' } as const
const CONFOUNDERS = [
  'Compare sets after normal recovery at similar effort. Fatigue, programming and setup changes can affect several lifts together.',
  'A sticking point or a lower exercise result can have several contributors. Check technique and look for transfer after a focused training block.',
]
const labels = new Map(INVESTIGATION_NODES.map(({ id, label }) => [id, label]))
const levelRank = { corroborated: 2, possible: 1, 'needs-data': 0 } as const

function unique<T>(items: readonly T[]): T[] {
  return [...new Set(items)]
}

function name(exerciseId: string): string {
  return getExercise(exerciseId)?.name ?? exerciseId
}

function recent(dash: Dashboard, localDate: string): boolean {
  const age = dayNumber(dash.asOf) - dayNumber(localDate)
  return age >= 0 && age < DAYS
}

interface Route {
  edges: InvestigationEdge[]
  terminal: InvestigationTerminal
}

/** Enumerate curated routes once. Keep a visited set on each branch and bound route length. */
function routesFrom(nodeId: string): Route[] {
  const routes: Route[] = []
  function visit(from: string, visited: ReadonlySet<string>, edges: InvestigationEdge[]) {
    for (const terminal of INVESTIGATION_TERMINALS) {
      if (terminal.nodeId === from && edges.length) routes.push({ terminal, edges })
    }
    if (edges.length >= MAX_EDGES) return
    for (const edge of INVESTIGATION_EDGES) {
      if (edge.from === from && !visited.has(edge.to)) {
        visit(edge.to, new Set([...visited, edge.to]), [...edges, edge])
      }
    }
  }
  visit(nodeId, new Set([nodeId]), [])
  return routes
}

const rootRoutes = INVESTIGATION_ROOTS.map((root) => ({
  root,
  routes: routesFrom(root.nodeId ?? root.id),
}))

type CheckSetup = {
  exerciseId: string
  comparisonExerciseId?: string
  tracking?: 'load' | 'duration'
}

interface Reference {
  row: ComparableAssessment
  target: number
  basis: 'personal target' | 'prior best'
  ratio: number
  sessionIds: string[]
}

interface Comparison {
  main?: Reference
  control?: Reference
  state: 'below' | 'steady' | 'ambiguous' | 'missing'
  repeated: boolean
  sessionIds: string[]
  text: string
}

function chooseReference(
  rows: readonly ComparableAssessment[],
  dash: Dashboard,
  targetOf: (row: ComparableAssessment) => number | null | undefined,
  basis: Reference['basis'],
): Reference | undefined {
  return rows
    .flatMap((row): Reference[] => {
      const target = targetOf(row)
      if (target == null || !Number.isFinite(target) || target <= 0) return []
      const dates = new Map<string, string>()
      for (const { sessionId, localDate } of row.recentSessions ?? []) {
        if (recent(dash, localDate) && (!dates.has(localDate) || sessionId < dates.get(localDate)!))
          dates.set(localDate, sessionId)
      }
      const sessionIds = dates.size
        ? unique([...dates.values()])
        : row.recentSource
          ? [row.recentSource.sessionId]
          : []
      if (!sessionIds.length) return []
      return [{ row, target, basis, ratio: row.recentValue / target, sessionIds }]
    })
    .sort(
      (a, b) =>
        b.sessionIds.length - a.sessionIds.length ||
        Math.abs(a.row.reps - 6) - Math.abs(b.row.reps - 6) ||
        a.row.id.localeCompare(b.row.id) ||
        (a.row.rir ?? 0) - (b.row.rir ?? 0),
    )[0]
}

function compareSetup(
  setup: CheckSetup,
  dash: Dashboard,
  targets: Record<string, number>,
): Comparison {
  const rows = dash.assessments?.[setup.tracking === 'duration' ? 'duration' : 'load'] ?? []
  const mainRows = rows.filter((row) => row.exerciseId === setup.exerciseId)
  const controlRows = rows.filter((row) => row.exerciseId === setup.comparisonExerciseId)
  const pick = (source: readonly ComparableAssessment[], basis: Reference['basis']) =>
    chooseReference(
      source,
      dash,
      basis === 'personal target' ? (row) => targets[row.id] : (row) => row.previousValue,
      basis,
    )
  const personalMain = pick(mainRows, 'personal target')
  const personalControl = pick(controlRows, 'personal target')
  const usePersonal = personalMain && (!setup.comparisonExerciseId || personalControl)
  const main = usePersonal ? personalMain : pick(mainRows, 'prior best')
  const control = usePersonal ? personalControl : pick(controlRows, 'prior best')
  const sessionIds = unique([...(main?.sessionIds ?? []), ...(control?.sessionIds ?? [])])
  if (!main) {
    return {
      main,
      control,
      state: 'missing',
      repeated: false,
      sessionIds,
      text: `Log ${name(setup.exerciseId)} at the same setup to establish a personal reference.`,
    }
  }

  const primary = `${name(setup.exerciseId)} reached ${Math.round(main.ratio * 100)}% of its ${main.basis}`
  const controlText = control
    ? `${name(control.row.exerciseId)} reached ${Math.round(control.ratio * 100)}% of its ${control.basis}.`
    : ''
  const repeated =
    main.sessionIds.length >= REPEATED &&
    (!setup.comparisonExerciseId || (control?.sessionIds.length ?? 0) >= REPEATED)
  const below = main.ratio < BELOW_REFERENCE
  const state =
    below && setup.comparisonExerciseId && (!control || control.ratio < BELOW_REFERENCE)
      ? 'ambiguous'
      : below
        ? 'below'
        : 'steady'
  const separateSetup = setup.comparisonExerciseId
    ? `${controlText || `The comparison needs a reference for ${name(setup.comparisonExerciseId)}.`} Compare each exercise with its own reference.`
    : 'This exercise measures a movement involving several muscles.'
  return { main, control, state, repeated, sessionIds, text: `${primary}. ${separateSetup}` }
}

function metricForReference(
  setup: CheckSetup,
  exerciseId: string,
  reference?: Reference,
): FocusMetricSpec {
  return {
    id: `capacity:${reference?.row.id ?? exerciseId}`,
    label: reference?.row.reps
      ? `${name(exerciseId)} · ${reference.row.reps} reps`
      : name(exerciseId),
    kind: 'capacity',
    tracking: setup.tracking ?? 'load',
    exerciseId,
    key: reference?.row.key,
    side: reference?.row.side,
    reps: setup.tracking === 'duration' ? undefined : reference?.row.reps,
    target: reference?.target,
    fixedLoadKg: reference?.row.fixedLoadKg,
    rir: reference?.row.rir,
  }
}

function comparisonMetrics(setup: CheckSetup, comparison: Comparison) {
  return [
    metricForReference(setup, setup.exerciseId, comparison.main),
    ...(setup.comparisonExerciseId
      ? [metricForReference(setup, setup.comparisonExerciseId, comparison.control)]
      : []),
  ]
}

function comparisonCheck(
  id: string,
  title: string,
  instructions: string,
  setup: CheckSetup,
  comparison: Comparison,
  stage: 'capacity' | 'link',
): WeaknessCheck {
  const measurements = comparisonMetrics(setup, comparison)
  const reference = comparison.main
  return {
    id,
    exerciseId: setup.exerciseId,
    comparisonExerciseId: setup.comparisonExerciseId,
    title,
    instructions,
    stage,
    measurements,
    decision:
      reference && (!setup.comparisonExerciseId || comparison.control)
        ? {
            measurementId: measurements[0]!.id,
            supportsWhen: 'below',
            threshold: BELOW_REFERENCE * reference.target,
            comparison: comparison.control
              ? {
                  measurementId: measurements[1]!.id,
                  supportsWhen: 'at-least',
                  threshold: BELOW_REFERENCE * comparison.control.target,
                }
              : undefined,
          }
        : undefined,
  }
}

interface PhaseEvidence {
  key?: string
  reps?: number
  side?: FocusMetricSpec['side']
  anchorLoadKg?: number
  rir?: number
  limited: string[]
  controlled: string[]
  measured: boolean
  legacy: boolean
}

function phaseEvidence(
  dash: Dashboard,
  terminal: InvestigationTerminal,
  brace: boolean,
): PhaseEvidence {
  const keys = dash.lifts.find(({ lift }) => lift === terminal.lift)?.keys ?? []
  const observations = (dash.phaseObservations ?? []).filter(
    (entry) =>
      entry.lift === terminal.lift &&
      keys.includes(entry.key) &&
      entry.phase === terminal.phase &&
      recent(dash, entry.localDate),
  )
  const candidates = observations
    .flatMap((anchor): PhaseEvidence[] => {
      if (!anchor.loadKg || !anchor.reps || anchor.rir == null || !anchor.side) return []
      const comparable = observations.filter(
        (entry) =>
          entry.key === anchor.key &&
          entry.side === anchor.side &&
          entry.reps === anchor.reps &&
          !!entry.loadKg &&
          entry.rir != null &&
          Math.abs(entry.rir - anchor.rir!) <= 1 &&
          Math.abs(entry.loadKg - anchor.loadKg!) <= Math.max(2.5, anchor.loadKg! * 0.05),
      )
      const byDate = new Map<string, (typeof comparable)[number]>()
      for (const entry of comparable) {
        const seen = byDate.get(entry.localDate)
        if (
          !seen ||
          (seen.outcome === 'controlled' && entry.outcome === 'limited') ||
          (seen.outcome === entry.outcome && entry.sessionId < seen.sessionId)
        )
          byDate.set(entry.localDate, entry)
      }
      const byWorkoutDay = [...byDate.values()]
      const limited = unique(
        byWorkoutDay
          .filter(({ outcome }) => outcome === 'limited')
          .map(({ sessionId }) => sessionId),
      )
      const controlled = unique(
        byWorkoutDay
          .filter(({ outcome }) => outcome === 'controlled')
          .map(({ sessionId }) => sessionId),
      ).filter((sessionId) => !limited.includes(sessionId))
      return [
        {
          key: anchor.key,
          reps: anchor.reps,
          side: anchor.side,
          anchorLoadKg: anchor.loadKg,
          rir: anchor.rir,
          limited,
          controlled,
          measured: true,
          legacy: false,
        },
      ]
    })
    .sort(
      (a, b) =>
        b.limited.length + b.controlled.length - a.limited.length - a.controlled.length ||
        a.key!.localeCompare(b.key!) ||
        a.reps! - b.reps! ||
        a.side!.localeCompare(b.side!) ||
        a.anchorLoadKg! - b.anchorLoadKg! ||
        a.rir! - b.rir!,
    )
  const best = candidates[0]
  if (best && best.limited.length + best.controlled.length >= REPEATED) return best

  for (const key of keys) {
    const matches = observations.filter((entry) => entry.key === key)
    const limited = unique(
      matches.filter(({ outcome }) => outcome === 'limited').map(({ sessionId }) => sessionId),
    )
    const controlled = unique(
      matches.filter(({ outcome }) => outcome === 'controlled').map(({ sessionId }) => sessionId),
    ).filter((sessionId) => !limited.includes(sessionId))
    if (limited.length || controlled.length)
      return {
        ...(best?.key === key ? best : undefined),
        key,
        limited,
        controlled,
        measured: false,
        legacy: false,
      }
  }
  const limited = brace
    ? unique(
        (dash.braceObservations ?? [])
          .filter((entry) => entry.lift === terminal.lift && recent(dash, entry.localDate))
          .map(({ sessionId }) => sessionId),
      )
    : []
  return { key: keys[0], limited, controlled: [], measured: false, legacy: limited.length > 0 }
}

function liftMetric(terminal: InvestigationTerminal, phase: PhaseEvidence): FocusMetricSpec {
  return {
    id: `lift:${phase.key ?? terminal.lift}`,
    label: `${LIFT_NAMES[terminal.lift]} estimated max`,
    kind: 'lift',
    exerciseId: phase.key ? parseComparableKey(phase.key).exerciseId : LIFT_EXERCISE[terminal.lift],
    tracking: 'e1rm',
    lift: terminal.lift,
    key: phase.key,
    side: phase.side,
  }
}

function phaseMetric(
  terminal: InvestigationTerminal,
  phase: PhaseEvidence,
  lift: FocusMetricSpec,
): FocusMetricSpec {
  return {
    id: `movement:${phase.key ?? terminal.lift}:${terminal.phase}`,
    label: `${LIFT_NAMES[terminal.lift]} · ${phaseLabel(terminal)}`,
    kind: 'movement',
    exerciseId: lift.exerciseId,
    tracking: 'phase',
    lift: terminal.lift,
    key: phase.key,
    phase: terminal.phase,
    side: phase.side,
    reps: phase.reps,
    target: MINIMUM_CONTROL,
    fixedLoadKg: phase.anchorLoadKg,
    rir: phase.rir,
  }
}

function phaseLabel(terminal: InvestigationTerminal): string {
  return terminal.phaseLabel ?? labels.get(terminal.nodeId) ?? terminal.phase
}

interface EvaluatedRoute {
  route: Route
  phase: PhaseEvidence
  witnesses: { edge: InvestigationEdge; comparison: Comparison }[]
  supported: boolean
  contradicted: boolean
  sessions: string[]
  phaseSessions: string[]
}

function assessRoute(
  route: Route,
  root: Comparison,
  dash: Dashboard,
  compare: (setup: CheckSetup) => Comparison,
): EvaluatedRoute {
  const brace =
    !!route.terminal.brace &&
    (route.edges[0]?.from === 'trunk-bracing' || route.edges[0]?.from === 'spinal-extensors')
  const phase = phaseEvidence(dash, route.terminal, brace)
  const witnesses = route.edges.flatMap((edge) =>
    edge.witness ? [{ edge, comparison: compare(edge.witness) }] : [],
  )
  const phaseSessions = unique([...phase.limited, ...phase.controlled])
  const phaseWeak =
    phase.measured &&
    phase.limited.length >= REPEATED &&
    phase.controlled.length / phaseSessions.length < MINIMUM_CONTROL
  const witnessAbove = witnesses.some(
    ({ comparison }) => comparison.state === 'steady' && comparison.repeated,
  )
  const contradicted =
    witnessAbove || (phase.measured && phase.controlled.length >= REPEATED && !phaseWeak)
  const sessions = unique([
    ...root.sessionIds,
    ...witnesses.flatMap(({ comparison }) => comparison.sessionIds),
    ...phaseSessions,
  ])
  const testableLinks = witnesses.filter(
    ({ edge }) => edge.witness?.exerciseId !== root.main?.row.exerciseId,
  )
  const supported =
    root.state === 'below' &&
    root.repeated &&
    phaseWeak &&
    !contradicted &&
    testableLinks.length > 0 &&
    testableLinks.every(({ comparison }) => comparison.state === 'below' && comparison.repeated) &&
    sessions.length >= MINIMUM_CORROBORATING_SESSIONS
  return { route, phase, witnesses, supported, contradicted, sessions, phaseSessions }
}

function routeOrder(a: EvaluatedRoute, b: EvaluatedRoute) {
  return (
    Number(a.contradicted) - Number(b.contradicted) ||
    Number(b.supported) - Number(a.supported) ||
    Number(b.phase.measured) - Number(a.phase.measured) ||
    b.phase.limited.length - a.phase.limited.length ||
    b.witnesses.filter(({ comparison }) => comparison.state === 'below').length -
      a.witnesses.filter(({ comparison }) => comparison.state === 'below').length ||
    a.route.edges.length - b.route.edges.length ||
    a.route.terminal.nodeId.localeCompare(b.route.terminal.nodeId)
  )
}

function phaseLink(route: EvaluatedRoute): WeaknessPathLink {
  const { terminal } = route.route
  const { phase, phaseSessions } = route
  const text = phase.legacy
    ? `${phase.limited.length} workouts reported brace loss. The exact phase and effort still need a check.`
    : phaseSessions.length
      ? `${phase.limited.length} limited and ${phase.controlled.length} controlled workouts${phase.measured ? ' at comparable recorded load, reps and effort' : ' on the recorded setup'}.`
      : 'Log whether this phase is controlled or limited at comparable load, reps and effort.'
  return {
    from: phaseLabel(terminal),
    to: LIFT_NAMES[terminal.lift],
    rank: phaseSessions.length ? 'observed' : 'missing',
    evidenceIds: phaseSessions,
    explanation: text,
  }
}

function edgeLink(
  edge: InvestigationEdge,
  terminal: InvestigationTerminal,
  comparison?: Comparison,
): WeaknessPathLink {
  return {
    from: labels.get(edge.from) ?? edge.from,
    to: edge.to === terminal.nodeId ? phaseLabel(terminal) : (labels.get(edge.to) ?? edge.to),
    rank: !comparison ? 'curated' : comparison.state === 'missing' ? 'missing' : 'measured',
    evidenceIds: comparison?.sessionIds ?? [],
    explanation: comparison ? `${edge.explanation} ${comparison.text}` : edge.explanation,
  }
}

function routeCheck(
  root: InvestigationRoot,
  result: Comparison,
  route: EvaluatedRoute,
): WeaknessCheck {
  const { terminal } = route.route
  const rootCheck = comparisonCheck(
    root.check.id,
    root.check.title,
    root.check.instructions,
    root.check,
    result,
    'capacity',
  )
  if (result.state !== 'below' || !result.repeated) return rootCheck
  const witness = route.witnesses.find(
    ({ comparison }) => comparison.state !== 'below' || !comparison.repeated,
  )
  if (witness?.edge.witness) {
    const setup = witness.edge.witness
    return comparisonCheck(
      `${root.id}:link:${witness.edge.from}:${witness.edge.to}`,
      `Check ${name(setup.exerciseId)}`,
      `Repeat ${name(setup.exerciseId)} at the usual setup, side, reps and effort in two workouts.${setup.comparisonExerciseId ? ` Repeat ${name(setup.comparisonExerciseId)} under its usual conditions to compare each exercise with its own benchmark.` : ''} ${witness.edge.explanation}`,
      setup,
      witness.comparison,
      'link',
    )
  }
  const lift = liftMetric(terminal, route.phase)
  const movement = phaseMetric(terminal, route.phase, lift)
  if (!route.supported)
    return {
      id: `${root.id}:phase:${terminal.lift}:${terminal.phase}:${route.phase.key ?? 'baseline'}`,
      exerciseId: lift.exerciseId,
      title: `Check ${LIFT_NAMES[terminal.lift].toLowerCase()} · ${phaseLabel(terminal).toLowerCase()}`,
      instructions:
        'In two workouts, use the same setup, reps, similar load and reps in reserve. Record controlled or limited in Set details and review the same phase from the same video angle if available.',
      stage: 'phase',
      measurements: [movement],
      decision: { measurementId: movement.id, supportsWhen: 'below', threshold: MINIMUM_CONTROL },
    }
  return {
    id: `${root.id}:transfer:${terminal.lift}:${terminal.phase}:${route.phase.key ?? 'baseline'}`,
    exerciseId: root.exerciseId,
    title: 'Test whether the improvement transfers',
    stage: 'transfer',
    instructions: `During a four-week focus, track ${name(root.check.exerciseId)} and repeat the same ${LIFT_NAMES[terminal.lift].toLowerCase()} phase check. Improved capacity alongside steadier technique and better lift performance supports transfer.`,
    measurements: [rootCheck.measurements[0]!, movement, lift],
  }
}

function distinctMetrics(measurements: FocusMetricSpec[]) {
  return [...new Map(measurements.map((measurement) => [measurement.id, measurement])).values()]
}

function sortedRoutes(routes: EvaluatedRoute[], importance: ReadonlyMap<LiftGroup, number>) {
  return [...routes].sort(
    (a, b) =>
      routeOrder(a, b) ||
      (importance.get(b.route.terminal.lift) ?? 0) - (importance.get(a.route.terminal.lift) ?? 0),
  )
}

function goalLinksFor(dash: Dashboard, lifts: LiftGroup[]): GoalPriorityLink[] {
  return dash.goals.flatMap((goal) => {
    if (goal.achieved || goal.kind === 'bodyweight') return []
    const matched = lifts.filter((lift) => goal.lines.some((line) => line.lift === lift))
    return matched.length ? [{ id: goal.goalId, title: goal.title, lifts: matched }] : []
  })
}

function goalImportance(dash: Dashboard): Map<LiftGroup, number> {
  const importance = new Map<LiftGroup, number>()
  for (const goal of dash.goals) {
    if (goal.achieved || goal.kind === 'bodyweight') continue
    const deficit =
      goal.remainingKg == null || goal.targetKg <= 0
        ? 0
        : Math.min(1, Math.max(0, goal.remainingKg / goal.targetKg))
    for (const { lift } of goal.lines) {
      const weight = 1 + deficit / Math.max(1, goal.lines.length)
      importance.set(lift, Math.max(importance.get(lift) ?? 0, weight))
    }
  }
  return importance
}

function graphCandidate(
  root: InvestigationRoot,
  routes: Route[],
  dash: Dashboard,
  importance: ReadonlyMap<LiftGroup, number>,
  compare: (setup: CheckSetup) => Comparison,
): WeaknessInvestigationCandidate | null {
  const evidence = compare(root.check)
  if (evidence.state === 'steady' && evidence.repeated) return null
  const options = sortedRoutes(
    routes
      .filter(({ terminal }) => importance.has(terminal.lift))
      .map((route) => assessRoute(route, evidence, dash, compare)),
    importance,
  )
  const affirmative = options.filter((option) => !option.contradicted)
  const hasObservedLimitation = affirmative.some(
    ({ phase }) => !phase.legacy && phase.limited.length > 0,
  )
  const hasRepeatedBraceLoss =
    affirmative.filter(({ phase }) => phase.legacy && phase.limited.length >= REPEATED).length > 0
  if (
    !affirmative.length ||
    (evidence.state !== 'below' && !hasObservedLimitation && !hasRepeatedBraceLoss)
  )
    return null
  const bestByLift = [
    ...new Map(
      affirmative.toReversed().map((option) => [option.route.terminal.lift, option]),
    ).values(),
  ].sort(routeOrder)
  // Observed limitations define a current priority. Other mapped lifts remain plausible reach only
  // and are shown when the root currently has a measured shortfall.
  const selected = bestByLift.filter(
    ({ phase }) => evidence.state === 'below' || phase.limited.length > 0,
  )
  if (!selected.length) return null
  const leading = selected[0]!
  const observedLifts = selected
    .filter(({ phase }) => phase.limited.length > 0)
    .map(({ route }) => route.terminal.lift)
  const corroboratedLifts = selected
    .filter(({ supported }) => supported)
    .map(({ route }) => route.terminal.lift)
  const check = routeCheck(root, evidence, leading)
  const lifts = selected.map(({ route }) => route.terminal.lift)
  const goalLinks = goalLinksFor(dash, lifts)
  const corroborated = selected.some(({ supported }) => supported)
  const possible =
    evidence.state === 'below' ||
    evidence.state === 'ambiguous' ||
    selected.some(({ witnesses }) =>
      witnesses.some(({ comparison }) => comparison.state === 'below'),
    )
  const competing = unique([
    ...root.alternatives,
    ...(evidence.state === 'ambiguous'
      ? [
          'The comparison has not separated this capacity from a broader change in training performance.',
        ]
      : []),
    ...(options.some(({ contradicted }) => contradicted)
      ? [
          'Another mapped route showed controlled technique or a stable movement check. Keep its contribution provisional.',
        ]
      : []),
    ...CONFOUNDERS,
  ])
  const focusMetrics = [metricForReference(root.check, root.check.exerciseId, evidence.main)]
  const paths = selected.map((option) => {
    const {
      route: { terminal, edges },
      phase,
      witnesses,
    } = option
    const lift = liftMetric(terminal, phase)
    const phaseCheck = phaseMetric(terminal, phase, lift)
    if (option.supported || (!corroborated && option === leading)) {
      focusMetrics.push(phaseCheck, lift)
    }
    return attachGoals(
      {
        lift: terminal.lift,
        goalIds: [],
        capacity: root.title,
        function: labels.get(edges[0]!.to) ?? edges[0]!.to,
        phase: phaseLabel(terminal),
        alternatives: competing,
        nextTest: routeCheck(root, evidence, option).instructions,
        links: [
          {
            from: name(root.check.exerciseId),
            to: root.title,
            rank: evidence.main ? 'measured' : 'missing',
            evidenceIds: evidence.sessionIds,
            explanation: evidence.text,
          },
          ...edges.map((edge) =>
            edgeLink(edge, terminal, witnesses.find((entry) => entry.edge === edge)?.comparison),
          ),
          phaseLink(option),
        ],
      },
      goalLinks,
    )
  })
  const summaries = selected.map(({ route: { terminal }, phase }) => ({
    lift: terminal.lift,
    kind: phase.legacy ? ('brace-report' as const) : ('benchmark' as const),
    supportExerciseId: root.check.exerciseId,
    summary: phase.limited.length
      ? `${LIFT_NAMES[terminal.lift]} has ${phase.limited.length} workouts reporting ${phase.legacy ? 'brace loss' : `${phaseLabel(terminal).toLowerCase()} as limited`}.`
      : `${LIFT_NAMES[terminal.lift]} is connected by a proposed movement pathway. Log a phase check to test this route.`,
  }))
  return {
    id: root.id,
    evidenceLevel: corroborated ? 'corroborated' : possible ? 'possible' : 'needs-data',
    check,
    competing,
    observedLifts,
    corroboratedLifts,
    evidenceSessionIds: unique(selected.flatMap(({ sessions }) => sessions)).sort(),
    priority: {
      region: root.region,
      lifts,
      goals: unique(goalLinks.map(({ title }) => title)),
      goalLinks,
      title: root.title,
      evidence: [evidence.text, ...summaries.map(({ summary }) => summary)],
      signals: summaries,
      exerciseId: root.exerciseId,
      success:
        'Repeat the same capacity and lift-phase checks after four weeks. Look for better capacity, steadier reps and improvement in the linked lifts before reassessing.',
      confidence: corroborated ? 'supported' : 'candidate',
      paths,
      measurements: distinctMetrics(focusMetrics),
    },
  }
}

function directCandidate(priority: GoalPriority): WeaknessInvestigationCandidate {
  const exerciseId =
    priority.measurements.find(({ kind }) => kind === 'capacity')?.exerciseId ?? priority.exerciseId
  const measurement = priority.measurements.find(
    (metric) => metric.kind === 'capacity' && metric.exerciseId === exerciseId,
  )
  const target = measurement?.target
  const competing = unique(priority.paths.flatMap(({ alternatives }) => alternatives))
  const hasReports = priority.signals.some(({ kind }) => kind === 'brace-report')
  return {
    id: `direct:${priority.region}`,
    priority: { ...priority, confidence: 'candidate' },
    evidenceLevel: hasReports || target !== undefined ? 'possible' : 'needs-data',
    check: {
      id: `direct:${priority.region}:${exerciseId}`,
      exerciseId,
      stage: 'capacity',
      title: `Retest ${name(exerciseId)}`,
      instructions: priority.paths[0]?.nextTest ?? priority.success,
      measurements: measurement ? [measurement] : [],
      decision:
        target !== undefined && measurement
          ? {
              measurementId: measurement.id,
              supportsWhen: 'below',
              threshold: BELOW_REFERENCE * target,
            }
          : undefined,
    },
    competing,
    observedLifts: unique(
      priority.paths
        .filter(({ links }) =>
          links.some(({ rank, evidenceIds }) => rank === 'observed' && evidenceIds.length),
        )
        .map(({ lift }) => lift),
    ),
    corroboratedLifts: [],
    evidenceSessionIds: unique(
      priority.paths.flatMap(({ links }) => links.flatMap(({ evidenceIds }) => evidenceIds)),
    ).sort(),
  }
}

const hasEstimate = (dash: Dashboard, lift: LiftGroup) =>
  dash.lifts.find((entry) => entry.lift === lift)?.now?.from === 'log'

function baselineCheck(
  dash: Dashboard,
  importance: ReadonlyMap<LiftGroup, number>,
): WeaknessCheck | null {
  const lift = [...importance.keys()].sort((a, b) => {
    return (
      Number(hasEstimate(dash, a)) - Number(hasEstimate(dash, b)) ||
      importance.get(b)! - importance.get(a)! ||
      a.localeCompare(b)
    )
  })[0]
  if (!lift) return null
  const key = dash.lifts.find((entry) => entry.lift === lift)?.keys[0]
  const exerciseId = key ? parseComparableKey(key).exerciseId : LIFT_EXERCISE[lift]
  const lower = LIFT_NAMES[lift].toLowerCase()
  const logged = hasEstimate(dash, lift)
  return {
    id: `baseline:${key ?? lift}`,
    exerciseId,
    stage: 'phase',
    title: logged ? `Note where a hard ${lower} slows down` : `Log a ${lower} baseline`,
    instructions: logged
      ? 'After a hard set, open Set details and mark the part that slowed or felt unstable. The same place on two days points to what limits the lift.'
      : 'On normal work sets, keep the same setup and record load, reps and reps in reserve. If a phase slows or feels unstable, mark it in Set details. Repeat on another day to see whether it recurs.',
    measurements: [
      {
        id: `lift:${key ?? lift}`,
        label: `${LIFT_NAMES[lift]} estimated max`,
        kind: 'lift',
        exerciseId,
        tracking: 'e1rm',
        lift,
        key,
      },
    ],
  }
}

/** Rank trained capacities by corroboration and unique goal-lift impact. The graph proposes what to test. */
export function investigateWeaknesses(
  dash: Dashboard,
  targets: Record<string, number>,
  history: readonly WeaknessInvestigationHistory[] = [],
): WeaknessInvestigation {
  const base = goalPriorities(dash, targets)
  const importance = goalImportance(dash)
  const comparisons = new Map<string, Comparison>()
  const compare = (setup: CheckSetup) => {
    const id = JSON.stringify([
      setup.exerciseId,
      setup.comparisonExerciseId,
      setup.tracking ?? 'load',
    ])
    const saved = comparisons.get(id)
    if (saved) return saved
    const result = compareSetup(setup, dash, targets)
    comparisons.set(id, result)
    return result
  }
  const graph = rootRoutes.flatMap(
    ({ root, routes }) => graphCandidate(root, routes, dash, importance, compare) ?? [],
  )
  const direct = base.priorities
    .filter((priority) => !graph.some(({ priority: candidate }) => candidate.region === priority.region))
    .map(directCandidate)
  const candidates = [...graph, ...direct].filter(
    (candidate) => !heldByRecentReview(candidate, history, dash),
  )
  const impact = (lifts: readonly LiftGroup[]) =>
    unique(lifts).reduce((total, lift) => total + (importance.get(lift) ?? 0), 0)
  candidates.sort(
    (a, b) =>
      levelRank[b.evidenceLevel] - levelRank[a.evidenceLevel] ||
      impact(b.corroboratedLifts) - impact(a.corroboratedLifts) ||
      impact(b.observedLifts) - impact(a.observedLifts) ||
      b.evidenceSessionIds.length - a.evidenceSessionIds.length ||
      impact(b.priority.lifts) - impact(a.priority.lifts) ||
      a.id.localeCompare(b.id),
  )
  return {
    pendingGoals: base.pendingGoals,
    candidates,
    nextCheck: candidates[0]?.check ?? baselineCheck(dash, importance),
    hasBaseline: importance.size > 0 && [...importance.keys()].every((lift) => hasEstimate(dash, lift)),
  }
}

function heldByRecentReview(
  candidate: WeaknessInvestigationCandidate,
  history: readonly WeaknessInvestigationHistory[],
  dash: Dashboard,
): boolean {
  const reviewed = history
    .flatMap((focus) =>
      [focus, ...focus.previousTrials].flatMap((trial) => {
        const check = trial.investigation
        if (
          check?.stage !== 'check' ||
          check.candidateId !== candidate.id ||
          check.checkId !== candidate.check.id
        )
          return []
        if (!candidate.check.measurements.every(({ id }) => check.measurementIds.includes(id)))
          return []
        return focus.reviews.filter(
          (review) =>
            review.trialNumber === trial.trialNumber &&
            recent(dash, review.reviewedOn) &&
            review.investigationOutcome,
        )
      }),
    )
    .sort((a, b) => b.reviewedOn.localeCompare(a.reviewedOn))[0]
  if (!reviewed) return false

  const dates = new Set<string>()
  const ids = new Set(candidate.evidenceSessionIds)
  const metrics = candidate.check.measurements
  const count = (entry: { sessionId: string; localDate: string }) => {
    if (
      ids.has(entry.sessionId) &&
      entry.localDate > reviewed.reviewedOn &&
      recent(dash, entry.localDate)
    )
      dates.add(entry.localDate)
  }
  for (const row of [...(dash.assessments?.load ?? []), ...(dash.assessments?.duration ?? [])]) {
    if (
      !metrics.some(
        (metric) =>
          metric.exerciseId === row.exerciseId &&
          (!metric.key || metric.key === row.key) &&
          (metric.reps === undefined || metric.reps === row.reps) &&
          (!metric.side || metric.side === row.side) &&
          (metric.rir === undefined || metric.rir === row.rir) &&
          (metric.fixedLoadKg === undefined || metric.fixedLoadKg === row.fixedLoadKg),
      )
    )
      continue
    for (const session of row.recentSessions ?? []) count(session)
  }
  for (const observation of dash.phaseObservations ?? []) {
    if (metrics.some(({ key, phase }) => observation.key === key && observation.phase === phase))
      count(observation)
  }
  return dates.size < REPEATED
}

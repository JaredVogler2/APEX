import { toAnalyticsSet, type RawSet } from '../analytics/dashboard'
import { getExercise } from '../catalog/catalog'
import { analyzeExperiment } from '../lab/experiment'
import { parseComparableKey } from '../lifts/comparable'
import { checkExercise, type SafetyConstraints } from '../resilience/safety'
import { median } from '../stats/robust'
import { addDays, dayNumber, type LocalDate } from '../time/time'
import { estimate1rm, type E1rmMethod } from './e1rm'
import type { LiftGroup } from './goals'
import { isWorkSet } from './series'

export type FocusMetricTracking = 'load' | 'duration' | 'brace' | 'phase' | 'e1rm'
export type FocusMetricKind = 'capacity' | 'movement' | 'lift'
export type FocusPhase =
  'bottom' | 'off-chest' | 'midrange' | 'lockout' | 'floor' | 'knee' | 'grip' | 'other' | 'general'

export interface FocusObservation {
  value: number
  sessionId: string
  setId?: string
  localDate: LocalDate
  loadKg?: number
  rir?: number
}

export interface FocusMetricSpec {
  id: string
  label: string
  kind: FocusMetricKind
  exerciseId: string
  key?: string
  lift?: LiftGroup
  reps?: number
  side?: RawSet['side']
  fixedLoadKg?: number
  rir?: number
  target?: number
  tracking: FocusMetricTracking
  phase?: FocusPhase
  e1rmMethod?: E1rmMethod
  maxReps?: number
  minimumChange?: number
  observations?: FocusObservation[]
}

interface InvestigationRule {
  measurementId: string
  supportsWhen: 'below' | 'at-least'
  threshold: number
}

interface InvestigationProtocol {
  stage: 'check' | 'training'
  measurementIds: readonly string[]
  decision?: InvestigationRule & { comparison?: InvestigationRule }
  startedAt?: number
}

export interface FocusSet extends RawSet {
  slotId: string | null
  durationMeasured?: boolean
  braceAssessment?: 'held' | 'lost' | null
  phaseAssessment?: { phase: FocusPhase; outcome: 'controlled' | 'limited' } | null
}

export interface FocusSession {
  id: string
  status: 'in-progress' | 'completed' | 'abandoned'
  localDate: LocalDate
  deletedAt: number | null
}

export interface FocusSlot {
  id: string
  focusId?: string | null
  focusTrial?: number | null
  sessionId: string
  exerciseId: string
  deletedAt: number | null
  prescription: readonly { setType: string }[]
  substitutedFrom?: string | null
}

export interface ReviewableFocus {
  id: string
  exerciseId: string
  startedOn: LocalDate
  reviewOn: LocalDate
  trialNumber?: number
  baseline: readonly FocusMetricSpec[]
  pauses: readonly { startedOn: LocalDate; endedOn: LocalDate | null }[]
  dose?: { setsPerSession: number; sessionsPerWeek: number }
  investigation?: InvestigationProtocol
}

export interface FocusDose {
  completedSets: number
  plannedSets: number
  completedSessions: number
}

export interface FocusMetricResult {
  id: string
  label: string
  kind: FocusMetricKind
  tracking: FocusMetricTracking
  /** Load in kg, duration in seconds, or fraction of sessions with observed movement control. */
  baseline: number | null
  followup: number | null
  baselineCount: number
  followupCount: number
  verdict: 'improved' | 'worse' | 'steady' | 'insufficient' | 'inconclusive'
  evidenceIds: string[]
}

export type TrainingFocusVerdict =
  'resolved' | 'transfer-unclear' | 'improving' | 'insufficient' | 'reassess' | 'restricted'

export interface TrainingFocusReview {
  verdict: TrainingFocusVerdict
  summary: string
  metrics: FocusMetricResult[]
  dose: FocusDose
  cautions: string[]
}

interface EvidenceInput {
  sets: readonly FocusSet[]
  sessions: readonly FocusSession[]
  asOf: LocalDate
  method?: E1rmMethod
  maxReps?: number
}

interface DoseInput extends EvidenceInput {
  focus: ReviewableFocus
  slots: readonly FocusSlot[]
}

interface ReviewInput extends DoseInput {
  restricted?: boolean
  programChanges?: readonly LocalDate[]
  bodyweight?: readonly { localDate: LocalDate; kg: number }[]
}

export const MIN_FOCUS_SESSIONS = 3
export const MIN_INVESTIGATION_SESSIONS = 2
const BASELINE_DAYS = 28
const WORK_TYPES = new Set(['working', 'top', 'backoff', 'amrap', 'timed'])

function eligibleSessions(sessions: readonly FocusSession[], asOf: LocalDate) {
  return new Set(
    sessions
      .filter(
        (session) =>
          session.deletedAt === null && session.status === 'completed' && session.localDate <= asOf,
      )
      .map((session) => session.id),
  )
}

function followDay(focus: ReviewableFocus, date: LocalDate, asOf: LocalDate): boolean {
  return (
    date >= focus.startedOn &&
    date <= asOf &&
    !focus.pauses.some(
      (pause) => date >= pause.startedOn && (pause.endedOn === null || date < pause.endedOn),
    )
  )
}

function activePlannedDays(focus: ReviewableFocus) {
  const start = dayNumber(focus.startedOn)
  const end = dayNumber(focus.reviewOn)
  const windows = focus.pauses
    .map((pause) => ({
      start: Math.max(start, dayNumber(pause.startedOn)),
      end: Math.min(end, pause.endedOn === null ? end : dayNumber(pause.endedOn)),
    }))
    .filter((window) => window.end > window.start)
    .sort((a, b) => a.start - b.start)
  let paused = 0
  let lastEnd = start
  for (const window of windows) {
    paused += Math.max(0, window.end - Math.max(lastEnd, window.start))
    lastEnd = Math.max(lastEnd, window.end)
  }
  return Math.max(1, end - start - paused)
}

function logIsCompleted(set: FocusSet) {
  return set.deletedAt === null && set.completed && WORK_TYPES.has(set.setType)
}

function isMovementCheck(tracking: FocusMetricTracking) {
  return tracking === 'brace' || tracking === 'phase'
}

/** Assigned dose from completed sessions. Count usable work once even if a slot logs extra sets. */
export function trainingFocusDose({ focus, sets, sessions, slots, asOf }: DoseInput): FocusDose {
  const sessionIds = eligibleSessions(
    sessions.filter((session) => followDay(focus, session.localDate, asOf)),
    asOf,
  )
  const assigned = slots.filter(
    (slot) =>
      slot.focusId === focus.id &&
      slot.deletedAt === null &&
      sessionIds.has(slot.sessionId) &&
      (slot.focusTrial == null || slot.focusTrial === focus.trialNumber),
  )
  const assignedById = new Map(assigned.map((slot) => [slot.id, slot]))
  const completedBySlot = new Map<string, number>()
  for (const set of sets) {
    if (
      !set.slotId ||
      assignedById.get(set.slotId)?.sessionId !== set.sessionId ||
      set.exerciseId !== focus.exerciseId ||
      !logIsCompleted(set)
    )
      continue
    if (set.setType === 'timed' ? (set.durationSec ?? 0) <= 0 : (set.reps ?? 0) <= 0) continue
    completedBySlot.set(set.slotId, (completedBySlot.get(set.slotId) ?? 0) + 1)
  }
  // A different machine for the same exercise can create a replacement slot for the same dose.
  const assignments = new Map<string, { slot: FocusSlot; done: number }>()
  for (const slot of assigned) {
    let origin = slot
    const visited = new Set([slot.id])
    while (origin.substitutedFrom) {
      const previous = assignedById.get(origin.substitutedFrom)
      if (!previous || previous.sessionId !== slot.sessionId || visited.has(previous.id)) break
      visited.add(previous.id)
      origin = previous
    }
    const entry = assignments.get(origin.id) ?? { slot: origin, done: 0 }
    entry.done += completedBySlot.get(slot.id) ?? 0
    assignments.set(origin.id, entry)
  }
  const completedSessions = new Set<string>()
  let completedSets = 0
  let plannedSets = 0
  for (const { slot, done: count } of assignments.values()) {
    const planned = slot.prescription.filter((set) => WORK_TYPES.has(set.setType)).length
    const done = Math.min(planned, count)
    plannedSets += planned
    completedSets += done
    if (done > 0) completedSessions.add(slot.sessionId)
  }
  return { completedSets, plannedSets, completedSessions: completedSessions.size }
}

interface MetricPoint extends FocusObservation {
  key: string
  side: RawSet['side']
  reps?: number
}

function effort(set: FocusSet): number | undefined {
  return set.rir ?? (set.rpe === null ? undefined : 10 - set.rpe)
}

function metricValue(
  spec: FocusMetricSpec,
  raw: FocusSet,
  set: NonNullable<ReturnType<typeof toAnalyticsSet>>,
  method: E1rmMethod,
  maxReps: number,
) {
  if (spec.tracking === 'duration')
    return raw.setType === 'timed' && (raw.durationSec ?? 0) > 0 ? raw.durationSec : null
  if (isMovementCheck(spec.tracking)) {
    if (raw.setType === 'timed' || raw.loadKg === null || raw.loadKg <= 0 || (raw.reps ?? 0) <= 0)
      return null
    if (spec.tracking === 'phase') {
      if (spec.phase === undefined) return null
      if (raw.phaseAssessment?.phase === spec.phase && raw.phaseAssessment)
        return raw.phaseAssessment.outcome === 'controlled' ? 1 : 0
      return raw.phaseAssessment === undefined && raw.stickingPoint === spec.phase ? 0 : null
    }
    if (raw.braceAssessment === 'held') return 1
    if (
      raw.braceAssessment === 'lost' ||
      (raw.braceAssessment === undefined && raw.braceLoss === true)
    )
      return 0
    return null
  }
  if (!isWorkSet(set)) return null
  return spec.tracking === 'load'
    ? set.loadKg
    : estimate1rm(set.loadKg!, set.reps!, method, maxReps)
}

function metricPoints(
  spec: FocusMetricSpec,
  input: EvidenceInput,
  dates: (date: LocalDate) => boolean,
  options?: { startedAt?: number; explicit?: boolean },
) {
  const sessions = eligibleSessions(input.sessions, input.asOf)
  const points: MetricPoint[] = []
  for (const raw of input.sets) {
    if (
      raw.exerciseId !== spec.exerciseId ||
      !logIsCompleted(raw) ||
      !sessions.has(raw.sessionId) ||
      !dates(raw.localDate) ||
      (options?.startedAt !== undefined && raw.completedAt < options.startedAt) ||
      (spec.side !== undefined && raw.side !== spec.side) ||
      (spec.reps !== undefined && raw.reps !== spec.reps) ||
      (spec.fixedLoadKg !== undefined && Math.abs((raw.loadKg ?? 0) - spec.fixedLoadKg) > 1e-6) ||
      (spec.rir !== undefined && effort(raw) !== spec.rir)
    )
      continue
    if (
      options?.explicit &&
      ((spec.tracking === 'duration' && raw.durationMeasured !== true) ||
        (spec.tracking === 'brace' && !raw.braceAssessment) ||
        (spec.tracking === 'phase' && !raw.phaseAssessment) ||
        (isMovementCheck(spec.tracking) && effort(raw) === undefined))
    )
      continue
    const set = toAnalyticsSet(raw)
    if (!set || parseComparableKey(set.key).equipmentId === 'unspecified') continue
    if (spec.key !== undefined && set.key !== spec.key) continue
    const value = metricValue(
      spec,
      raw,
      set,
      spec.e1rmMethod ?? input.method ?? 'epley',
      spec.maxReps ?? input.maxReps ?? 8,
    )
    if (value === null) continue
    points.push({
      key: set.key,
      side: raw.side,
      reps: raw.reps ?? undefined,
      setId: raw.id,
      sessionId: raw.sessionId,
      localDate: raw.localDate,
      value,
      loadKg: raw.loadKg ?? undefined,
      rir: effort(raw),
    })
  }
  return points
}

function onePerSession(
  points: readonly MetricPoint[],
  technique: boolean,
  byDate = false,
): MetricPoint[] {
  const bySession = new Map<string, MetricPoint>()
  for (const point of points) {
    const id = byDate ? point.localDate : point.sessionId
    const old = bySession.get(id)
    if (
      !old ||
      (technique ? point.value < old.value : point.value > old.value) ||
      (point.value === old.value && (point.setId ?? '').localeCompare(old.setId ?? '') < 0)
    )
      bySession.set(id, point)
  }
  return [...bySession.values()].sort(
    (a, b) => a.localDate.localeCompare(b.localDate) || a.sessionId.localeCompare(b.sessionId),
  )
}

interface InvestigationMetric {
  result: FocusMetricResult
  points: MetricPoint[]
}

export type InvestigationOutcome = 'supports' | 'weakens' | 'mixed' | 'recorded'

export interface InvestigationCheckReview {
  outcome: InvestigationOutcome | 'more-data' | 'restricted'
  summary: string
  measurements: FocusMetricResult[]
}

type CheckInput = EvidenceInput & { focus: ReviewableFocus; restricted?: boolean }

export function investigationRestricted(
  focus: Pick<ReviewableFocus, 'exerciseId' | 'baseline'>,
  constraints: SafetyConstraints,
): boolean {
  const exerciseIds = new Set([
    focus.exerciseId,
    ...focus.baseline.map((metric) => metric.exerciseId),
  ])
  return [...exerciseIds].some((id) => {
    const exercise = getExercise(id)
    if (!exercise) return true
    const safety = checkExercise(exercise, constraints)
    if (safety.mode !== 'ok') return true
    if (safety.maxLoadKg === null || exercise.loadConvention === 'none') return false
    const checks = focus.baseline.filter((metric) => metric.exerciseId === id)
    return (
      !checks.length ||
      checks.some(
        (check) => check.fixedLoadKg === undefined || check.fixedLoadKg > safety.maxLoadKg!,
      )
    )
  })
}

function checkMetric(
  spec: FocusMetricSpec,
  input: CheckInput,
  startedAt?: number,
): InvestigationMetric {
  const prior = spec.observations ?? []
  const isTechnique = isMovementCheck(spec.tracking)
  const knownEffort = median(prior.flatMap((point) => point.rir ?? []))
  const knownLoad = isTechnique ? median(prior.flatMap((point) => point.loadKg ?? [])) : null
  const cohorts = new Map<string, MetricPoint[]>()
  for (const point of metricPoints(
    spec,
    input,
    (date) => followDay(input.focus, date, input.asOf),
    { startedAt, explicit: true },
  )) {
    if (knownEffort !== null && (point.rir === undefined || Math.abs(point.rir - knownEffort) > 1))
      continue
    if (
      knownLoad !== null &&
      (point.loadKg === undefined || Math.abs(point.loadKg / knownLoad - 1) > 0.05)
    )
      continue
    // A deliberately easy set cannot establish a strength shortfall. Require comparable effort
    // to interpret a load check. Missing effort remains visible as a request for more evidence.
    if (
      (spec.tracking === 'load' || spec.tracking === 'e1rm') &&
      (point.rir === undefined || point.rir > 3)
    )
      continue
    const key = JSON.stringify([
      point.key,
      point.side,
      point.reps,
      isTechnique && knownLoad === null ? point.loadKg : null,
      knownEffort === null ? point.rir : null,
    ])
    const cohort = cohorts.get(key) ?? []
    cohort.push(point)
    cohorts.set(key, cohort)
  }
  const independentDays = (cohort: MetricPoint[]) =>
    onePerSession(onePerSession(cohort, isTechnique), isTechnique, true)
  const points =
    [...cohorts.entries()]
      .map(([key, cohort]) => ({ key, points: independentDays(cohort) }))
      .sort(
        (a, b) =>
          b.points.length - a.points.length ||
          b.points.at(-1)!.localDate.localeCompare(a.points.at(-1)!.localDate) ||
          a.key.localeCompare(b.key),
      )[0]
      ?.points.slice(-60) ?? []
  const summarize = (observations: readonly FocusObservation[]) =>
    isTechnique && observations.length
      ? observations.reduce((sum, point) => sum + point.value, 0) / observations.length
      : median(observations.map((point) => point.value))
  return {
    points,
    result: {
      id: spec.id,
      label: spec.label,
      kind: spec.kind,
      tracking: spec.tracking,
      baseline: summarize(prior),
      followup: summarize(points),
      baselineCount: prior.length,
      followupCount: points.length,
      verdict: points.length < MIN_INVESTIGATION_SESSIONS ? 'insufficient' : 'inconclusive',
      evidenceIds: points.map((point) => point.sessionId),
    },
  }
}

const CHECK_SUMMARY: Record<InvestigationCheckReview['outcome'], string> = {
  'more-data':
    'Log two comparable sessions on different days for each check. Match the setup, reps and effort and record the requested observation.',
  restricted:
    'A current restriction affects this check. Review your training constraints before continuing.',
  supports:
    'The same pattern appeared on different days. The result supports the link this check was designed to test.',
  weakens:
    'The comparable checks did not reproduce the expected pattern. Reassess the other explanations before changing the plan.',
  mixed:
    'The check results point in different directions. Repeat the check or review the competing explanations before changing the plan.',
  recorded:
    'The check adds a comparable baseline. Further evidence is needed to distinguish the possible explanations.',
}

/** A prospective check records a predefined result separately from the later transfer trial. */
export function reviewInvestigationCheck(input: CheckInput): InvestigationCheckReview | null {
  const protocol = input.focus.investigation
  if (protocol?.stage !== 'check') return null
  const metrics = new Map(
    input.focus.baseline
      .filter((spec) => protocol.measurementIds.includes(spec.id))
      .map((spec) => [spec.id, checkMetric(spec, input, protocol.startedAt)]),
  )
  const decision = protocol.decision
  const rules = decision ? [decision, ...(decision.comparison ? [decision.comparison] : [])] : []
  const hasEvidence = (id: string) =>
    (metrics.get(id)?.points.length ?? 0) >= MIN_INVESTIGATION_SESSIONS
  let outcome: InvestigationCheckReview['outcome'] = 'recorded'
  if (input.restricted) outcome = 'restricted'
  else if (!protocol.measurementIds.length || !protocol.measurementIds.every(hasEvidence))
    outcome = 'more-data'
  else if (rules.length && rules.every(({ measurementId }) => hasEvidence(measurementId))) {
    const comparisons = rules.flatMap((rule) =>
      metrics.get(rule.measurementId)!.points.map(({ value }) =>
        rule.supportsWhen === 'below' ? value < rule.threshold : value >= rule.threshold,
      ),
    )
    if (comparisons.every(Boolean)) outcome = 'supports'
    else if (comparisons.some(Boolean)) outcome = 'mixed'
    else outcome = 'weakens'
  }
  return {
    outcome,
    summary: CHECK_SUMMARY[outcome],
    measurements: [...metrics.values()].map(({ result }) => result),
  }
}

/** Freeze one equipment/standard/side/rep protocol and its observations when the athlete starts. */
export function captureFocusBaseline(
  input: EvidenceInput & { measurements: readonly FocusMetricSpec[] },
): FocusMetricSpec[] {
  const cutoff = addDays(input.asOf, -BASELINE_DAYS)
  return input.measurements.map((spec) => {
    const technique = isMovementCheck(spec.tracking)
    const groups = new Map<string, MetricPoint[]>()
    for (const point of metricPoints(spec, input, (date) => date >= cutoff && date < input.asOf)) {
      const groupKey = JSON.stringify([point.key, point.side, point.reps])
      const group = groups.get(groupKey)
      if (group) group.push(point)
      else groups.set(groupKey, [point])
    }
    const selected = [...groups.entries()]
      .map(([key, points]) => ({ key, points: onePerSession(points, technique) }))
      .sort(
        (a, b) =>
          b.points.length - a.points.length ||
          b.points.at(-1)!.localDate.localeCompare(a.points.at(-1)!.localDate) ||
          a.key.localeCompare(b.key),
      )[0]?.points
    const first = selected?.[0]
    const minimumChange =
      spec.minimumChange ?? (technique ? 1 / 3 : spec.tracking === 'duration' ? 5 : 1.25)
    const observations =
      selected?.slice(-50).map(({ value, sessionId, setId, localDate, loadKg, rir }) => ({
        value,
        sessionId,
        setId,
        localDate,
        loadKg,
        rir,
      })) ?? []
    return {
      ...spec,
      ...(spec.tracking === 'e1rm'
        ? {
            e1rmMethod: spec.e1rmMethod ?? input.method ?? 'epley',
            maxReps: spec.maxReps ?? input.maxReps ?? 8,
          }
        : {}),
      key: first?.key ?? spec.key,
      side: first?.side ?? spec.side,
      reps: first?.reps ?? spec.reps,
      minimumChange,
      observations,
    }
  })
}

function matchedFollowup(
  spec: FocusMetricSpec,
  baseline: readonly FocusObservation[],
  input: ReviewInput,
) {
  const knownEffort = baseline.flatMap((point) => (point.rir === undefined ? [] : [point.rir]))
  const typicalEffort = knownEffort.length >= MIN_FOCUS_SESSIONS ? median(knownEffort) : null
  const isTechnique = isMovementCheck(spec.tracking)
  const match = (point: MetricPoint) =>
    (typicalEffort === null ||
      (point.rir !== undefined && Math.abs(point.rir - typicalEffort) <= 1)) &&
    (!isTechnique ||
      baseline.some(
        (prior) =>
          prior.loadKg !== undefined &&
          point.loadKg !== undefined &&
          Math.abs(point.loadKg / prior.loadKg - 1) <= 0.05,
      ))
  return onePerSession(
    metricPoints(spec, input, (date) => followDay(input.focus, date, input.asOf), {
      startedAt: input.focus.investigation?.startedAt,
    }).filter(match),
    isTechnique,
  )
}

function reviewMetric(
  spec: FocusMetricSpec,
  input: ReviewInput,
): { result: FocusMetricResult; cautions: string[] } {
  const before = spec.observations ?? []
  const after = matchedFollowup(spec, before, input)
  const technique = isMovementCheck(spec.tracking)
  const summarize = (points: readonly FocusObservation[]) =>
    technique && points.length
      ? points.reduce((sum, point) => sum + point.value, 0) / points.length
      : median(points.map((point) => point.value))
  const baseline = summarize(before)
  const followup = summarize(after)
  const result: FocusMetricResult = {
    id: spec.id,
    label: spec.label,
    kind: spec.kind,
    tracking: spec.tracking,
    baseline,
    followup,
    baselineCount: before.length,
    followupCount: after.length,
    verdict: 'insufficient',
    evidenceIds: [...new Set([...before, ...after.slice(-60)].map((point) => point.sessionId))],
  }
  if (
    before.length < MIN_FOCUS_SESSIONS ||
    after.length < MIN_FOCUS_SESSIONS ||
    baseline === null ||
    followup === null
  )
    return { result, cautions: [] }

  if (technique) {
    const change = followup - baseline
    const threshold = spec.minimumChange ?? 1 / 3
    result.verdict =
      change + 1e-9 >= threshold ? 'improved' : change - 1e-9 <= -threshold ? 'worse' : 'steady'
    return { result, cautions: [] }
  }
  const asExperimentPoint = ({ sessionId, localDate, value }: FocusObservation) => ({
    sessionId,
    localDate,
    e1rm: value,
    key: spec.id,
  })
  const analysis = analyzeExperiment({
    comparableKeys: [spec.id],
    points: [...before, ...after].map(asExperimentPoint),
    baseline: {
      start: addDays(input.focus.startedOn, -BASELINE_DAYS),
      end: addDays(input.focus.startedOn, -1),
    },
    follow: { start: input.focus.startedOn, end: input.asOf },
    bodyweight: input.bodyweight,
    programChanges: input.programChanges,
    swcMinKg: spec.minimumChange ?? (spec.tracking === 'duration' ? 5 : 1.25),
    formatKg: spec.tracking === 'duration' ? (seconds) => `${Math.round(seconds)} s` : undefined,
  })
  result.verdict = analysis.verdict === 'no-clear-change' ? 'steady' : analysis.verdict
  return {
    result,
    cautions: analysis.cautions.filter((caution) => caution.startsWith('Also changed:')),
  }
}

const REVIEW_SUMMARY: Record<TrainingFocusVerdict, string> = {
  resolved:
    'The targeted capacity, movement check and linked lifts improved. Review the evidence and choose whether to move to maintenance.',
  'transfer-unclear':
    'The capacity improved. Reassess which lift or movement link still needs work.',
  improving:
    'Some measures are improving. Continue and repeat the remaining checks under the same conditions.',
  insufficient:
    'More comparable observations or completed focus work are needed to judge this trial.',
  reassess:
    'The comparable review did not confirm improvement in the targeted capacity. Recheck the setup, recovery and competing explanations.',
  restricted:
    'A restriction affects the focus exercise. Review the current constraints before continuing.',
}

export function reviewTrainingFocus(input: ReviewInput): TrainingFocusReview {
  const dose = trainingFocusDose(input)
  const compared = input.focus.baseline.map((spec) => reviewMetric(spec, input))
  const metrics = compared.map(({ result }) => result)
  const cautions = [...new Set(compared.flatMap((entry) => entry.cautions))]
  const plannedDays = activePlannedDays(input.focus)
  const targetSessions = Math.max(
    MIN_FOCUS_SESSIONS,
    Math.floor((((input.focus.dose?.sessionsPerWeek ?? 2) * plannedDays) / 7) * 0.75),
  )
  const doseMet =
    dose.completedSessions >= targetSessions &&
    dose.completedSets >=
      Math.max(
        Math.ceil(dose.plannedSets * 0.75),
        targetSessions * (input.focus.dose?.setsPerSession ?? 2),
      )
  const movement = metrics.filter((metric) => metric.kind === 'movement')
  const capacity = metrics.filter((metric) => metric.kind === 'capacity')
  const lifts = metrics.filter((metric) => metric.kind === 'lift')
  const capacityImproved =
    capacity.length > 0 && capacity.every((metric) => metric.verdict === 'improved')
  const targetMet = (metric: FocusMetricResult) => {
    const target = input.focus.baseline.find((spec) => spec.id === metric.id)?.target
    return (
      metric.verdict === 'improved' && (target === undefined || (metric.followup ?? 0) >= target)
    )
  }
  const dataMet = metrics.length > 0 && metrics.every((metric) => metric.verdict !== 'insufficient')
  let verdict: TrainingFocusVerdict
  if (input.restricted) verdict = 'restricted'
  else if (!doseMet || !dataMet) verdict = 'insufficient'
  else if (cautions.length) verdict = 'reassess'
  else if (
    capacity.length &&
    capacity.every(targetMet) &&
    lifts.length &&
    lifts.every(targetMet) &&
    movement.length &&
    movement.every(targetMet)
  )
    verdict = 'resolved'
  else if (
    capacityImproved &&
    [...movement, ...lifts].some((metric) => metric.verdict !== 'improved')
  )
    verdict = 'transfer-unclear'
  else if (capacityImproved || metrics.some((metric) => metric.verdict === 'improved'))
    verdict = 'improving'
  else verdict = 'reassess'
  return { verdict, summary: REVIEW_SUMMARY[verdict], metrics, dose, cautions }
}

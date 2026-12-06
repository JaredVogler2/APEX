/**
 * Dashboard orchestrator: turns plain records into every derived number the UI, planner and coach
 * need, with evidence IDs. Pure and deterministic (runs in the analytics worker or main thread).
 */
import { getExercise, seedExercises } from '../catalog/catalog'
import type { CatalogExercise } from '../catalog/types'
import { comparableKey, parseComparableKey, loadIncreasesDifficulty, type StandardLike } from '../lifts/comparable'
import { bodyMassOn, bodyTrend, type BodyTrend } from '../body/trend'
import { dots, type DotsCategory } from '../body/dots'
import { addDays, dayNumber, type LocalDate } from '../time/time'
import { weeklyMetrics, weekStreak, type WeekMetrics } from '../load/metrics'
import {
  buildSeries,
  e1rmTrend,
  forecastToTarget,
  type AnalyticsSet,
  type Forecast,
  type SeriesPoint,
  type TrendResult,
} from '../strength/series'
import {
  goalStatus,
  meetsStandard,
  supportingTargets,
  type AthleteStandards,
  type BaselineLike,
  type GoalLike,
  type GoalStatus,
  type LiftGroup,
} from '../strength/goals'
import {
  benchmarkEvidence,
  comparableAssessments,
  type BenchmarkEvidence,
} from '../strength/benchmarks'
import type { E1rmMethod } from '../strength/e1rm'
import type { FocusPhase } from '../strength/focusReview'

export interface RawSet {
  id: string
  sessionId: string
  exerciseId: string
  equipmentId: string | null
  setType: string
  loadKg: number | null
  reps: number | null
  rir: number | null
  rpe: number | null
  completed: boolean
  completedAt: number
  localDate: LocalDate
  verification: AnalyticsSet['verification']
  standard: StandardLike | null
  loadConvention: CatalogExercise['loadConvention']
  side: AnalyticsSet['side']
  durationSec: number | null
  durationMeasured?: boolean
  deletedAt: number | null
  /** Where a hard rep slowed or failed, if the athlete noted it (stage 03 set details). */
  stickingPoint?: string | null
  braceLoss?: boolean
  braceAssessment?: 'held' | 'lost' | null
  phaseAssessment?: { phase: FocusPhase; outcome: 'controlled' | 'limited' } | null
}

export interface RawSession {
  id: string
  status: 'in-progress' | 'completed' | 'abandoned'
  localDate: LocalDate
  startedAt: number
  endedAt: number | null
  pauses: readonly { start: number; end: number | null }[]
  timeBudgetMin: number
  deletedAt: number | null
}

export interface DashboardInput {
  customExercises?: readonly CatalogExercise[]
  sets: RawSet[]
  sessions: RawSession[]
  body: { id: string; at: number; localDate: LocalDate; kg: number; deletedAt: number | null }[]
  goals: (GoalLike & { deletedAt: number | null; status: string })[]
  baselines: (BaselineLike & { deletedAt: number | null })[]
  standards: AthleteStandards
  dotsCategory: DotsCategory | null
  asOf: LocalDate
  method: E1rmMethod
  maxReps: number
}

export interface LiftSummary {
  lift: LiftGroup
  keys: string[]
  /** Most recent comparable series for the athlete's current standard (merged across allowed styles). */
  points: SeriesPoint[]
  latestE1rm: number | null
  bestE1rm84d: number | null
  bestSingleAllTime: number | null
  trend: TrendResult
  forecast: Forecast | null
  targetKg: number | null
  targetBasis: 'goal' | 'supporting' | null
  /** When the comparable series restarted because the lift standard changed (within 84 days). */
  keyChange: { date: LocalDate; note: string } | null
}

export interface BraceObservation {
  lift: LiftGroup
  sessionId: string
  localDate: LocalDate
}

export interface PhaseObservation extends BraceObservation {
  key: string
  phase: FocusPhase
  outcome: 'controlled' | 'limited'
  loadKg?: number | null
  reps?: number | null
  rir?: number | null
  side?: RawSet['side']
}

export interface Dashboard {
  asOf: LocalDate
  goals: (GoalStatus & { title: string })[]
  lifts: LiftSummary[]
  body: BodyTrend
  dots: number | null
  weeks: WeekMetrics[]
  benchmarks: BenchmarkEvidence[]
  assessments?: ReturnType<typeof comparableAssessments>
  streakWeeks: number
  sessionsThisWeek: number
  totalSessions: number
  lastSession: { id: string; localDate: LocalDate } | null
  supporting: ReturnType<typeof supportingTargets>
  avgSessionMin: number | null
  computedFromSets: number
  /** Sticking-point reports per competition lift over the last 8 weeks (work sets only). */
  sticking: Record<LiftGroup, Record<string, number>>
  /** Athlete-reported brace loss over the last 84 days, counted once per lift per completed workout. */
  braceObservations: BraceObservation[]
  /** Explicit technique observations, deduplicated by setup, phase, load, effort and workout. */
  phaseObservations?: PhaseObservation[]
}

export function toAnalyticsSet(s: RawSet, lookup = getExercise): AnalyticsSet | null {
  const ex = lookup(s.exerciseId)
  if (!ex) return null
  return {
    id: s.id,
    sessionId: s.sessionId,
    exerciseId: s.exerciseId,
    key: comparableKey(ex, {
      exerciseId: s.exerciseId,
      equipmentId: s.equipmentId,
      standard: s.standard,
    }),
    liftGroup: ex.liftGroup ?? null,
    setType: s.setType,
    loadKg: s.loadKg,
    reps: s.reps,
    rir: s.rir,
    rpe: s.rpe,
    completed: s.completed,
    completedAt: s.completedAt,
    localDate: s.localDate,
    verification: s.verification,
    standard: s.standard,
    loadMeaningful: loadIncreasesDifficulty(s.loadConvention),
    side: s.side,
    durationSec: s.durationSec,
    durationMeasured: s.durationMeasured,
  }
}

/** Comparable keys that represent the athlete's competition standard for a lift. */
export function canonicalKeys(lift: LiftGroup, st: AthleteStandards): string[] {
  const gear = st.gear
  if (lift === 'bench')
    return [
      comparableKey(getExercise('bench-press')!, {
        exerciseId: 'bench-press',
        equipmentId: null,
        standard: { pause: st.benchPause, gear },
      }),
    ]
  if (lift === 'squat')
    return [
      comparableKey(getExercise('back-squat')!, {
        exerciseId: 'back-squat',
        equipmentId: null,
        standard: { depth: st.squatDepth, gear },
      }),
    ]
  const ids =
    st.deadliftStyle === 'conventional'
      ? ['deadlift']
      : st.deadliftStyle === 'sumo'
        ? ['sumo-deadlift']
        : ['deadlift', 'sumo-deadlift']
  return ids.map((id) =>
    comparableKey(getExercise(id)!, {
      exerciseId: id,
      equipmentId: null,
      standard: { gear, straps: false },
    }),
  )
}

export function computeDashboard(input: DashboardInput): Dashboard {
  // Seeded IDs take priority over imported definitions. Read metadata from the same database
  // snapshot as the sets, including historical exercises hidden from the library.
  const catalog = input.customExercises
    ? new Map([...input.customExercises, ...seedExercises()].map((ex) => [ex.id, ex]))
    : null
  const lookup = catalog ? (id: string) => catalog.get(id) : getExercise
  const live = <T extends { deletedAt: number | null }>(x: T) => x.deletedAt === null
  const sessions = input.sessions.filter(live)
  const completedIds = new Set(sessions.filter((s) => s.status !== 'abandoned').map((s) => s.id))
  const sets = input.sets
    .filter((s) => live(s) && completedIds.has(s.sessionId))
    .map((set) => toAnalyticsSet(set, lookup))
    .filter((x): x is AnalyticsSet => x !== null)
  const series = buildSeries(sets, { method: input.method, maxReps: input.maxReps })
  const goals = input.goals.filter((g) => live(g) && g.status !== 'archived')
  const baselines = input.baselines.filter(live)
  const asOf = input.asOf

  const goalStatuses = goals.map((g) => ({
    ...goalStatus({
      goal: g,
      sets,
      baselines,
      standards: input.standards,
      series,
      canonicalKeyOf: (l) => canonicalKeys(l, input.standards),
      asOf,
    }),
    title: g.title,
  }))

  const totalGoal = goals.find((g) => g.kind === 'total')
  const benchGoal = goals.find(
    (g) => g.kind === 'lift' && g.lifts.length === 1 && g.lifts[0] === 'bench',
  )
  const liftGoal = (lift: LiftGroup) =>
    goals.find((g) => g.kind === 'lift' && g.lifts.length === 1 && g.lifts[0] === lift)

  const merged = (lift: LiftGroup): SeriesPoint[] =>
    canonicalKeys(lift, input.standards)
      .flatMap((k) => series.get(k) ?? [])
      .sort((a, b) => dayNumber(a.localDate) - dayNumber(b.localDate))
  const latest = (pts: SeriesPoint[]) =>
    [...pts].reverse().find((p) => p.e1rm !== null)?.e1rm ?? null
  const best84 = (pts: SeriesPoint[]) =>
    pts
      .filter((p) => dayNumber(asOf) - dayNumber(p.localDate) <= 84)
      .reduce<number | null>(
        (m, p) => (p.e1rm !== null && (m === null || p.e1rm > m) ? p.e1rm : m),
        null,
      )

  // A different standard for the same competition lift used recently, then the current one.
  const standardChange = (lift: LiftGroup, pts: SeriesPoint[]): LiftSummary['keyChange'] => {
    const canonical = new Set(canonicalKeys(lift, input.standards))
    const end = dayNumber(asOf)
    let lastOther: number | null = null
    for (const [key, ps] of series) {
      if (canonical.has(key)) continue
      const ex = lookup(parseComparableKey(key).exerciseId)
      if (!ex || ex.liftGroup !== lift || ex.category !== 'competition') continue
      for (const p of ps) {
        const d = dayNumber(p.localDate)
        if (end - d <= 84 && d <= end && (lastOther === null || d > lastOther)) lastOther = d
      }
    }
    if (lastOther === null) return null
    const first = pts.find((p) => dayNumber(p.localDate) > lastOther!)
    return first ? { date: first.localDate, note: 'lift standard changed (pause, depth, gear or straps)' } : null
  }

  const benchPts = merged('bench')
  const squatPts = merged('squat')
  const deadPts = merged('deadlift')
  const supporting = totalGoal
    ? supportingTargets({
        totalTargetKg: totalGoal.targetKg,
        benchTargetKg: benchGoal?.targetKg ?? null,
        benchBestKg:
          goalStatuses.find((g) => g.goalId === (benchGoal?.id ?? ''))?.lines[0]?.best?.kg ?? null,
        squatKg: best84(squatPts),
        deadliftKg: best84(deadPts),
      })
    : null

  const lifts: LiftSummary[] = (['bench', 'squat', 'deadlift'] as const).map((lift) => {
    const pts = lift === 'bench' ? benchPts : lift === 'squat' ? squatPts : deadPts
    const trend = e1rmTrend(pts, asOf)
    const own = liftGoal(lift)
    const target =
      own?.targetKg ??
      (lift === 'squat'
        ? supporting?.squatKg
        : lift === 'deadlift'
          ? supporting?.deadliftKg
          : null) ??
      null
    return {
      lift,
      keys: canonicalKeys(lift, input.standards),
      points: pts,
      latestE1rm: latest(pts),
      bestE1rm84d: best84(pts),
      bestSingleAllTime: pts.reduce<number | null>(
        (m, p) => (p.bestSingle !== null && (m === null || p.bestSingle > m) ? p.bestSingle : m),
        null,
      ),
      trend,
      forecast: target ? forecastToTarget(trend, target) : null,
      targetKg: target,
      targetBasis: own ? 'goal' : target ? 'supporting' : null,
      keyChange: standardChange(lift, pts),
    }
  })

  const body = bodyTrend(
    input.body.filter(live).map((b) => ({ id: b.id, at: b.at, localDate: b.localDate, kg: b.kg })),
  )
  const totalStatus = goalStatuses.find((g) => g.kind === 'total')
  const dotsScore = dots(
    totalStatus?.achievedKg ?? null,
    body.currentKg !== null ? bodyMassOn(body, asOf) : null,
    input.dotsCategory,
  )

  // Relative intensity reference: best e1RM for the key within the prior 8 weeks of the set's date.
  const refMax = (key: string, date: LocalDate): number | null => {
    const pts = series.get(key)
    if (!pts) return null
    const d = dayNumber(date)
    let m: number | null = null
    for (const p of pts) {
      const pd = dayNumber(p.localDate)
      if (pd <= d && d - pd <= 56 && p.e1rm !== null && (m === null || p.e1rm > m)) m = p.e1rm
    }
    return m
  }
  const muscles = (id: string) => {
    const e = lookup(id)
    return e ? { primary: e.primary, secondary: e.secondary } : undefined
  }
  const since = addDays(asOf, -7 * 12)
  const weeks = weeklyMetrics(
    sets.filter((s) => dayNumber(s.localDate) >= dayNumber(since)),
    muscles,
    refMax,
  )
  const done = sessions
    .filter((s) => s.status === 'completed')
    .sort((a, b) => a.startedAt - b.startedAt)
  const doneIds = new Set(done.map((s) => s.id))
  const finishedSets = sets.filter((s) => doneIds.has(s.sessionId))
  const thisWeekStart = addDays(asOf, -((((dayNumber(asOf) + 3) % 7) + 7) % 7))
  const durations = done.slice(-10).map((s) => {
    const end = s.endedAt ?? s.startedAt
    const paused = s.pauses.reduce((t, p) => t + Math.max(0, (p.end ?? end) - p.start), 0)
    return (end - s.startedAt - paused) / 60_000
  })
  return {
    asOf,
    goals: goalStatuses,
    lifts,
    body,
    dots: dotsScore,
    weeks,
    benchmarks: benchmarkEvidence(finishedSets, asOf, lookup),
    assessments: comparableAssessments(finishedSets, asOf, lookup),
    streakWeeks: weekStreak(
      done.map((s) => s.localDate),
      asOf,
    ),
    sessionsThisWeek: done.filter((s) => dayNumber(s.localDate) >= dayNumber(thisWeekStart)).length,
    totalSessions: done.length,
    lastSession: done.length
      ? { id: done[done.length - 1]!.id, localDate: done[done.length - 1]!.localDate }
      : null,
    supporting,
    avgSessionMin: durations.length
      ? durations.reduce((a, b) => a + b, 0) / durations.length
      : null,
    computedFromSets: sets.length,
    sticking: stickingCounts(input.sets, completedIds, asOf, lookup),
    braceObservations: braceObservations(input.sets, done, input.standards, asOf, lookup),
    phaseObservations: phaseObservations(input.sets, doneIds, input.standards, asOf, lookup),
  }
}

function braceObservations(
  sets: readonly RawSet[],
  completedSessions: readonly RawSession[],
  standards: AthleteStandards,
  asOf: LocalDate,
  lookup: typeof getExercise,
): BraceObservation[] {
  const end = dayNumber(asOf)
  const inWindow = (date: LocalDate) => {
    const age = end - dayNumber(date)
    return age >= 0 && age < 84
  }
  const sessions = new Map(
    completedSessions
      .filter((session) => inWindow(session.localDate))
      .map((session) => [session.id, session]),
  )
  const observations = new Map<string, BraceObservation>()
  for (const set of sets) {
    const lost = set.braceAssessment === 'lost' ||
      (set.braceAssessment === undefined && set.braceLoss === true)
    if (!lost || set.deletedAt !== null || set.setType === 'warmup' || set.setType === 'timed')
      continue
    const session = sessions.get(set.sessionId)
    if (!session || !inWindow(set.localDate)) continue
    const lift = lookup(set.exerciseId)?.liftGroup
    if (!lift || !meetsStandard(lift, set.exerciseId, set.standard, standards)) continue
    observations.set(`${lift}:${session.id}`, {
      lift,
      sessionId: session.id,
      localDate: session.localDate,
    })
  }
  return [...observations.values()]
}

function phaseObservations(
  sets: readonly RawSet[],
  completedIds: ReadonlySet<string>,
  standards: AthleteStandards,
  asOf: LocalDate,
  lookup: typeof getExercise,
): PhaseObservation[] {
  const end = dayNumber(asOf)
  const observations = new Map<string, PhaseObservation>()
  for (const set of sets) {
    if (
      !set.phaseAssessment ||
      !set.completed ||
      set.deletedAt !== null ||
      set.setType === 'warmup' ||
      set.setType === 'timed' ||
      (set.reps ?? 0) <= 0 ||
      !completedIds.has(set.sessionId)
    ) continue
    const age = end - dayNumber(set.localDate)
    if (age < 0 || age >= 84) continue
    const exercise = lookup(set.exerciseId)
    const lift = exercise?.liftGroup
    if (!lift || !meetsStandard(lift, set.exerciseId, set.standard, standards)) continue
    const key = comparableKey(exercise, set)
    const { phase, outcome } = set.phaseAssessment
    const rir = set.rir ?? (set.rpe === null ? null : 10 - set.rpe)
    const id = JSON.stringify([key, phase, set.sessionId, set.loadKg, set.reps, rir, set.side])
    if (!observations.has(id) || outcome === 'limited')
      observations.set(id, {
        lift,
        key,
        phase,
        outcome,
        loadKg: set.loadKg,
        reps: set.reps,
        rir,
        side: set.side,
        sessionId: set.sessionId,
        localDate: set.localDate,
      })
  }
  return [...observations.values()]
}

/** Counts noted sticking points per lift group over the last 56 days (work sets, live sessions). */
export function stickingCounts(
  raw: readonly RawSet[],
  sessionIds: ReadonlySet<string>,
  asOf: LocalDate,
  lookup = getExercise,
): Record<LiftGroup, Record<string, number>> {
  const out: Record<LiftGroup, Record<string, number>> = { bench: {}, squat: {}, deadlift: {} }
  const end = dayNumber(asOf)
  for (const s of raw) {
    if (!s.stickingPoint || s.deletedAt !== null || !sessionIds.has(s.sessionId) || s.setType === 'warmup') continue
    const d = dayNumber(s.localDate)
    if (d > end || end - d > 56) continue
    const lift = lookup(s.exerciseId)?.liftGroup
    if (!lift) continue
    out[lift][s.stickingPoint] = (out[lift][s.stickingPoint] ?? 0) + 1
  }
  return out
}

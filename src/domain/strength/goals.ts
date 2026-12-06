/**
 * Goal status, including the 1,000 lb club. Achievements count only actual completed singles on the
 * canonical lifts that meet the athlete's saved standard and the goal's verification level. Rolling
 * best total and same-day total are reported separately. Estimates are reported separately and are
 * never labelled as achievements.
 */
import { addDays, dayNumber, type LocalDate } from '../time/time'
import { massGte } from '../units/mass'
import type { StandardLike } from '../lifts/comparable'
import type { AnalyticsSet, SeriesPoint } from './series'

export type LiftGroup = 'squat' | 'bench' | 'deadlift'
export type Verification = 'none' | 'self-confirmed' | 'witnessed' | 'video'

export interface AthleteStandards {
  benchPause: 'paused' | 'touch-and-go'
  squatDepth: 'competition' | 'parallel' | 'unspecified'
  deadliftStyle: 'conventional' | 'sumo' | 'either'
  gear: 'raw' | 'wraps' | 'equipped'
  deadliftStrapsAllowed: boolean
}

export interface GoalLike {
  id: string
  kind: 'total' | 'lift' | 'bodyweight'
  title: string
  lifts: readonly LiftGroup[]
  targetKg: number
  window: { kind: 'rolling-days'; days: number } | { kind: 'same-day' }
  minVerification: Verification
  includeBaselines: boolean
}

export interface BaselineLike {
  id: string
  liftGroup: LiftGroup
  exerciseId: string
  loadKg: number
  reps: number
  performedOn: LocalDate | null
  standard: StandardLike
}

const VERIFY_RANK: Record<Verification, number> = {
  none: 0,
  'self-confirmed': 1,
  witnessed: 2,
  video: 3,
}

const CANONICAL: Record<LiftGroup, readonly string[]> = {
  squat: ['back-squat'],
  bench: ['bench-press'],
  deadlift: ['deadlift', 'sumo-deadlift'],
}

/** Whether a set's standard snapshot satisfies the athlete's competition standard. */
export function meetsStandard(
  lift: LiftGroup,
  exerciseId: string,
  st: StandardLike | null,
  req: AthleteStandards,
): boolean {
  if (!CANONICAL[lift].includes(exerciseId)) return false
  if (lift === 'deadlift') {
    if (req.deadliftStyle === 'conventional' && exerciseId !== 'deadlift') return false
    if (req.deadliftStyle === 'sumo' && exerciseId !== 'sumo-deadlift') return false
    if (!req.deadliftStrapsAllowed && st?.straps) return false
  }
  const gear = st?.gear ?? 'raw'
  const gearRank = { raw: 0, wraps: 1, equipped: 2 }
  if (gearRank[gear] > gearRank[req.gear]) return false
  if (lift === 'bench' && req.benchPause === 'paused' && st?.pause !== 'paused') return false
  if (lift === 'squat') {
    if (req.squatDepth === 'competition' && st?.depth !== 'competition') return false
    if (req.squatDepth === 'parallel' && st?.depth !== 'competition' && st?.depth !== 'parallel')
      return false
  }
  return true
}

export interface QualifyingSingle {
  lift: LiftGroup
  kg: number
  localDate: LocalDate | null
  setId: string | null
  baselineId: string | null
  verification: Verification | 'self-reported'
  standard: StandardLike | null
}

export interface LiftGoalLine {
  lift: LiftGroup
  best: QualifyingSingle | null
  /** Best e1RM within the window on the competition standard (an estimate). */
  estimatedKg: number | null
  estimateEvidence: string | null
}

export interface GoalStatus {
  goalId: string
  kind: GoalLike['kind']
  targetKg: number
  lines: LiftGoalLine[]
  /** Sum of best qualifying singles of each lift within the window (only when every lift has one). */
  rollingTotalKg: number | null
  /** Best total of qualifying singles performed on one day. */
  sameDayTotal: { kg: number; localDate: LocalDate; setIds: string[] } | null
  /** Value the goal is judged on (rolling or same-day per goal rules). */
  achievedKg: number | null
  achieved: boolean
  remainingKg: number | null
  estimatedTotalKg: number | null
  windowStart: LocalDate | null
  evidence: string[]
}

export function qualifyingSingles(
  sets: readonly AnalyticsSet[],
  baselines: readonly BaselineLike[],
  goal: GoalLike,
  standards: AthleteStandards,
  asOf: LocalDate,
): QualifyingSingle[] {
  const start = goal.window.kind === 'rolling-days' ? addDays(asOf, -(goal.window.days - 1)) : null
  const inWindow = (d: LocalDate | null) =>
    d !== null &&
    dayNumber(d) <= dayNumber(asOf) &&
    (start === null || dayNumber(d) >= dayNumber(start))
  const out: QualifyingSingle[] = []
  for (const s of sets) {
    if (!s.liftGroup || !goal.lifts.includes(s.liftGroup)) continue
    if (
      s.reps !== 1 ||
      !s.completed ||
      s.setType === 'warmup' ||
      s.loadKg === null ||
      s.loadKg <= 0
    )
      continue
    if (VERIFY_RANK[s.verification] < VERIFY_RANK[goal.minVerification]) continue
    if (!meetsStandard(s.liftGroup, s.exerciseId, s.standard, standards)) continue
    if (!inWindow(s.localDate)) continue
    out.push({
      lift: s.liftGroup,
      kg: s.loadKg,
      localDate: s.localDate,
      setId: s.id,
      baselineId: null,
      verification: s.verification,
      standard: s.standard,
    })
  }
  if (
    goal.includeBaselines &&
    goal.window.kind === 'rolling-days' &&
    VERIFY_RANK[goal.minVerification] <= VERIFY_RANK['self-confirmed']
  ) {
    for (const b of baselines) {
      if (!goal.lifts.includes(b.liftGroup) || b.reps !== 1) continue
      if (!meetsStandard(b.liftGroup, b.exerciseId, b.standard, standards)) continue
      if (!inWindow(b.performedOn)) continue
      out.push({
        lift: b.liftGroup,
        kg: b.loadKg,
        localDate: b.performedOn,
        setId: null,
        baselineId: b.id,
        verification: 'self-reported',
        standard: b.standard,
      })
    }
  }
  return out
}

export function goalStatus(args: {
  goal: GoalLike
  sets: readonly AnalyticsSet[]
  baselines: readonly BaselineLike[]
  standards: AthleteStandards
  series: ReadonlyMap<string, SeriesPoint[]>
  canonicalKeyOf: (lift: LiftGroup) => string[]
  asOf: LocalDate
}): GoalStatus {
  const { goal, standards, asOf } = args
  const singles = qualifyingSingles(args.sets, args.baselines, goal, standards, asOf)
  const start = goal.window.kind === 'rolling-days' ? addDays(asOf, -(goal.window.days - 1)) : null
  const lines: LiftGoalLine[] = goal.lifts.map((lift) => {
    const mine = singles
      .filter((q) => q.lift === lift)
      .sort((a, b) => b.kg - a.kg || (a.setId ?? '').localeCompare(b.setId ?? ''))
    let est: number | null = null
    let ev: string | null = null
    for (const key of args.canonicalKeyOf(lift)) {
      for (const p of args.series.get(key) ?? []) {
        if (start && dayNumber(p.localDate) < dayNumber(start)) continue
        if (dayNumber(p.localDate) > dayNumber(asOf)) continue
        if (p.e1rm !== null && (est === null || p.e1rm > est)) {
          est = p.e1rm
          ev = p.e1rmSetId
        }
      }
    }
    return { lift, best: mine[0] ?? null, estimatedKg: est, estimateEvidence: ev }
  })
  const rollingTotalKg = lines.every((l) => l.best)
    ? lines.reduce((t, l) => t + l.best!.kg, 0)
    : null

  // Same-day totals: best single of each lift on each date (logged sets only).
  const byDay = new Map<LocalDate, Map<LiftGroup, QualifyingSingle>>()
  for (const q of singles) {
    if (!q.localDate || q.setId === null) continue
    const m = byDay.get(q.localDate) ?? new Map<LiftGroup, QualifyingSingle>()
    const cur = m.get(q.lift)
    if (!cur || q.kg > cur.kg) m.set(q.lift, q)
    byDay.set(q.localDate, m)
  }
  let sameDayTotal: GoalStatus['sameDayTotal'] = null
  for (const [d, m] of byDay) {
    if (!goal.lifts.every((l) => m.has(l))) continue
    const kg = goal.lifts.reduce((t, l) => t + m.get(l)!.kg, 0)
    if (!sameDayTotal || kg > sameDayTotal.kg)
      sameDayTotal = { kg, localDate: d, setIds: goal.lifts.map((l) => m.get(l)!.setId!) }
  }
  const achievedKg = goal.window.kind === 'same-day' ? (sameDayTotal?.kg ?? null) : rollingTotalKg
  const estimatedTotalKg = lines.every((l) => l.estimatedKg !== null || l.best)
    ? lines.reduce((t, l) => t + Math.max(l.estimatedKg ?? 0, l.best?.kg ?? 0), 0)
    : null
  return {
    goalId: goal.id,
    kind: goal.kind,
    targetKg: goal.targetKg,
    lines,
    rollingTotalKg,
    sameDayTotal,
    achievedKg,
    achieved: achievedKg !== null && massGte(achievedKg, goal.targetKg),
    remainingKg: achievedKg !== null ? Math.max(0, goal.targetKg - achievedKg) : null,
    estimatedTotalKg,
    windowStart: start,
    evidence: [
      ...lines.flatMap((l) => [l.best?.setId, l.estimateEvidence]),
      ...(sameDayTotal?.setIds ?? []),
    ].filter((x): x is string => !!x),
  }
}

/**
 * Planning targets for squat and deadlift that reach the total without trading away the bench goal:
 * remaining = total − max(bench target, current bench), split by the athlete's current
 * squat:deadlift ratio (default 45:55 when unknown). Targets are suggestions, not requirements.
 */
export function supportingTargets(args: {
  totalTargetKg: number
  benchTargetKg: number | null
  benchBestKg: number | null
  squatKg: number | null
  deadliftKg: number | null
}): { squatKg: number; deadliftKg: number; basis: 'your-ratio' | 'default-ratio' } | null {
  const bench = Math.max(args.benchTargetKg ?? 0, args.benchBestKg ?? 0)
  if (bench <= 0) return null
  const remaining = args.totalTargetKg - bench
  if (remaining <= 0) return null
  const useMine =
    args.squatKg !== null && args.deadliftKg !== null && args.squatKg > 0 && args.deadliftKg > 0
  const squatShare = useMine ? args.squatKg! / (args.squatKg! + args.deadliftKg!) : 0.45
  return {
    squatKg: remaining * squatShare,
    deadliftKg: remaining * (1 - squatShare),
    basis: useMine ? 'your-ratio' : 'default-ratio',
  }
}

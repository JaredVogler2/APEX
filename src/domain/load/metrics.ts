/**
 * Training-load metrics from actual sets. Muscle "exposure" is a labelled proxy (primary = 1 set,
 * secondary = 0.5; unilateral sides count half each so a left+right pair equals one set). Volume
 * load is only summed within a comparable key (never across load conventions or machines).
 */
import { liftFamily } from '../catalog/catalog'
import type { MuscleId } from '../catalog/types'
import { addDays, isoWeekKey, weekStart, type LocalDate } from '../time/time'
import type { AnalyticsSet } from '../strength/series'

export interface MuscleInfo {
  primary: readonly MuscleId[]
  secondary: readonly MuscleId[]
}

/** Work sets per muscle. */
export type MuscleSets = Partial<Record<MuscleId, number>>

/** Credits one set: whole to primary muscles, half to secondary ones; one side alone is half a set. */
export function countMuscleSet(into: MuscleSets, m: MuscleInfo, side: 'both' | 'left' | 'right'): void {
  const share = side === 'both' ? 1 : 0.5
  for (const p of m.primary) into[p] = (into[p] ?? 0) + share
  for (const p of m.secondary) into[p] = (into[p] ?? 0) + 0.5 * share
}

export interface WeekMetrics {
  week: string
  start: LocalDate
  sessions: number
  workSets: number
  hardSets: number
  effortUnknown: number
  /** Hard sets of each lift and its variations (paused bench counts for bench). */
  hardSetsByLift: Record<'squat' | 'bench' | 'deadlift' | 'other', number>
  /** All work sets of each lift and its variations, how many have no logged effort, and in how many workouts. */
  liftWork: Record<'squat' | 'bench' | 'deadlift', { sets: number; unrated: number; days: number }>
  /** Days with targeted work for each lift's tendons. */
  tendonDays: Record<'squat' | 'bench' | 'deadlift', number>
  muscleSets: MuscleSets
  volumeByKey: Record<string, number>
  intensity: {
    lt70: number
    from70to80: number
    from80to90: number
    gte90: number
    unknown: number
  }
  avgRir: number | null
}

const WORK = new Set(['working', 'top', 'backoff', 'amrap', 'drop', 'timed'])

export function isHard(s: Pick<AnalyticsSet, 'rir' | 'rpe'>): boolean | null {
  const rir = s.rir ?? (s.rpe !== null ? 10 - s.rpe : null)
  if (rir === null) return null
  return rir <= 3
}

/**
 * Weekly metrics. `refMax(key, date)` returns the reference estimated max for relative intensity
 * (e.g. best e1RM in the prior 8 weeks) or null when unknown.
 */
export function weeklyMetrics(
  sets: readonly AnalyticsSet[],
  muscles: (exerciseId: string) => MuscleInfo | undefined,
  refMax: (key: string, date: LocalDate) => number | null,
  tendons: (exerciseId: string) => readonly (keyof WeekMetrics['tendonDays'])[] = () => [],
): WeekMetrics[] {
  type Days = Record<keyof WeekMetrics['liftWork'], Set<string>>
  const weeks = new Map<string, WeekMetrics & { _sessions: Set<string>; _days: Days; _tendons: Days; _rir: number[] }>()
  for (const s of sets) {
    if (!WORK.has(s.setType) || !s.completed) continue
    const wk = isoWeekKey(s.localDate)
    const lift = liftFamily(s.exerciseId)
    let w = weeks.get(wk)
    if (!w) {
      w = {
        week: wk,
        start: weekStart(s.localDate),
        sessions: 0,
        workSets: 0,
        hardSets: 0,
        effortUnknown: 0,
        hardSetsByLift: { squat: 0, bench: 0, deadlift: 0, other: 0 },
        liftWork: { squat: { sets: 0, unrated: 0, days: 0 }, bench: { sets: 0, unrated: 0, days: 0 }, deadlift: { sets: 0, unrated: 0, days: 0 } },
        tendonDays: { squat: 0, bench: 0, deadlift: 0 },
        muscleSets: {},
        volumeByKey: {},
        intensity: { lt70: 0, from70to80: 0, from80to90: 0, gte90: 0, unknown: 0 },
        avgRir: null,
        _sessions: new Set(),
        _days: { squat: new Set(), bench: new Set(), deadlift: new Set() },
        _tendons: { squat: new Set(), bench: new Set(), deadlift: new Set() },
        _rir: [],
      }
      weeks.set(wk, w)
    }
    w._sessions.add(s.sessionId)
    const share = s.side === 'both' ? 1 : 0.5
    w.workSets += share
    const hard = isHard(s)
    if (hard === null) w.effortUnknown += share
    else if (hard) {
      w.hardSets += share
      w.hardSetsByLift[lift ?? 'other'] += share
    }
    if (lift) {
      w.liftWork[lift].sets += share
      if (hard === null) w.liftWork[lift].unrated += share
      w._days[lift].add(s.sessionId)
      w.liftWork[lift].days = w._days[lift].size
    }
    const rir = s.rir ?? (s.rpe !== null ? 10 - s.rpe : null)
    if (rir !== null) w._rir.push(rir)
    const m = muscles(s.exerciseId)
    if (m) countMuscleSet(w.muscleSets, m, s.side)
    for (const l of tendons(s.exerciseId)) w.tendonDays[l] = w._tendons[l].add(s.localDate).size
    if (s.loadMeaningful && s.loadKg !== null && s.reps !== null) {
      w.volumeByKey[s.key] = (w.volumeByKey[s.key] ?? 0) + s.loadKg * s.reps
      const ref = refMax(s.key, s.localDate)
      if (ref && ref > 0) {
        const pct = s.loadKg / ref
        if (pct < 0.7) w.intensity.lt70++
        else if (pct < 0.8) w.intensity.from70to80++
        else if (pct < 0.9) w.intensity.from80to90++
        else w.intensity.gte90++
      } else w.intensity.unknown++
    }
  }
  return [...weeks.values()]
    .map(({ _sessions, _days: _, _tendons: __, _rir, ...w }) => ({
      ...w,
      sessions: _sessions.size,
      avgRir: _rir.length ? _rir.reduce((a, b) => a + b, 0) / _rir.length : null,
    }))
    .sort((a, b) => a.week.localeCompare(b.week))
}

/** Eight consecutive Mondays ending in the current week. A missing entry means no work logged. */
export function recentTrainingWeeks(metrics: readonly WeekMetrics[], asOf: LocalDate) {
  const byStart = new Map(metrics.map((week) => [week.start, week]))
  const monday = weekStart(asOf)
  return Array.from({ length: 8 }, (_, i) => {
    const start = addDays(monday, (i - 7) * 7)
    return { start, metrics: byStart.get(start) }
  })
}

/** Consecutive ISO weeks (ending this week or last week) with at least one completed session. */
export function weekStreak(sessionDates: readonly LocalDate[], today: LocalDate): number {
  const weeks = new Set(sessionDates.map(isoWeekKey))
  let streak = 0
  let cursor = weekStart(today)
  const key = (d: LocalDate) => isoWeekKey(d)
  if (!weeks.has(key(cursor))) {
    // Allow the current week to be in progress.
    const prev = new Date(`${cursor}T12:00:00Z`)
    prev.setUTCDate(prev.getUTCDate() - 7)
    cursor = prev.toISOString().slice(0, 10)
  }
  while (weeks.has(key(cursor))) {
    streak++
    const prev = new Date(`${cursor}T12:00:00Z`)
    prev.setUTCDate(prev.getUTCDate() - 7)
    cursor = prev.toISOString().slice(0, 10)
  }
  return streak
}

/**
 * Left against right, from one-sided exercises in the log. Pure and deterministic.
 *
 *  - Only workouts with both sides count, so one side's good day is never set against the other's bad
 *    one. Each side is represented by its best set that day.
 *  - Loaded reps compare estimated maxes; unloaded reps compare reps; holds compare seconds at the
 *    same load. Effort counts only when it was logged for both sides.
 *  - Workouts where either side hurt are left out: pain explains a gap better than strength does.
 *  - The gap is the median over the last eight weeks, and the same side has to be behind nearly every
 *    time. A gap that switches sides is ordinary variation.
 *
 * The cut-offs (10% and 15%) are common conventions, not proven limits, and a gap says nothing about
 * injury. See docs/SCIENCE.md.
 */
import type { CatalogExercise } from '../catalog/types'
import { addDays, type LocalDate } from '../time/time'
import { epley } from './e1rm'

export interface SideSet {
  sessionId: string
  localDate: LocalDate
  exerciseId: string
  setType: string
  side?: 'both' | 'left' | 'right'
  loadKg: number | null
  reps: number | null
  durationSec: number | null
  rir: number | null
  rpe: number | null
  completed: boolean
  painScore?: number | null
}

export type Side = 'left' | 'right'
export const SIDE_DAYS = 56
const MIN_SESSIONS = 3
/** From this many workouts on, only the size of the gap counts for the order. */
const PLENTY = 6
const AGREE = 0.75
export const SIDE_WATCH = 10
export const SIDE_ACT = 15

export interface SideGap {
  exerciseId: string
  /** What was compared. */
  by: 'load' | 'reps' | 'time'
  weaker: Side
  /** How far the weaker side is behind, as a percentage of the stronger one. */
  gapPct: number
  /** Median best of each side: kg of estimated max, reps or seconds. */
  left: number
  right: number
  sessions: number
  /** Workouts where that side was behind. */
  behind: number
  status: 'even' | 'watch' | 'act'
  trend: 'closing' | 'steady' | 'widening' | null
  first: LocalDate
  last: LocalDate
  sessionIds: string[]
}

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

interface Day {
  sessionId: string
  localDate: LocalDate
  by: SideGap['by']
  left: number
  right: number
}

const effort = (s: SideSet) => s.rir ?? (s.rpe !== null ? 10 - s.rpe : null)

/** One workout's comparison, or null when the two sides did work that can't be compared. */
function compareDay(ex: CatalogExercise, sets: readonly SideSet[]): Day | null {
  if (sets.some((s) => (s.painScore ?? 0) >= 3)) return null
  const of = (side: Side) => sets.filter((s) => s.side === side)
  const [l, r] = [of('left'), of('right')]
  if (!l.length || !r.length) return null
  const base = { sessionId: sets[0]!.sessionId, localDate: sets[0]!.localDate }
  if (ex.tracking === 'time') {
    // Only holds at the same load say something about the sides.
    const loads = [...new Set(l.map((s) => s.loadKg ?? 0))].filter((kg) => r.some((s) => Math.abs((s.loadKg ?? 0) - kg) < 0.01))
    if (!loads.length) return null
    const kg = Math.max(...loads)
    const best = (xs: readonly SideSet[]) => Math.max(0, ...xs.filter((s) => Math.abs((s.loadKg ?? 0) - kg) < 0.01).map((s) => s.durationSec ?? 0))
    const [left, right] = [best(l), best(r)]
    return left && right ? { ...base, by: 'time', left, right } : null
  }
  const known = [...l, ...r].every((s) => effort(s) !== null)
  const reps = (s: SideSet) => (s.reps ?? 0) + (known ? Math.max(0, effort(s)!) : 0)
  const loaded = [...l, ...r].every((s) => (s.loadKg ?? 0) > 0) && ex.loadConvention !== 'assistance' && ex.loadConvention !== 'band'
  const best = (xs: readonly SideSet[]) => Math.max(0, ...xs.filter((s) => (s.reps ?? 0) > 0).map((s) => (loaded ? epley(s.loadKg!, reps(s)) : reps(s))))
  const [left, right] = [best(l), best(r)]
  return left && right ? { ...base, by: loaded ? 'load' : 'reps', left, right } : null
}

/** Signed gap: positive when the left side is behind. */
const signed = (d: Pick<Day, 'left' | 'right'>) => ((d.right - d.left) / Math.max(d.left, d.right)) * 100

export function sideGaps(
  sets: readonly SideSet[],
  exerciseOf: (id: string) => CatalogExercise | undefined,
  asOf: LocalDate,
  days = SIDE_DAYS,
): SideGap[] {
  const since = addDays(asOf, -days)
  const byExercise = new Map<string, Map<string, SideSet[]>>()
  for (const s of sets) {
    if (s.side !== 'left' && s.side !== 'right') continue
    if (!s.completed || s.setType === 'warmup' || s.localDate < since || s.localDate > asOf) continue
    const sessions = byExercise.get(s.exerciseId) ?? new Map<string, SideSet[]>()
    sessions.set(s.sessionId, [...(sessions.get(s.sessionId) ?? []), s])
    byExercise.set(s.exerciseId, sessions)
  }
  const out: SideGap[] = []
  for (const [exerciseId, sessions] of byExercise) {
    const ex = exerciseOf(exerciseId)
    if (!ex) continue
    const all = [...sessions.values()].flatMap((xs) => compareDay(ex, xs) ?? []).sort((a, b) => a.localDate.localeCompare(b.localDate) || a.sessionId.localeCompare(b.sessionId))
    // Estimated maxes, reps and seconds don't mix; keep the kind there is most of.
    const by = (['load', 'reps', 'time'] as const).reduce((a, b) => (all.filter((d) => d.by === b).length > all.filter((d) => d.by === a).length ? b : a))
    const days = all.filter((d) => d.by === by)
    if (days.length < MIN_SESSIONS) continue
    const gaps = days.map(signed)
    const middle = median(gaps)
    const weaker: Side = middle >= 0 ? 'left' : 'right'
    const toward = weaker === 'left' ? gaps : gaps.map((g) => -g)
    const behind = toward.filter((g) => g > 0.5).length
    const gapPct = Math.round(Math.abs(middle) * 10) / 10
    const steady = behind / days.length >= AGREE
    const half = days.length >> 1
    const change = days.length >= 6 ? median(toward.slice(-half)) - median(toward.slice(0, half)) : null
    out.push({
      exerciseId,
      by,
      weaker,
      gapPct,
      left: median(days.map((d) => d.left)),
      right: median(days.map((d) => d.right)),
      sessions: days.length,
      behind,
      status: !steady || gapPct < SIDE_WATCH ? 'even' : gapPct < SIDE_ACT ? 'watch' : 'act',
      trend: change === null ? null : change <= -3 ? 'closing' : change >= 3 ? 'widening' : 'steady',
      first: days[0]!.localDate,
      last: days.at(-1)!.localDate,
      sessionIds: days.map((d) => d.sessionId),
    })
  }
  // The biggest gap first; one seen in only a few workouts counts for less.
  const rank = { act: 0, watch: 1, even: 2 }
  const weight = (g: SideGap) => g.gapPct * Math.min(1, g.sessions / PLENTY)
  return out.sort((a, b) => rank[a.status] - rank[b.status] || weight(b) - weight(a) || a.exerciseId.localeCompare(b.exerciseId))
}

/** Where an exercise's gap stands now: the last four weeks when there is enough of them. */
export function currentGap(sets: readonly SideSet[], exerciseOf: (id: string) => CatalogExercise | undefined, asOf: LocalDate, exerciseId: string): number | null {
  const mine = sets.filter((s) => s.exerciseId === exerciseId)
  const latest = sideGaps(mine, exerciseOf, asOf, 28)[0] ?? sideGaps(mine, exerciseOf, asOf)[0]
  return latest ? latest.gapPct : null
}

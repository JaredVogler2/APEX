/**
 * Weak spots that were always there. The log shows what changes, so a lift that has been behind from
 * the start never stands out in it. How lifts normally relate to each other does show it:
 *
 *  - The three competition lifts are compared as shares of their total, with public meet results.
 *  - Supporting lifts are compared with the competition lift they help. Two of those ranges come from
 *    measured groups, all small; the others are coaching convention, and every screen says so.
 *
 * A low number is a lead, not a verdict: build, practice, technique and tiredness move these numbers
 * too. Two workouts must agree before APEX suggests a change. Pure and deterministic.
 */
import type { BodyRegionId } from '../body/muscleBalance'
import { exerciseName, inSentence } from '../catalog/catalog'
import { dayNumber, type LocalDate } from '../time/time'
import type { LiftGroup } from './goals'
import { sharePercentile, typicalShare, type SexCategory } from './norms'

export interface SupportLift {
  exerciseId: string
  against: LiftGroup
  /** Typical range, as a percentage of the competition lift. */
  low: number
  high: number
  basis: 'study' | 'convention'
  /** What a low number usually points to. Reads on from "That usually points to …". */
  points: string
  region: BodyRegionId
  /** What to train when it is low, best first. */
  train: readonly string[]
  /** Worth one short test when the log has nothing to compare. */
  check?: boolean
}

/** Checked in this order when nothing else decides. Ranges and sources: docs/SCIENCE.md. */
export const SUPPORT_LIFTS: readonly SupportLift[] = [
  { exerciseId: 'close-grip-bench', against: 'bench', low: 90, high: 100, basis: 'study', points: 'the triceps and the top half of the press', region: 'triceps', train: ['close-grip-bench', 'triceps-pushdown', 'dip'], check: true },
  { exerciseId: 'front-squat', against: 'squat', low: 70, high: 90, basis: 'study', points: 'the quads and holding your torso upright', region: 'quads', train: ['front-squat', 'hack-squat', 'leg-press', 'goblet-squat'], check: true },
  { exerciseId: 'romanian-deadlift', against: 'deadlift', low: 65, high: 85, basis: 'convention', points: 'the hamstrings and hips', region: 'hamstrings', train: ['romanian-deadlift', 'leg-curl', 'single-leg-rdl'], check: true },
  { exerciseId: 'overhead-press', against: 'bench', low: 55, high: 72, basis: 'convention', points: 'the shoulders', region: 'front-delts', train: ['overhead-press', 'db-shoulder-press'], check: true },
  { exerciseId: 'barbell-row', against: 'bench', low: 65, high: 95, basis: 'convention', points: 'the upper back, which holds the bar path steady', region: 'upper-back', train: ['barbell-row', 'chest-supported-row', 'db-row'], check: true },
  { exerciseId: 'paused-bench', against: 'bench', low: 88, high: 98, basis: 'convention', points: 'strength off the chest', region: 'chest', train: ['paused-bench', 'spoto-press', 'db-bench'] },
  { exerciseId: 'incline-bench', against: 'bench', low: 75, high: 92, basis: 'convention', points: 'the upper chest and shoulders', region: 'chest', train: ['incline-bench', 'db-incline-bench'] },
  { exerciseId: 'paused-squat', against: 'squat', low: 82, high: 95, basis: 'convention', points: 'strength out of the bottom', region: 'quads', train: ['paused-squat', 'front-squat', 'leg-press'] },
  { exerciseId: 'paused-deadlift', against: 'deadlift', low: 80, high: 93, basis: 'convention', points: 'staying in position off the floor', region: 'lower-back', train: ['paused-deadlift', 'back-extension'] },
  { exerciseId: 'deficit-deadlift', against: 'deadlift', low: 85, high: 97, basis: 'convention', points: 'leg drive off the floor', region: 'quads', train: ['deficit-deadlift', 'leg-press'] },
]

export const COMPETITION_LIFT: Record<LiftGroup, string> = { bench: 'bench-press', squat: 'back-squat', deadlift: 'deadlift' }
const LIFTS: readonly LiftGroup[] = ['squat', 'bench', 'deadlift']
/** What to add when a competition lift is behind the other two: more practice of it first. */
const SHARE_TRAIN: Record<LiftGroup, { points: string; region: BodyRegionId; train: readonly string[] }> = {
  bench: { points: 'more work for the bench itself', region: 'chest', train: ['bench-press', 'close-grip-bench', 'paused-bench', 'db-bench'] },
  squat: { points: 'more work for the squat itself', region: 'quads', train: ['back-squat', 'paused-squat', 'front-squat', 'leg-press'] },
  deadlift: { points: 'more work for the deadlift itself', region: 'hamstrings', train: ['romanian-deadlift', 'paused-deadlift', 'back-extension'] },
}

/** Estimates carry a few percent of error, so a number just under the range still counts as typical. */
const MARGIN = 0.97
/** Workouts that must agree. */
export const SURE_SESSIONS = 2
/** A max typed in longer ago than this describes a different athlete. */
const ENTERED_DAYS = 180

/** What an exercise's current estimated max rests on. */
export interface LiftEvidence {
  kg: number
  /** Workouts of the last eight weeks behind it, oldest first. Empty for a max the athlete entered. */
  sessions: readonly { id: string; on: LocalDate }[]
  /** When the athlete entered it, for a max that isn't from the log. */
  enteredOn?: LocalDate | null
}

export type CompareStatus = 'low' | 'typical' | 'high' | 'untested'

export interface LiftComparison {
  /** The exercise being judged. */
  exerciseId: string
  kind: 'total' | 'support'
  lift: LiftGroup
  status: CompareStatus
  /** Percent of the total, or of the competition lift. Null when there is nothing to compare. */
  pct: number | null
  low: number
  high: number
  basis: 'meets' | 'study' | 'convention'
  /** Lifters with a lower share, 5 to 95 (competition lifts with a known category). */
  percentile: number | null
  /** How far under the range, as a percentage of its low end. */
  behindPct: number
  /** Enough workouts agree to act on it. */
  sure: boolean
  kg: number | null
  againstKg: number | null
  sessions: readonly { id: string; on: LocalDate }[]
  /** At least one number was entered rather than logged. */
  entered: boolean
  points: string
  region: BodyRegionId
  train: readonly string[]
}

export interface CompareInput {
  asOf: LocalDate
  sex: SexCategory | null
  /** The athlete's own bench already includes the pause. */
  benchPaused: boolean
  /** The competition lifts, in the style the athlete competes in. */
  main: Record<LiftGroup, LiftEvidence | null>
  support: (exerciseId: string) => LiftEvidence | null
}

const usable = (e: LiftEvidence | null, asOf: LocalDate): e is LiftEvidence =>
  !!e && e.kg > 0 && (e.sessions.length > 0 || (!!e.enteredOn && dayNumber(asOf) - dayNumber(e.enteredOn) <= ENTERED_DAYS))
const settled = (e: LiftEvidence) => e.sessions.length === 0 || e.sessions.length >= SURE_SESSIONS

const judge = (pct: number, low: number, high: number): Exclude<CompareStatus, 'untested'> => (pct < low * MARGIN ? 'low' : pct > high ? 'high' : 'typical')
const r1 = (x: number) => Math.round(x * 10) / 10

/** Every comparison the athlete's numbers allow: clear gaps first, untested supporting lifts last. */
export function compareLifts(i: CompareInput): LiftComparison[] {
  const row = (x: Omit<LiftComparison, 'behindPct' | 'status' | 'pct'> & { raw: number | null }): LiftComparison => {
    const { raw, ...rest } = x
    const status = raw === null ? 'untested' : judge(raw, x.low, x.high)
    return { ...rest, pct: raw === null ? null : r1(raw), status, behindPct: status === 'low' ? r1((1 - raw! / x.low) * 100) : 0 }
  }
  const main = Object.fromEntries(LIFTS.map((l) => [l, usable(i.main[l], i.asOf) ? i.main[l] : null])) as CompareInput['main']
  const three = LIFTS.flatMap((l) => (main[l] ? [main[l]] : []))
  const total = three.length === 3 ? three.reduce((t, e) => t + e.kg, 0) : null
  const shares =
    total === null
      ? []
      : LIFTS.map((lift) => {
          const e = main[lift]!
          const { low, high } = typicalShare(lift, i.sex)
          return row({
            exerciseId: COMPETITION_LIFT[lift], kind: 'total', lift, raw: (e.kg / total) * 100, low: r1(low * 100), high: r1(high * 100), basis: 'meets',
            percentile: sharePercentile(lift, i.sex, e.kg / total), sure: three.every(settled), kg: e.kg, againstKg: total, sessions: e.sessions, entered: three.some((x) => !x.sessions.length), ...SHARE_TRAIN[lift],
          })
        })
  const support = SUPPORT_LIFTS.flatMap((s) => {
    if (s.exerciseId === 'paused-bench' && i.benchPaused) return []
    const own = main[s.against]
    const e = i.support(s.exerciseId)
    const known = usable(e, i.asOf) && own ? e : null
    // Lifts that aren't worth testing for only show up once they are in the log.
    if (!known && !s.check) return []
    return [
      row({
        exerciseId: s.exerciseId, kind: 'support', lift: s.against, raw: known ? (known.kg / own!.kg) * 100 : null, low: s.low, high: s.high, basis: s.basis, percentile: null,
        sure: !!known && settled(known) && settled(own!), kg: known?.kg ?? null, againstKg: own?.kg ?? null, sessions: known?.sessions ?? [], entered: !!known && !own!.sessions.length, points: s.points, region: s.region, train: s.train,
      }),
    ]
  })
  const order: Record<CompareStatus, number> = { low: 0, typical: 1, high: 1, untested: 2 }
  // Measured ranges count for more than convention.
  const weight = (c: LiftComparison) => c.behindPct * (c.basis === 'convention' ? 0.7 : 1)
  return [...shares, ...support]
    .map((c, at) => ({ c, at }))
    .sort((a, b) => order[a.c.status] - order[b.c.status] || Number(b.c.sure) - Number(a.c.sure) || weight(b.c) - weight(a.c) || a.at - b.at)
    .map(({ c }) => c)
}

const LIFT_NAME: Record<LiftGroup, string> = { bench: 'Bench press', squat: 'Squat', deadlift: 'Deadlift' }
/** What a lift is called in a comparison: the competition lifts go by their short names. */
export const comparedName = (c: Pick<LiftComparison, 'kind' | 'lift' | 'exerciseId'>) => (c.kind === 'total' ? LIFT_NAME[c.lift] : exerciseName(c.exerciseId))
/** What it is compared with, ready for "of your …". */
export const comparedWith = (c: Pick<LiftComparison, 'kind' | 'lift'>) => (c.kind === 'total' ? 'total' : LIFT_NAME[c.lift].toLowerCase())
export const typicalRange = (c: Pick<LiftComparison, 'low' | 'high'>) => `${Math.round(c.low)} to ${Math.round(c.high)}%`

/** What a comparison says, in one or two sentences. Empty when there is nothing to compare. */
export function comparisonText(c: LiftComparison): string {
  if (c.pct === null) return ''
  const is = `Your ${inSentence(comparedName(c))} is ${Math.round(c.pct)}% of your ${comparedWith(c)}.`
  if (c.status === 'low')
    return c.kind === 'total'
      ? `${is} For 8 in 10 lifters it is ${typicalRange(c)}, so it has the most room to grow.`
      : `${is} Typical is ${typicalRange(c)}. That usually points to ${c.points}.`
  if (c.status === 'high') return `${is} Typical is ${typicalRange(c)}, so this is a strong point.`
  return `${is} That is ${c.pct < c.low ? 'close to' : 'within'} the typical ${typicalRange(c)}.`
}

/** Clear, repeated gaps: what a plan change may be built on. */
export const weakLifts = (rows: readonly LiftComparison[]) => rows.filter((c) => c.status === 'low' && c.sure)

/** At most one test a week. */
const CHECK_DAYS = 6
/** The competition lift needs a steady number to compare with. */
const STEADY_SESSIONS = 3

export interface LiftCheck {
  exerciseId: string
  lift: LiftGroup
  /** The first test was low, so a second one decides. */
  again: boolean
}

export interface CheckOptions {
  asOf: LocalDate
  main: CompareInput['main']
  /** Competition lifts in today's workout: a supporting lift tested after them comes out too low. */
  liftsToday: ReadonlySet<LiftGroup>
  /** Available, wanted, pain-free and not already planned or turned down. */
  canDo: (exerciseId: string) => boolean
}

/** The one supporting lift worth testing today, if any. */
export function nextCheck(rows: readonly LiftComparison[], o: CheckOptions): LiftCheck | null {
  const testable = rows.filter((c) => c.kind === 'support' && SUPPORT_LIFTS.some((s) => s.exerciseId === c.exerciseId && s.check))
  const daysSince = (c: LiftComparison) => (c.sessions.length ? dayNumber(o.asOf) - dayNumber(c.sessions.at(-1)!.on) : Infinity)
  if (testable.some((c) => c.sessions.length <= SURE_SESSIONS && daysSince(c) < CHECK_DAYS)) return null
  const lagging = new Set(rows.flatMap((c) => (c.kind === 'total' && c.status === 'low' ? [c.lift] : [])))
  const options = testable.flatMap((c) => {
    const again = c.status === 'low' && !c.sure
    if ((c.status !== 'untested' && !again) || (o.main[c.lift]?.sessions.length ?? 0) < STEADY_SESSIONS || !o.canDo(c.exerciseId)) return []
    return [{ exerciseId: c.exerciseId, lift: c.lift, again, value: (again ? 4 : 0) + (lagging.has(c.lift) ? 2 : 0) + (o.liftsToday.has(c.lift) ? 0 : 1) }]
  })
  const best = options.reduce<(typeof options)[number] | null>((a, b) => (a && a.value >= b.value ? a : b), null)
  return best && { exerciseId: best.exerciseId, lift: best.lift, again: best.again }
}

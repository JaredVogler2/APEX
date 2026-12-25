/**
 * Reviewing a change that was tried on a stalled lift: did the lift move since it began? The log gives
 * the verdict, the athlete decides what happens next. A few weeks are short for strength, so no change
 * yet is a reason for one more round, and only two rounds without one are a reason to stop. Pure.
 */
import { inSentence } from '../catalog/catalog'
import { LIFT_NAMES } from '../strength/goalPaths'
import { median } from '../stats/robust'
import { dayNumber, formatLocalDate, type LocalDate } from '../time/time'
import { inWords } from '../words'
import type { LiftKey } from './diagnose'
import type { InterventionKind } from './interventions'
import type { PlateauReport } from './report'

export const TRIAL_OUTCOMES = ['improved', 'no-change', 'worse', 'inconclusive'] as const
export type TrialOutcome = (typeof TRIAL_OUTCOMES)[number]
export type ReviewAction = 'keep' | 'extend' | 'stop'

export interface TrialLike {
  liftKey: LiftKey | 'all'
  kind: string
  startedOn: LocalDate
  reviewOn: LocalDate | null
  /** What the lift was doing when it began. */
  analysisStatus: PlateauReport['analysis']['status'] | null
}

export interface TrialReview {
  outcome: TrialOutcome
  headline: string
  detail: string
  /** Workouts with the lift since it began. */
  workouts: number
  /** What APEX would do. */
  suggested: ReviewAction
  /** What makes sense for this kind of change. */
  actions: ReviewAction[]
  /** How long one more round lasts. */
  extendDays: 14 | 28
  /** It ended by itself, or never changed a workout, so there is nothing to stop. */
  over: boolean
}

export interface TrialSources {
  asOf: LocalDate
  reports: readonly Pick<PlateauReport, 'lift' | 'analysis'>[]
  lifts: readonly { lift: LiftKey; points: readonly { localDate: LocalDate; estimate: number | null }[] }[]
  /** Work sets since a day, and how many of them have reps left logged. */
  effortSince: (from: LocalDate) => { sets: number; rated: number }
  formatMax: (kg: number) => string
}

/** Changes that can stay in the plan. The others hold weights, last a week or are about the log, so they end. */
const LASTING: ReadonlySet<string> = new Set<InterventionKind>(['add-backoff', 'redistribute-frequency', 'rep-range-lower', 'heavy-single', 'variation', 'accessory', 'smaller-increments', 'technique-practice'])
/** Changes to the log, not to a workout. */
const ABOUT_THE_LOG: ReadonlySet<string> = new Set<InterventionKind>(['log-effort', 'keep-standard'])
/** What the lift is compared with. */
const BEFORE_DAYS = 42
const LEAST_WORKOUTS = 2
/** Medians of a few workouts differ by a percent or two on their own. */
const DOWN = 0.98
const UP_AGAIN = 1.01
const MOST_RATED = 0.6
/** After a week with fewer sets, being as good as before is what was asked for. */
const AS_GOOD = 0.99
/** Longer than any first round. */
const SECOND_ROUND_DAYS = 42
const SECOND_SHORT_ROUND_DAYS = 21

const name = (lift: LiftKey) => inSentence(LIFT_NAMES[lift])

export function reviewTrial(t: TrialLike, s: TrialSources): TrialReview {
  const planned = t.reviewOn ? dayNumber(t.reviewOn) - dayNumber(t.startedOn) : 0
  const lasting = LASTING.has(t.kind)
  const extended = planned > (lasting ? SECOND_ROUND_DAYS : SECOND_SHORT_ROUND_DAYS)
  const oneWeek = t.kind === 'reduce-volume'
  const aboutLog = ABOUT_THE_LOG.has(t.kind)
  const since = formatLocalDate(t.startedOn)
  const done = (outcome: TrialOutcome, headline: string, detail: string, workouts: number): TrialReview => ({
    outcome,
    headline,
    detail,
    workouts,
    actions: oneWeek || (aboutLog && outcome === 'improved') ? ['stop'] : lasting ? ['keep', 'extend', 'stop'] : ['extend', 'stop'],
    suggested: outcome === 'improved' ? (lasting ? 'keep' : 'stop') : outcome === 'worse' || extended || oneWeek ? 'stop' : 'extend',
    extendDays: lasting ? 28 : 14,
    over: oneWeek || aboutLog,
  })

  if (t.kind === 'log-effort') {
    const { sets, rated } = s.effortSince(t.startedOn)
    const share = `You logged reps in reserve for ${rated} of ${sets} sets since ${since}.`
    if (!sets) return done('inconclusive', 'No full week of training to look at yet.', `The change began on ${since}.`, 0)
    return rated >= sets * MOST_RATED
      ? done('improved', 'APEX can see how hard your sets are now.', share, 0)
      : done('no-change', 'Most sets still come without reps in reserve.', share, 0)
  }

  if (t.kind === 'keep-standard') {
    const a = s.reports.find((r) => r.lift === t.liftKey)?.analysis
    const count = `${a?.metrics.exposures ?? 0} workouts can be compared so far.`
    return a && a.status !== 'insufficient'
      ? done('improved', `APEX can judge your ${name(t.liftKey as LiftKey)} now.`, count, a.metrics.exposures)
      : done('no-change', 'Not enough workouts to compare yet.', count, a?.metrics.exposures ?? 0)
  }

  const from = dayNumber(t.startedOn)
  const rows = s.lifts
    .filter((l) => t.liftKey === 'all' || l.lift === t.liftKey)
    .map((l) => {
      const at = (keep: (day: number) => boolean) => l.points.filter((p) => p.estimate !== null && dayNumber(p.localDate) <= dayNumber(s.asOf) && keep(dayNumber(p.localDate))).map((p) => p.estimate!)
      const before = at((d) => d < from && d >= from - BEFORE_DAYS)
      const after = at((d) => d >= from)
      const best = s.reports.find((r) => r.lift === l.lift)?.analysis.metrics.newBestOn ?? null
      // Beyond chance, and higher than what is shown next to it.
      const newBest = best !== null && dayNumber(best) >= from && before.length > 0 && after.length > 0 && Math.max(...after) > Math.max(...before)
      return { lift: l.lift, before, after, newBest }
    })
  const workouts = rows.reduce((n, r) => n + r.after.length, 0)
  const which = t.liftKey === 'all' ? 'lifts' : name(t.liftKey)
  const numbers = (r: (typeof rows)[number]) =>
    r.before.length && r.after.length ? `${t.liftKey === 'all' ? `${LIFT_NAMES[r.lift]}: best` : 'Best'} estimate ${s.formatMax(Math.max(...r.before))} before, ${s.formatMax(Math.max(...r.after))} since ${since}.` : ''
  const judged = rows.filter((r) => r.after.length >= LEAST_WORKOUTS)
  if (!judged.length)
    return done('inconclusive', 'Too few workouts to tell.', workouts ? `You trained ${t.liftKey === 'all' ? 'them' : 'it'} ${workouts === 1 ? 'once' : `${workouts} times`} since ${since}.` : `Your ${which} ${t.liftKey === 'all' ? 'haven’t' : 'hasn’t'} been trained since ${since}.`, workouts)

  if (oneWeek && judged.every((r) => r.before.length > 0 && Math.max(...r.after) >= Math.max(...r.before) * AS_GOOD))
    return done('improved', `Your ${which} is back at its best.`, judged.map(numbers).join(' '), workouts)
  const facts = (picked: typeof rows) => [...picked.map(numbers), `${workouts} workouts.`].filter(Boolean).join(' ')
  const up = judged.filter((r) => r.newBest || (t.analysisStatus === 'regression' && r.before.length > 0 && median(r.after)! >= median(r.before)! * UP_AGAIN))
  if (up.length) {
    const fresh = up.filter((r) => r.newBest).map((r) => r.lift)
    return done('improved', fresh.length ? `Your ${inWords(fresh.map(name))} ${fresh.length > 1 ? 'have new bests' : 'has a new best'} since then.` : `Your ${inWords(up.map((r) => name(r.lift)))} ${up.length > 1 ? 'are' : 'is'} going up again.`, facts(up), workouts)
  }
  if (judged.every((r) => r.before.length > 0 && median(r.after)! <= median(r.before)! * DOWN))
    return done('worse', `Your ${which} went down.`, facts(judged), workouts)
  return done('no-change', extended ? 'Still no new best after a second round.' : 'No new best yet.', `${facts(judged)}${extended || oneWeek ? ' Something else is the better bet.' : ' A few weeks are short for strength, so one more round is fair.'}`, workouts)
}

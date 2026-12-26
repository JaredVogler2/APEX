/**
 * When a strength goal is likely to be reached. Two things are known about an athlete's next months:
 * what their own log shows, and what lifters at their level usually gain. The forecast weighs both by
 * how exact they are, so a short or noisy log leans on the usual gain and a long, steady one on the
 * athlete's own trend. It is a range with odds, never a promise. Pure.
 *
 * Checked on 480 simulated lifters with a known gain (docs/SCIENCE.md): with reps left logged, the own
 * trend is unbiased and as exact as its interval claims; without them its error doubles.
 */
import type { TrendResult } from '../strength/series'
import { QUARTER_WEEKS, shareOfYear, type TypicalYear } from '../strength/typicalGains'
import { addDays, dayNumber, type LocalDate } from '../time/time'

export interface Outlook {
  /** Estimated max (or total) today, and the goal, kg. */
  nowKg: number
  targetKg: number
  /** Gain expected over the next year as a share of today's number, and how unsure that is. */
  mean: number
  sd: number
  /** How unsure today's number is, as a share. */
  nowSd: number
  /** How much of the expectation rests on the athlete's own trend instead of usual gains, 0 to 1. */
  own: number
  /** The athlete's own trend and the usual gain, kg a week over the next three months. */
  ownPerWeekKg: number | null
  usualPerWeekKg: number
}

export interface OwnTrend {
  /** kg a week, and its standard error. */
  perWeek: number
  se: number
  sessions: number
  days: number
  /** Share of the workouts without logged reps left. */
  unrated: number
}

/** The trend of the lift, or of several lifts added up. Null when one of them has none yet. */
export function ownTrend(lifts: readonly { trend: TrendResult; unrated: number }[]): OwnTrend | null {
  const ok = lifts.filter((l) => l.trend.status === 'ok' && l.trend.lowPerWeek !== null && l.trend.highPerWeek !== null)
  if (!lifts.length || ok.length < lifts.length) return null
  const sum = (f: (l: (typeof ok)[number]) => number) => ok.reduce((t, l) => t + f(l), 0)
  return {
    perWeek: sum((l) => l.trend.slopePerWeek!),
    // The interval holds 95 of 100 cases, which is 3.92 standard errors wide.
    se: Math.sqrt(sum((l) => ((l.trend.highPerWeek! - l.trend.lowPerWeek!) / 3.92) ** 2)),
    sessions: Math.min(...ok.map((l) => l.trend.n)),
    days: Math.min(...ok.map((l) => l.trend.spanDays)),
    unrated: sum((l) => l.unrated) / ok.length,
  }
}

/** A steady rate over a quarter as a gain per year; gains slow down after it. */
const PER_YEAR = QUARTER_WEEKS / shareOfYear(QUARTER_WEEKS)
/** Extra error of a yearly gain when no effort is logged, for a trend over twelve weeks. */
const BLIND = 0.15
/** Lifters don't keep the same pace: how much of the usual spread stays open whatever the log says. */
const CHANGE = 0.3

/**
 * `rough`: today's number rests on a set typed in before the first workout, or on workouts from more
 * than eight weeks ago.
 */
export function outlook(o: { nowKg: number; targetKg: number; trend: OwnTrend | null; typical: TypicalYear; rough?: boolean }): Outlook {
  const { nowKg, targetKg, trend, typical } = o
  const usualPerWeekKg = (typical.mid * nowKg) / PER_YEAR
  const base = { nowKg, targetKg, ownPerWeekKg: trend?.perWeek ?? null, usualPerWeekKg, nowSd: 0.025 * (o.rough ? 2 : 1 + (trend?.unrated ?? 0)) }
  if (!trend || nowKg <= 0) return { ...base, mean: typical.mid, sd: typical.spread, own: 0 }
  const seen = (trend.perWeek / nowKg) * PER_YEAR
  const se = Math.hypot((trend.se / nowKg) * PER_YEAR, BLIND * trend.unrated * Math.sqrt(84 / Math.max(21, trend.days)))
  const own = typical.spread ** 2 / (typical.spread ** 2 + se ** 2)
  return { ...base, mean: own * seen + (1 - own) * typical.mid, sd: Math.hypot(Math.sqrt(own) * se, CHANGE * typical.spread), own }
}

/** Normal distribution, from the error function (Abramowitz & Stegun 7.1.26, error under 2e-7). */
function normal(z: number): number {
  const x = Math.abs(z) / Math.SQRT2
  const t = 1 / (1 + 0.3275911 * x)
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2
}

/** Odds that the estimated max is at the goal after this many weeks. */
export function chanceAfter(o: Outlook, weeks: number): number {
  const f = shareOfYear(weeks)
  return normal((o.mean * f - (o.targetKg / o.nowKg - 1)) / Math.hypot(o.sd * f, o.nowSd))
}

/** Beyond three years a date means nothing. */
export const HORIZON_WEEKS = 156
/** The first week with these odds. Null when that is more than three years away. */
export function weeksToChance(o: Outlook, chance: number): number | null {
  for (let w = 0; w <= HORIZON_WEEKS; w++) if (chanceAfter(o, w) >= chance) return w
  return null
}

/** Three dates for one goal: bold, likely and safe. */
export const ODDS = { bold: 0.2, likely: 0.5, safe: 0.8 } as const

export type PaceState = 'on-pace' | 'close' | 'behind'

export interface Pace {
  /** Even odds of being there; null beyond three years. */
  expectedOn: LocalDate | null
  /** One in five gets there before the first of these, and four in five before the second. */
  earlyOn: LocalDate | null
  lateOn: LocalDate | null
  /** What the next three months should bring, kg a week. */
  expectedPerWeekKg: number
  /** With a target date: the odds, what it takes on average, and what is expected until then. */
  date: { on: LocalDate; weeks: number; chance: number; state: PaceState; neededPerWeekKg: number; expectedPerWeekKg: number } | null
  /** A stop on the way, four weeks apart and at least two weeks ahead. */
  next: { on: LocalDate; kg: number } | null
}

export const stateOf = (chance: number): PaceState => (chance >= ODDS.likely ? 'on-pace' : chance >= ODDS.bold ? 'close' : 'behind')

const STOP_DAYS = 28
const LEAST_STEP = 0.004
const NEAR_DAYS = 14

export function paceOf(o: Outlook, asOf: LocalDate, target: { on: LocalDate | null; since: LocalDate }): Pace {
  const at = (chance: number) => {
    const w = weeksToChance(o, chance)
    return w === null ? null : addDays(asOf, w * 7)
  }
  const gain = (weeks: number) => o.nowKg * o.mean * shareOfYear(weeks)
  const daysLeft = target.on ? dayNumber(target.on) - dayNumber(asOf) : 0
  const weeks = daysLeft / 7
  const date =
    target.on && daysLeft > 0
      ? (() => {
          const chance = chanceAfter(o, weeks)
          return { on: target.on, weeks, chance, state: stateOf(chance), neededPerWeekKg: Math.max(0, o.targetKg - o.nowKg) / weeks, expectedPerWeekKg: gain(weeks) / weeks }
        })()
      : null
  // Stops stay on the same days, counted from the day the goal was set.
  const age = Math.max(0, dayNumber(asOf) - dayNumber(target.since))
  const inDays = Math.ceil((age + NEAR_DAYS) / STOP_DAYS) * STOP_DAYS - age
  const path = date ? (shareOfYear(inDays / 7) / shareOfYear(weeks)) * (o.targetKg - o.nowKg) : gain(inDays / 7)
  // Only a stop that is worth aiming for: a visible step, and not one that hardly anybody would make.
  const worth = path >= LEAST_STEP * o.nowKg && path < o.targetKg - o.nowKg && date?.state !== 'behind'
  const next = worth && (!date || inDays < daysLeft) ? { on: addDays(asOf, inDays), kg: o.nowKg + path } : null
  return { expectedOn: at(ODDS.likely), earlyOn: at(ODDS.bold), lateOn: at(ODDS.safe), expectedPerWeekKg: gain(QUARTER_WEEKS) / QUARTER_WEEKS, date, next }
}

/** Expected value and its likely range (six in ten cases), for the chart. Today's estimate has a range of its own. */
export function valueAfter(o: Outlook, weeks: number): { kg: number; low: number; high: number } {
  const f = shareOfYear(weeks)
  const kg = o.nowKg * (1 + o.mean * f)
  const half = 0.8416 * o.nowKg * Math.hypot(o.sd * f, o.nowSd)
  return { kg, low: kg - half, high: kg + half }
}

/**
 * How fast lifters usually get stronger, from public meet results: raw, drug-tested, all three lifts
 * completed, ages 18 to 49 or age not given. Each number is the gain from one meet to the next about a
 * year later (270 to 460 days, scaled to a year), for lifters who started at that level. Every lifter
 * counts at most once per level: 122,617 pairs of meets. Only these summaries ship with the app.
 *
 * Source: OpenPowerlifting (openpowerlifting.org), file of 2026-12-19. Method in docs/SCIENCE.md.
 * Only people who competed again are in it, so real gains are a little lower.
 */
import type { LiftGroup } from './goals'

export type GainLift = LiftGroup | 'total'
/** Gain in a year that a quarter, half, three quarters and nine in ten lifters stay under. */
type Quarters = readonly [q25: number, q50: number, q75: number, q90: number]

/** Dots points at the middle of each group. */
const LEVELS = [175, 225, 275, 325, 375, 425, 475, 525] as const
const YEAR: Record<GainLift, readonly Quarters[]> = {
  total: [
    [0.108, 0.21, 0.357, 0.629], [0.071, 0.146, 0.236, 0.355], [0.052, 0.108, 0.174, 0.249], [0.033, 0.078, 0.129, 0.184],
    [0.019, 0.056, 0.097, 0.14], [0.006, 0.038, 0.072, 0.106], [-0.004, 0.023, 0.051, 0.079], [-0.015, 0.011, 0.036, 0.061],
  ],
  squat: [
    [0.123, 0.271, 0.491, 1.019], [0.07, 0.169, 0.299, 0.471], [0.05, 0.124, 0.211, 0.312], [0.031, 0.088, 0.155, 0.229],
    [0.017, 0.062, 0.116, 0.173], [0, 0.044, 0.088, 0.133], [0, 0.029, 0.064, 0.102], [-0.016, 0.017, 0.045, 0.081],
  ],
  bench: [
    [0.042, 0.141, 0.271, 0.461], [0.04, 0.115, 0.211, 0.327], [0.036, 0.098, 0.175, 0.267], [0.022, 0.077, 0.141, 0.211],
    [0, 0.057, 0.111, 0.17], [0, 0.041, 0.087, 0.137], [0, 0.03, 0.067, 0.108], [-0.016, 0.018, 0.053, 0.087],
  ],
  deadlift: [
    [0.082, 0.19, 0.35, 0.671], [0.05, 0.13, 0.234, 0.365], [0.035, 0.095, 0.17, 0.257], [0.019, 0.067, 0.124, 0.19],
    [0, 0.047, 0.094, 0.143], [-0.009, 0.03, 0.069, 0.109], [-0.02, 0.016, 0.048, 0.083], [-0.031, 0, 0.033, 0.062],
  ],
}

/**
 * Progress slows: between three months and five years, gains grow with about the square root of time,
 * whatever the lift, the level or how fast the lifter is. Fitted on the same meets.
 */
export const GAIN_EXPONENT = 0.52
const YEAR_WEEKS = 52
/** The shortest span the meets cover. Within it, gains are taken as steady. */
export const QUARTER_WEEKS = 13
const QUARTER = (QUARTER_WEEKS / YEAR_WEEKS) ** GAIN_EXPONENT
/** Share of a year's gain made in this many weeks. */
export const shareOfYear = (weeks: number) => (weeks <= 0 ? 0 : weeks < QUARTER_WEEKS ? (QUARTER * weeks) / QUARTER_WEEKS : (weeks / YEAR_WEEKS) ** GAIN_EXPONENT)
/** Weeks until this many times a year's gain is made. */
export const weeksFor = (yearsGain: number) => (yearsGain <= 0 ? 0 : yearsGain < QUARTER ? (QUARTER_WEEKS * yearsGain) / QUARTER : YEAR_WEEKS * yearsGain ** (1 / GAIN_EXPONENT))

export interface TypicalYear {
  /** Median gain in a year, as a share: 0.08 for 8%. */
  mid: number
  /** What the fastest quarter gains at least. */
  high: number
  /** What only one in ten gains. */
  top: number
  /** How much lifters at this level differ, as a standard deviation. */
  spread: number
}

/** What lifters at this level gain in a year. Between two levels the numbers are blended. */
export function typicalYear(dots: number, lift: GainLift): TypicalYear {
  const rows = YEAR[lift]
  const at = LEVELS.findIndex((x) => dots <= x)
  const row = (q: 0 | 1 | 2 | 3) => {
    if (at === 0) return rows[0]![q]
    if (at === -1) return rows.at(-1)![q]
    const [a, b] = [LEVELS[at - 1]!, LEVELS[at]!]
    return rows[at - 1]![q] + ((dots - a) / (b - a)) * (rows[at]![q] - rows[at - 1]![q])
  }
  // For a bell curve the middle half spans 1.35 standard deviations.
  return { mid: row(1), high: row(2), top: row(3), spread: (row(2) - row(0)) / 1.35 }
}

export type Experience = 'new' | 'novice' | 'intermediate' | 'advanced' | 'unknown'
/** A level for athletes whose Dots points aren't known, from how they describe their experience. */
export const LEVEL_OF: Record<Experience, number> = { new: 175, novice: 225, intermediate: 300, unknown: 300, advanced: 400 }

/** Typical progress of a training level in percent a week, averaged over the next half year. */
export const typicalPctPerWeek = (dots: number, lift: GainLift = 'total') => (typicalYear(dots, lift).mid * shareOfYear(26) * 100) / 26

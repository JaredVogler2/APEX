/**
 * How the three lifts usually relate, from public meet results: raw, drug-tested, all three lifts
 * completed, ages 18 to 49 or age not given, each lifter counted once at their best meet (205,392 men
 * and 100,254 women). Only these summaries ship with the app; no lifter's results do.
 *
 * Source: OpenPowerlifting (openpowerlifting.org), file of 2026-12-19. Method in docs/SCIENCE.md.
 * People who enter meets train these lifts on purpose, so this describes lifters, not everyone.
 */
import type { LiftGroup } from './goals'

export type SexCategory = 'male' | 'female'

export const NORM_PERCENTILES = [5, 10, 25, 50, 75, 90, 95] as const

/** Share of the three-lift total, at each of the percentiles above. */
export const LIFT_SHARE: Record<SexCategory, Record<LiftGroup, readonly number[]>> = {
  male: {
    bench: [0.197, 0.205, 0.218, 0.233, 0.25, 0.265, 0.277],
    squat: [0.312, 0.324, 0.339, 0.355, 0.37, 0.383, 0.391],
    deadlift: [0.369, 0.379, 0.394, 0.411, 0.429, 0.446, 0.457],
  },
  female: {
    bench: [0.163, 0.171, 0.184, 0.2, 0.215, 0.231, 0.242],
    squat: [0.311, 0.325, 0.344, 0.363, 0.381, 0.396, 0.406],
    deadlift: [0.39, 0.4, 0.418, 0.437, 0.458, 0.478, 0.491],
  },
}

const at = (sex: SexCategory, lift: LiftGroup, percentile: (typeof NORM_PERCENTILES)[number]) =>
  LIFT_SHARE[sex][lift][NORM_PERCENTILES.indexOf(percentile)]!

/** What 8 in 10 lifters fall between. Without a category the range covers both, so it is wider. */
export function typicalShare(lift: LiftGroup, sex: SexCategory | null): { low: number; high: number } {
  const of: SexCategory[] = sex ? [sex] : ['male', 'female']
  return { low: Math.min(...of.map((s) => at(s, lift, 10))), high: Math.max(...of.map((s) => at(s, lift, 90))) }
}

/** Share of lifters with a smaller share than this, from 5 to 95. Null without a category. */
export function sharePercentile(lift: LiftGroup, sex: SexCategory | null, share: number): number | null {
  if (!sex) return null
  const xs = LIFT_SHARE[sex][lift]
  if (share <= xs[0]!) return NORM_PERCENTILES[0]
  const i = xs.findIndex((x) => share <= x)
  if (i === -1) return NORM_PERCENTILES.at(-1)!
  const [a, b] = [NORM_PERCENTILES[i - 1]!, NORM_PERCENTILES[i]!]
  return Math.round(a + ((share - xs[i - 1]!) / (xs[i]! - xs[i - 1]!)) * (b - a))
}

/**
 * Simulated athletes with one known problem, trained by APEX's own plan and stored like real data.
 * Tests of the ranked answer, the on-device coach and the AI coach's scoring all start here, so they
 * agree on what the right finding is. Every number is fabricated.
 */
import type { LimiterAnswer } from '../domain/insights/limiters'
import { SimAthlete, type AthleteSpec } from './athlete'
import { followPlan, type FollowOptions } from './followPlan'
import { simulate, type Simulated, type SimOptions } from './simState'

/** Lifts in typical proportion to each other, so nothing is behind unless a test says so. */
export const TYPICAL_MAX_KG = {
  'bench-press': 100,
  'back-squat': 150,
  deadlift: 180,
  'overhead-press': 62,
  'front-squat': 122,
  'romanian-deadlift': 125,
  'close-grip-bench': 94,
  'paused-squat': 138,
  'paused-bench': 95,
  'barbell-row': 85,
}
export const SHARE_ALL = { recovery: true, profile: true, nutrition: true }

export interface AthleteCase extends Omit<FollowOptions, 'athlete' | 'overrides'> {
  maxKg?: Record<string, number>
  athlete?: Omit<AthleteSpec, 'maxKg'>
  sim?: Partial<SimOptions>
}

export interface KnownAthlete extends Simulated {
  answer: LimiterAnswer
  /** The ranked answer after more was written. */
  answerAgain: () => Promise<LimiterAnswer>
}

export async function knownAthlete({ maxKg, athlete, sim, ...follow }: AthleteCase): Promise<KnownAthlete> {
  const f = followPlan({ balance: true, ...follow, athlete: new SimAthlete({ maxKg: { ...TYPICAL_MAX_KG, ...maxKg }, ...athlete }) })
  const s = await simulate(f, { templateId: follow.templateId, minutes: follow.minutes, ...sim })
  return { ...s, answer: s.env.limiters!(SHARE_ALL), answerAgain: async () => (await s.again()).limiters!(SHARE_ALL) }
}

const NOVICE = { onboarding: { experience: 'novice' as const } }

/** One typical week of growth for the lifts that do go up. */
export const CASES = {
  /** Everything goes up and the plan covers the rest. */
  onTrack: { templateId: 'novice-3', athlete: { weeklyGain: 0.01 }, sim: NOVICE },
  /** The bench press is flat for twelve weeks while the squat and deadlift go up. */
  benchStalled: { templateId: 'apex-3', weeks: 12, athlete: { weeklyGain: 0.008, gains: { 'bench-press': 0 } } },
  /** The squat goes down because of built-up tiredness. */
  squatFalling: { templateId: 'apex-3', weeks: 12, athlete: { weeklyGain: 0.008, gains: { 'back-squat': -0.012 } } },
  /** All three lifts of a beginner stop at once. */
  allStalled: { templateId: 'novice-3', weeks: 9, athlete: { weeklyGain: 0 }, sim: NOVICE },
  /** The bench press was always far below what the other lifts suggest. */
  weakBench: {
    templateId: 'apex-3',
    maxKg: { 'bench-press': 72, 'overhead-press': 45, 'close-grip-bench': 68, 'paused-bench': 68 },
    sim: { onboarding: { dotsCategory: 'male' as const } },
  },
  /** Every second workout is skipped. */
  missesWorkouts: { templateId: 'apex-4', skip: (n: number) => n % 2 === 1 },
  /** Twenty-minute workouts leave no time for the squat. */
  shortWorkouts: { templateId: 'apex-3', minutes: 20 },
  /** The left arm is a quarter weaker. */
  weakLeft: { templateId: 'novice-3', minutes: 60, athlete: { sides: { left: 0.75 } }, sim: NOVICE },
  /** Reps left are never logged. */
  noEffort: { templateId: 'apex-3', athlete: { logging: 'blank' as const } },
} satisfies Record<string, AthleteCase>

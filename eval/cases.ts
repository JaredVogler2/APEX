/**
 * Simulated athletes with one known problem each, to score the coach on: which finding names the
 * problem, and which changes go at it. They train by APEX's own plan, have good and bad days, are built
 * a little differently, and log effort in four ways. Every number is fabricated.
 */
import { addSymptom, NO_RED_FLAGS } from '../src/data/repositories/symptoms'
import type { Limiter, LimiterAction, LimiterKind } from '../src/domain/insights/limiters'
import type { LiftKey } from '../src/domain/planner/templates'
import { mulberry32 } from '../src/domain/ids/ids'
import { addDays } from '../src/domain/time/time'
import { typicalShare } from '../src/domain/strength/norms'
import { COMPETITION_LIFT, SUPPORT_LIFTS } from '../src/domain/strength/ratios'
import { SimAthlete, type AthleteSpec, type EffortLogging } from '../src/test/athlete'
import { START } from '../src/test/followPlan'
import { TYPICAL_MAX_KG, type AthleteCase } from '../src/test/knownAthlete'

/** How far off the felt reps left are, in reps. Sources in docs/SCIENCE.md, as for the good and bad days. */
const EFFORT_OFF = 0.7
/** Usual spread of a max from day to day, as a share. */
export const USUAL_DAYS = 0.03
/** How much the lifts of healthy athletes differ from the typical proportions. */
const BUILD = 0.04

interface Plan {
  id: string
  experience: 'novice' | 'intermediate' | 'advanced'
  minutes: number
  /** What a lift that goes well gains in a week. */
  gain: number
  /** Weeks trained, and the week in which something starts to go wrong. */
  weeks: number
  turn: number
}
/** The answer is asked for on a Monday that doesn't start a lighter week (every fourth). */
export const PLANS: readonly Plan[] = [
  { id: 'novice-3', experience: 'novice', minutes: 50, gain: 0.01, weeks: 10, turn: 3 },
  { id: 'apex-3', experience: 'intermediate', minutes: 50, gain: 0.006, weeks: 13, turn: 4 },
  { id: 'apex-4', experience: 'intermediate', minutes: 50, gain: 0.006, weeks: 13, turn: 4 },
  { id: 'advanced-4', experience: 'advanced', minutes: 60, gain: 0.003, weeks: 17, turn: 5 },
]
export const LOGGING: readonly EffortLogging[] = ['honest', 'underrates', 'overrates', 'blank']

type Change = Partial<Omit<AthleteCase, 'athlete' | 'templateId'>> & { athlete?: Partial<AthleteSpec> }

export interface Problem {
  id: string
  /** For the report. */
  what: string
  make: (p: Plan) => Change
  /** Whether a finding names the problem. */
  names: (x: Limiter) => boolean
  /** Lifts that it stops. */
  lifts?: readonly LiftKey[]
  /** Whether a change goes at it. */
  solves: (a: LimiterAction | null) => boolean
  /** Ways of logging that make this problem another one. */
  not?: readonly EffortLogging[]
}

const kind = (...kinds: LimiterKind[]) => (x: Limiter) => kinds.includes(x.kind)
const key = (k: string) => (x: Limiter) => x.key === k
const lift = (id: string, gain: number) => (p: Plan): Change => ({ athlete: { turns: { [id]: { week: p.turn, gain } } } })
/** A trial for this lift, or more work for it. */
const forLift = (l: 'bench' | 'squat' | 'deadlift') => (a: LimiterAction | null) => (a?.type === 'trial' && a.lift === l) || (a?.type === 'edit' && a.edit.suggestionKey.endsWith({ bench: ':bench-press', squat: ':back-squat', deadlift: ':deadlift' }[l]))
/** What is about the lifts, and wrong to say about an athlete whose lifts go well. */
export const ALARMS: readonly LimiterKind[] = ['stop', 'pain', 'consistency', 'time', 'all-lifts', 'lift', 'weak-lift', 'weak-link', 'side']

export const PROBLEMS: readonly Problem[] = [
  { id: 'none', what: 'Nothing: every lift goes up', make: () => ({}), names: (x) => !ALARMS.includes(x.kind), solves: (a) => a === null || a.type === 'edit' || a.type === 'open' || (a.type === 'trial' && a.kind === 'log-effort') || a.type === 'plan' },
  { id: 'bench-stalled', what: 'The bench press stopped', make: lift('bench-press', 0), lifts: ['bench'], names: key('stall:bench'), solves: forLift('bench') },
  { id: 'deadlift-stalled', what: 'The deadlift stopped', make: lift('deadlift', 0), lifts: ['deadlift'], names: key('stall:deadlift'), solves: forLift('deadlift') },
  // Less to recover from, or at least no more: nothing in these logs says that it got too little work.
  { id: 'squat-falling', what: 'The squat goes down', make: (p) => lift('back-squat', -0.015)({ ...p, turn: p.weeks - 5 }), lifts: ['squat'], names: key('stall:squat'), solves: (a) => a?.type === 'lighter-week' || (a?.type === 'trial' && a.lift === 'squat' && ['hold-load', 'reduce-volume', 'recovery-focus', 'redistribute-frequency'].includes(a.kind)) },
  {
    id: 'all-stalled',
    what: 'All lifts stopped together',
    make: (p) => ({ athlete: { turns: Object.fromEntries(Object.keys(TYPICAL_MAX_KG).map((id) => [id, { week: p.turn, gain: 0 }])) } }),
    lifts: ['bench', 'squat', 'deadlift'],
    names: key('all-lifts'),
    solves: (a) => a?.type === 'lighter-week' || a?.type === 'plan' || (a?.type === 'trial' && a.lift === 'all'),
  },
  {
    id: 'weak-bench',
    what: 'The bench press was always far behind',
    make: () => ({ maxKg: { 'bench-press': 72, 'close-grip-bench': 68, 'paused-bench': 68, 'overhead-press': 45 }, sim: { onboarding: { dotsCategory: 'male' } } }),
    names: key('e1rm:bench-press'),
    solves: forLift('bench'),
  },
  { id: 'misses', what: 'Every second workout is missed', make: () => ({ skip: (n) => n % 2 === 1 }), names: key('consistency'), solves: (a) => a?.type === 'plan' || (a?.type === 'open' && a.to === 'plan') },
  { id: 'short', what: 'Workouts too short for the squat', make: () => ({ minutes: 20 }), names: key('time'), solves: (a) => a?.type === 'plan' && a.minutes > 20 },
  { id: 'weak-left', what: 'The left arm is a quarter weaker', make: () => ({ minutes: 60, athlete: { sides: { left: 0.75 } } }), names: kind('side'), solves: (a) => a?.type === 'edit' && a.edit.side === 'left' },
  { id: 'no-effort', what: 'Effort is never logged', make: () => ({}), names: kind('effort'), solves: (a) => a?.type === 'trial' && a.kind === 'log-effort', not: ['honest', 'underrates', 'overrates'] },
  {
    id: 'pain',
    what: 'Elbow pain, with a bench press that stopped',
    make: (p) => ({
      ...lift('bench-press', 0)(p),
      sim: {
        setup: async (ctx, on) => {
          on(addDays(START, p.weeks * 7 - 2))
          await addSymptom(ctx, { phase: 'after', region: 'elbow', side: 'right', pain: 5, quality: 'ache', morningStiffnessMin: null, redFlags: NO_RED_FLAGS } as never)
        },
      },
    }),
    names: kind('pain'),
    solves: (a) => a?.type === 'open' && a.to === 'resilience',
  },
]

export interface EvalCase {
  id: string
  problem: Problem
  plan: string
  logging: EffortLogging
  athlete: AthleteCase
}

/** Athletes to tune the rules on, and others to score them on. */
export const SETS = { tuning: 1, scoring: 2 } as const
export type CaseSet = keyof typeof SETS

/**
 * Every problem on every plan with every way of logging, `repeats` times, each with an athlete of its
 * own. `days` is how much their max varies from day to day; 0 is a lifter without good and bad days
 * who always judges effort the same way.
 */
export function cases(set: CaseSet, repeats: number, days = USUAL_DAYS): EvalCase[] {
  return PROBLEMS.flatMap((problem, a) =>
    PLANS.flatMap((plan, b) =>
      LOGGING.filter((l) => !problem.not?.includes(l) && (problem.id !== 'none' || l !== 'blank')).flatMap((logging, c) =>
        Array.from({ length: repeats }, (_, d): EvalCase => {
          const seed = SETS[set] * 1_000_000 + a * 10_000 + b * 1000 + c * 100 + d
          const random = mulberry32(seed)
          const around = () => 1 + BUILD * (random() + random() + random() - 1.5) * 2
          const size = 0.75 + random() * 0.6
          const change = problem.make(plan)
          const maxKg = Object.fromEntries(Object.entries({ ...TYPICAL_MAX_KG, ...change.maxKg }).map(([id, kg]) => [id, kg * size * around()]))
          return {
            id: `${problem.id}/${plan.id}/${logging}/${d + 1}`,
            problem,
            plan: plan.id,
            logging,
            athlete: {
              templateId: plan.id,
              weeks: plan.weeks,
              minutes: plan.minutes,
              ...change,
              maxKg,
              athlete: { weeklyGain: plan.gain * (0.8 + random() * 0.4), logging, noise: days ? { daily: days, effort: EFFORT_OFF, seed } : null, ...change.athlete },
              sim: { ...change.sim, onboarding: { experience: plan.experience, ...change.sim?.onboarding } },
            },
          }
        }),
      ),
    ),
  )
}

/** Whether a lift that is called low for this athlete really is: their build differs a little from the typical one. */
export function reallyLow({ athlete }: EvalCase, exerciseId: string): boolean {
  const sim = new SimAthlete({ maxKg: athlete.maxKg!, ...athlete.athlete })
  const max = (id: string) => sim.trueMax(id, athlete.weeks!)
  const support = SUPPORT_LIFTS.find((s) => s.exerciseId === exerciseId)
  if (support) return max(exerciseId) / max(COMPETITION_LIFT[support.against]) < support.low / 100
  const lift = (['bench', 'squat', 'deadlift'] as const).find((l) => COMPETITION_LIFT[l] === exerciseId)
  if (!lift) return false
  const total = Object.values(COMPETITION_LIFT).reduce((t, id) => t + max(id), 0)
  return max(exerciseId) / total < typicalShare(lift, athlete.sim?.onboarding?.dotsCategory ?? null).low
}

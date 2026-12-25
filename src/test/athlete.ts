/**
 * Simulated lifters for long-run tests. Every number is fabricated; none of this is anyone's
 * training data. A lifter has a true (hidden) one-rep max for each exercise, gets stronger at a set
 * weekly rate, tires a little with each hard set, and logs effort honestly, not at all, or badly.
 * With `noise` there are good and bad days too, and effort is felt a rep off now and then.
 *
 * Reps to failure follow Epley, the same curve the planner uses: reps = 30 × (max / load − 1).
 */
import { getExercise } from '../domain/catalog/catalog'
import type { CatalogExercise } from '../domain/catalog/types'
import { fnv1a, mulberry32 } from '../domain/ids/ids'
import type { PlannedSetLike } from '../domain/session/state'

/** Most people have a rep more left than they think ('underrates'). */
export type EffortLogging = 'honest' | 'blank' | 'overrates' | 'underrates'

export interface AthleteSpec {
  /** True one-rep max in kg on day 0. Exercises that are not listed use a share of a listed lift. */
  maxKg: Record<string, number>
  /** Share gained per week, for example 0.005 for 0.5%. */
  weeklyGain?: number
  /** A different rate for some exercises, for example a bench press that stopped improving. */
  gains?: Record<string, number>
  /** From this week on, an exercise gains at another rate: a bench press that stops after a good start. */
  turns?: Record<string, { week: number; gain: number }>
  logging?: EffortLogging
  /** Multiplier on the true max of one side, for example `{ left: 0.7 }`. */
  sides?: Partial<Record<'left' | 'right', number>>
  /** Longest hold the athlete can do for timed work, in seconds. */
  holdSec?: number
  /**
   * How much the max of one day varies around the true one (standard deviation as a share), and how far
   * off the felt reps left are. The same seed gives the same days.
   */
  noise?: { daily: number; effort: number; seed: number } | null
}

export interface Performed {
  loadKg: number | null
  reps: number | null
  durationSec: number | null
  rir: number | null
  completed: boolean
  failedReps: number | null
}

/** Rough share of the parent lift's max for exercises a spec does not list. Test data only. */
const SHARE: Record<string, { of: string; pct: number }> = {
  'paused-bench': { of: 'bench-press', pct: 0.94 },
  'close-grip-bench': { of: 'bench-press', pct: 0.9 },
  'spoto-press': { of: 'bench-press', pct: 0.92 },
  'overhead-press': { of: 'bench-press', pct: 0.62 },
  'paused-squat': { of: 'back-squat', pct: 0.9 },
  'front-squat': { of: 'back-squat', pct: 0.82 },
  'romanian-deadlift': { of: 'deadlift', pct: 0.72 },
  'barbell-row': { of: 'bench-press', pct: 0.8 },
  'leg-press': { of: 'back-squat', pct: 1.6 },
}

/** One draw from a normal distribution. */
function normal(random: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
}

export class SimAthlete {
  readonly spec: Required<AthleteSpec>
  private readonly random: () => number
  constructor(spec: AthleteSpec) {
    this.spec = { weeklyGain: 0.005, gains: {}, turns: {}, logging: 'honest', sides: {}, holdSec: 60, noise: null, ...spec }
    this.random = mulberry32(this.spec.noise?.seed ?? 0)
  }

  /** How good a day is: half of it goes for the whole day, half for one exercise. */
  private form(exerciseId: string, week: number): number {
    const { noise } = this.spec
    if (!noise) return 1
    const draw = (what: string) => normal(mulberry32(fnv1a(`${noise.seed}:${what}:${Math.round(week * 7)}`)))
    return 1 + noise.daily * Math.SQRT1_2 * (draw('day') + draw(exerciseId))
  }

  trueMax(exerciseId: string, week: number, side: 'both' | 'left' | 'right' = 'both'): number {
    const share = SHARE[exerciseId]
    const base =
      this.spec.maxKg[exerciseId] ??
      (share && this.spec.maxKg[share.of] ? this.spec.maxKg[share.of]! * share.pct : null) ??
      30
    const lopsided = side === 'both' ? 1 : (this.spec.sides[side] ?? 1)
    const { gains, turns, weeklyGain } = this.spec
    const turn = turns[exerciseId] ?? (share && turns[share.of])
    const before = Math.min(week, turn?.week ?? week)
    return base * lopsided * (1 + (gains[exerciseId] ?? (share && gains[share.of]) ?? weeklyGain)) ** before * (1 + (turn?.gain ?? 0)) ** (week - before)
  }

  /** The weight this athlete would pick when the plan asks them to choose: safe and rounded down. */
  pick(ex: CatalogExercise, reps: number, rir: number, week: number, incrementKg: number, side: 'both' | 'left' | 'right' = 'both'): number {
    const kg = (this.trueMax(ex.id, week, side) / (1 + (reps + rir) / 30)) * 0.97
    return Math.max(incrementKg, Math.floor(kg / incrementKg) * incrementKg)
  }

  /** Performs one planned set after `hardSets` earlier hard sets of the same exercise today. */
  perform(exerciseId: string, planned: PlannedSetLike, week: number, hardSets: number, incrementKg: number): Performed {
    const ex = getExercise(exerciseId)!
    if (planned.targetDurationSec !== null) {
      const sec = Math.min(this.spec.holdSec, planned.targetDurationSec)
      return { loadKg: null, reps: null, durationSec: sec, rir: null, completed: true, failedReps: null }
    }
    const min = planned.targetReps ?? 8
    const wanted = planned.targetRir ?? 2
    const unloaded = ex.loadConvention === 'none' || ex.loadConvention === 'band' || ex.loadConvention === 'assistance'
    if (unloaded) return { loadKg: null, reps: min, durationSec: null, rir: this.report(wanted), completed: true, failedReps: null }
    const loadKg = planned.targetLoadKg ?? this.pick(ex, min, wanted, week, incrementKg, planned.side)
    const max = this.trueMax(exerciseId, week, planned.side) * this.form(exerciseId, week) * (1 - 0.008 * hardSets)
    const toFailure = Math.max(0, Math.floor(30 * (max / Math.max(loadKg, 0.1) - 1) + 1e-6))
    const top = planned.targetRepsMax ?? min
    // Inside a rep range, stop at the asked-for reserve; otherwise do the planned reps if possible.
    const reps = Math.min(toFailure, Math.max(min, Math.min(top, toFailure - wanted)))
    return {
      loadKg,
      reps,
      durationSec: null,
      rir: this.report(toFailure - reps),
      // As the app logs it: any rep makes a set, and only none at all is a failed attempt.
      completed: reps > 0,
      failedReps: reps > 0 ? null : 1,
    }
  }

  private report(trueReserve: number): number | null {
    const { logging, noise } = this.spec
    if (logging === 'blank') return null
    const off = (logging === 'overrates' ? 1 : logging === 'underrates' ? -1 : 0) + (noise ? Math.round(noise.effort * normal(this.random)) : 0)
    return Math.max(0, Math.min(10, trueReserve + off))
  }
}

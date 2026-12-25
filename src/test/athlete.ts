/**
 * Simulated lifters for long-run tests. Every number is fabricated; none of this is anyone's
 * training data. A lifter has a true (hidden) one-rep max for each exercise, gets stronger at a set
 * weekly rate, tires a little with each hard set, and logs effort honestly, not at all, or badly.
 *
 * Reps to failure follow Epley, the same curve the planner uses: reps = 30 × (max / load − 1).
 */
import { getExercise } from '../domain/catalog/catalog'
import type { CatalogExercise } from '../domain/catalog/types'
import type { PlannedSetLike } from '../domain/session/state'

export type EffortLogging = 'honest' | 'blank' | 'overrates'

export interface AthleteSpec {
  /** True one-rep max in kg on day 0. Exercises that are not listed use a share of a listed lift. */
  maxKg: Record<string, number>
  /** Share gained per week, for example 0.005 for 0.5%. */
  weeklyGain?: number
  /** A different rate for some exercises, for example a bench press that stopped improving. */
  gains?: Record<string, number>
  logging?: EffortLogging
  /** Multiplier on the true max of one side, for example `{ left: 0.7 }`. */
  sides?: Partial<Record<'left' | 'right', number>>
  /** Longest hold the athlete can do for timed work, in seconds. */
  holdSec?: number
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

export class SimAthlete {
  readonly spec: Required<AthleteSpec>
  constructor(spec: AthleteSpec) {
    this.spec = { weeklyGain: 0.005, gains: {}, logging: 'honest', sides: {}, holdSec: 60, ...spec }
  }

  trueMax(exerciseId: string, week: number, side: 'both' | 'left' | 'right' = 'both'): number {
    const share = SHARE[exerciseId]
    const base =
      this.spec.maxKg[exerciseId] ??
      (share && this.spec.maxKg[share.of] ? this.spec.maxKg[share.of]! * share.pct : null) ??
      30
    const lopsided = side === 'both' ? 1 : (this.spec.sides[side] ?? 1)
    return base * lopsided * (1 + (this.spec.gains[exerciseId] ?? (share && this.spec.gains[share.of]) ?? this.spec.weeklyGain)) ** week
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
    const max = this.trueMax(exerciseId, week, planned.side) * (1 - 0.008 * hardSets)
    const toFailure = Math.max(0, Math.floor(30 * (max / Math.max(loadKg, 0.1) - 1) + 1e-6))
    const top = planned.targetRepsMax ?? min
    // Inside a rep range, stop at the asked-for reserve; otherwise do the planned reps if possible.
    const reps = Math.min(toFailure, Math.max(min, Math.min(top, toFailure - wanted)))
    const missed = reps < min
    return {
      loadKg,
      reps,
      durationSec: null,
      rir: this.report(toFailure - reps),
      completed: !missed,
      failedReps: missed ? 1 : null,
    }
  }

  private report(trueReserve: number): number | null {
    if (this.spec.logging === 'blank') return null
    if (this.spec.logging === 'overrates') return Math.min(10, trueReserve + 1)
    return Math.min(10, trueReserve)
  }
}

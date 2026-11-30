/**
 * Load targets for planned sets. Conservative and explainable: recent comparable performance and
 * reps in reserve drive the next load; increases are small (one increment, ≤ 5% for top sets);
 * holds win whenever symptoms, restrictions or a recent miss say so; an unknown lift never gets an
 * invented load — the athlete picks one and the logged set sets the next target.
 */
import { estimate1rm, loadForReps } from '../strength/e1rm'
import type { Phase, Scheme, Strategy } from './templates'

export interface LastSet {
  loadKg: number
  reps: number
  rir: number | null
  missed: boolean
}

export interface TargetInput {
  strategy: Strategy
  scheme: Scheme
  /** Recent estimated max on the comparable standard (kg). */
  e1rmKg: number | null
  /** User-confirmed baseline, used only when no logged history exists. */
  baseline: { loadKg: number; reps: number } | null
  /** Last comparable top/working set at about these reps. */
  last: LastSet | null
  incrementKg: number
  /** No increase allowed (symptoms, restrictions, accepted "hold" change, recovery focus). */
  hold: boolean
  maxLoadKg: number | null
  readinessLow: boolean
  phase: Phase
}

export interface Target {
  loadKg: number | null
  reps: number
  repsMax: number | null
  rir: number
  source: 'progression' | 'estimate' | 'baseline' | 'none'
  reasons: string[]
}

const roundDown = (kg: number, inc: number) => (inc > 0 ? Math.floor(kg / inc + 1e-9) * inc : kg)

export function topTarget(i: TargetInput): Target {
  const reps = i.scheme.top?.reps ?? i.scheme.straight!.reps
  const repsMax = i.scheme.straight?.repsMax ?? null
  let rir = i.scheme.top?.rir ?? i.scheme.straight!.rir
  const reasons: string[] = []
  if (i.phase === 'review') {
    rir += 1
    reasons.push('Review week: one more rep in reserve.')
  }
  if (i.readinessLow) {
    rir += 1
    reasons.push('Low readiness today: lighter and one more rep in reserve.')
  }
  const fromBaseline = i.baseline ? estimate1rm(i.baseline.loadKg, i.baseline.reps, 'epley', 12) : null
  const e1rm = i.e1rmKg ?? fromBaseline
  if (e1rm === null) {
    return {
      loadKg: null,
      reps,
      repsMax,
      rir,
      source: 'none',
      reasons: [...reasons, `No history on this lift yet. Choose a weight you could lift for ${reps} reps with ${rir} to spare. Your logged set sets the next target.`],
    }
  }
  const fromE1rm = loadForReps(e1rm, reps, rir)
  const ceiling = loadForReps(e1rm, reps, 0)
  let load = fromE1rm
  let source: Target['source'] = i.e1rmKg !== null ? 'estimate' : 'baseline'
  const last = i.last
  if (i.strategy === 'linear' || i.strategy === 'double-progression') {
    const topOfRange = i.strategy === 'double-progression' ? (repsMax ?? reps) : reps
    if (last && !last.missed && last.reps >= topOfRange && (last.rir ?? 0) >= rir) {
      load = Math.min(last.loadKg + i.incrementKg, ceiling)
      source = 'progression'
      reasons.push(i.strategy === 'linear' ? 'Last time went smoothly: add the smallest jump.' : `Reached ${topOfRange} reps with reserve: add the smallest jump.`)
    } else if (last) {
      load = last.loadKg
      source = 'progression'
      reasons.push(last.missed ? 'Last time had missed reps: same weight.' : i.strategy === 'double-progression' ? 'Same weight; aim for one more rep.' : 'Same weight until it moves with reps to spare.')
    } else if (source === 'baseline') reasons.push('From your entered baseline (rounded down).')
  } else if (last && last.reps >= reps - 1) {
    const cap = last.loadKg * 1.05
    if (last.missed) {
      load = Math.min(load, last.loadKg * 0.95)
      reasons.push('Missed reps last time: about 5% lighter.')
    } else if (load > cap) {
      load = cap
      reasons.push('Capped at +5% over the last comparable top set.')
    }
    source = 'progression'
  }
  if (i.hold && last) {
    if (load > last.loadKg) reasons.push('No increase today (hold).')
    load = Math.min(load, last.loadKg)
  } else if (i.hold) reasons.push('No increase today (hold).')
  if (i.readinessLow) load *= 0.95
  if (i.maxLoadKg !== null && load > i.maxLoadKg) {
    load = i.maxLoadKg
    reasons.push('Capped by a restriction.')
  }
  return { loadKg: Math.max(0, roundDown(load, i.incrementKg)), reps, repsMax, rir, source, reasons }
}

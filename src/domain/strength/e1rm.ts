/**
 * Estimated one-rep max. Documented formulas only, within a configurable rep window (default 2–8).
 * A completed single is its own value (never inflated by a formula). Estimates are always labelled
 * as estimates and are never presented as achievements.
 *   Epley (1985):  1RM = w · (1 + r/30)
 *   Brzycki (1993): 1RM = w · 36 / (37 − r)
 */
export type E1rmMethod = 'epley' | 'brzycki' | 'mean'

export const DEFAULT_MAX_REPS = 8
export const ABSOLUTE_MAX_REPS = 12

export function epley(w: number, r: number): number {
  return w * (1 + r / 30)
}

export function brzycki(w: number, r: number): number {
  return (w * 36) / (37 - r)
}

function formula(w: number, r: number, method: E1rmMethod): number {
  if (method === 'epley') return epley(w, r)
  if (method === 'brzycki') return brzycki(w, r)
  return (epley(w, r) + brzycki(w, r)) / 2
}

/** e1RM from a completed set, or null when outside the reliable window. */
export function estimate1rm(
  w: number,
  reps: number,
  method: E1rmMethod = 'epley',
  maxReps = DEFAULT_MAX_REPS,
): number | null {
  if (!(w > 0) || !Number.isInteger(reps) || reps < 1) return null
  if (reps === 1) return w
  if (reps > Math.min(maxReps, ABSOLUTE_MAX_REPS)) return null
  return formula(w, reps, method)
}

/**
 * RIR-adjusted estimate: treats reps + RIR as reps-to-failure. Shown separately from the plain
 * estimate because RIR is a noisy self-report (≈1–2 rep error).
 */
export function estimate1rmWithRir(
  w: number,
  reps: number,
  rir: number | null,
  method: E1rmMethod = 'epley',
  maxReps = DEFAULT_MAX_REPS,
): number | null {
  if (rir === null || rir < 0) return null
  const effective = reps + Math.round(rir * 2) / 2
  if (effective > Math.min(maxReps + 2, ABSOLUTE_MAX_REPS)) return null
  if (effective <= 1) return w
  return formula(w, effective, method)
}

/** Inverse: load expected for `reps` with `rir` in reserve given an e1RM. */
export function loadForReps(
  e1rm: number,
  reps: number,
  rir = 0,
  method: E1rmMethod = 'epley',
): number {
  const r = reps + rir
  if (r <= 1) return e1rm
  if (method === 'epley') return e1rm / (1 + r / 30)
  if (method === 'brzycki') return (e1rm * (37 - r)) / 36
  return (e1rm / (1 + r / 30) + (e1rm * (37 - r)) / 36) / 2
}

/** Convert RPE ↔ RIR on the RIR-based RPE scale (RPE 10 = 0 RIR). */
export function rpeToRir(rpe: number): number {
  return Math.max(0, 10 - rpe)
}
export function rirToRpe(rir: number): number {
  return Math.min(10, Math.max(1, 10 - rir))
}

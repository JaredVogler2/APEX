/**
 * Warm-up ramp generator. Conservative, capped and fully editable by the athlete. Percentages are
 * of the first working set's load (not of a max). Convention-based; see docs/SCIENCE.md.
 */
export interface WarmupInput {
  /** First working-set load in the equipment unit. */
  working: number
  /** Empty-bar weight for barbell lifts; null for dumbbells/machines/bodyweight. */
  bar: number | null
  /** Rounds a load to something loadable (plates/dumbbells/stack), never above the input. */
  round: (load: number) => number
  workingReps: number
  /** Maximum warm-up sets including the empty bar (default 5, or 6 for heavy work; hard cap 6). */
  maxSets?: number
  /** Competition-style heavy work (≤ 3 reps or ≥ 85% effort) adds a closer single. */
  heavy?: boolean
}

export interface WarmupSet {
  load: number
  reps: number
  /** Fraction of the working load (for display). */
  pct: number
  restSec: number
}

const BARBELL_STEPS = [
  { pct: 0.4, reps: 5 },
  { pct: 0.55, reps: 3 },
  { pct: 0.7, reps: 2 },
  { pct: 0.82, reps: 1 },
  { pct: 0.9, reps: 1 },
]

export function warmupRamp(input: WarmupInput): WarmupSet[] {
  const maxSets = Math.min(6, Math.max(1, input.maxSets ?? (input.heavy ? 6 : 5)))
  const { working, bar } = input
  if (!(working > 0)) return []
  const out: WarmupSet[] = []

  if (bar !== null) {
    if (working <= bar + 1e-9) return []
    out.push({ load: bar, reps: working >= 2 * bar ? 8 : 5, pct: bar / working, restSec: 45 })
    // Closer singles (82%, 90%) only before heavy work.
    const steps = BARBELL_STEPS.filter((s) => input.heavy || s.pct <= 0.7)
    for (const step of steps) {
      const load = input.round(working * step.pct)
      const last = out[out.length - 1]!.load
      if (load <= last + 1e-9 || load >= working - 1e-9) continue
      out.push({ load, reps: step.reps, pct: load / working, restSec: step.pct >= 0.7 ? 90 : 60 })
    }
  } else {
    // Dumbbells, machines, cables: one or two feeder sets.
    for (const step of [
      { pct: 0.5, reps: 8 },
      { pct: 0.75, reps: 3 },
    ]) {
      const load = input.round(working * step.pct)
      const last = out[out.length - 1]?.load ?? 0
      if (load <= last + 1e-9 || load >= working - 1e-9 || load <= 0) continue
      out.push({ load, reps: step.reps, pct: load / working, restSec: 45 })
    }
  }

  // Cap: keep the empty bar and the heaviest steps (closest to work) when trimming.
  if (out.length > maxSets) {
    const first = bar !== null ? [out[0]!] : []
    const rest = out.slice(bar !== null ? 1 : 0)
    return [...first, ...rest.slice(rest.length - (maxSets - first.length))]
  }
  return out
}

export function warmupDurationSec(sets: readonly WarmupSet[], secPerRep = 3): number {
  return sets.reduce((t, s) => t + s.reps * secPerRep + s.restSec, 0)
}

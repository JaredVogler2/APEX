/**
 * Default plans for exercises added on the fly (freeform sessions, "add exercise", substitutions).
 * Unilateral work is expanded into explicit left/right sets with a short switch rest.
 */
import type { CatalogExercise } from '../catalog/types'
import type { PlannedSetLike } from './state'

export interface DraftOptions {
  sets?: number
  reps?: number | null
  restSec?: number
  role?: 'main' | 'secondary' | 'accessory' | 'resilience'
}

export function defaultRest(ex: CatalogExercise, role: DraftOptions['role'] = 'accessory'): number {
  const [lo, hi] = ex.typical.restSec
  return role === 'main' ? hi : role === 'secondary' ? Math.round((lo + hi) / 2) : lo
}

export function expandUnilateral(sets: PlannedSetLike[], switchRestSec = 15): PlannedSetLike[] {
  const out: PlannedSetLike[] = []
  for (const s of sets) {
    if (s.side !== 'both') {
      out.push(s)
      continue
    }
    out.push({ ...s, side: 'left', restSec: switchRestSec }, { ...s, side: 'right' })
  }
  return out
}

export function defaultPrescription(
  ex: CatalogExercise,
  opts: DraftOptions = {},
): PlannedSetLike[] {
  const n = Math.max(1, Math.min(10, opts.sets ?? (ex.category === 'resilience' ? 2 : 3)))
  const rest = opts.restSec ?? defaultRest(ex, opts.role)
  const timed = ex.tracking === 'time'
  const base: PlannedSetLike = {
    setType: timed ? 'timed' : 'working',
    // Without an explicit target, non-competition work gets its typical rep range as guidance;
    // competition lifts stay open ("log what you do") unless a plan sets reps.
    targetReps: timed ? null : opts.reps !== undefined ? opts.reps : ex.category === 'competition' ? null : ex.typical.repRange[0],
    targetRepsMax:
      timed || opts.reps !== undefined || ex.category === 'competition' || ex.typical.repRange[1] <= ex.typical.repRange[0]
        ? null
        : ex.typical.repRange[1],
    targetLoadKg: null,
    targetRir: timed ? null : ex.category === 'competition' ? 2 : null,
    targetDurationSec: timed ? (ex.resilience?.holdSec ?? ex.typical.repRange[0]) : null,
    restSec: rest,
    tempo: ex.resilience?.tempo ?? null,
    side: 'both',
  }
  const sets = Array.from({ length: n }, () => ({ ...base }))
  return ex.laterality === 'unilateral' ? expandUnilateral(sets) : sets
}

export function roleFor(ex: CatalogExercise): 'main' | 'secondary' | 'accessory' | 'resilience' {
  if (ex.category === 'competition') return 'main'
  if (ex.category === 'variation' || ex.category === 'compound') return 'secondary'
  if (ex.category === 'resilience') return 'resilience'
  return 'accessory'
}

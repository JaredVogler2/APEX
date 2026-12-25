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

/**
 * The plan with one more set like the last one: for one-sided work a set for each side, in the order they
 * are done. Sets logged beyond the plan are taken into it first, so the new one is the one that comes next.
 */
export function withOneMore(ex: CatalogExercise, planned: readonly PlannedSetLike[], logged: readonly Pick<PlannedSetLike, 'side'>[]): PlannedSetLike[] {
  const own = planned.filter((p) => p.setType !== 'warmup')
  const work = own.length ? own : defaultPrescription(ex, { sets: 1 })
  const last = work.at(-1)!
  const before = work.at(-2)
  const pair = last.side !== 'both' && before && before.side !== 'both' && before.side !== last.side
  const beyond = logged.slice(planned.length).map(({ side }) => ({ ...last, side }))
  return [...planned, ...beyond, ...(pair ? [before, last] : [last])]
}

const within = (x: number, [lo, hi]: readonly [number, number]) => Math.min(Math.max(lo, hi), Math.max(lo, x))

/**
 * The sets one exercise takes over from another mid-workout: as many as are still to do, in its own kind.
 * A set for both sides becomes one for each side and a left and a right one become a single set; rests stay
 * within what the new exercise needs. The lifts and their variations keep the planned reps, anything else
 * gets its own rep range, and a hold its own time. No weights: they say nothing about another exercise.
 */
export function swappedSets(ex: CatalogExercise, planned: readonly PlannedSetLike[], done = 0): PlannedSetLike[] {
  const work = planned.filter((p) => p.setType !== 'warmup')
  const left = planned.slice(done).filter((p) => p.setType !== 'warmup')
  const on = (side: PlannedSetLike['side']) => left.filter((p) => p.side === side)
  const oneSided = on('left').length > on('right').length ? on('left') : on('right')
  const pairRest = Math.max(0, ...work.filter((p) => p.side !== 'both').map((p) => p.restSec))
  const rows = [...on('both'), ...oneSided.map((p) => ({ ...p, restSec: pairRest }))]
  // Swapped after its last set: there is one to do at least.
  const todo = rows.length ? rows : work.slice(-1).map((p) => ({ ...p, restSec: Math.max(p.restSec, pairRest) }))
  const own = defaultPrescription({ ...ex, laterality: 'bilateral' }, { sets: 1 })[0]!
  const lift = ex.category === 'competition' || ex.category === 'variation'
  const sets = (todo.length ? todo : [own]).map((p): PlannedSetLike => {
    const keeps = lift && ex.tracking !== 'time' && p.targetReps !== null
    return {
      ...own,
      ...(keeps ? { setType: p.setType, targetReps: p.targetReps, targetRepsMax: p.targetRepsMax } : {}),
      targetRir: ex.tracking === 'time' || ex.category === 'resilience' ? null : (p.targetRir ?? own.targetRir),
      // Slow tendon work stays slow.
      tempo: own.tempo ?? (ex.tracking === 'time' ? null : p.tempo),
      restSec: within(p.restSec, ex.typical.restSec),
    }
  })
  return ex.laterality === 'unilateral' ? expandUnilateral(sets) : sets
}

export function roleFor(ex: CatalogExercise): 'main' | 'secondary' | 'accessory' | 'resilience' {
  if (ex.category === 'competition') return 'main'
  if (ex.category === 'variation' || ex.category === 'compound') return 'secondary'
  if (ex.category === 'resilience') return 'resilience'
  return 'accessory'
}

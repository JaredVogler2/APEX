/**
 * What an exercise can be swapped for, best match first: allowed by today's symptoms and
 * restrictions, possible with the athlete's equipment, and never one they asked not to see. The
 * planner, the plan screen and the workout all rank swaps this way. Pure.
 */
import { substitutes, type Inventory } from '../catalog/graph'
import type { CatalogExercise } from '../catalog/types'
import { checkExercise, type SafetyConstraints } from '../resilience/safety'

export interface SwapOption {
  exercise: CatalogExercise
  reasons: readonly string[]
  /** Allowed, but the weight should stay where it is. */
  hold: boolean
}

/** A favourite wins over a match that is only this much closer. */
const FAVOURITE_MARGIN = 0.15

export function swapOptions(
  ex: CatalogExercise,
  pool: readonly CatalogExercise[],
  c: { inventory: Inventory; constraints: SafetyConstraints | null; exclude?: ReadonlySet<string>; prefer?: ReadonlySet<string> },
  limit = 6,
): SwapOption[] {
  const { constraints, prefer } = c
  const ranked = substitutes(ex, pool, { inventory: c.inventory, excludeIds: c.exclude, ...(constraints ? { blockedTissues: constraints.tissueLimits } : {}) }, 40)
    .map((o, i) => ({
      ...o,
      i,
      favourite: !!prefer?.has(o.exercise.id),
      mode: constraints ? checkExercise(o.exercise, constraints).mode : ('ok' as const),
    }))
    .filter((o) => o.mode !== 'blocked')
  const value = (o: { score: number; favourite: boolean }) => o.score + (o.favourite ? FAVOURITE_MARGIN : 0)
  return ranked
    .sort((a, b) => Number(a.mode === 'hold') - Number(b.mode === 'hold') || value(b) - value(a) || a.i - b.i)
    .slice(0, limit)
    .map((o) => ({ exercise: o.exercise, reasons: o.favourite ? ['One of your favorites', ...o.reasons] : o.reasons, hold: o.mode === 'hold' }))
}

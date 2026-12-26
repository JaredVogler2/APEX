/**
 * Targeted tendon work per week. A day counts once for a tissue when it has at least one completed
 * work set of an exercise that targets it. Heavy lifts load tendons too, but they are tracked as
 * exposure (see exposure.ts), not as targeted work.
 */
import type { TissueId } from '../body/regions'
import type { CatalogExercise } from '../catalog/types'
import { isoWeekKey, type LocalDate } from '../time/time'

export interface TargetSet {
  exerciseId: string
  setType: string
  completed: boolean
  localDate: LocalDate
}

export const targetsTissue = (ex: CatalogExercise | undefined, tissue: TissueId): boolean =>
  ex?.category === 'resilience' && !!ex.resilience?.focus.includes(tissue)

/** Average days a week with targeted work for a tissue, over the given ISO weeks. */
export function targetedDaysPerWeek(
  sets: readonly TargetSet[],
  exerciseOf: (id: string) => CatalogExercise | undefined,
  tissue: TissueId,
  weeks: readonly string[],
): number | null {
  if (!weeks.length) return null
  const days = new Set(
    sets.flatMap((s) =>
      s.completed && s.setType !== 'warmup' && weeks.includes(isoWeekKey(s.localDate)) && targetsTissue(exerciseOf(s.exerciseId), tissue) ? [s.localDate] : [],
    ),
  )
  return Math.round((days.size / weeks.length) * 10) / 10
}

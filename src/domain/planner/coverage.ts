/**
 * How well a week of training covers the body. Each muscle group has a target: the low end of its
 * typical weekly range, more when it works against a muscle that gets a lot, or when the athlete has
 * a goal for it. The score gives most credit to the first sets a muscle gets and none beyond its
 * target, so optional minutes go where they are missed most. A planning rule over set counts, not a
 * measure of muscle or strength. Pure.
 */
import { BODY_REGIONS, MIN_RATIO, REGION_INFO, regionSets, VOLUME_RANGES, type BodyRegionId } from '../body/muscleBalance'
import type { CatalogExercise } from '../catalog/types'
import { countMuscleSet, type MuscleSets } from '../load/metrics'
import type { PlannedSetLike } from '../session/state'

export type RegionTargets = Record<BodyRegionId, number>
export type ExerciseLookup = (id: string) => CatalogExercise | undefined

/** Heavy lifts already work these hard as helpers, which set counts undersell. */
const HELPERS: ReadonlySet<BodyRegionId> = new Set(['front-delts', 'upper-traps', 'forearms', 'lower-back', 'adductors'])

export const lowEnd = (r: BodyRegionId): number => VOLUME_RANGES[REGION_INFO[r].tier].low

/**
 * Weekly sets to reach, given what the week already holds. `raise` asks for more where the athlete
 * has a goal; `scale` lowers everything in a lighter week.
 */
export const weekTargets = (week: MuscleSets, o: { raise?: Partial<RegionTargets>; scale?: number } = {}): RegionTargets => targetsFor((r) => regionSets(week, r), o)

/** The same from set counts alone, for example an average of logged weeks. */
export function targetsFor(sets: (region: BodyRegionId) => number, o: { raise?: Partial<RegionTargets>; scale?: number } = {}): RegionTargets {
  const relative: Partial<RegionTargets> = {
    'upper-back': MIN_RATIO.pullToPush * Math.max(sets('chest'), sets('front-delts')),
    'rear-delts': MIN_RATIO.rearToFrontDelts * sets('front-delts'),
    hamstrings: MIN_RATIO.hamstringsToQuads * sets('quads'),
  }
  return Object.fromEntries(BODY_REGIONS.map((r) => [r, (o.scale ?? 1) * Math.max(lowEnd(r), relative[r] ?? 0, o.raise?.[r] ?? 0)])) as RegionTargets
}

/** 0 = untrained, 1 = at its target. The first half of the work earns three quarters of the credit. */
export const covered = (sets: number, target: number): number => 1 - (1 - Math.min(1, target > 0 ? sets / target : 1)) ** 2

export const regionWeight = (r: BodyRegionId, raise?: Partial<RegionTargets>): number => (raise?.[r] ? 1.5 : HELPERS.has(r) ? 0.5 : 1)

export interface CoverRules {
  targets: RegionTargets
  raise?: Partial<RegionTargets>
  /** Muscle groups the athlete doesn't want extra work for. */
  ignore?: ReadonlySet<BodyRegionId>
}

export const coverScore = (week: MuscleSets, r: CoverRules): number =>
  BODY_REGIONS.reduce((t, id) => (r.ignore?.has(id) ? t : t + regionWeight(id, r.raise) * covered(regionSets(week, id), r.targets[id])), 0)

/** Adds planned exercises to what a week already holds. */
export function withPlanned(week: MuscleSets, slots: readonly { exerciseId: string; prescription: readonly PlannedSetLike[] }[], exerciseOf: ExerciseLookup): MuscleSets {
  const out = { ...week }
  for (const s of slots) {
    const ex = exerciseOf(s.exerciseId)
    if (ex) for (const p of s.prescription) if (p.setType !== 'warmup') countMuscleSet(out, ex, p.side)
  }
  return out
}

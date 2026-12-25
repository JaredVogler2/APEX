/**
 * Catalog registry: lookup, search and merge of seeded + custom exercises.
 */
import type { CatalogExercise } from './types'
import { SEED_EXERCISES } from './seed'

export const CATALOG_VERSION = '2026.12.0'

const byId = new Map<string, CatalogExercise>(SEED_EXERCISES.map((e) => [e.id, e]))
let custom = new Map<string, CatalogExercise>()

export function setCustomExercises(list: readonly CatalogExercise[]): void {
  custom = new Map(list.filter((e) => !byId.has(e.id)).map((e) => [e.id, e]))
}

export function getExercise(id: string): CatalogExercise | undefined {
  return byId.get(id) ?? custom.get(id)
}

/** An exercise that can still be chosen: one the athlete deleted keeps its history, but isn't offered or planned. */
export function offeredExercise(id: string): CatalogExercise | undefined {
  const ex = getExercise(id)
  return ex?.deprecated ? undefined : ex
}

/** The competition lift an exercise is a version of (paused bench → bench), or null. */
export function liftFamily(id: string): 'squat' | 'bench' | 'deadlift' | null {
  let ex = getExercise(id)
  for (let hops = 0; ex && hops < 5; hops++) {
    if (ex.liftGroup) return ex.liftGroup
    ex = ex.variationOf ? getExercise(ex.variationOf) : undefined
  }
  return null
}

export function exerciseName(id: string): string {
  return getExercise(id)?.name ?? 'Unknown exercise'
}

/** Stands in for the range of an own exercise, which the form doesn't ask for. */
export const NO_RANGE_NOTED = 'As comfortable.'
type Described = Pick<CatalogExercise, 'name' | 'action' | 'rom' | 'source'>
/** How an exercise is done, or null for an own one the athlete noted nothing on (its name stands in then). */
export const howTo = (e: Described): string | null => (e.source === 'custom' && e.action === e.name ? null : e.action)
export const rangeNote = (e: Described): string | null => (!e.rom || (e.source === 'custom' && e.rom === NO_RANGE_NOTED) ? null : e.rom)

/** Names of people and places, and abbreviations, keep their capital. */
const PROPER = /^(Bulgarian|Copenhagen|Nordic|Pallof|Romanian|Spanish|Spoto|[A-Z]{2})/
const lowered = (name: string) => (PROPER.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1))
/**
 * An exercise name for the middle of a sentence. A comma there would read as the next item of a list:
 * "Overhead triceps extension, slow" becomes "slow overhead triceps extension".
 */
export const inSentence = (name: string): string =>
  lowered(name)
    .replace(/^(.+), ((?:heavy-)?slow)( \(.+\))?$/, '$2 $1$3')
    .replace(/, slow lowering$/, ' with slow lowering')

export function allExercises(opts: { includeDeprecated?: boolean } = {}): CatalogExercise[] {
  const list = [...byId.values(), ...custom.values()]
  return opts.includeDeprecated ? list : list.filter((e) => !e.deprecated)
}

export function seedExercises(): readonly CatalogExercise[] {
  return SEED_EXERCISES
}

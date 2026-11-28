/**
 * Catalog registry: lookup, search and merge of seeded + custom exercises.
 */
import type { CatalogExercise } from './types'
import { SEED_EXERCISES } from './seed'

export const CATALOG_VERSION = '2026.11.0'

const byId = new Map<string, CatalogExercise>(SEED_EXERCISES.map((e) => [e.id, e]))
let custom = new Map<string, CatalogExercise>()

export function setCustomExercises(list: readonly CatalogExercise[]): void {
  custom = new Map(list.filter((e) => !byId.has(e.id)).map((e) => [e.id, e]))
}

export function getExercise(id: string): CatalogExercise | undefined {
  return byId.get(id) ?? custom.get(id)
}

export function exerciseName(id: string): string {
  return getExercise(id)?.name ?? 'Unknown exercise'
}

export function allExercises(opts: { includeDeprecated?: boolean } = {}): CatalogExercise[] {
  const list = [...byId.values(), ...custom.values()]
  return opts.includeDeprecated ? list : list.filter((e) => !e.deprecated)
}

export function seedExercises(): readonly CatalogExercise[] {
  return SEED_EXERCISES
}

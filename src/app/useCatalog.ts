import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb } from './db-context'
import { allExercises, setCustomExercises } from '../domain/catalog/catalog'
import type { CatalogExercise, CatalogEquipmentKind } from '../domain/catalog/types'
import type { Inventory } from '../domain/catalog/graph'
import { listCustomExercises } from '../data/repositories/exercises'
import { listEquipment } from '../data/repositories/equipment'
import type { Equipment } from '../data/records'

/**
 * The catalog with the athlete's own exercises. Also registers them for every lookup by ID, deleted
 * ones included: their logged sets keep a name and muscles, but nothing offers them again.
 */
export function useCatalog(): { exercises: CatalogExercise[]; ready: boolean } {
  const { db } = useDb()
  const custom = useLiveQuery(() => listCustomExercises(db, { includeDeleted: true }), [db])
  return useMemo(() => {
    // While this list loads, what is registered stays: an exercise must not vanish from a running workout.
    if (custom) setCustomExercises(custom as unknown as CatalogExercise[])
    return { exercises: allExercises(), ready: custom !== undefined }
  }, [custom])
}

export function inventoryOf(equipment: readonly Equipment[] | undefined): Inventory {
  const kinds = new Set<CatalogEquipmentKind>()
  for (const e of equipment ?? []) if (e.available && e.deletedAt === null) kinds.add(e.kind)
  return { kinds }
}

export function useEquipment(): { equipment: Equipment[] | undefined; inventory: Inventory } {
  const { db } = useDb()
  const equipment = useLiveQuery(() => listEquipment(db), [db])
  return useMemo(() => ({ equipment, inventory: inventoryOf(equipment) }), [equipment])
}

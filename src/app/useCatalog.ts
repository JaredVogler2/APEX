import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb } from './db-context'
import { allExercises, setCustomExercises } from '../domain/catalog/catalog'
import type { CatalogExercise, CatalogEquipmentKind } from '../domain/catalog/types'
import type { Inventory } from '../domain/catalog/graph'
import { listCustomExercises } from '../data/repositories/exercises'
import { listEquipment } from '../data/repositories/equipment'
import type { Equipment } from '../data/records'

/** Merged catalog (seed + live custom exercises). Also registers customs for non-React lookups. */
export function useCatalog(): { exercises: CatalogExercise[]; ready: boolean } {
  const { db } = useDb()
  const custom = useLiveQuery(() => listCustomExercises(db), [db])
  return useMemo(() => {
    setCustomExercises((custom ?? []) as unknown as CatalogExercise[])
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

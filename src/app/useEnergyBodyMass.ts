import { useLiveQuery } from 'dexie-react-hooks'
import { listBodyMass } from '../data/repositories/body'
import { energyBodyMassOn } from '../domain/energy/workout'
import { stamp, systemClock, type LocalDate } from '../domain/time/time'
import { useDb } from './db-context'

/** The latest weigh-in as of the estimate date, through the current training database. */
export function useEnergyBodyMass(date: LocalDate | null = stamp(systemClock).localDate, at?: number) {
  const { db } = useDb()
  return useLiveQuery(async () => {
    if (date === null) return null
    const entries = await listBodyMass(db)
    return energyBodyMassOn(
      entries.map((entry) => ({
        at: entry.measuredAt,
        localDate: entry.localDate,
        kg: entry.valueKg,
      })),
      date,
      at,
    )
  }, [db, date, at])
}

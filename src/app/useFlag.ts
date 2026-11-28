import { useCallback } from 'react'
import { SETTINGS, type FlagId } from '../data/settings'
import { useSetting } from './db-context'

/** A feature flag stored in this device's settings (off by default). */
export function useFlag(id: FlagId): [boolean, (on: boolean) => Promise<void>] {
  const [flags, setFlags] = useSetting(SETTINGS.flags)
  const set = useCallback((on: boolean) => setFlags({ ...flags, [id]: on }), [flags, id, setFlags])
  return [flags[id] === true, set]
}

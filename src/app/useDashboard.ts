import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb } from './db-context'
import { loadDashboardInput } from '../data/analyticsInput'
import type { Dashboard } from '../domain/analytics/dashboard'
import { computeDashboardAsync } from '../workers/analyticsClient'

/** Live dashboard analytics: recomputed (in the worker) whenever underlying records change. */
export function useDashboard(): Dashboard | undefined {
  const { db } = useDb()
  const input = useLiveQuery(() => loadDashboardInput(db), [db])
  const [dash, setDash] = useState<Dashboard | undefined>(undefined)
  useEffect(() => {
    if (!input) return
    let cancelled = false
    void computeDashboardAsync(input).then((d) => {
      if (!cancelled) setDash(d)
    })
    return () => {
      cancelled = true
    }
  }, [input])
  return dash
}

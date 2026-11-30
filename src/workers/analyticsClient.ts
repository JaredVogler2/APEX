/**
 * Typed client for the analytics worker with a main-thread fallback (tests, old browsers, or a
 * worker failure). Results are memoized by a cheap data revision so unchanged data is not
 * recomputed; any edit changes the revision and invalidates the cache.
 */
import {
  computeDashboard,
  type Dashboard,
  type DashboardInput,
} from '../domain/analytics/dashboard'
import { allExercises } from '../domain/catalog/catalog'
import type { CatalogExercise } from '../domain/catalog/types'
import type { LoadedDashboardInput } from '../data/analyticsInput'

let worker: Worker | null = null
let broken = false
let seq = 0
const pending = new Map<number, { resolve: (d: Dashboard) => void; input: DashboardInput }>()
let cache: { database: string; rev: string; result: Dashboard } | null = null

export function revisionOf(input: DashboardInput): string {
  const maxU = (xs: { updatedAt?: number; completedAt?: number; at?: number }[]) =>
    xs.reduce((m, x) => Math.max(m, x.updatedAt ?? x.completedAt ?? x.at ?? 0), 0)
  return [
    input.asOf,
    input.method,
    input.maxReps,
    input.dotsCategory,
    JSON.stringify(input.standards),
    input.sets.length,
    maxU(input.sets as never),
    input.sessions.length,
    maxU(input.sessions as never),
    input.body.length,
    maxU(input.body as never),
    input.goals.length,
    maxU(input.goals as never),
    input.baselines.length,
    maxU(input.baselines as never),
    input.sets.reduce((n, s) => n + (s.deletedAt ? 1 : 0), 0),
  ].join('|')
}

function customs(): CatalogExercise[] {
  return allExercises({ includeDeprecated: true }).filter((e) => e.source === 'custom')
}

function getWorker(): Worker | null {
  if (broken || typeof Worker === 'undefined') return null
  if (!worker) {
    try {
      worker = new Worker(new URL('./analytics.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: Dashboard }>) => {
        const p = pending.get(e.data.id)
        if (!p) return
        pending.delete(e.data.id)
        p.resolve(e.data.ok && e.data.result ? e.data.result : computeDashboard(p.input))
      }
      worker.onerror = () => {
        broken = true
        for (const [id, p] of pending) {
          pending.delete(id)
          p.resolve(computeDashboard(p.input))
        }
      }
    } catch {
      broken = true
      return null
    }
  }
  return worker
}

export async function computeDashboardAsync(input: LoadedDashboardInput): Promise<Dashboard> {
  const rev = revisionOf(input)
  if (cache && cache.database === input.databaseName && cache.rev === rev) return cache.result
  const w = getWorker()
  const result = w
    ? await new Promise<Dashboard>((resolve) => {
        const id = ++seq
        pending.set(id, { resolve, input })
        w.postMessage({ id, input, customExercises: customs() })
      })
    : computeDashboard(input)
  cache = { database: input.databaseName, rev, result }
  return result
}

export function clearAnalyticsCache(): void {
  cache = null
}

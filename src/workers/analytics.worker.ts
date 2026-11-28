/**
 * Analytics worker: runs the pure dashboard computation off the main thread. Receives plain
 * records; never touches the network.
 */
import { computeDashboard, type DashboardInput } from '../domain/analytics/dashboard'
import { setCustomExercises } from '../domain/catalog/catalog'
import type { CatalogExercise } from '../domain/catalog/types'

interface Request {
  id: number
  input: DashboardInput
  customExercises: CatalogExercise[]
}

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Request>) => void) | null
  postMessage: (m: unknown) => void
}

scope.onmessage = (e) => {
  const { id, input, customExercises } = e.data
  try {
    setCustomExercises(customExercises)
    scope.postMessage({ id, ok: true, result: computeDashboard(input) })
  } catch {
    scope.postMessage({ id, ok: false })
  }
}

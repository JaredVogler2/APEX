/**
 * Analytics worker: runs the pure dashboard computation off the main thread. Receives plain
 * records; never touches the network.
 */
import { computeDashboard, type DashboardInput } from '../domain/analytics/dashboard'

interface Request {
  id: number
  input: DashboardInput
}

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Request>) => void) | null
  postMessage: (m: unknown) => void
}

scope.onmessage = (e) => {
  const { id, input } = e.data
  try {
    scope.postMessage({ id, ok: true, result: computeDashboard(input) })
  } catch {
    scope.postMessage({ id, ok: false })
  }
}

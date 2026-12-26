import { useState } from 'react'
import { useDb } from '../../app/db-context'
import { navigate } from '../../app/router'
import { startPlannedSession } from '../../app/startPlan'
import type { PlannerState } from '../../app/usePlanner'
import { RepoError } from '../../data/errors'
import { getActiveSession } from '../../data/repositories/sessions'
import { useToast } from '../../ui/Toast'

/** Starts today's planned workout. Home, Train and the plan screen share it. */
export function useStartWorkout(state: PlannerState | null): { start: () => Promise<void>; busy: boolean } {
  const { db, ctx } = useDb()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  async function start() {
    if (!state) return
    setBusy(true)
    try {
      const running = await getActiveSession(db)
      if (running) {
        toast({ message: 'Finish or end the current workout first.', tone: 'warn', action: { label: 'Open it', run: () => navigate({ name: 'session', id: running.id }) } })
        return
      }
      const session = await startPlannedSession(ctx(), state.plan, { programId: state.program?.id ?? null, budgetMin: state.input.budgetMin })
      navigate({ name: 'session', id: session.id })
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not start the workout.', tone: 'bad' })
    } finally {
      setBusy(false)
    }
  }
  return { start, busy }
}

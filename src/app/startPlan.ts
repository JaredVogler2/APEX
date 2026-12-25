/**
 * Turns today's plan into a workout. Home, the plan screen and the coach all start through here, so
 * every planned workout is saved the same way: with its plan, its day and its reasons.
 */
import type { PlannedSet, SessionRecord } from '../data/records'
import type { RepoCtx } from '../data/repo'
import { startSession, type StartSessionInput } from '../data/repositories/sessions'
import { changeToday } from '../data/repositories/settings'
import { NOTHING_CHOSEN } from '../data/settings'
import type { SessionPlan } from '../domain/planner/generate'

const MAX_REASON = 200

/** Shortens to the last whole sentence that fits, or the last whole word. */
export function clipReason(text: string, max = MAX_REASON): string {
  const t = text.trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max)
  const sentence = cut.lastIndexOf('. ')
  if (sentence > max * 0.4) return cut.slice(0, sentence + 1)
  const word = cut.slice(0, max - 1).lastIndexOf(' ')
  return `${cut.slice(0, word > 0 ? word : max - 1).replace(/[,;:\s]+$/, '')}…`
}

export function plannedSession(
  plan: SessionPlan,
  o: { programId: string | null; budgetMin: number; readinessId?: string | null },
): StartSessionInput {
  return {
    kind: 'generated',
    title: plan.title,
    timeBudgetMin: Math.round(o.budgetMin),
    programId: o.programId,
    dayKey: plan.dayKey,
    planEstimateSec: plan.estimate.total,
    ...(o.readinessId ? { readinessId: o.readinessId } : {}),
    slots: plan.slots.map((x) => ({
      exerciseId: x.exerciseId,
      equipmentId: null,
      role: x.role,
      prescription: x.prescription as PlannedSet[],
      supersetGroup: null,
      ...(x.rationale ? { rationale: clipReason(x.rationale) } : {}),
      ...(x.focusId ? { focusId: x.focusId, focusTrial: x.focusTrial } : {}),
      ...(x.editId ? { planEditId: x.editId } : {}),
      ...(x.scheme === 'check' ? { test: true } : {}),
    })),
  }
}

export async function startPlannedSession(
  ctx: RepoCtx,
  plan: SessionPlan,
  o: { programId: string | null; budgetMin: number; readinessId?: string | null },
): Promise<SessionRecord> {
  const session = await startSession(ctx, plannedSession(plan, o))
  // Today's choices are used up; a second workout today starts from the plan again.
  await changeToday(ctx, () => NOTHING_CHOSEN)
  return session
}

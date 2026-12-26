/**
 * Turns today's plan into a workout. Home, the plan screen and the coach all start through here, so
 * every planned workout is saved the same way: with its plan, its day and its reasons.
 */
import type { PlannedSet, SessionRecord, SlotDraft } from '../data/records'
import type { RepoCtx } from '../data/repo'
import { saveReadiness } from '../data/repositories/readiness'
import { startSession, type StartSessionInput } from '../data/repositories/sessions'
import { changeToday, getSetting } from '../data/repositories/settings'
import { NOTHING_CHOSEN, SETTINGS } from '../data/settings'
import { newId } from '../domain/ids/ids'
import type { PlannedSlot, SessionPlan } from '../domain/planner/generate'
import { localDateOf } from '../domain/time/time'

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

/** A planned exercise as the workout stores it. */
export const slotDraft = (x: PlannedSlot): SlotDraft => ({
  exerciseId: x.exerciseId,
  equipmentId: null,
  role: x.role,
  prescription: x.prescription as PlannedSet[],
  supersetGroup: null,
  priority: x.priority,
  ...(x.rationale ? { rationale: clipReason(x.rationale) } : {}),
  ...(x.lastOn ? { lastOn: x.lastOn } : {}),
  ...(x.focusId ? { focusId: x.focusId, focusTrial: x.focusTrial } : {}),
  ...(x.editId ? { planEditId: x.editId } : {}),
  ...(x.scheme === 'check' ? { test: true } : {}),
  ...(x.due ? { due: true } : {}),
  ...(x.today ? { chosen: true } : {}),
})

export function plannedSession(
  plan: SessionPlan,
  o: { programId: string | null; budgetMin: number },
): StartSessionInput {
  return {
    kind: 'generated',
    title: plan.title,
    timeBudgetMin: Math.round(o.budgetMin),
    programId: o.programId,
    dayKey: plan.dayKey,
    planEstimateSec: plan.estimate.total,
    ...(plan.pace !== 1 ? { pace: plan.pace } : {}),
    slots: plan.slots.map(slotDraft),
  }
}

export async function startPlannedSession(
  ctx: RepoCtx,
  plan: SessionPlan,
  o: { programId: string | null; budgetMin: number },
): Promise<SessionRecord> {
  const chosen = await getSetting(ctx.db, SETTINGS.today)
  const feeling = chosen?.date === localDateOf(ctx.clock.now(), ctx.clock.timeZone()) ? chosen.readiness : null
  const readinessId = feeling ? newId() : null
  const session = await startSession(ctx, { ...plannedSession(plan, o), readinessId })
  if (feeling && readinessId) await saveReadiness(ctx, feeling, { id: readinessId, sessionId: session.id })
  // Today's choices are used up; a second workout today starts from the plan again.
  await changeToday(ctx, () => NOTHING_CHOSEN)
  return session
}

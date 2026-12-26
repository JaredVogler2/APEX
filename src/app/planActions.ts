/**
 * Changing the plan, for today or for every week. Every screen that shows a planned exercise goes
 * through here, and every action hands back a way to undo it.
 */
import type { PlanEditRecord } from '../data/records'
import type { RepoCtx } from '../data/repo'
import { acceptIntervention, planDeload, rejectIntervention, stopIntervention, undoDecision, undoIntervention, type InterventionDraft } from '../data/repositories/interventions'
import { acceptPlanEdit, declinePlanEdit, stopPlanEdit, takeBackDecline, undoPlanEdit, type PlanEditDraft } from '../data/repositories/planEdits'
import { getActiveProgram, startProgram, undoProgram, type ProgramInput } from '../data/repositories/programs'
import { changeToday } from '../data/repositories/settings'
import { NOTHING_CHOSEN, type Today, type TodayChoice } from '../data/settings'
import { REGION_INFO } from '../domain/body/muscleBalance'
import { exerciseName, getExercise } from '../domain/catalog/catalog'
import { describeEdit, mergeEdit, type PlanEdit } from '../domain/planner/edits'
import type { PlannedSlot } from '../domain/planner/generate'
import { regionKey } from '../domain/planner/suggest'
import type { LiftKey, ProgramTemplate } from '../domain/planner/templates'
import { tendonKey, tissuesFor } from '../domain/planner/tendon'

export type Undo = () => Promise<void>
type TodayEdits = TodayChoice['edits']

export interface PlanView {
  baseTemplate: ProgramTemplate
  template: ProgramTemplate
  planEdits: readonly PlanEditRecord[]
  plan: { dayKey: string }
}

/** Today's list after new changes, with the ones they replace gone. Pure. */
export function withTodayEdits(view: Pick<PlanView, 'template' | 'plan'>, current: TodayEdits, next: readonly PlanEdit[]): TodayEdits {
  const dayKey = view.plan.dayKey
  return next.reduce<TodayEdits>((edits, edit) => {
    const numbered = edits.map((e, i) => ({ ...e, id: String(i) }))
    const merged = mergeEdit(view.template, numbered.filter((e) => e.dayKey === dayKey), { ...edit, dayKey })
    const kept = edits.filter((_, i) => !merged.end.includes(String(i)))
    if (!merged.create) return kept
    const { kind, exerciseId, withExerciseId, sets, side, check, insteadOf } = merged.create
    return [...kept, { kind, exerciseId, withExerciseId, sets, side, dayKey, ...(check ? { check } : {}), ...(insteadOf ? { insteadOf } : {}) }]
  }, current)
}

async function replaceToday(ctx: RepoCtx, change: (edits: TodayEdits) => TodayEdits): Promise<Undo> {
  let before: TodayEdits = []
  await changeToday(ctx, (t) => {
    before = t.edits
    return { edits: change(t.edits) }
  })
  return () => changeToday(ctx, () => ({ edits: before }))
}

export const changeForToday = (ctx: RepoCtx, view: PlanView, edits: readonly PlanEdit[]): Promise<Undo> =>
  replaceToday(ctx, (current) => withTodayEdits(view, current, edits))

/** Accepts a change to the weekly plan, whoever suggested it. */
export async function acceptChange(ctx: RepoCtx, view: Pick<PlanView, 'baseTemplate'>, draft: PlanEditDraft): Promise<Undo> {
  const r = await acceptPlanEdit(ctx, draft, view.baseTemplate.id)
  return () => undoPlanEdit(ctx, { createdId: r.created?.id ?? null, endedIds: r.endedIds })
}

/** One change to test for a lift, or for all of them. */
export async function startTrial(ctx: RepoCtx, draft: InterventionDraft): Promise<Undo> {
  const { id } = await acceptIntervention(ctx, draft)
  return () => undoIntervention(ctx, id)
}

/** Makes room for the next option. */
export async function declineTrial(ctx: RepoCtx, draft: InterventionDraft): Promise<Undo> {
  const { id } = await rejectIntervention(ctx, draft)
  return () => undoIntervention(ctx, id)
}

/** Ends a change for a lift, a lighter week, or one that was kept after its review. */
export async function stopTrial(ctx: RepoCtx, id: string): Promise<Undo> {
  const decision = await stopIntervention(ctx, id)
  return () => undoDecision(ctx, decision)
}

export async function startLighterWeek(ctx: RepoCtx): Promise<Undo> {
  const { id } = await planDeload(ctx)
  return () => undoIntervention(ctx, id)
}

/** Says no to a suggested change, so that nobody suggests it again for a while. */
export async function declineChange(ctx: RepoCtx, draft: PlanEditDraft): Promise<Undo> {
  const { id } = await declinePlanEdit(ctx, draft)
  return () => undoPlanEdit(ctx, { createdId: id, endedIds: [] })
}

/**
 * Another weekly plan, or other minutes for the same one. What was picked for today belongs to the
 * plan it was picked for; with only other minutes, the day and its changes stay.
 */
export async function startPlan(ctx: RepoCtx, input: ProgramInput): Promise<Undo> {
  const before = await getActiveProgram(ctx.db)
  const { id } = await startProgram(ctx, input)
  let today: Today = NOTHING_CHOSEN
  await changeToday(ctx, (t) => {
    today = t
    return id === before?.id ? { budgetMin: null } : { budgetMin: null, dayKey: null, edits: [] }
  })
  return async () => {
    await undoProgram(ctx, id, before)
    await changeToday(ctx, () => ({ budgetMin: today.budgetMin, dayKey: today.dayKey, edits: today.edits }))
  }
}

/** The athlete's own change to every week. */
export function changeEveryWeek(ctx: RepoCtx, view: PlanView, edit: PlanEdit): Promise<Undo> {
  const day = edit.dayKey ? view.baseTemplate.days.find((d) => d.key === edit.dayKey)?.label : null
  return acceptChange(ctx, view, { ...edit, purpose: 'preference', origin: 'athlete', title: describeEdit(edit, exerciseName, day), reason: '' })
}

/** No weekly tendon work for a lift, until the athlete turns it back on. */
export const stopTendonWork = (ctx: RepoCtx, lift: LiftKey, exerciseId: string): Promise<Undo> =>
  declineChange(ctx, { kind: 'add', exerciseId, purpose: 'tendon', origin: 'athlete', title: `No weekly tendon work for your ${lift}`, reason: '', suggestionKey: tendonKey(lift) })

export async function resumeTendonWork(ctx: RepoCtx, lift: LiftKey): Promise<Undo> {
  const [last] = await takeBackDecline(ctx, tendonKey(lift))
  return async () => {
    if (last) await stopTendonWork(ctx, lift, last.exerciseId)
  }
}

/**
 * Every week, for an exercise the plan added by itself: to even out the week, or as a lift's tendon
 * work. Choosing it, or another one, makes it a fixed part of the plan. Leaving it out keeps that
 * muscle, or that lift's tendons, as they are.
 */
export async function settleExtra(ctx: RepoCtx, view: Pick<PlanView, 'baseTemplate' | 'plan'>, slot: PlannedSlot, choice: { exerciseId: string; sets: number } | 'leave-out'): Promise<Undo> {
  const lift = slot.tendonFor
  const region = slot.region ? REGION_INFO[slot.region].label : exerciseName(slot.exerciseId)
  const suggestionKey = lift ? tendonKey(lift) : slot.region ? regionKey(slot.region) : null
  if (choice === 'leave-out')
    return lift
      ? stopTendonWork(ctx, lift, slot.exerciseId)
      : declineChange(ctx, { kind: 'add', exerciseId: slot.exerciseId, purpose: 'muscle', origin: 'balance', title: `No extra work for ${region.toLowerCase()}`, reason: '', suggestionKey })
  const edit: PlanEdit = { kind: 'add', ...choice, dayKey: view.plan.dayKey }
  const day = view.baseTemplate.days.find((d) => d.key === view.plan.dayKey)?.label
  const undo = await acceptChange(ctx, view, {
    ...edit,
    purpose: lift ? 'tendon' : 'muscle',
    origin: 'athlete',
    title: describeEdit(edit, exerciseName, day),
    reason: lift ? `Weekly tendon work for your ${lift}.` : `For ${region.toLowerCase()}.`,
    suggestionKey,
  })
  if (!lift || tissuesFor(getExercise(choice.exerciseId), lift).length) return undo
  // It took the place of the tendon work, so no other exercise should turn up for it.
  const undoStop = await stopTendonWork(ctx, lift, slot.exerciseId)
  return async () => {
    await undoStop()
    await undo()
  }
}

/** Today's changes behind an exercise on this day: what brought it in, and its sets. */
const behind = (exerciseId: string, dayKey: string | undefined) => (e: TodayEdits[number]) =>
  (e.withExerciseId ?? e.exerciseId) === exerciseId && (!dayKey || !e.dayKey || e.dayKey === dayKey)

/** Turns what was changed for today into part of the weekly plan: every week on this day. */
export async function keepEveryWeek(ctx: RepoCtx, view: PlanView, today: TodayEdits, slot: Pick<PlannedSlot, 'exerciseId'>): Promise<Undo> {
  const mine = behind(slot.exerciseId, view.plan.dayKey)
  const undos: Undo[] = []
  for (const { insteadOf: _today, ...edit } of today.filter(mine))
    // A test set is for one day; every week it becomes an ordinary exercise.
    undos.unshift(await changeEveryWeek(ctx, view, edit.check ? { ...edit, check: null, sets: null } : edit))
  // The extra work it stands in for stays out of today's workout.
  const undoToday = await replaceToday(ctx, (edits) =>
    edits.flatMap((e): TodayEdits => (!mine(e) ? [e] : e.insteadOf ? [{ kind: 'remove', exerciseId: e.insteadOf, dayKey: e.dayKey }] : [])))
  return async () => {
    await undoToday()
    for (const undo of undos) await undo()
  }
}

/** Ends the change behind an exercise, so the plan is as it was. */
export async function putBack(ctx: RepoCtx, slot: Pick<PlannedSlot, 'exerciseId' | 'editId' | 'today'>, dayKey?: string): Promise<Undo> {
  if (slot.today) {
    const mine = behind(slot.exerciseId, dayKey)
    return replaceToday(ctx, (edits) => edits.filter((e) => !mine(e)))
  }
  if (!slot.editId) return async () => {}
  const id = slot.editId
  await stopPlanEdit(ctx, id)
  return () => undoPlanEdit(ctx, { createdId: null, endedIds: [id] })
}

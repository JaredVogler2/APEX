/**
 * Changing the plan, for today or for every week. Every screen that shows a planned exercise goes
 * through here, and every action hands back a way to undo it.
 */
import type { PlanEditRecord } from '../data/records'
import type { RepoCtx } from '../data/repo'
import { acceptPlanEdit, stopPlanEdit, undoPlanEdit, type PlanEditDraft } from '../data/repositories/planEdits'
import { changeToday } from '../data/repositories/settings'
import type { TodayChoice } from '../data/settings'
import { exerciseName } from '../domain/catalog/catalog'
import { describeEdit, mergeEdit, type PlanEdit } from '../domain/planner/edits'
import type { PlannedSlot } from '../domain/planner/generate'
import type { ProgramTemplate } from '../domain/planner/templates'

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
    const { kind, exerciseId, withExerciseId, sets, side } = merged.create
    return [...kept, { kind, exerciseId, withExerciseId, sets, side, dayKey }]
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

/** The athlete's own change to every week. */
export function changeEveryWeek(ctx: RepoCtx, view: PlanView, edit: PlanEdit): Promise<Undo> {
  const day = edit.dayKey ? view.baseTemplate.days.find((d) => d.key === edit.dayKey)?.label : null
  return acceptChange(ctx, view, { ...edit, purpose: 'preference', origin: 'athlete', title: describeEdit(edit, exerciseName, day), reason: '' })
}

const todayEditOf = (slot: Pick<PlannedSlot, 'exerciseId'>) => (e: PlanEdit) => (e.withExerciseId ?? e.exerciseId) === slot.exerciseId

/** Turns what was changed for today into part of the weekly plan. */
export async function keepEveryWeek(ctx: RepoCtx, view: PlanView, today: TodayEdits, slot: Pick<PlannedSlot, 'exerciseId'>): Promise<Undo> {
  const edit = today.findLast(todayEditOf(slot))
  if (!edit) return async () => {}
  const undoWeek = await changeEveryWeek(ctx, view, edit.kind === 'add' ? { ...edit, dayKey: null, timesPerWeek: 2 } : edit)
  const undoToday = await replaceToday(ctx, (edits) => edits.filter((e) => !todayEditOf(slot)(e)))
  return async () => {
    await undoToday()
    await undoWeek()
  }
}

/** Ends the change behind an exercise, so the plan is as it was. */
export async function putBack(ctx: RepoCtx, slot: Pick<PlannedSlot, 'exerciseId' | 'editId' | 'today'>): Promise<Undo> {
  if (slot.today) return replaceToday(ctx, (edits) => edits.filter((e) => !todayEditOf(slot)(e)))
  if (!slot.editId) return async () => {}
  const id = slot.editId
  await stopPlanEdit(ctx, id)
  return () => undoPlanEdit(ctx, { createdId: null, endedIds: [id] })
}

/**
 * Changes to the weekly plan. The athlete accepts every one, whoever suggested it. A new change
 * replaces the one it overrides, ending a change restores the plan, and each of these can be undone.
 * Every write is audited in the same transaction.
 */
import { offeredExercise } from '../../domain/catalog/catalog'
import type { PlanVerdict } from '../../domain/planner/editReview'
import { changesNothing, mergeEdit, type PlanEdit } from '../../domain/planner/edits'
import { templateById } from '../../domain/planner/templates'
import { addDays, dayNumber, localDateOf, type LocalDate } from '../../domain/time/time'
import type { ApexDB } from '../db'
import { RepoError } from '../errors'
import type { PlanEditRecord } from '../records'
import { baseMeta, tx, updateRecord, validate, writeAudit, type RepoCtx } from '../repo'
import { PlanEditSchema } from '../schema'

const MAX_ACTIVE = 40
/** A declined suggestion stays away this long, and what was tried and stopped a little longer. */
export const DECLINED_DAYS = 56
const STOPPED_DAYS = 84

export type PlanEditDraft = Omit<PlanEdit, 'id'> &
  Pick<PlanEditRecord, 'purpose' | 'origin' | 'title' | 'reason'> &
  Partial<Pick<PlanEditRecord, 'suggestionKey' | 'evidence' | 'prediction'>> & {
    /** Days until the review; null for a plain preference. */
    reviewDays?: number | null
  }

export interface PlanEditResult {
  /** The new change, or null when taking a change back was enough. */
  created: PlanEditRecord | null
  endedIds: string[]
}

const today = (ctx: RepoCtx): LocalDate => localDateOf(ctx.clock.now(), ctx.clock.timeZone())
const byAge = (a: PlanEditRecord, b: PlanEditRecord) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)

/** Every stored change, oldest first (changes apply in the order they were made). */
export async function listPlanEdits(db: ApexDB): Promise<PlanEditRecord[]> {
  return (await db.planEdits.toArray()).filter((e) => e.deletedAt === null).sort(byAge)
}

export const activeEdits = (all: readonly PlanEditRecord[]) => all.filter((e) => e.status === 'active')

/** It had its review and stays in the plan. If the finding behind it still holds, there is room for another change. */
export const isKeptEdit = (e: Pick<PlanEditRecord, 'status' | 'reviews' | 'reviewOn'>) => e.status === 'active' && e.reviews.length > 0 && e.reviewOn === null

/** Whether a finding was turned down or its change stopped recently, or is being acted on right now. */
export function suggestionSettled(all: readonly PlanEditRecord[], key: string, asOf: LocalDate): boolean {
  return all.some(
    (e) =>
      e.suggestionKey === key &&
      (e.status === 'active' ? !isKeptEdit(e) : dayNumber(asOf) - dayNumber(e.endedOn ?? e.startedOn) < (e.endReason === 'stopped' ? STOPPED_DAYS : DECLINED_DAYS)),
  )
}

/** What shouldn't be suggested again yet: turned down, stopped, or running. */
export const settledKeys = (all: readonly PlanEditRecord[], asOf: LocalDate): ReadonlySet<string> =>
  new Set(all.flatMap((e) => (e.suggestionKey && suggestionSettled(all, e.suggestionKey, asOf) ? [e.suggestionKey] : [])))

/** What the athlete recently said no to, by the thing it would have moved. */
export const declinedKeys = (all: readonly PlanEditRecord[], asOf: LocalDate): ReadonlySet<string> =>
  new Set(all.flatMap((e) => (e.status === 'rejected' && e.suggestionKey && dayNumber(asOf) - dayNumber(e.endedOn ?? e.startedOn) < DECLINED_DAYS ? [e.suggestionKey] : [])))

function record(ctx: RepoCtx, d: PlanEditDraft, status: 'active' | 'rejected', carry?: PlanEditRecord): PlanEditRecord {
  for (const id of [d.exerciseId, ...(d.withExerciseId ? [d.withExerciseId] : [])])
    if (!offeredExercise(id)) throw new RepoError('reference', 'That exercise is not in your library.')
  const day = today(ctx)
  return validate(
    PlanEditSchema,
    {
      ...baseMeta(ctx),
      deletedAt: null,
      kind: d.kind,
      exerciseId: d.exerciseId,
      withExerciseId: d.withExerciseId ?? null,
      dayKey: d.dayKey ?? null,
      templateId: d.templateId ?? null,
      sets: d.sets ?? null,
      timesPerWeek: d.timesPerWeek ?? null,
      side: d.side ?? null,
      title: d.title.slice(0, 200),
      ...(carry
        ? {
            purpose: carry.purpose,
            origin: carry.origin,
            reason: carry.reason,
            suggestionKey: carry.suggestionKey,
            evidence: carry.evidence,
            prediction: carry.prediction,
            reviews: carry.reviews,
            startedOn: carry.startedOn,
            reviewOn: carry.reviewOn,
          }
        : {
            purpose: d.purpose,
            origin: d.origin,
            reason: d.reason.slice(0, 600),
            suggestionKey: d.suggestionKey ?? null,
            evidence: d.evidence ?? [],
            prediction: d.prediction ?? null,
            reviews: [],
            startedOn: day,
            reviewOn: status === 'active' && d.reviewDays ? addDays(day, d.reviewDays) : null,
          }),
      status,
      endedOn: status === 'rejected' ? day : null,
      endReason: null,
    },
    'plan change',
  )
}

async function end(ctx: RepoCtx, ids: readonly string[], endReason: 'stopped' | 'replaced') {
  for (const id of ids) {
    const cur = await ctx.db.planEdits.get(id)
    if (!cur || cur.status !== 'active') throw new RepoError('conflict', 'Your plan changed in another tab. Look again and retry.')
    await ctx.db.planEdits.put(
      validate(PlanEditSchema, { ...cur, status: 'ended', endReason, endedOn: today(ctx), rev: cur.rev + 1, updatedAt: ctx.clock.now() }, 'plan change'),
    )
  }
}

const JUST_NOW = 60_000
const SAME = ['kind', 'exerciseId', 'withExerciseId', 'dayKey', 'templateId', 'sets', 'timesPerWeek', 'side'] as const
const sameChange = (a: PlanEditRecord, b: PlanEditDraft) => SAME.every((k) => (a[k] ?? null) === (b[k] ?? null))

/** Saves an accepted change. `templateId` is the plan the athlete was looking at. */
export function acceptPlanEdit(ctx: RepoCtx, draft: PlanEditDraft, templateId: string): Promise<PlanEditResult> {
  const base = templateById(templateId)
  if (!base) throw new RepoError('reference', 'Unknown program template.')
  return tx(ctx, [ctx.db.planEdits], async () => {
    const active = activeEdits(await listPlanEdits(ctx.db))
    const scoped = { ...draft, templateId: draft.dayKey ? templateId : null }
    // The same change again, by a double tap or in another tab, counts once, and either Undo takes it back.
    const same = active.findLast((e) => sameChange(e, scoped))
    if (same && changesNothing(base, active, scoped)) return { created: ctx.clock.now() - same.createdAt < JUST_NOW ? same : null, endedIds: [] }
    const merged = mergeEdit(base, active, scoped)
    if (active.length - merged.end.length >= MAX_ACTIVE) throw new RepoError('state', `You have ${MAX_ACTIVE} plan changes. Stop one before adding another.`)
    await end(ctx, merged.end, 'replaced')
    const carry = active.find((e) => e.id === merged.continues)
    const created = merged.create ? record(ctx, { ...scoped, ...merged.create }, 'active', carry) : null
    if (created) await ctx.db.planEdits.add(created)
    await writeAudit(ctx, {
      entity: 'plan-edit',
      entityId: created?.id ?? merged.end[0] ?? templateId,
      action: 'accept',
      summary: `Plan change: ${draft.title}`,
      ...(created ? { after: created } : {}),
    })
    return { created, endedIds: merged.end }
  })
}

/** Remembers that a suggestion was turned down. The plan does not change. */
export function declinePlanEdit(ctx: RepoCtx, draft: PlanEditDraft): Promise<PlanEditRecord> {
  const rec = record(ctx, draft, 'rejected')
  return tx(ctx, [ctx.db.planEdits], async () => {
    await ctx.db.planEdits.add(rec)
    await writeAudit(ctx, { entity: 'plan-edit', entityId: rec.id, action: 'reject', summary: `Declined: ${rec.title}` })
    return rec
  })
}

/** Takes back every "no" to a suggestion, so it can be planned or suggested again. Newest first. */
export function takeBackDecline(ctx: RepoCtx, key: string): Promise<PlanEditRecord[]> {
  return tx(ctx, [ctx.db.planEdits], async () => {
    const now = ctx.clock.now()
    const said = (await listPlanEdits(ctx.db)).filter((e) => e.status === 'rejected' && e.suggestionKey === key).reverse()
    for (const e of said) await ctx.db.planEdits.put({ ...e, deletedAt: now, rev: e.rev + 1, updatedAt: now })
    if (said[0]) await writeAudit(ctx, { entity: 'plan-edit', entityId: said[0].id, action: 'restore', summary: `Allowed again: ${said[0].title}` })
    return said
  })
}

/** Ends a change: the plan goes back to how it was without it. */
export function stopPlanEdit(ctx: RepoCtx, id: string): Promise<void> {
  return tx(ctx, [ctx.db.planEdits], async () => {
    await end(ctx, [id], 'stopped')
    await writeAudit(ctx, { entity: 'plan-edit', entityId: id, action: 'update', summary: 'Plan change stopped' })
  })
}

/** Takes back the last accept or stop: removes what it created and restores what it ended. */
export function undoPlanEdit(ctx: RepoCtx, r: { createdId: string | null; endedIds: readonly string[] }): Promise<void> {
  return tx(ctx, [ctx.db.planEdits], async () => {
    const now = ctx.clock.now()
    if (r.createdId) {
      const cur = await ctx.db.planEdits.get(r.createdId)
      if (cur) await ctx.db.planEdits.put({ ...cur, deletedAt: now, rev: cur.rev + 1, updatedAt: now })
    }
    for (const id of r.endedIds) {
      const cur = await ctx.db.planEdits.get(id)
      if (cur) await ctx.db.planEdits.put({ ...cur, status: 'active', endedOn: null, endReason: null, rev: cur.rev + 1, updatedAt: now })
    }
    await writeAudit(ctx, { entity: 'plan-edit', entityId: r.createdId ?? r.endedIds[0] ?? 'none', action: 'restore', summary: 'Plan change undone' })
  })
}

/** What a review changed, to take it back. */
export interface EditDecision {
  before: PlanEditRecord
  after: PlanEditRecord
}

/** Records what the review found and what the athlete decided. */
export async function reviewPlanEdit(
  ctx: RepoCtx,
  id: string,
  r: { verdict: PlanVerdict; measured: number | null; sessionsDone: number; action: 'keep' | 'extend' | 'stop' },
): Promise<EditDecision> {
  let before: PlanEditRecord | null = null
  const after = await updateRecord(
    ctx,
    ctx.db.planEdits,
    PlanEditSchema,
    id,
    (cur) => {
      if (cur.status !== 'active') throw new RepoError('state', 'This change has already ended.')
      before = cur
      const on = today(ctx)
      return {
        reviews: [...cur.reviews, { on, ...r }].slice(-24),
        ...(r.action === 'stop' ? { status: 'ended' as const, endReason: 'stopped' as const, endedOn: on } : {}),
        reviewOn: r.action === 'extend' ? addDays(on, 28) : null,
      }
    },
    { entity: 'plan-edit', summary: `Plan change reviewed: ${r.action}` },
  )
  return { before: before!, after }
}

/** Takes a decision from a moment ago back, as if the review never happened. */
export async function undoEditReview(ctx: RepoCtx, { before, after }: EditDecision): Promise<void> {
  await updateRecord(
    ctx,
    ctx.db.planEdits,
    PlanEditSchema,
    before.id,
    () => ({ reviews: before.reviews, status: before.status, endReason: before.endReason, endedOn: before.endedOn, reviewOn: before.reviewOn }),
    { entity: 'plan-edit', summary: 'Decision taken back', expectedRev: after.rev },
  )
}

/**
 * Plateau interventions and planned deloads. Accepting creates an active, reviewable change;
 * rejecting stores only a preference record (no training data changes). At the review the log's verdict
 * is stored with the athlete's decision: keep it in the plan, give it more time, or stop. Every write is
 * audited.
 */
import type { ReviewAction } from '../../domain/plateau/trialReview'
import { addDays, localDateOf, type LocalDate } from '../../domain/time/time'
import type { ApexDB } from '../db'
import { RepoError } from '../errors'
import type { Intervention } from '../records'
import { baseMeta, tx, updateRecord, validate, writeAudit, type RepoCtx } from '../repo'
import { InterventionSchema } from '../schema'

export async function listInterventions(db: ApexDB): Promise<Intervention[]> {
  const all = await db.interventions.orderBy('startedOn').toArray()
  return all.filter((i) => i.deletedAt === null)
}

export interface InterventionDraft {
  liftKey: Intervention['liftKey']
  kind: Intervention['kind']
  title: string
  hypothesis: string | null
  evidenceIds: readonly string[]
  exerciseId: string | null
  dayKey?: string
  reviewDays: number | null
  test: string | null
  analysisStatus: Intervention['analysisStatus']
}

async function create(ctx: RepoCtx, d: InterventionDraft, status: 'active' | 'rejected'): Promise<Intervention> {
  const today = localDateOf(ctx.clock.now(), ctx.clock.timeZone())
  const rec = validate(
    InterventionSchema,
    {
      ...baseMeta(ctx),
      deletedAt: null,
      liftKey: d.liftKey,
      kind: d.kind,
      title: d.title.slice(0, 200),
      hypothesis: d.hypothesis,
      evidenceIds: d.evidenceIds.slice(-200),
      exerciseId: d.exerciseId,
      ...(d.dayKey ? { dayKey: d.dayKey } : {}),
      status,
      startedOn: today,
      reviewOn: status === 'active' && d.reviewDays ? addDays(today, d.reviewDays) : null,
      test: d.test ? d.test.slice(0, 200) : null,
      analysisStatus: d.analysisStatus,
      outcome: null,
      decidedAt: ctx.clock.now(),
    },
    'intervention',
  )
  return tx(ctx, [ctx.db.interventions], async () => {
    if (status === 'active') await assertFree(ctx, d)
    await ctx.db.interventions.add(rec)
    await writeAudit(ctx, { entity: 'intervention', entityId: rec.id, action: status === 'active' ? 'accept' : 'reject', summary: `${status === 'active' ? 'Accepted' : 'Rejected'}: ${rec.title}` })
    return rec
  })
}

export function acceptIntervention(ctx: RepoCtx, d: InterventionDraft): Promise<Intervention> {
  return create(ctx, d, 'active')
}

export function rejectIntervention(ctx: RepoCtx, d: InterventionDraft): Promise<Intervention> {
  return create(ctx, { ...d, reviewDays: null }, 'rejected')
}

/** What worked and was kept stays in the plan, and the lift is free for another change. */
export const isKept = (i: Pick<Intervention, 'status' | 'outcome'>) => i.status === 'active' && i.outcome !== null
/** Being tried: running, and not decided on yet. */
export const isTrial = (i: Pick<Intervention, 'status' | 'outcome' | 'kind'>) => i.status === 'active' && i.outcome === null && i.kind !== 'deload'
/** A trial that must end before the lift gets another one. Two weeks for sleep and food are one for every lift. */
export const triesLift = (i: Pick<Intervention, 'status' | 'outcome' | 'kind' | 'liftKey'>, lift: Intervention['liftKey']) =>
  isTrial(i) && (i.liftKey === lift || (i.liftKey === 'all' && i.kind === 'recovery-focus'))

/** What a decision changed, to take it back. */
export interface TrialDecision {
  before: Intervention
  after: Intervention
}

/** Records what the review found and what the athlete decided. */
export async function reviewIntervention(ctx: RepoCtx, id: string, r: { outcome: NonNullable<Intervention['outcome']>; action: ReviewAction; extendDays?: number }): Promise<TrialDecision> {
  let before: Intervention | null = null
  const after = await updateRecord(ctx, ctx.db.interventions, InterventionSchema, id, (cur) => {
    if (!isTrial(cur)) throw new RepoError('state', 'This change is already decided.')
    before = cur
    const now = ctx.clock.now()
    if (r.action === 'extend') return { reviewOn: addDays(localDateOf(now, ctx.clock.timeZone()), r.extendDays ?? 28), decidedAt: now }
    return r.action === 'keep' ? { outcome: r.outcome, reviewOn: null, decidedAt: now } : { status: 'completed' as const, outcome: r.outcome, decidedAt: now }
  }, { entity: 'intervention', summary: `Reviewed (${r.outcome}): ${r.action}` })
  return { before: before!, after }
}

/** Takes a decision from a moment ago back. */
export function undoDecision(ctx: RepoCtx, { before, after }: TrialDecision): Promise<void> {
  return tx(ctx, [ctx.db.interventions], async () => {
    if (isTrial(before)) await assertFree(ctx, before)
    await updateRecord(ctx, ctx.db.interventions, InterventionSchema, before.id, () => ({ status: before.status, outcome: before.outcome, reviewOn: before.reviewOn, decidedAt: before.decidedAt }), { entity: 'intervention', summary: 'Decision taken back', expectedRev: after.rev })
  })
}

/** One change per lift at a time, or nobody can tell what helped. */
async function assertFree(ctx: RepoCtx, d: Pick<Intervention, 'liftKey' | 'kind'> & { id?: string }): Promise<void> {
  if (d.kind === 'deload') return
  const clash = (await ctx.db.interventions.where('liftKey').equals(d.liftKey).toArray()).find((i) => i.deletedAt === null && i.id !== d.id && isTrial(i))
  if (clash) throw new RepoError('state', `"${clash.title}" is already running for this lift. Finish or stop it first — one change at a time.`)
}

/** Ends a change before its review, or one that was kept. What a review found stays on record. */
export async function stopIntervention(ctx: RepoCtx, id: string): Promise<TrialDecision> {
  let before: Intervention | null = null
  const after = await updateRecord(ctx, ctx.db.interventions, InterventionSchema, id, (cur) => {
    if (cur.status !== 'active') throw new RepoError('state', 'This change has already ended.')
    before = cur
    const now = ctx.clock.now()
    // A lighter week that ends early was lighter until today.
    const cutShort = cur.kind === 'deload' ? { reviewOn: localDateOf(now, ctx.clock.timeZone()) } : {}
    return { status: isKept(cur) ? ('completed' as const) : ('abandoned' as const), decidedAt: now, ...cutShort }
  }, { entity: 'intervention', summary: 'Stopped' })
  return { before: before!, after }
}

/** Takes back every "no" to a change for this lift, so all of them can be suggested again. */
export function takeBackRejected(ctx: RepoCtx, liftKey: Intervention['liftKey']): Promise<void> {
  return tx(ctx, [ctx.db.interventions], async () => {
    const now = ctx.clock.now()
    const said = (await listInterventions(ctx.db)).filter((i) => i.status === 'rejected' && i.liftKey === liftKey)
    for (const i of said) {
      await ctx.db.interventions.put({ ...i, deletedAt: now, rev: i.rev + 1, updatedAt: now })
      await writeAudit(ctx, { entity: 'intervention', entityId: i.id, action: 'restore', summary: `Allowed again: ${i.title}` })
    }
  })
}

/** Takes back a yes or a no from a moment ago, as if it was never said. */
export async function undoIntervention(ctx: RepoCtx, id: string): Promise<void> {
  await updateRecord(ctx, ctx.db.interventions, InterventionSchema, id, (cur) => {
    if (cur.status !== 'active' && cur.status !== 'rejected') throw new RepoError('state', 'This change is already finished.')
    return { deletedAt: ctx.clock.now() }
  }, { entity: 'intervention', summary: 'Taken back' })
}

/** A planned deload week for every lift: the plateau engine does not judge sessions inside it. */
export function planDeload(ctx: RepoCtx, days = 7): Promise<Intervention> {
  return create(
    ctx,
    { liftKey: 'all', kind: 'deload', title: days === 7 ? 'Lighter week' : `Lighter training for ${days} days`, hypothesis: null, evidenceIds: [], exerciseId: null, reviewDays: days, test: 'Return to normal training; the next workouts should match or beat recent bests.', analysisStatus: null },
    'active',
  )
}

/** Lighter weeks the athlete asked for, with the last day of each. Normal training is back on the review day. */
export function deloadWindows(list: readonly Intervention[]): { from: LocalDate; to: LocalDate }[] {
  return list
    .filter((i) => i.kind === 'deload' && i.status !== 'rejected')
    .map((i) => ({ from: i.startedOn, to: i.reviewOn ? addDays(i.reviewOn, -1) : i.startedOn }))
    .filter((w) => w.from <= w.to)
}

/**
 * Plateau interventions and planned deloads. Accepting creates an active, reviewable change;
 * rejecting stores only a preference record (no training data changes). Completing records the
 * outcome the athlete reports. Every write is audited.
 */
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
    if (status === 'active') {
      const clash = (await ctx.db.interventions.where('liftKey').equals(d.liftKey).toArray()).find((i) => i.deletedAt === null && i.status === 'active' && i.kind !== 'deload' && d.kind !== 'deload')
      if (clash) throw new RepoError('state', `"${clash.title}" is already running for this lift. Finish or stop it first — one change at a time.`)
    }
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

export async function completeIntervention(ctx: RepoCtx, id: string, outcome: NonNullable<Intervention['outcome']>): Promise<Intervention> {
  return updateRecord(ctx, ctx.db.interventions, InterventionSchema, id, (cur) => {
    if (cur.status !== 'active') throw new RepoError('state', 'Only an active change can be completed.')
    return { status: 'completed' as const, outcome, decidedAt: ctx.clock.now() }
  }, { entity: 'intervention', summary: `Completed with outcome ${outcome}` })
}

export async function abandonIntervention(ctx: RepoCtx, id: string): Promise<Intervention> {
  return updateRecord(ctx, ctx.db.interventions, InterventionSchema, id, (cur) => {
    if (cur.status !== 'active') throw new RepoError('state', 'Only an active change can be stopped.')
    return { status: 'abandoned' as const, decidedAt: ctx.clock.now() }
  }, { entity: 'intervention', summary: 'Stopped' })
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
    { liftKey: 'all', kind: 'deload', title: `Deload (${days} days)`, hypothesis: null, evidenceIds: [], exerciseId: null, reviewDays: days, test: 'Return to normal training; the next sessions should match or beat recent bests.', analysisStatus: null },
    'active',
  )
}

/** Deload windows (active or completed) for the engine. */
export function deloadWindows(list: readonly Intervention[]): { from: LocalDate; to: LocalDate }[] {
  return list
    .filter((i) => i.kind === 'deload' && (i.status === 'active' || i.status === 'completed'))
    .map((i) => ({ from: i.startedOn, to: i.reviewOn ?? i.startedOn }))
}

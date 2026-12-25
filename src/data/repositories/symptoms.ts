/**
 * Symptom check-ins and restrictions. Symptom data is privacy-sensitive: never sent anywhere unless
 * the athlete consents to the "symptoms" AI category; check-ins can be permanently deleted.
 */
import { localDateOf } from '../../domain/time/time'
import type { ApexDB } from '../db'
import { RepoError } from '../errors'
import type { RedFlags, Restriction, Symptom } from '../records'
import { baseMeta, tx, updateRecord, validate, writeAudit, type RepoCtx } from '../repo'
import { RestrictionSchema, SymptomSchema } from '../schema'

export const NO_RED_FLAGS: RedFlags = { suddenPop: false, severeWeakness: false, lossOfFunction: false, numbness: false, rapidSwelling: false, worsening: false, systemic: false }

export async function listSymptoms(db: ApexDB): Promise<Symptom[]> {
  return (await db.symptoms.orderBy('at').toArray()).filter((s) => s.deletedAt === null)
}

export type SymptomInput = Pick<Symptom, 'phase' | 'region' | 'side' | 'pain' | 'quality' | 'morningStiffnessMin' | 'redFlags'> & {
  sessionId?: string | null
  exerciseId?: string | null
  note?: string
  at?: number
}

export async function addSymptom(ctx: RepoCtx, input: SymptomInput): Promise<Symptom> {
  const at = input.at ?? ctx.clock.now()
  const tz = ctx.clock.timeZone()
  const rec = validate(SymptomSchema, {
    ...baseMeta(ctx), deletedAt: null, tz, localDate: localDateOf(at, tz), at,
    phase: input.phase, region: input.region, side: input.side, pain: input.pain, quality: input.quality,
    morningStiffnessMin: input.morningStiffnessMin, redFlags: input.redFlags,
    sessionId: input.sessionId ?? null, exerciseId: input.exerciseId ?? null,
    ...(input.note ? { note: input.note } : {}),
  }, 'check-in')
  return tx(ctx, [ctx.db.symptoms], async () => {
    await ctx.db.symptoms.add(rec)
    // Audit without symptom details (privacy): only that a check-in exists.
    await writeAudit(ctx, { entity: 'symptom', entityId: rec.id, action: 'create', summary: 'Logged a check-in' })
    return rec
  })
}

/** Permanently deletes a check-in (privacy control) — not a soft delete. Returns it, so that Undo can put it back. */
export async function deleteSymptomPermanently(ctx: RepoCtx, id: string): Promise<Symptom> {
  return tx(ctx, [ctx.db.symptoms], async () => {
    const s = await ctx.db.symptoms.get(id)
    if (!s) throw new RepoError('not-found', 'Check-in not found.')
    await ctx.db.symptoms.delete(id)
    await writeAudit(ctx, { entity: 'symptom', entityId: id, action: 'purge', summary: 'Permanently deleted a check-in' })
    return s
  })
}

/** Puts back a check-in that was deleted a moment ago. Nothing of it is stored in between. */
export async function putBackSymptom(ctx: RepoCtx, symptom: Symptom): Promise<void> {
  await tx(ctx, [ctx.db.symptoms], async () => {
    await ctx.db.symptoms.put(validate(SymptomSchema, { ...symptom, rev: symptom.rev + 1, updatedAt: ctx.clock.now() }, 'check-in'))
    await writeAudit(ctx, { entity: 'symptom', entityId: symptom.id, action: 'restore', summary: 'Restored a check-in (undo)' })
  })
}

export async function deleteAllSymptoms(ctx: RepoCtx): Promise<number> {
  return tx(ctx, [ctx.db.symptoms], async () => {
    const n = await ctx.db.symptoms.count()
    await ctx.db.symptoms.clear()
    await writeAudit(ctx, { entity: 'symptom', entityId: 'all', action: 'purge', summary: `Permanently deleted ${n} check-ins` })
    return n
  })
}

export async function listRestrictions(db: ApexDB): Promise<Restriction[]> {
  return (await db.restrictions.toArray()).filter((r) => r.deletedAt === null)
}

export type RestrictionInput = Omit<Restriction, 'id' | 'createdAt' | 'updatedAt' | 'rev' | 'source' | 'deletedAt'>

export async function saveRestriction(ctx: RepoCtx, input: RestrictionInput & { id?: string }): Promise<Restriction> {
  if (input.id) {
    const { id, ...rest } = input
    return updateRecord(ctx, ctx.db.restrictions, RestrictionSchema, id, () => rest, { entity: 'restriction', summary: 'Updated restriction' })
  }
  const rec = validate(RestrictionSchema, { ...baseMeta(ctx), deletedAt: null, ...input }, 'restriction')
  return tx(ctx, [ctx.db.restrictions], async () => {
    await ctx.db.restrictions.add(rec)
    await writeAudit(ctx, { entity: 'restriction', entityId: rec.id, action: 'create', summary: `Added ${rec.origin} restriction (${rec.rule})` })
    return rec
  })
}

export async function removeRestriction(ctx: RepoCtx, id: string): Promise<void> {
  await updateRecord(ctx, ctx.db.restrictions, RestrictionSchema, id, () => ({ deletedAt: ctx.clock.now(), active: false }), { entity: 'restriction', summary: 'Removed restriction' })
}

export async function restoreRestriction(ctx: RepoCtx, id: string): Promise<void> {
  await updateRecord(ctx, ctx.db.restrictions, RestrictionSchema, id, () => ({ deletedAt: null, active: true }), { entity: 'restriction', summary: 'Restored restriction (undo)' })
}

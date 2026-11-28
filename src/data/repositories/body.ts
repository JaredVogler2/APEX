import { localDateOf } from '../../domain/time/time'
import { enteredToKg, type EnteredMass } from '../../domain/units/mass'
import type { ApexDB } from '../db'
import type { BodyMetric } from '../records'
import { baseMeta, tx, updateRecord, validate, writeAudit, type RepoCtx } from '../repo'
import { BodyMetricSchema } from '../schema'

export async function listBodyMass(db: ApexDB): Promise<BodyMetric[]> {
  const all = await db.bodyMetrics.orderBy('measuredAt').toArray()
  return all.filter((b) => b.deletedAt === null)
}

export async function addBodyMass(
  ctx: RepoCtx,
  input: {
    entered: EnteredMass
    measuredAt?: number
    context?: BodyMetric['context']
    note?: string
  },
): Promise<BodyMetric> {
  const at = input.measuredAt ?? ctx.clock.now()
  const tz = ctx.clock.timeZone()
  const rec = validate(
    BodyMetricSchema,
    {
      ...baseMeta(ctx),
      deletedAt: null,
      tz,
      localDate: localDateOf(at, tz),
      kind: 'body-mass',
      valueKg: enteredToKg(input.entered),
      entered: input.entered,
      measuredAt: at,
      context: input.context ?? null,
      ...(input.note ? { note: input.note } : {}),
    },
    'body mass',
  )
  return tx(ctx, [ctx.db.bodyMetrics], async () => {
    await ctx.db.bodyMetrics.add(rec)
    await writeAudit(ctx, {
      entity: 'bodyMetric',
      entityId: rec.id,
      action: 'create',
      summary: 'Logged body mass',
    })
    return rec
  })
}

export async function deleteBodyMass(ctx: RepoCtx, id: string): Promise<void> {
  await updateRecord(
    ctx,
    ctx.db.bodyMetrics,
    BodyMetricSchema,
    id,
    () => ({ deletedAt: ctx.clock.now() }),
    {
      entity: 'bodyMetric',
      summary: 'Deleted body mass entry',
    },
  )
}

export async function restoreBodyMass(ctx: RepoCtx, id: string): Promise<void> {
  await updateRecord(ctx, ctx.db.bodyMetrics, BodyMetricSchema, id, () => ({ deletedAt: null }), {
    entity: 'bodyMetric',
    summary: 'Restored body mass entry',
  })
}

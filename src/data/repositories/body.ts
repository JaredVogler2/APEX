import { localDateOf } from '../../domain/time/time'
import { enteredToKg, type EnteredMass } from '../../domain/units/mass'
import type { ApexDB } from '../db'
import { RepoError } from '../errors'
import type { BodyComp, BodyMetric } from '../records'
import { baseMeta, tx, updateRecord, validate, writeAudit, type RepoCtx } from '../repo'
import { BodyCompSchema, BodyMetricSchema } from '../schema'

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

/**
 * Adds imported weigh-ins (already validated and de-duplicated by `planImport`) in one
 * transaction with a single audit entry. The entered value and unit are kept as in the file.
 */
export async function importBodyMass(
  ctx: RepoCtx,
  rows: readonly { at: number; localDate: string; value: number; unit: 'lb' | 'kg' }[],
  source: 'csv' | 'apple-health',
): Promise<number> {
  if (rows.length > 20_000) throw new RepoError('validation', 'Import at most 20,000 weigh-ins at a time.')
  const tz = ctx.clock.timeZone()
  const recs = rows.map((r) =>
    validate(
      BodyMetricSchema,
      {
        ...baseMeta(ctx),
        deletedAt: null,
        tz,
        // The file's own date (date-only rows carry noon UTC, which is another day in UTC+12).
        localDate: r.localDate,
        kind: 'body-mass',
        valueKg: enteredToKg({ value: r.value, unit: r.unit }),
        entered: { value: r.value, unit: r.unit },
        measuredAt: r.at,
        context: null,
        note: source === 'apple-health' ? 'Imported from Apple Health export' : 'Imported from file',
      },
      'body mass',
    ),
  )
  return tx(ctx, [ctx.db.bodyMetrics], async () => {
    await ctx.db.bodyMetrics.bulkAdd(recs)
    await writeAudit(ctx, {
      entity: 'bodyMetric',
      entityId: 'import',
      action: 'import',
      summary: `Imported ${recs.length} weigh-ins (${source === 'apple-health' ? 'Apple Health export' : 'CSV'})`,
    })
    return recs.length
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

// ── Body composition (v3) ────────────────────────────────────────────────────────────────────

export async function listBodyComps(db: ApexDB): Promise<BodyComp[]> {
  const all = await db.bodyComps.orderBy('measuredAt').toArray()
  return all.filter((b) => b.deletedAt === null)
}

export interface BodyCompInput {
  bodyFatPct: number
  method: BodyComp['method']
  /** Weight at the measurement, if known; otherwise FFMI uses the nearest weigh-in. */
  weight: EnteredMass | null
  /** Skeletal muscle mass from a scan or scale, if reported. */
  muscle: EnteredMass | null
  measuredAt?: number
  note?: string
}

export async function addBodyComp(ctx: RepoCtx, input: BodyCompInput): Promise<BodyComp> {
  const at = input.measuredAt ?? ctx.clock.now()
  const tz = ctx.clock.timeZone()
  const rec = validate(
    BodyCompSchema,
    {
      ...baseMeta(ctx),
      deletedAt: null,
      tz,
      localDate: localDateOf(at, tz),
      measuredAt: at,
      bodyFatPct: Math.round(input.bodyFatPct * 10) / 10,
      method: input.method,
      weightKg: input.weight ? enteredToKg(input.weight) : null,
      weightEntered: input.weight,
      muscleMassKg: input.muscle ? enteredToKg(input.muscle) : null,
      muscleEntered: input.muscle,
      ...(input.note ? { note: input.note } : {}),
    },
    'body composition',
  )
  return tx(ctx, [ctx.db.bodyComps], async () => {
    await ctx.db.bodyComps.add(rec)
    await writeAudit(ctx, {
      entity: 'bodyComp',
      entityId: rec.id,
      action: 'create',
      summary: 'Logged body composition',
    })
    return rec
  })
}

export async function deleteBodyComp(ctx: RepoCtx, id: string): Promise<void> {
  await updateRecord(ctx, ctx.db.bodyComps, BodyCompSchema, id, () => ({ deletedAt: ctx.clock.now() }), {
    entity: 'bodyComp',
    summary: 'Deleted body composition entry',
  })
}

export async function restoreBodyComp(ctx: RepoCtx, id: string): Promise<void> {
  await updateRecord(ctx, ctx.db.bodyComps, BodyCompSchema, id, () => ({ deletedAt: null }), {
    entity: 'bodyComp',
    summary: 'Restored body composition entry',
  })
}

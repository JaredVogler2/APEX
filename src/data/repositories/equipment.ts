import type { ApexDB } from '../db'
import type { Equipment } from '../records'
import { baseMeta, tx, updateRecord, validate, writeAudit, type RepoCtx } from '../repo'
import { EquipmentSchema } from '../schema'

export async function listEquipment(
  db: ApexDB,
  opts: { includeDeleted?: boolean } = {},
): Promise<Equipment[]> {
  const all = await db.equipment.toArray()
  return all
    .filter((e) => opts.includeDeleted || e.deletedAt === null)
    .sort((a, b) => a.name.localeCompare(b.name))
}

export type EquipmentInput = Omit<
  Equipment,
  'id' | 'createdAt' | 'updatedAt' | 'rev' | 'source' | 'deletedAt'
>

export async function addEquipment(ctx: RepoCtx, input: EquipmentInput): Promise<Equipment> {
  const rec = validate(
    EquipmentSchema,
    { ...baseMeta(ctx), deletedAt: null, ...input },
    'equipment',
  )
  return tx(ctx, [ctx.db.equipment], async () => {
    await ctx.db.equipment.add(rec)
    await writeAudit(ctx, {
      entity: 'equipment',
      entityId: rec.id,
      action: 'create',
      summary: `Added ${rec.name}`,
    })
    return rec
  })
}

export async function updateEquipment(
  ctx: RepoCtx,
  id: string,
  patch: Partial<EquipmentInput>,
): Promise<Equipment> {
  return updateRecord(ctx, ctx.db.equipment, EquipmentSchema, id, () => patch, {
    entity: 'equipment',
    summary: `Updated ${Object.keys(patch).join(', ')}`,
  })
}

export async function removeEquipment(ctx: RepoCtx, id: string): Promise<void> {
  await updateRecord(
    ctx,
    ctx.db.equipment,
    EquipmentSchema,
    id,
    () => ({ deletedAt: ctx.clock.now() }),
    {
      entity: 'equipment',
      summary: 'Removed equipment',
    },
  )
}

export async function restoreEquipment(ctx: RepoCtx, id: string): Promise<void> {
  await updateRecord(ctx, ctx.db.equipment, EquipmentSchema, id, () => ({ deletedAt: null }), { entity: 'equipment', summary: 'Restored equipment (undo)' })
}

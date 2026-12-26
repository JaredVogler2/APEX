import type { ApexDB } from '../db'
import { RepoError } from '../errors'
import type { SlotDraft, Template } from '../records'
import { baseMeta, tx, updateRecord, validate, writeAudit, type RepoCtx } from '../repo'
import { TemplateSchema } from '../schema'

export async function listTemplates(db: ApexDB): Promise<Template[]> {
  return (await db.templates.toArray())
    .filter((t) => t.deletedAt === null)
    .sort((a, b) => a.name.localeCompare(b.name))
}

export async function saveTemplate(
  ctx: RepoCtx,
  input: { name: string; slots: SlotDraft[]; timeBudgetMin: number | null; note?: string },
): Promise<Template> {
  if (!input.slots.length)
    throw new RepoError('validation', 'A template needs at least one exercise.')
  const rec = validate(
    TemplateSchema,
    {
      ...baseMeta(ctx),
      deletedAt: null,
      name: input.name.trim().slice(0, 200),
      slots: input.slots,
      timeBudgetMin: input.timeBudgetMin,
      ...(input.note ? { note: input.note } : {}),
    },
    'template',
  )
  return tx(ctx, [ctx.db.templates], async () => {
    await ctx.db.templates.add(rec)
    await writeAudit(ctx, {
      entity: 'template',
      entityId: rec.id,
      action: 'create',
      summary: `Saved template ${rec.name}`,
    })
    return rec
  })
}

export async function deleteTemplate(ctx: RepoCtx, id: string): Promise<void> {
  await tx(ctx, [ctx.db.templates], async () => {
    const t = await ctx.db.templates.get(id)
    if (!t) throw new RepoError('not-found', 'Template not found.')
    await ctx.db.templates.put({
      ...t,
      deletedAt: ctx.clock.now(),
      rev: t.rev + 1,
      updatedAt: ctx.clock.now(),
    })
    await writeAudit(ctx, {
      entity: 'template',
      entityId: id,
      action: 'delete',
      summary: `Deleted template ${t.name}`,
    })
  })
}

export async function restoreTemplate(ctx: RepoCtx, id: string): Promise<void> {
  await updateRecord(ctx, ctx.db.templates, TemplateSchema, id, () => ({ deletedAt: null }), { entity: 'template', summary: 'Restored template (undo)' })
}

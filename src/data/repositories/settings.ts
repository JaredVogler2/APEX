import type { ApexDB } from '../db'
import { parseSetting, type SettingDef } from '../settings'
import { RepoError } from '../errors'
import { tx, type RepoCtx } from '../repo'

export async function getSetting<T>(db: ApexDB, d: SettingDef<T>): Promise<T> {
  const row = await db.settings.get(d.key)
  return parseSetting(d, row?.value)
}

export async function setSetting<T>(ctx: RepoCtx, d: SettingDef<T>, value: T): Promise<void> {
  const r = d.schema.safeParse(value)
  if (!r.success) throw new RepoError('validation', `Invalid value for ${d.key}.`)
  await tx(ctx, [ctx.db.settings], async () => {
    await ctx.db.settings.put({ key: d.key, value: r.data, updatedAt: ctx.clock.now() })
  })
}

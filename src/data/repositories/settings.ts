import { localDateOf } from '../../domain/time/time'
import type { ApexDB } from '../db'
import { NOTHING_CHOSEN, parseSetting, SETTINGS, type SettingDef, type Today } from '../settings'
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

/** Changes part of today's choices. Yesterday's are dropped instead of carried over. */
export function changeToday(
  ctx: RepoCtx,
  change: (today: Today) => Partial<Today>,
): Promise<void> {
  const date = localDateOf(ctx.clock.now(), ctx.clock.timeZone())
  return tx(ctx, [ctx.db.settings], async () => {
    const stored = await getSetting(ctx.db, SETTINGS.today)
    const current = stored?.date === date ? stored : NOTHING_CHOSEN
    await setSetting(ctx, SETTINGS.today, { ...current, ...change(current), date, rev: (stored?.rev ?? 0) + 1 })
  })
}

/**
 * Repository primitives: validated, transactional, audited writes.
 */
import type { Table, Transaction } from 'dexie'
import type { z } from 'zod'
import { newId } from '../domain/ids/ids'
import { systemClock, type Clock } from '../domain/time/time'
import type { ApexDB } from './db'
import { RepoError, toRepoError, zodIssues } from './errors'
import type { AuditEvent, Source } from './records'

export type Actor = AuditEvent['actor']

export interface RepoCtx {
  readonly db: ApexDB
  readonly clock: Clock
  readonly actor: Actor
}

export function ctxFor(db: ApexDB, actor: Actor = 'user', clock: Clock = systemClock): RepoCtx {
  return { db, clock, actor }
}

export function sourceFor(ctx: RepoCtx): Source {
  if (ctx.db.mode === 'demo') return 'demo'
  switch (ctx.actor) {
    case 'coach-proposal':
      return 'coach-proposal'
    case 'planner':
      return 'planner'
    case 'import':
      return 'import'
    case 'system':
      return 'system'
    default:
      return 'user'
  }
}

export function baseMeta(ctx: RepoCtx, source: Source = sourceFor(ctx)) {
  const now = ctx.clock.now()
  return { id: newId(), createdAt: now, updatedAt: now, source, rev: 1 }
}

export function validate<S extends z.ZodType>(schema: S, value: unknown, what: string): z.infer<S> {
  const r = schema.safeParse(value)
  if (!r.success) throw new RepoError('validation', `Invalid ${what}.`, zodIssues(r.error))
  return r.data
}

/** Compact, credential-free audit snapshot (drops long free text). */
export function auditSnapshot(v: unknown): unknown {
  if (v === null || typeof v !== 'object') return v
  const out: Record<string, unknown> = {}
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val === 'string' && val.length > 120) out[k] = `${val.slice(0, 117)}…`
    else if (Array.isArray(val) && val.length > 20) out[k] = `[${val.length} items]`
    else out[k] = val
  }
  return out
}

export async function writeAudit(
  ctx: RepoCtx,
  ev: Omit<AuditEvent, 'id' | 'at' | 'actor'> & { actor?: Actor },
): Promise<void> {
  const event: AuditEvent = {
    id: newId(),
    at: ctx.clock.now(),
    actor: ev.actor ?? ctx.actor,
    entity: ev.entity,
    entityId: ev.entityId,
    action: ev.action,
    summary: ev.summary.slice(0, 300),
    ...(ev.before !== undefined ? { before: auditSnapshot(ev.before) } : {}),
    ...(ev.after !== undefined ? { after: auditSnapshot(ev.after) } : {}),
  }
  await ctx.db.auditEvents.add(event)
}

/** Runs fn inside a read-write transaction over the given tables plus auditEvents. */
export async function tx<T>(
  ctx: RepoCtx,
  tables: Table[],
  fn: (t: Transaction) => Promise<T>,
): Promise<T> {
  try {
    return await ctx.db.transaction('rw', [...tables, ctx.db.auditEvents], fn)
  } catch (e) {
    throw toRepoError(e)
  }
}

/**
 * Optimistic-concurrency update: re-reads the record inside the transaction, verifies `rev` when
 * expected, applies a patch, validates the result and audits the change.
 */
export async function updateRecord<S extends z.ZodType>(
  ctx: RepoCtx,
  table: Table,
  schema: S,
  id: string,
  patch: (current: z.infer<S>) => Partial<z.infer<S>>,
  opts: { entity: string; summary: string; expectedRev?: number },
): Promise<z.infer<S>> {
  return tx(ctx, [table], async () => {
    const current = (await table.get(id)) as z.infer<S> | undefined
    if (!current) throw new RepoError('not-found', `${opts.entity} not found.`)
    const cur = current as unknown as { rev: number }
    if (opts.expectedRev !== undefined && cur.rev !== opts.expectedRev) {
      throw new RepoError(
        'conflict',
        'This record changed in another tab or session. Review the latest version and try again.',
      )
    }
    const next = validate(
      schema,
      { ...current, ...patch(current), id, rev: cur.rev + 1, updatedAt: ctx.clock.now() },
      opts.entity,
    )
    await table.put(next)
    await writeAudit(ctx, {
      entity: opts.entity,
      entityId: id,
      action: 'update',
      summary: opts.summary,
      before: current,
      after: next,
    })
    return next
  })
}

/**
 * Coach conversations and athlete-controlled memory (v6). Local only. Audit entries never copy
 * conversation or memory text. Deleting a conversation deletes its messages permanently.
 */
import type { ApexDB } from '../db'
import { RepoError } from '../errors'
import type { CoachMemory, CoachMessage, CoachThread } from '../records'
import { baseMeta, tx, validate, writeAudit, type RepoCtx } from '../repo'
import { CoachMemorySchema, CoachMessageSchema, CoachThreadSchema } from '../schema'

export async function listThreads(db: ApexDB): Promise<CoachThread[]> {
  return (await db.coachThreads.orderBy('updatedAt').reverse().toArray()).slice(0, 200)
}

export async function listMessages(db: ApexDB, threadId: string): Promise<CoachMessage[]> {
  return (await db.coachMessages.where('threadId').equals(threadId).toArray()).sort(
    (a, b) => a.createdAt - b.createdAt,
  )
}

export async function startThread(
  ctx: RepoCtx,
  input: { title: string; intentId: string },
): Promise<CoachThread> {
  const rec = validate(
    CoachThreadSchema,
    {
      ...baseMeta(ctx),
      title: input.title.trim().slice(0, 120) || 'Conversation',
      intentId: input.intentId,
    },
    'conversation',
  )
  return tx(ctx, [ctx.db.coachThreads], async () => {
    await ctx.db.coachThreads.add(rec)
    await writeAudit(ctx, {
      entity: 'coachThread',
      entityId: rec.id,
      action: 'create',
      summary: 'Coach conversation started',
    })
    return rec
  })
}

export type NewMessage = Pick<
  CoachMessage,
  | 'threadId'
  | 'role'
  | 'text'
  | 'intent'
  | 'answer'
  | 'answerSource'
  | 'sharedCategories'
  | 'model'
  | 'costUsd'
  | 'evidence'
  | 'proposals'
  | 'unverified'
  | 'error'
>

export async function addMessage(ctx: RepoCtx, input: NewMessage): Promise<CoachMessage> {
  const rec = validate(CoachMessageSchema, { ...baseMeta(ctx), ...input }, 'coach message')
  return tx(ctx, [ctx.db.coachThreads, ctx.db.coachMessages], async () => {
    const thread = await ctx.db.coachThreads.get(input.threadId)
    if (!thread) throw new RepoError('reference', 'Conversation not found.')
    await ctx.db.coachMessages.add(rec)
    await ctx.db.coachThreads.put({ ...thread, updatedAt: rec.createdAt, rev: thread.rev + 1 })
    return rec
  })
}

/** Records an accept/reject decision on a proposal (the change itself is audited where it is made). */
export async function updateMessageProposals(
  ctx: RepoCtx,
  messageId: string,
  proposals: unknown[],
  summary: string,
): Promise<void> {
  await tx(ctx, [ctx.db.coachMessages], async () => {
    const m = await ctx.db.coachMessages.get(messageId)
    if (!m) throw new RepoError('reference', 'Message not found.')
    const next = validate(
      CoachMessageSchema,
      { ...m, proposals, updatedAt: ctx.clock.now(), rev: m.rev + 1 },
      'coach message',
    )
    await ctx.db.coachMessages.put(next)
    await writeAudit(ctx, {
      entity: 'coachMessage',
      entityId: messageId,
      action: 'update',
      summary: summary.slice(0, 200),
    })
  })
}

export async function deleteThread(ctx: RepoCtx, threadId: string): Promise<number> {
  return tx(ctx, [ctx.db.coachThreads, ctx.db.coachMessages], async () => {
    const n = await ctx.db.coachMessages.where('threadId').equals(threadId).delete()
    await ctx.db.coachThreads.delete(threadId)
    await writeAudit(ctx, {
      entity: 'coachThread',
      entityId: threadId,
      action: 'delete',
      summary: `Coach conversation deleted (${n} messages)`,
    })
    return n
  })
}

export async function listMemories(db: ApexDB): Promise<CoachMemory[]> {
  return (await db.coachMemories.orderBy('updatedAt').reverse().toArray()).slice(0, 100)
}

export async function addMemory(
  ctx: RepoCtx,
  input: { kind: CoachMemory['kind']; text: string },
): Promise<CoachMemory> {
  const rec = validate(
    CoachMemorySchema,
    { ...baseMeta(ctx), kind: input.kind, text: input.text.trim() },
    'memory',
  )
  return tx(ctx, [ctx.db.coachMemories], async () => {
    if ((await ctx.db.coachMemories.count()) >= 100)
      throw new RepoError('validation', 'Up to 100 memories. Delete some first.')
    await ctx.db.coachMemories.add(rec)
    await writeAudit(ctx, {
      entity: 'coachMemory',
      entityId: rec.id,
      action: 'create',
      summary: 'Memory added',
    })
    return rec
  })
}

export async function updateMemory(ctx: RepoCtx, id: string, text: string): Promise<CoachMemory> {
  return tx(ctx, [ctx.db.coachMemories], async () => {
    const m = await ctx.db.coachMemories.get(id)
    if (!m) throw new RepoError('reference', 'Memory not found.')
    const next = validate(
      CoachMemorySchema,
      { ...m, text: text.trim(), updatedAt: ctx.clock.now(), rev: m.rev + 1 },
      'memory',
    )
    await ctx.db.coachMemories.put(next)
    await writeAudit(ctx, {
      entity: 'coachMemory',
      entityId: id,
      action: 'update',
      summary: 'Memory edited',
    })
    return next
  })
}

export async function deleteMemory(ctx: RepoCtx, id: string): Promise<void> {
  await tx(ctx, [ctx.db.coachMemories], async () => {
    await ctx.db.coachMemories.delete(id)
    await writeAudit(ctx, {
      entity: 'coachMemory',
      entityId: id,
      action: 'delete',
      summary: 'Memory deleted',
    })
  })
}

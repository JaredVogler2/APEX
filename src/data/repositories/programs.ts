/**
 * Weekly programs. Starting or changing a plan supersedes the current version and keeps it in
 * history (version, parentId), so planned vs actual can always be compared against the plan that
 * was in force. Every write is audited.
 */
import { localDateOf } from '../../domain/time/time'
import { templateById } from '../../domain/planner/templates'
import type { ApexDB } from '../db'
import { RepoError } from '../errors'
import type { Program } from '../records'
import { baseMeta, tx, validate, writeAudit, type RepoCtx } from '../repo'
import { ProgramSchema } from '../schema'

export async function listPrograms(db: ApexDB): Promise<Program[]> {
  return (await db.programs.orderBy('startedOn').toArray()).filter((p) => p.deletedAt === null)
}

export async function getActiveProgram(db: ApexDB): Promise<Program | null> {
  return (await db.programs.where('status').equals('active').toArray()).find((p) => p.deletedAt === null) ?? null
}

export interface ProgramInput {
  templateId: string
  minutesPerSession: number
  changeNote?: string | null
  createdBy?: Program['createdBy']
}

/** The record for a new plan version. Onboarding adds it in its own transaction. */
export function programRecord(ctx: RepoCtx, input: ProgramInput, current: Program | null): Program {
  const tpl = templateById(input.templateId)
  if (!tpl) throw new RepoError('validation', 'Unknown program template.')
  return validate(
    ProgramSchema,
    {
      ...baseMeta(ctx, input.createdBy === 'coach-proposal' ? 'coach-proposal' : undefined),
      deletedAt: null,
      templateId: tpl.id,
      name: tpl.name,
      daysPerWeek: tpl.daysPerWeek,
      minutesPerSession: Math.round(input.minutesPerSession),
      startedOn: localDateOf(ctx.clock.now(), ctx.clock.timeZone()),
      status: 'active',
      version: (current?.version ?? 0) + 1,
      parentId: current?.id ?? null,
      createdBy: input.createdBy ?? 'user',
      changeNote: input.changeNote ?? null,
    },
    'program',
  )
}

export async function startProgram(ctx: RepoCtx, input: ProgramInput): Promise<Program> {
  const { db } = ctx
  return tx(ctx, [db.programs], async () => {
    const current = await getActiveProgram(db)
    const rec = programRecord(ctx, input, current)
    if (current) {
      await db.programs.put({ ...current, status: 'superseded', rev: current.rev + 1, updatedAt: ctx.clock.now() })
      await writeAudit(ctx, { entity: 'program', entityId: current.id, action: 'update', summary: `Superseded by version ${rec.version}` })
    }
    await db.programs.add(rec)
    await writeAudit(ctx, { entity: 'program', entityId: rec.id, action: 'create', summary: `Started ${rec.name} (v${rec.version})` })
    return rec
  })
}

export async function archiveProgram(ctx: RepoCtx, id: string): Promise<void> {
  const { db } = ctx
  await tx(ctx, [db.programs], async () => {
    const p = await db.programs.get(id)
    if (!p || p.deletedAt !== null) throw new RepoError('not-found', 'Program not found.')
    await db.programs.put({ ...p, status: 'archived', rev: p.rev + 1, updatedAt: ctx.clock.now() })
    await writeAudit(ctx, { entity: 'program', entityId: id, action: 'update', summary: 'Archived program' })
  })
}

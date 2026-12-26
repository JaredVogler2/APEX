/**
 * Weekly programs. Another plan supersedes the current version and keeps it in history (version,
 * parentId), so planned vs actual can always be compared against the plan that was in force. Other
 * minutes for the same plan change it in place: the block goes on where it was. Every write is audited.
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

const newestFirst = (a: Program, b: Program) =>
  b.startedOn.localeCompare(a.startedOn) || b.createdAt - a.createdAt || b.version - a.version || a.id.localeCompare(b.id)
const running = (programs: readonly Program[]) => programs.filter((p) => p.status === 'active' && p.deletedAt === null).sort(newestFirst)

/** The plan in force: the newest, should two say they are. */
export const activeProgram = (programs: readonly Program[]): Program | null => running(programs)[0] ?? null

const runningPrograms = async (db: ApexDB) => running(await db.programs.where('status').equals('active').toArray())
export const getActiveProgram = async (db: ApexDB): Promise<Program | null> => (await runningPrograms(db))[0] ?? null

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
    const [current = null, ...others] = await runningPrograms(db)
    if (current?.templateId === input.templateId) {
      for (const p of others) await supersede(ctx, p, current)
      return setMinutes(ctx, current, input.minutesPerSession, input.changeNote)
    }
    const rec = programRecord(ctx, input, current)
    for (const p of current ? [current, ...others] : []) await supersede(ctx, p, rec)
    await db.programs.add(rec)
    await writeAudit(ctx, { entity: 'program', entityId: rec.id, action: 'create', summary: `Started ${rec.name} (v${rec.version})` })
    return rec
  })
}

async function supersede(ctx: RepoCtx, old: Program, by: Program): Promise<void> {
  await ctx.db.programs.put({ ...old, status: 'superseded', rev: old.rev + 1, updatedAt: ctx.clock.now() })
  await writeAudit(ctx, { entity: 'program', entityId: old.id, action: 'update', summary: `Superseded by ${by.name} (v${by.version})` })
}

/**
 * After a restore two plans can be in force: the one set up on this device and the one in the
 * backup. The plan trained last goes on; without workouts, the newest. The same weekly plan twice is
 * one block: it counts from the earlier start, with the workouts of both. Null when there was
 * nothing to settle. Runs inside the restore's transaction.
 */
export async function keepOneProgram(ctx: RepoCtx): Promise<Program | null> {
  const { db } = ctx
  const plans = await runningPrograms(db)
  if (plans.length < 2) return null
  const workouts = (await db.sessions.toArray()).filter((s) => s.programId !== null && s.deletedAt === null && s.status !== 'abandoned')
  const trained = (p: Program) => Math.max(0, ...workouts.filter((s) => s.programId === p.id).map((s) => s.startedAt))
  const last = plans.toSorted((a, b) => trained(b) - trained(a) || newestFirst(a, b))[0]!
  const twins = plans.filter((p) => p.templateId === last.templateId)
  const first = twins.at(-1)!
  const now = ctx.clock.now()
  const kept: Program = first.id === last.id ? last : { ...first, minutesPerSession: last.minutesPerSession, rev: first.rev + 1, updatedAt: now }
  await db.programs.put(kept)
  const joined = new Set(twins.map((p) => p.id))
  for (const s of workouts) if (s.programId !== kept.id && joined.has(s.programId!)) await db.sessions.put({ ...s, programId: kept.id, rev: s.rev + 1, updatedAt: now })
  for (const p of plans) if (p.id !== kept.id) await supersede(ctx, p, kept)
  return kept
}

async function setMinutes(ctx: RepoCtx, current: Program, minutes: number, changeNote: string | null = current.changeNote): Promise<Program> {
  const rec = validate(ProgramSchema, { ...current, minutesPerSession: Math.round(minutes), changeNote, rev: current.rev + 1, updatedAt: ctx.clock.now() }, 'program')
  await ctx.db.programs.put(rec)
  await writeAudit(ctx, { entity: 'program', entityId: rec.id, action: 'update', summary: `Workouts of ${current.minutesPerSession} min changed to ${rec.minutesPerSession} min` })
  return rec
}

/** Takes a plan change back. `before` is the plan as it was then, null when there was none. */
export async function undoProgram(ctx: RepoCtx, id: string, before: Program | null): Promise<void> {
  const { db } = ctx
  await tx(ctx, [db.programs], async () => {
    const current = await getActiveProgram(db)
    if (current?.id !== id) throw new RepoError('state', 'Your plan has changed again since. Pick the one you want under Change plan.')
    if (before?.id === id) {
      await setMinutes(ctx, current, before.minutesPerSession, before.changeNote)
      return
    }
    const now = ctx.clock.now()
    await db.programs.put({ ...current, status: 'superseded', deletedAt: now, rev: current.rev + 1, updatedAt: now })
    await writeAudit(ctx, { entity: 'program', entityId: id, action: 'delete', summary: `Took back ${current.name} (v${current.version})` })
    const old = before && (await db.programs.get(before.id))
    if (!old) return
    await db.programs.put({ ...old, status: 'active', rev: old.rev + 1, updatedAt: now })
    await writeAudit(ctx, { entity: 'program', entityId: old.id, action: 'restore', summary: `Back to ${old.name} (v${old.version})` })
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

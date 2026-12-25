import { newId } from '../../domain/ids/ids'
import type { ApexDB } from '../db'
import type { CustomExercise, ExercisePref } from '../records'
import { RepoError } from '../errors'
import { tx, validate, writeAudit, type RepoCtx } from '../repo'
import { CustomExerciseSchema, ExercisePrefSchema } from '../schema'
import { getExercise } from '../../domain/catalog/catalog'

export async function listCustomExercises(
  db: ApexDB,
  opts: { includeDeleted?: boolean } = {},
): Promise<CustomExercise[]> {
  return (await db.exercises.toArray()).filter((e) => opts.includeDeleted || e.deletedAt === null)
}

export type CustomExerciseInput = Omit<
  CustomExercise,
  'id' | 'createdAt' | 'updatedAt' | 'rev' | 'deletedAt' | 'source' | 'provenance'
> & { id?: string }

export async function saveCustomExercise(
  ctx: RepoCtx,
  input: CustomExerciseInput,
): Promise<CustomExercise> {
  const now = ctx.clock.now()
  const id = input.id ?? `custom-${newId()}`
  if (!input.id && getExercise(id))
    throw new RepoError('conflict', 'That exercise id already exists.')
  return tx(ctx, [ctx.db.exercises], async () => {
    const existing = input.id ? await ctx.db.exercises.get(input.id) : undefined
    if (input.id && !existing) throw new RepoError('not-found', 'Custom exercise not found.')
    const rec = validate(
      CustomExerciseSchema,
      {
        ...input,
        id,
        source: 'custom',
        provenance: {
          sources: [],
          reviewed: new Date(now).toISOString().slice(0, 10),
          uncertainty: 'User-defined exercise; metadata entered by the athlete.',
        },
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        rev: (existing?.rev ?? 0) + 1,
        deletedAt: null,
      },
      'exercise',
    )
    await ctx.db.exercises.put(rec)
    await writeAudit(ctx, {
      entity: 'exercise',
      entityId: id,
      action: existing ? 'update' : 'create',
      summary: `${existing ? 'Updated' : 'Created'} custom exercise ${rec.name}`,
    })
    return rec
  })
}

/** Soft delete: sets that reference the exercise stay valid (it is shown as deleted). */
export async function deleteCustomExercise(ctx: RepoCtx, id: string): Promise<void> {
  await tx(ctx, [ctx.db.exercises], async () => {
    const e = await ctx.db.exercises.get(id)
    if (!e) throw new RepoError('not-found', 'Custom exercise not found.')
    await ctx.db.exercises.put({
      ...e,
      deletedAt: ctx.clock.now(),
      deprecated: true,
      updatedAt: ctx.clock.now(),
      rev: e.rev + 1,
    })
    await writeAudit(ctx, {
      entity: 'exercise',
      entityId: id,
      action: 'delete',
      summary: `Deleted custom exercise ${e.name}`,
    })
  })
}

export async function restoreCustomExercise(ctx: RepoCtx, id: string): Promise<void> {
  await tx(ctx, [ctx.db.exercises], async () => {
    const e = await ctx.db.exercises.get(id)
    if (!e) throw new RepoError('not-found', 'Custom exercise not found.')
    if (e.deletedAt === null) return
    const { deprecated: _deprecated, ...rest } = e
    void _deprecated
    await ctx.db.exercises.put({ ...rest, deletedAt: null, updatedAt: ctx.clock.now(), rev: e.rev + 1 })
    await writeAudit(ctx, {
      entity: 'exercise',
      entityId: id,
      action: 'restore',
      summary: `Restored custom exercise ${e.name}`,
    })
  })
}

export async function listPrefs(db: ApexDB): Promise<ExercisePref[]> {
  return db.exercisePrefs.toArray()
}

async function setPref(ctx: RepoCtx, exerciseId: string, change: Partial<Pick<ExercisePref, 'favorite' | 'hidden'>>): Promise<void> {
  await tx(ctx, [ctx.db.exercisePrefs], async () => {
    const cur = await ctx.db.exercisePrefs.get(exerciseId)
    const rec = validate(
      ExercisePrefSchema,
      {
        id: exerciseId,
        favorite: cur?.favorite ?? false,
        hidden: cur?.hidden ?? false,
        lastUsedAt: cur?.lastUsedAt ?? null,
        updatedAt: ctx.clock.now(),
        ...(cur?.note ? { note: cur.note } : {}),
        ...change,
      },
      'preference',
    )
    await ctx.db.exercisePrefs.put(rec)
  })
}

export const setFavorite = (ctx: RepoCtx, exerciseId: string, favorite: boolean): Promise<void> =>
  setPref(ctx, exerciseId, { favorite })

/** A hidden exercise is never planned or suggested. It stays in the library and in the log. */
export const setHidden = (ctx: RepoCtx, exerciseId: string, hidden: boolean): Promise<void> =>
  setPref(ctx, exerciseId, { hidden })

export async function touchExercise(ctx: RepoCtx, exerciseId: string): Promise<void> {
  const cur = await ctx.db.exercisePrefs.get(exerciseId)
  await ctx.db.exercisePrefs.put({
    id: exerciseId,
    favorite: cur?.favorite ?? false,
    hidden: cur?.hidden ?? false,
    lastUsedAt: ctx.clock.now(),
    updatedAt: ctx.clock.now(),
    ...(cur?.note ? { note: cur.note } : {}),
  })
}

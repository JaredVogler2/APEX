import { afterEach, describe, expect, it } from 'vitest'
import { onboardedDb } from '../../test/fixtures'
import { allExercises, exerciseName, getExercise, offeredExercise, setCustomExercises } from '../../domain/catalog/catalog'
import type { CatalogExercise } from '../../domain/catalog/types'
import { defaultPrescription } from '../../domain/session/drafts'
import { deleteCustomExercise, listCustomExercises, restoreCustomExercise, saveCustomExercise } from './exercises'
import { acceptPlanEdit } from './planEdits'
import { startSession } from './sessions'

/** What every screen does on start: register the athlete's own exercises, deleted ones too. */
const register = async (db: Parameters<typeof listCustomExercises>[0]) =>
  setCustomExercises((await listCustomExercises(db, { includeDeleted: true })) as unknown as CatalogExercise[])

async function withOwn() {
  const env = await onboardedDb()
  const { id: _id, source: _source, provenance: _provenance, ...row } = getExercise('barbell-row')!
  const own = await saveCustomExercise(env.ctx, { ...(row as unknown as Parameters<typeof saveCustomExercise>[1]), name: 'My row' })
  await register(env.db)
  return { ...env, own }
}

describe('the athlete’s own exercises', () => {
  afterEach(() => setCustomExercises([]))

  it('keep their name after being deleted, but are no longer offered or planned', async () => {
    const { db, ctx, own } = await withOwn()
    expect(offeredExercise(own.id)?.name).toBe('My row')
    await deleteCustomExercise(ctx, own.id)
    await register(db)
    expect(exerciseName(own.id)).toBe('My row')
    expect(offeredExercise(own.id)).toBeUndefined()
    expect(allExercises().some((e) => e.id === own.id)).toBe(false)
    await expect(acceptPlanEdit(ctx, { kind: 'add', exerciseId: own.id, purpose: 'preference', origin: 'athlete', title: 'My row', reason: '' }, 'apex-3')).rejects.toMatchObject({ userMessage: 'That exercise is not in your library.' })
    // A workout from before can still be done again.
    const again = await startSession(ctx, {
      kind: 'repeat',
      title: 'Again',
      timeBudgetMin: 50,
      slots: [{ exerciseId: own.id, equipmentId: null, role: 'accessory', prescription: defaultPrescription(getExercise(own.id)!), supersetGroup: null }],
    })
    expect(again.status).toBe('in-progress')
  })

  it('come back as they were', async () => {
    const { db, ctx, own } = await withOwn()
    await deleteCustomExercise(ctx, own.id)
    await restoreCustomExercise(ctx, own.id)
    await register(db)
    expect(offeredExercise(own.id)?.name).toBe('My row')
    const back = (await listCustomExercises(db))[0]!
    expect({ ...back, rev: own.rev, updatedAt: own.updatedAt }).toEqual(own)
  })
})

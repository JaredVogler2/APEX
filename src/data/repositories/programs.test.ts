import { describe, expect, it } from 'vitest'
import { testCtx, testDb } from '../../test/fixtures'
import { archiveProgram, getActiveProgram, listPrograms, startProgram } from './programs'

describe('programs repository', () => {
  it('changing the plan supersedes the old version and keeps history', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const v1 = await startProgram(ctx, { templateId: 'apex-3', minutesPerSession: 50 })
    expect(v1).toMatchObject({ version: 1, parentId: null, status: 'active', daysPerWeek: 3 })
    const v2 = await startProgram(ctx, { templateId: 'apex-4', minutesPerSession: 60, changeNote: 'Four days now' })
    expect(v2).toMatchObject({ version: 2, parentId: v1.id, status: 'active', daysPerWeek: 4 })
    expect((await getActiveProgram(db))?.id).toBe(v2.id)
    const all = await listPrograms(db)
    expect(all.map((p) => [p.version, p.status])).toEqual([[1, 'superseded'], [2, 'active']])
    await archiveProgram(ctx, v2.id)
    expect(await getActiveProgram(db)).toBeNull()
    await expect(startProgram(ctx, { templateId: 'nope', minutesPerSession: 50 })).rejects.toMatchObject({ code: 'validation' })
  })
})

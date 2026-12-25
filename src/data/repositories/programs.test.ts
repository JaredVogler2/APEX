import { describe, expect, it } from 'vitest'
import { testCtx, testDb } from '../../test/fixtures'
import { archiveProgram, getActiveProgram, listPrograms, startProgram, undoProgram } from './programs'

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

  it('other minutes for the same plan change it in place, so its weeks go on', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const plan = await startProgram(ctx, { templateId: 'apex-3', minutesPerSession: 50 })
    const longer = await startProgram(ctx, { templateId: 'apex-3', minutesPerSession: 60 })
    expect(longer).toMatchObject({ id: plan.id, version: 1, startedOn: plan.startedOn, minutesPerSession: 60, rev: plan.rev + 1 })
    expect(await listPrograms(db)).toHaveLength(1)
    const audit = await db.auditEvents.where('[entity+entityId]').equals(['program', plan.id]).toArray()
    expect(audit.map((x) => x.summary).at(-1)).toMatch(/60/)
    await undoProgram(ctx, longer.id, plan)
    expect((await getActiveProgram(db))!.minutesPerSession).toBe(50)
  })

  it('undo puts the plan before it back, or none when there was none', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const first = await startProgram(ctx, { templateId: 'apex-3', minutesPerSession: 50 })
    const second = await startProgram(ctx, { templateId: 'apex-4', minutesPerSession: 50 })
    await undoProgram(ctx, second.id, first)
    expect(await getActiveProgram(db)).toMatchObject({ id: first.id, status: 'active' })
    await undoProgram(ctx, first.id, null)
    expect(await getActiveProgram(db)).toBeNull()
  })

  it('undo does not touch a plan that was changed again since', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const first = await startProgram(ctx, { templateId: 'apex-3', minutesPerSession: 50 })
    const second = await startProgram(ctx, { templateId: 'apex-4', minutesPerSession: 50 })
    const third = await startProgram(ctx, { templateId: 'apex-5', minutesPerSession: 50 })
    await expect(undoProgram(ctx, second.id, first)).rejects.toMatchObject({ code: 'state' })
    expect((await getActiveProgram(db))!.id).toBe(third.id)
  })
})

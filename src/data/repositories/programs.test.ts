import { describe, expect, it } from 'vitest'
import { fixedClock, testCtx, testDb } from '../../test/fixtures'
import { activeProgram, archiveProgram, getActiveProgram, keepOneProgram, listPrograms, programRecord, startProgram, undoProgram } from './programs'
import { endSession, logSet, sessionBundle, startSession } from './sessions'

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

  describe('two plans in force, after restoring a backup on a device that was already set up', () => {
    const DAY = 86_400_000
    /** The plan of an old phone, trained `workouts` times, and the one set up on a new phone ten weeks later. */
    async function restored(templates: readonly [string, string], workouts: readonly [number, number]) {
      const db = testDb()
      const clock = fixedClock()
      const ctx = testCtx(db, clock)
      const [old, fresh] = [
        await startProgram(ctx, { templateId: templates[0], minutesPerSession: 50 }),
        programRecord({ ...ctx, clock: fixedClock(clock.now() + 70 * DAY) }, { templateId: templates[1], minutesPerSession: 60 }, null),
      ]
      await db.programs.add(fresh)
      for (const [i, plan] of [old, fresh].entries())
        for (let n = 0; n < workouts[i]!; n++) {
          clock.advance(DAY)
          const s = await startSession(ctx, { kind: 'generated', title: 'Workout', timeBudgetMin: 50, programId: plan.id, dayKey: 'A', slots: [{ exerciseId: 'bench-press', equipmentId: null, role: 'main', supersetGroup: null, prescription: [{ setType: 'working', side: 'both', targetReps: 5, targetRepsMax: null, targetLoadKg: 100, targetRir: 2, targetDurationSec: null, restSec: 120, tempo: null }], rationale: '' }] })
          const slot = (await sessionBundle(db, s.id))!.slots[0]!
          await logSet(ctx, { opId: `op-${plan.id}-${n}`, sessionId: s.id, slotId: slot.id, exerciseId: 'bench-press', equipmentId: null, setType: 'working', side: 'both', entered: { value: 100, unit: 'kg' }, reps: 5, durationSec: null, durationMeasured: false, rir: 2, rpe: null, restAfterSec: null })
          await endSession(ctx, s.id, { reason: 'completed' })
        }
      return { db, ctx, old, fresh }
    }
    const inForce = async (db: Awaited<ReturnType<typeof restored>>['db']) => (await listPrograms(db)).filter((p) => p.status === 'active').map((p) => p.id)

    it('the plan with workouts goes on, not the one from setup', async () => {
      const { db, ctx, old } = await restored(['apex-4', 'apex-3'], [2, 0])
      expect(await keepOneProgram(ctx)).toMatchObject({ id: old.id, minutesPerSession: 50 })
      expect(await inForce(db)).toEqual([old.id])
    })

    it('without workouts on either side, the newest goes on', async () => {
      const { db, ctx, fresh } = await restored(['apex-4', 'apex-3'], [0, 0])
      await keepOneProgram(ctx)
      expect(await inForce(db)).toEqual([fresh.id])
    })

    it('the plan trained last goes on when both were trained', async () => {
      const { db, ctx, fresh } = await restored(['apex-4', 'apex-3'], [2, 1])
      await keepOneProgram(ctx)
      expect(await inForce(db)).toEqual([fresh.id])
      expect((await db.sessions.toArray()).filter((s) => s.programId === fresh.id)).toHaveLength(1)
    })

    it('the same plan on both is one block, with the workouts of both', async () => {
      const { db, ctx, old } = await restored(['apex-3', 'apex-3'], [2, 1])
      expect(await keepOneProgram(ctx)).toMatchObject({ id: old.id, startedOn: old.startedOn, minutesPerSession: 60 })
      expect(await inForce(db)).toEqual([old.id])
      expect((await db.sessions.toArray()).every((s) => s.programId === old.id)).toBe(true)
    })

    it('nothing happens with one plan, and another plan ends them all', async () => {
      const { db, ctx, fresh } = await restored(['apex-4', 'apex-3'], [0, 0])
      // Left behind by an earlier version: the newest counts, everywhere.
      expect((await getActiveProgram(db))!.id).toBe(fresh.id)
      expect(activeProgram((await listPrograms(db)).toReversed())!.id).toBe(fresh.id)
      const next = await startProgram(ctx, { templateId: 'apex-5', minutesPerSession: 50 })
      expect(await inForce(db)).toEqual([next.id])
      expect(await keepOneProgram(ctx)).toBeNull()
    })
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

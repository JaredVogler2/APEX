import { describe, expect, it } from 'vitest'
import type { FuelingDraft } from '../../domain/fueling/fueling'
import { addDays, localDateOf } from '../../domain/time/time'
import { onboardedDb, testCtx, testDb } from '../../test/fixtures'
import { applyImport, buildExport, previewImport } from '../exportImport'
import { addBodyMass } from './body'
import {
  applyFuelingAdjustment,
  readFueling,
  readIntakeDay,
  saveFuelingGoal,
  saveIntakeTotals,
  stopFuelingGoal,
} from './fueling'

const draft: FuelingDraft = {
  mode: 'gain',
  targetKg: 100,
  pacePctPerWeek: 0.25,
  maintenance: { source: 'entered', dailyKcal: 2500 },
  balanceKcal: 200,
  proteinG: null,
}

describe('fueling persistence', () => {
  it('keeps the goal and dated totals through backup and restore without changing lift goals', async () => {
    const { db, ctx, clock } = await onboardedDb()
    const today = localDateOf(clock.now(), clock.timeZone())
    const goalsBefore = await db.goals.toArray()
    await saveFuelingGoal(ctx, draft, null)
    await saveIntakeTotals(ctx, today, { kcal: null, proteinG: 145 })
    const saved = await readFueling(db, today)
    expect(saved.summary).toMatchObject({ dailyKcal: 2700, maintenanceKcal: 2500, proteinG: 165 })
    expect(saved.intake).toEqual([{ localDate: today, kcal: null, proteinG: 145 }])
    expect(await db.goals.toArray()).toEqual(goalsBefore)

    const target = testDb()
    const backup = await buildExport(db, 'test')
    await applyImport(testCtx(target, clock), await previewImport(target, backup), 'replace')
    expect(await readFueling(target, today)).toEqual(saved)
  })

  it('keeps edits and clears atomic when an older backup is merged', async () => {
    const { db, ctx, clock } = await onboardedDb()
    const today = localDateOf(clock.now(), clock.timeZone())
    await saveFuelingGoal(ctx, draft, null)
    await saveIntakeTotals(ctx, today, { kcal: 2600, proteinG: 150 })
    const saved = await readFueling(db, today)
    await expect(saveFuelingGoal(ctx, draft, null)).rejects.toMatchObject({ code: 'conflict' })
    const old = await buildExport(db, 'test')
    await saveIntakeTotals(ctx, today, { kcal: null, proteinG: null })
    await stopFuelingGoal(ctx, saved.revision)
    await applyImport(ctx, await previewImport(db, old), 'merge')
    expect(await readIntakeDay(db, today)).toEqual({ kcal: null, proteinG: null })
    expect(await readFueling(db, today)).toMatchObject({ goal: null, intake: [] })
  })

  it('updates only on accepted review and requires fresh data after a change', async () => {
    const { db, ctx, clock } = await onboardedDb()
    const start = localDateOf(clock.now(), clock.timeZone())
    await saveFuelingGoal(ctx, draft, null)
    const initial = await readFueling(db, start)
    await expect(applyFuelingAdjustment(ctx, initial.revision, 100)).rejects.toMatchObject({
      code: 'conflict',
    })
    for (let i = 0; i < 28; i++) {
      await saveIntakeTotals(ctx, addDays(start, i), { kcal: 2700, proteinG: 150 })
      if (i % 2 === 0)
        await addBodyMass(ctx, { entered: { value: 200, unit: 'lb' }, context: 'morning' })
      clock.advance(86_400_000)
    }
    const checkDate = addDays(start, 28)
    const review = await readFueling(db, checkDate)
    expect(review.summary?.dailyKcal).toBe(2700)
    expect(review.review?.deltaKcal).toBe(100)
    await applyFuelingAdjustment(ctx, review.revision, 100)
    const adjusted = await readFueling(db, checkDate)
    expect(adjusted.summary).toMatchObject({ dailyKcal: 2800, proteinG: 165 })
    expect(adjusted.review?.status).toBe('collecting')
    await expect(applyFuelingAdjustment(ctx, review.revision, 100)).rejects.toMatchObject({
      code: 'conflict',
    })
  })
})

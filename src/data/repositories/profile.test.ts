import { describe, expect, it } from 'vitest'
import { toKg } from '../../domain/units/mass'
import { SYNTHETIC_ONBOARDING, fixedClock, onboardedDb, testCtx, testDb } from '../../test/fixtures'
import { RepoError } from '../errors'
import { listEquipment } from './equipment'
import { completeOnboarding, getProfile, listBaselines, listGoals, updateProfile } from './profile'

describe('onboarding', () => {
  it('writes profile, starter goals, baselines, body mass and equipment atomically', async () => {
    const { db } = await onboardedDb()
    const profile = await getProfile(db)
    expect(profile?.sessionMinutes).toBe(50)
    const goals = await listGoals(db)
    expect(goals.map((g) => g.title)).toEqual(['1,000 lb total', '315 lb bench'])
    expect(goals[0]).toMatchObject({ kind: 'total', targetDate: null })
    expect(goals[0]!.kind === 'total' && goals[0]!.targetKg).toBeCloseTo(toKg(1000, 'lb'), 9)
    expect(goals[1]).toMatchObject({ kind: 'lift', lifts: ['bench'], independent: true })
    const baselines = await listBaselines(db)
    expect(baselines).toHaveLength(1)
    expect(baselines[0]!.source).toBe('baseline')
    expect((await listEquipment(db)).length).toBeGreaterThan(5)
    expect(await db.bodyMetrics.count()).toBe(1)
    expect(await db.auditEvents.count()).toBe(1)
  })

  it('does not invent baselines or goals when skipped', async () => {
    const db = testDb()
    await completeOnboarding(testCtx(db), {
      ...SYNTHETIC_ONBOARDING,
      goalPreset: 'general',
      trainingDaysPerWeek: null,
      baselines: [],
      bodyMass: null,
      equipmentPreset: null,
    })
    expect(await db.goals.count()).toBe(0)
    expect(await db.baselines.count()).toBe(0)
    expect(await db.bodyMetrics.count()).toBe(0)
    expect(await db.equipment.count()).toBe(0)
  })

  it('general strength starts with training as often as the athlete said', async () => {
    const goals = async (over: Partial<typeof SYNTHETIC_ONBOARDING>) => {
      const db = testDb()
      await completeOnboarding(testCtx(db), { ...SYNTHETIC_ONBOARDING, goalPreset: 'general', baselines: [], ...over })
      return (await listGoals(db)).map((g) => g.title)
    }
    expect(await goals({ trainingDaysPerWeek: 4, weeklyPlan: null })).toEqual(['Train 4 days a week'])
    // The plan they start with decides, so that it can hold the goal.
    expect(await goals({ trainingDaysPerWeek: 5, weeklyPlan: { templateId: 'novice-3' } })).toEqual(['Train 3 days a week'])
  })

  it('rolls back everything when any record is invalid', async () => {
    const db = testDb()
    const bad = {
      ...SYNTHETIC_ONBOARDING,
      baselines: [{ ...SYNTHETIC_ONBOARDING.baselines[0]!, reps: 0 }],
    }
    await expect(completeOnboarding(testCtx(db), bad)).rejects.toBeInstanceOf(RepoError)
    expect(await db.profiles.count()).toBe(0)
    expect(await db.goals.count()).toBe(0)
  })

  it('refuses to run twice', async () => {
    const { ctx } = await onboardedDb()
    await expect(completeOnboarding(ctx, SYNTHETIC_ONBOARDING)).rejects.toMatchObject({
      code: 'state',
    })
  })

  it('marks records created in the demo database as demo', async () => {
    const db = testDb('demo')
    await completeOnboarding(testCtx(db), SYNTHETIC_ONBOARDING)
    expect((await getProfile(db))?.source).toBe('demo')
    expect((await listBaselines(db))[0]?.source).toBe('demo')
  })

  it('updates with optimistic revision and audits', async () => {
    const { db, clock } = await onboardedDb()
    clock.advance(1000)
    const ctx = testCtx(db, clock)
    const p = await updateProfile(ctx, { sessionMinutes: 40 })
    expect(p.rev).toBe(2)
    expect(p.sessionMinutes).toBe(40)
    await expect(updateProfile(ctx, { sessionMinutes: 5 })).rejects.toMatchObject({
      code: 'validation',
    })
    expect((await getProfile(db))?.sessionMinutes).toBe(40)
    expect(
      await db.auditEvents.where('[entity+entityId]').equals(['profile', 'primary']).count(),
    ).toBe(2)
  })

  it('survives closing and reopening the database', async () => {
    const { db } = await onboardedDb()
    const name = db.name
    db.close()
    const { openDb } = await import('../db')
    const again = openDb('real', name)
    expect((await getProfile(again))?.liftStandards.benchPause).toBe('paused')
    void fixedClock
  })
})

/** The weekly plan end to end on a real database: onboarding, starting, logging, next session. */
import { describe, expect, it } from 'vitest'
import { NO_CONSENT } from '../ai/consent'
import { buildCoachEnv } from '../coach/buildEnv'
import type { RepoCtx } from '../data/repo'
import type { SessionRecord } from '../data/records'
import { completeOnboarding, standardFor } from '../data/repositories/profile'
import { getActiveProgram } from '../data/repositories/programs'
import { endSession, logSet, sessionBundle } from '../data/repositories/sessions'
import { getExercise } from '../domain/catalog/catalog'
import { fixedClock, SYNTHETIC_ONBOARDING, testCtx, testDb } from '../test/fixtures'
import { clipReason, plannedSession, startPlannedSession } from './startPlan'

const DAY_MS = 86_400_000
const T0 = Date.parse('2026-06-01T17:00:00Z')
const planner = async (ctx: RepoCtx) =>
  (await buildCoachEnv(ctx.db, { now: ctx.clock.now(), tz: 'UTC', consent: NO_CONSENT, demo: false })).planner!

/** Logs every planned set as planned; asks for a weight only where the plan does. */
async function doEverything(ctx: RepoCtx, clock: ReturnType<typeof fixedClock>, s: SessionRecord) {
  const { slots } = (await sessionBundle(ctx.db, s.id))!
  for (const slot of slots) {
    const ex = getExercise(slot.exerciseId)!
    const noLoad = ['none', 'band', 'assistance'].includes(ex.loadConvention)
    for (const [i, planned] of slot.prescription.entries()) {
      clock.advance(120_000)
      const timed = planned.targetDurationSec !== null
      await logSet(ctx, {
        opId: `${slot.id}-${i}`,
        sessionId: s.id,
        slotId: slot.id,
        exerciseId: slot.exerciseId,
        equipmentId: null,
        setType: planned.setType,
        side: planned.side,
        entered: timed || noLoad ? null : { value: planned.targetLoadKg ?? 40, unit: 'kg' },
        reps: timed ? null : planned.targetReps,
        durationSec: planned.targetDurationSec,
        durationMeasured: timed,
        rir: timed ? null : planned.targetRir,
        rpe: null,
        standard: ex.liftGroup ? standardFor(ex.liftGroup, SYNTHETIC_ONBOARDING.standards) : null,
        planned,
        restAfterSec: null,
      })
    }
  }
  await endSession(ctx, s.id, { reason: 'completed' })
  return slots
}

describe('weekly plan from day one', () => {
  it('starts in the same write as the profile, visits every day and adds weight', async () => {
    const db = testDb()
    const clock = fixedClock(T0, 'UTC')
    const ctx = testCtx(db, clock)
    await completeOnboarding(ctx, { ...SYNTHETIC_ONBOARDING, baselines: [], weeklyPlan: { templateId: 'novice-3' } })
    const program = await getActiveProgram(db)
    expect(program).toMatchObject({ templateId: 'novice-3', version: 1, daysPerWeek: 3, minutesPerSession: 50 })

    const keys: string[] = []
    const titles: string[] = []
    const bench: (number | null)[] = []
    for (let i = 0; i < 5; i++) {
      const { plan, review } = await planner(ctx)
      expect(review?.nextDay.key).toBe(plan.dayKey)
      const s = await startPlannedSession(ctx, plan, { programId: program!.id, budgetMin: 50 })
      expect(s.dayKey).toBe(plan.dayKey)
      keys.push(plan.dayKey)
      titles.push(s.title)
      const slots = await doEverything(ctx, clock, s)
      const press = slots.find((x) => x.exerciseId === 'bench-press')
      if (press) bench.push(press.prescription.find((p) => p.setType === 'working')!.targetLoadKg)
      clock.advance(2 * DAY_MS)
    }
    expect(keys).toEqual(['A', 'B', 'C', 'A', 'B'])
    expect(new Set(titles.slice(0, 3)).size).toBe(3)
    expect(bench[0]).toBeNull()
    for (let i = 2; i < bench.length; i++) expect(bench[i]!).toBeGreaterThan(bench[i - 1]!)
    db.close()
  }, 20_000)

  it('still moves through the days when no weekly plan is active', async () => {
    const db = testDb()
    const clock = fixedClock(T0, 'UTC')
    const ctx = testCtx(db, clock)
    await completeOnboarding(ctx, SYNTHETIC_ONBOARDING)
    expect(await getActiveProgram(db)).toBeNull()
    const keys: string[] = []
    for (let i = 0; i < 4; i++) {
      const { plan } = await planner(ctx)
      keys.push(plan.dayKey)
      await doEverything(ctx, clock, await startPlannedSession(ctx, plan, { programId: null, budgetMin: 50 }))
      clock.advance(DAY_MS)
    }
    expect(new Set(keys).size).toBe(4)
    db.close()
  }, 20_000)
})

describe('starting a planned workout', () => {
  it('keeps whole sentences when a reason is too long to store', () => {
    const long = `${'Same weight as last time. '.repeat(9)}Then something else entirely.`
    expect(clipReason(long).length).toBeLessThanOrEqual(200)
    expect(clipReason(long)).toMatch(/\.$/)
    expect(clipReason('short')).toBe('short')
    expect(clipReason('word '.repeat(80))).toMatch(/word…$/)
  })

  it('saves the plan day, the estimate and the reasons', async () => {
    const db = testDb()
    const ctx = testCtx(db, fixedClock(T0, 'UTC'))
    await completeOnboarding(ctx, SYNTHETIC_ONBOARDING)
    const { plan } = await planner(ctx)
    const input = plannedSession(plan, { programId: null, budgetMin: 49.6 })
    expect(input).toMatchObject({ kind: 'generated', dayKey: plan.dayKey, timeBudgetMin: 50, planEstimateSec: plan.estimate.total })
    expect(input.slots.every((s) => (s.rationale ?? '').length <= 200)).toBe(true)
    db.close()
  })
})

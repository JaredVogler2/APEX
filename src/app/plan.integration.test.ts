/** The weekly plan end to end on a real database: onboarding, starting, logging, next session. */
import { describe, expect, it } from 'vitest'
import { NO_CONSENT } from '../ai/consent'
import { buildCoachEnv } from '../coach/buildEnv'
import type { RepoCtx } from '../data/repo'
import type { SessionRecord } from '../data/records'
import { declinePlanEdit } from '../data/repositories/planEdits'
import { completeOnboarding, standardFor } from '../data/repositories/profile'
import { getActiveProgram } from '../data/repositories/programs'
import { endSession, logSet, sessionBundle, startSession } from '../data/repositories/sessions'
import { changeToday } from '../data/repositories/settings'
import { getExercise } from '../domain/catalog/catalog'
import { liftFix } from '../domain/planner/fixes'
import { checkKey } from '../domain/planner/suggest'
import { fixedClock, SYNTHETIC_ONBOARDING, testCtx, testDb } from '../test/fixtures'
import { changeForToday } from './planActions'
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

describe('lift against lift, on a real log', () => {
  /** One set of 5 with 2 left, at a given estimated max. */
  const setOf5 = (maxKg: number) => Math.round((maxKg / (1 + 7 / 30)) * 100) / 100
  async function logWorkout(ctx: RepoCtx, clock: ReturnType<typeof fixedClock>, maxes: Record<string, number>, done: Record<string, unknown> = {}) {
    const ids = Object.keys(maxes)
    const s = await startSession(ctx, {
      kind: 'freeform', title: 'Workout', timeBudgetMin: 50, programId: null,
      slots: ids.map((exerciseId) => ({ exerciseId, equipmentId: null, role: 'main' as const, prescription: [], supersetGroup: null })),
      ...done,
    })
    const { slots } = (await sessionBundle(ctx.db, s.id))!
    for (const slot of slots) {
      const lift = getExercise(slot.exerciseId)!.liftGroup
      clock.advance(120_000)
      await logSet(ctx, {
        opId: `${slot.id}-0`, sessionId: s.id, slotId: slot.id, exerciseId: slot.exerciseId, equipmentId: null, setType: 'working', side: 'both',
        entered: { value: setOf5(maxes[slot.exerciseId]!), unit: 'kg' }, reps: 5, durationSec: null, durationMeasured: false, rir: 2, rpe: null,
        standard: lift ? standardFor(lift, SYNTHETIC_ONBOARDING.standards) : null, planned: null, restAfterSec: null,
      })
    }
    await endSession(ctx, s.id, { reason: 'completed' })
    return s
  }
  const month = async (also: Record<string, number> = {}) => {
    const db = testDb()
    const clock = fixedClock(T0, 'UTC')
    const ctx = testCtx(db, clock)
    await completeOnboarding(ctx, { ...SYNTHETIC_ONBOARDING, baselines: [], weeklyPlan: { templateId: 'apex-5' }, sessionMinutes: 60 })
    for (let i = 0; i < 4; i++) {
      await logWorkout(ctx, clock, { 'back-squat': 150, 'bench-press': 100, ...also })
      clock.advance(DAY_MS)
      await logWorkout(ctx, clock, { deadlift: 180 })
      clock.advance(6 * DAY_MS)
    }
    return { db, ctx, clock }
  }

  it('compares the three lifts and offers one test, which becomes a marked set in the workout', async () => {
    const { db, ctx, clock } = await month()
    const before = await planner(ctx)
    expect(before.comparisons.filter((c) => c.kind === 'total').map((c) => [c.exerciseId, c.status, c.sure])).toEqual([['back-squat', 'typical', true], ['bench-press', 'typical', true], ['deadlift', 'typical', true]])
    expect(before.nextTest).not.toBeNull()
    expect(before.plan.slots.some((s) => s.scheme === 'check')).toBe(false)
    // A roomy day fits it.
    await changeToday(ctx, () => ({ budgetMin: 90 }))
    const roomy = await planner(ctx)
    expect(roomy.test).toMatchObject({ exerciseId: roomy.nextTest!.exerciseId, edit: { kind: 'add', check: true } })
    await changeForToday(ctx, roomy, [roomy.test!.edit])
    const { plan, nextTest, program } = await planner(ctx)
    // One at a time.
    expect(nextTest).toBeNull()
    const s = await startPlannedSession(ctx, plan, { programId: program!.id, budgetMin: 90 })
    const { slots } = (await sessionBundle(db, s.id))!
    const tested = slots.filter((x) => x.test)
    expect(tested).toHaveLength(1)
    expect(tested[0]).toMatchObject({ exerciseId: roomy.test!.exerciseId })
    expect(tested[0]!.prescription.filter((p) => p.setType !== 'warmup')).toMatchObject([{ targetReps: 5, targetRir: 2 }])
    await endSession(ctx, s.id, { reason: 'completed' })
    clock.advance(DAY_MS)
    db.close()
  }, 20_000)

  it('a lift that was always behind is found, though it moves as well as the others', async () => {
    const { db, ctx } = await month({ 'front-squat': 85 })
    const { comparisons, planContext } = await planner(ctx)
    expect(comparisons[0]).toMatchObject({ exerciseId: 'front-squat', status: 'low', sure: true })
    expect(comparisons[0]!.pct).toBeCloseTo(56.7, 0)
    const { fix } = liftFix(comparisons[0]!, planContext())
    expect(fix).toMatchObject({ purpose: 'weakness', suggestionKey: 'e1rm:front-squat' })
    db.close()
  }, 20_000)

  it('turning a test down holds for a week, and that lift for eight', async () => {
    const { db, ctx, clock } = await month()
    const first = (await planner(ctx)).nextTest!
    await declinePlanEdit(ctx, { kind: 'add', exerciseId: first.exerciseId, purpose: 'weakness', origin: 'limiter', title: 'No test', reason: '', suggestionKey: checkKey(first.exerciseId) })
    expect((await planner(ctx)).nextTest).toBeNull()
    clock.advance(8 * DAY_MS)
    const later = (await planner(ctx)).nextTest
    expect(later).not.toBeNull()
    expect(later!.exerciseId).not.toBe(first.exerciseId)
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

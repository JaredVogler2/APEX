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
import { changeToday, setSetting } from '../data/repositories/settings'
import { SETTINGS } from '../data/settings'
import { getExercise } from '../domain/catalog/catalog'
import { liftFix } from '../domain/planner/fixes'
import { checkKey } from '../domain/planner/suggest'
import { SimAthlete } from '../test/athlete'
import { fixedClock, SYNTHETIC_ONBOARDING, testCtx, testDb } from '../test/fixtures'
import { followPlan } from '../test/followPlan'
import { simulate } from '../test/simState'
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

describe('coming back after months', () => {
  const topSet = (plan: { slots: readonly { exerciseId: string; prescription: readonly { setType: string; targetReps: number | null; targetLoadKg: number | null }[] }[] }, id: string) =>
    plan.slots.find((s) => s.exerciseId === id)?.prescription.find((x) => x.setType !== 'warmup')

  it('plans lighter by how long the lift was left alone, though the plan’s own log is empty by then', async () => {
    const f = followPlan({ templateId: 'novice-3', athlete: new SimAthlete({ maxKg: { 'bench-press': 100, 'back-squat': 150, deadlift: 180 } }), weeks: 4 })
    const heaviest = (id: string) => Math.max(...f.log.filter((s) => s.exerciseId === id && s.setType !== 'warmup').map((s) => s.loadKg!))
    const day = f.sessions.at(-1)!.date
    const after = async (days: number) => {
      const { env, db } = await simulate(f, { templateId: 'novice-3', asOf: new Date(Date.parse(`${day}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10) })
      const { input, plan } = env.planner!
      const set = topSet(plan, 'bench-press')
      const off = input.daysSinceTrained!('bench-press')!
      const why = plan.slots.find((s) => s.exerciseId === 'bench-press')!.rationale
      db.close()
      return { share: set!.targetLoadKg! / heaviest('bench-press'), off, why }
    }
    const [soon, months, half] = [await after(3), await after(110), await after(220)]
    expect(soon.share).toBeGreaterThan(0.95)
    // Set for set, about 20% less after 110 days and 30% less after 220.
    expect(months.share).toBeLessThan(0.84)
    expect(half.share).toBeLessThan(0.74)
    expect(half.share).toBeGreaterThan(0.6)
    expect(months.off).toBeGreaterThanOrEqual(110)
    expect(months.why).toMatch(/days since you trained this: about 20% lighter to build back/)
  }, 30_000)

  it('does not take a set entered at setup for today’s strength when it was done long ago', async () => {
    const bench = async (performedOn: string | null) => {
      const db = testDb()
      const ctx = testCtx(db, fixedClock(T0, 'UTC'))
      await completeOnboarding(ctx, { ...SYNTHETIC_ONBOARDING, baselines: [{ ...SYNTHETIC_ONBOARDING.baselines[0]!, performedOn }], weeklyPlan: { templateId: 'novice-3' } })
      const { plan } = await planner(ctx)
      const out = { kg: topSet(plan, 'bench-press')!.targetLoadKg!, why: plan.slots.find((s) => s.exerciseId === 'bench-press')!.rationale }
      db.close()
      return out
    }
    const [now, old] = [await bench(null), await bench('2025-10-01')]
    expect(old.kg).toBeLessThan(now.kg * 0.75)
    expect(old.why).toMatch(/The set you entered is 243 days old: about 30% lighter/)
    expect(now.why).not.toMatch(/lighter/)
  })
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

describe('planning with the athlete’s real pace', () => {
  it('uses what finished workouts really took, tells the workout, and can be turned off', async () => {
    const athlete = new SimAthlete({ maxKg: { 'bench-press': 100, 'back-squat': 140, deadlift: 170 } })
    const f = followPlan({ templateId: 'apex-3', athlete, weeks: 3, pace: 1.3, balance: true })
    const s = await simulate(f, { templateId: 'apex-3' })
    const on = s.env.planner!
    expect(on.pace).toMatchObject({ factor: 1.3, workouts: 8 })
    expect(on.usePace).toBe(true)
    expect(on.plan.pace).toBe(1.3)
    expect(on.plan.estimate.pace).toBeGreaterThan(300)

    const session = await startPlannedSession(s.ctx, on.plan, { programId: s.env.programs[0]!.id, budgetMin: 50 })
    expect(session).toMatchObject({ pace: 1.3 })
    await endSession(s.ctx, session.id, { reason: 'other' })

    await setSetting(s.ctx, SETTINGS.realPace, false)
    const off = (await s.again()).planner!
    // It is still measured, so the switch can say what it would change.
    expect(off).toMatchObject({ usePace: false, pace: { factor: 1.3 } })
    expect(off.plan.pace).toBe(1)
    const sets = (p: typeof on.plan) => p.slots.reduce((n, x) => n + x.prescription.length, 0)
    expect(sets(off.plan)).toBeGreaterThan(sets(on.plan))
    expect(off.plan.estimate.pace ?? 0).toBe(0)
  }, 60_000)
})

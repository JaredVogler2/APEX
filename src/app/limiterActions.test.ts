import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { listInterventions } from '../data/repositories/interventions'
import { activeEdits, declinedKeys, listPlanEdits } from '../data/repositories/planEdits'
import { getActiveProgram, listPrograms } from '../data/repositories/programs'
import { getSetting } from '../data/repositories/settings'
import { SETTINGS } from '../data/settings'
import type { Limiter, LimiterAction } from '../domain/insights/limiters'
import { liftSets } from '../domain/planner/week'
import { SimAthlete, type AthleteSpec } from '../test/athlete'
import { followPlan, type FollowOptions } from '../test/followPlan'
import { simulate, type SimOptions } from '../test/simState'
import { acceptLimiter, declineLimiter } from './limiterActions'

const MAX = { 'bench-press': 100, 'back-squat': 150, deadlift: 180, 'overhead-press': 62, 'front-squat': 122, 'romanian-deadlift': 125, 'close-grip-bench': 94, 'paused-squat': 138, 'paused-bench': 95, 'barbell-row': 85 }
const SHARED = { recovery: true, profile: true, nutrition: true }

async function top(spec: Partial<AthleteSpec>, follow: Omit<FollowOptions, 'athlete'>, sim: Partial<SimOptions> = {}) {
  const f = followPlan({ balance: true, ...follow, athlete: new SimAthlete({ maxKg: MAX, ...spec }) })
  const s = await simulate(f, { templateId: follow.templateId, minutes: follow.minutes, ...sim })
  const item = s.env.limiters!(SHARED).items[0]!
  const first = async () => (await s.again()).limiters!(SHARED).items[0]
  return { ...s, item, first, view: s.env.planner! }
}
const type = (x: Limiter): LimiterAction['type'] | undefined => x.action?.type
const stalledBench = () => top({ weeklyGain: 0.008, gains: { 'bench-press': 0 } }, { templateId: 'apex-3', weeks: 12 })
const weakSide = () => top({ sides: { left: 0.75 } }, { templateId: 'novice-3', minutes: 60 }, { onboarding: { experience: 'novice' } })
const allStalled = () => top({ weeklyGain: 0 }, { templateId: 'novice-3', weeks: 9 }, { onboarding: { experience: 'novice' } })

describe('yes to the top answer', () => {
  it('starts a trial for a lift, and undo leaves no trace of it', async () => {
    const { db, ctx, item, view } = await stalledBench()
    expect(type(item)).toBe('trial')
    const undo = await acceptLimiter(ctx, item, view)
    expect((await listInterventions(db)).filter((i) => i.status === 'active')).toMatchObject([{ liftKey: 'bench', kind: 'variation', exerciseId: 'close-grip-bench', reviewOn: '2027-01-25' }])
    await undo!()
    expect(await listInterventions(db)).toEqual([])
  })

  it('one more set on one day only is one more set in the week', async () => {
    const { ctx, item, view, again } = await stalledBench()
    const squatSets = (v: typeof view) => liftSets(v.planContext().week, 'squat')
    const action = { type: 'trial' as const, lift: 'squat' as const, kind: 'add-backoff' as const, exerciseId: null, dayKey: 'C', hypothesis: null, status: 'plateau' as const, title: 'Add one squat back-off set a week', detail: '', test: null, reviewDays: 21 }
    await acceptLimiter(ctx, { ...item, action }, view)
    const { planner } = await again()
    expect(planner!.input.interventions).toMatchObject([{ liftKey: 'squat', dayKey: 'C' }])
    expect(squatSets(planner!)).toBe(squatSets(view) + 1)
  })

  it('puts a change in the weekly plan', async () => {
    const { db, ctx, item, view, first } = await weakSide()
    const undo = await acceptLimiter(ctx, item, view)
    expect(activeEdits(await listPlanEdits(db))).toMatchObject([{ kind: 'sets', exerciseId: 'db-row', side: 'left' }])
    expect((await first())?.key).not.toBe('side-gap:db-row')
    await undo!()
    expect(activeEdits(await listPlanEdits(db))).toEqual([])
    expect((await first())?.key).toBe('side-gap:db-row')
  })

  it('switches the plan, and undo brings the old one back', async () => {
    const { db, ctx, item, view } = await top({}, { templateId: 'apex-4', skip: (n) => n % 2 === 1 })
    const before = (await getActiveProgram(db))!
    const undo = await acceptLimiter(ctx, item, view)
    expect(await getActiveProgram(db)).toMatchObject({ templateId: 'apex-2', version: before.version + 1 })
    await undo!()
    expect(await getActiveProgram(db)).toMatchObject({ id: before.id, templateId: 'apex-4', status: 'active' })
    expect((await listPrograms(db)).filter((p) => p.status === 'active')).toHaveLength(1)
  })

  it('more minutes keep the plan and its training block', async () => {
    const { db, ctx, item, view } = await top({}, { templateId: 'apex-3', minutes: 20 })
    const before = (await getActiveProgram(db))!
    const undo = await acceptLimiter(ctx, item, view)
    const after = (await getActiveProgram(db))!
    expect(after).toMatchObject({ id: before.id, version: before.version, startedOn: before.startedOn })
    expect(after.minutesPerSession).toBeGreaterThan(20)
    await undo!()
    expect((await getActiveProgram(db))!.minutesPerSession).toBe(20)
  })

  it('has nothing to accept when it only points somewhere', async () => {
    const { ctx, item, view } = await top({}, { templateId: 'apex-3' }, { asOf: '2026-12-21' })
    expect(type(item)).toBe('open')
    expect(await acceptLimiter(ctx, item, view)).toBeNull()
  })
})

describe('not now', () => {
  it('makes room for the next option for that lift', async () => {
    const { db, ctx, item, first } = await stalledBench()
    const undo = await declineLimiter(ctx, item)
    const next = await first()
    expect(next).toMatchObject({ key: 'stall:bench' })
    expect(next!.action).not.toMatchObject({ kind: 'variation' })
    expect(type(next!)).toBe('trial')
    await undo()
    expect(await listInterventions(db)).toEqual([])
    expect((await first())!.action).toMatchObject({ kind: 'variation' })
  })

  it('a change to the plan is not suggested again for eight weeks, by anyone', async () => {
    const { db, ctx, item, first } = await weakSide()
    const undo = await declineLimiter(ctx, item)
    expect([...declinedKeys(await listPlanEdits(db), '2026-12-01')]).toEqual(['side-gap:db-row'])
    expect((await first())?.key).not.toBe('side-gap:db-row')
    await undo()
    expect((await first())?.key).toBe('side-gap:db-row')
  })

  it('the shared answer steps aside for two weeks and changes nothing else', async () => {
    const { db, ctx, env, item, first } = await allStalled()
    const undo = await declineLimiter(ctx, item)
    expect(await getSetting(db, SETTINGS.suggestionsHidden)).toEqual({ 'limiter:all-lifts': env.now + 14 * 86_400_000 })
    expect(await listInterventions(db)).toEqual([])
    expect((await first())!.key).toMatch(/^stall:/)
    await undo()
    expect(await getSetting(db, SETTINGS.suggestionsHidden)).toEqual({})
    expect((await first())!.key).toBe('all-lifts')
  })
})

import { describe, expect, it } from 'vitest'
import { getExercise } from '../../domain/catalog/catalog'
import { applyEdits } from '../../domain/planner/edits'
import { templateById } from '../../domain/planner/templates'
import { applyImport, buildExport, previewImport } from '../exportImport'
import { onboardedDb, testCtx, testDb } from '../../test/fixtures'
import { acceptPlanEdit, activeEdits, declinePlanEdit, listPlanEdits, reviewPlanEdit, settledKeys, stopPlanEdit, suggestionSettled, undoEditReview, undoPlanEdit, type PlanEditDraft } from './planEdits'

const DAY = 86_400_000
const swap: PlanEditDraft = { kind: 'swap', exerciseId: 'face-pull', withExerciseId: 'rear-delt-fly', purpose: 'preference', origin: 'athlete', title: 'Rear delt fly instead of Face pull', reason: '' }
const raises: PlanEditDraft = {
  kind: 'add',
  exerciseId: 'lateral-raise',
  timesPerWeek: 2,
  sets: 3,
  purpose: 'muscle',
  origin: 'balance',
  title: 'Lateral raise twice a week',
  reason: 'Side delts get about 1 set a week.',
  suggestionKey: 'balance:side-delts',
  evidence: [{ label: 'Side delts', value: '1 set a week' }],
  prediction: { metric: 'region-sets', target: 'side-delts', label: 'Side delts', baseline: 1, expected: 6 },
  reviewDays: 28,
}

describe('plan changes', () => {
  it('saves an accepted change with its review date and an audit entry', async () => {
    const { db, ctx } = await onboardedDb()
    const { created } = await acceptPlanEdit(ctx, raises, 'apex-4')
    expect(created).toMatchObject({ status: 'active', startedOn: '2026-11-02', reviewOn: '2026-11-30', origin: 'balance', reviews: [] })
    const audit = (await db.auditEvents.toArray()).filter((a) => a.entity === 'plan-edit')
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({ action: 'accept', entityId: created!.id })
  })

  it('declining changes nothing and keeps the suggestion away for eight weeks', async () => {
    const { db, ctx } = await onboardedDb()
    await declinePlanEdit(ctx, raises)
    const all = await listPlanEdits(db)
    expect(activeEdits(all)).toEqual([])
    expect(suggestionSettled(all, 'balance:side-delts', '2026-12-27')).toBe(true)
    expect(suggestionSettled(all, 'balance:side-delts', '2026-12-28')).toBe(false)
    expect(suggestionSettled(all, 'balance:calves', '2026-11-03')).toBe(false)
  })

  it('swapping back leaves no change behind, and undo brings it back', async () => {
    const { db, ctx } = await onboardedDb()
    const first = await acceptPlanEdit(ctx, swap, 'apex-4')
    const back = await acceptPlanEdit(ctx, { ...swap, exerciseId: 'rear-delt-fly', withExerciseId: 'face-pull', title: 'Back to Face pull' }, 'apex-4')
    expect(back).toEqual({ created: null, endedIds: [first.created!.id] })
    expect(activeEdits(await listPlanEdits(db))).toEqual([])
    await undoPlanEdit(ctx, { createdId: null, endedIds: back.endedIds })
    expect(activeEdits(await listPlanEdits(db)).map((e) => e.id)).toEqual([first.created!.id])
  })

  it('re-sizing keeps the purpose, the prediction and the review date', async () => {
    const { db, ctx, clock } = await onboardedDb()
    await acceptPlanEdit(ctx, { ...raises, exerciseId: 'rear-delt-fly' }, 'apex-4')
    clock.advance(7 * DAY)
    const resize = (exerciseId: string): PlanEditDraft => ({ kind: 'sets', exerciseId, sets: 2, purpose: 'preference', origin: 'athlete', title: 'Lateral raise: 2 sets', reason: '' })
    const { created } = await acceptPlanEdit(ctx, resize('rear-delt-fly'), 'apex-4')
    const kept = { purpose: 'muscle', origin: 'balance', startedOn: '2026-11-02', reviewOn: '2026-11-30', prediction: raises.prediction }
    expect(created).toMatchObject({ kind: 'add', sets: 2, ...kept })
    expect(activeEdits(await listPlanEdits(db))).toHaveLength(1)
  })

  it('re-sizing an addition that is also in the plan itself reaches every day, and leaves its review alone', async () => {
    const { db, ctx } = await onboardedDb()
    await acceptPlanEdit(ctx, raises, 'apex-4')
    await acceptPlanEdit(ctx, { kind: 'sets', exerciseId: 'lateral-raise', sets: 2, purpose: 'preference', origin: 'athlete', title: 'Lateral raise: 2 sets', reason: '' }, 'apex-4')
    const active = activeEdits(await listPlanEdits(db))
    expect(active).toMatchObject([{ kind: 'add', sets: 3, reviewOn: '2026-11-30' }, { kind: 'sets', sets: 2 }])
    expect(applyEdits(templateById('apex-4')!, active, getExercise).template.days.flatMap((d) => d.slots.filter((s) => s.exerciseId === 'lateral-raise').map((s) => s.sets))).toEqual([2, 2])
  })

  it('the same change from two taps or two tabs counts once, and either Undo takes it back', async () => {
    for (const draft of [swap, raises, { ...swap, kind: 'remove' as const, withExerciseId: null }, { ...swap, kind: 'sets' as const, withExerciseId: null, sets: 4 }]) {
      const { db, ctx } = await onboardedDb()
      const [a, b] = await Promise.all([acceptPlanEdit(ctx, draft, 'apex-4'), acceptPlanEdit(ctx, draft, 'apex-4')])
      expect(activeEdits(await listPlanEdits(db))).toHaveLength(1)
      expect(b).toEqual({ created: a.created, endedIds: [] })
      await undoPlanEdit(ctx, { createdId: b.created!.id, endedIds: b.endedIds })
      expect(activeEdits(await listPlanEdits(db))).toEqual([])
    }
  })

  it('asking again later for what is already in the plan changes nothing, and neither does its Undo', async () => {
    const { db, ctx, clock } = await onboardedDb()
    await acceptPlanEdit(ctx, raises, 'apex-4')
    clock.advance(DAY)
    const again = await acceptPlanEdit(ctx, raises, 'apex-4')
    expect(again).toEqual({ created: null, endedIds: [] })
    await undoPlanEdit(ctx, { createdId: null, endedIds: [] })
    expect(activeEdits(await listPlanEdits(db))).toHaveLength(1)
  })

  it('records a review and ends, extends or keeps the change', async () => {
    const { ctx, clock } = await onboardedDb()
    const { created } = await acceptPlanEdit(ctx, raises, 'apex-4')
    clock.advance(28 * DAY)
    const result = { verdict: 'partly' as const, measured: 3.5, sessionsDone: 7 }
    expect((await reviewPlanEdit(ctx, created!.id, { ...result, action: 'extend' })).after).toMatchObject({ status: 'active', reviewOn: '2026-12-28' })
    expect((await reviewPlanEdit(ctx, created!.id, { ...result, action: 'keep' })).after).toMatchObject({ status: 'active', reviewOn: null })
    const stop = await reviewPlanEdit(ctx, created!.id, { ...result, action: 'stop' })
    expect(stop.after).toMatchObject({ status: 'ended', endReason: 'stopped', reviews: [{ action: 'extend' }, { action: 'keep' }, { action: 'stop' }] })
    await expect(stopPlanEdit(ctx, created!.id)).rejects.toThrow(/changed in another tab/)
    // Taken back, the change is as it was before that review.
    await undoEditReview(ctx, stop)
    expect(await ctx.db.planEdits.get(created!.id)).toMatchObject({ status: 'active', endReason: null, endedOn: null, reviews: [{ action: 'extend' }, { action: 'keep' }] })
    await expect(undoEditReview(ctx, stop)).rejects.toMatchObject({ code: 'conflict' })
  })

  it('what was stopped at its review isn’t suggested again for twelve weeks', async () => {
    const { db, ctx, clock } = await onboardedDb()
    const { created } = await acceptPlanEdit(ctx, raises, 'apex-4')
    clock.advance(28 * DAY)
    await reviewPlanEdit(ctx, created!.id, { verdict: 'not-yet', measured: 1, sessionsDone: 8, action: 'stop' })
    const settled = async (on: string) => [...settledKeys(await listPlanEdits(db), on)]
    expect(await settled('2026-12-01')).toEqual([raises.suggestionKey])
    expect(await settled('2027-02-21')).toEqual([raises.suggestionKey])
    expect(await settled('2027-02-22')).toEqual([])
  })

  it('a kept change no longer stands for the finding behind it', async () => {
    const { db, ctx, clock } = await onboardedDb()
    const { created } = await acceptPlanEdit(ctx, raises, 'apex-4')
    const settled = async () => [...settledKeys(await listPlanEdits(db), '2026-11-30')]
    expect(await settled()).toEqual([raises.suggestionKey])
    clock.advance(28 * DAY)
    await reviewPlanEdit(ctx, created!.id, { verdict: 'partly', measured: 3, sessionsDone: 8, action: 'extend' })
    expect(await settled()).toEqual([raises.suggestionKey])
    await reviewPlanEdit(ctx, created!.id, { verdict: 'partly', measured: 3, sessionsDone: 8, action: 'keep' })
    expect(activeEdits(await listPlanEdits(db))).toHaveLength(1)
    expect(await settled()).toEqual([])
  })

  it('refuses exercises that don’t exist and swaps with themselves', async () => {
    const { db, ctx } = await onboardedDb()
    await expect(acceptPlanEdit(ctx, { ...swap, withExerciseId: 'no-such-exercise' }, 'apex-4')).rejects.toThrow(/not in your library/)
    await expect(acceptPlanEdit(ctx, { ...swap, withExerciseId: 'face-pull' }, 'apex-4')).rejects.toThrow(/Invalid plan change/)
    expect(await listPlanEdits(db)).toEqual([])
  })

  it('survives export and import', async () => {
    const { db, ctx } = await onboardedDb()
    await acceptPlanEdit(ctx, raises, 'apex-4')
    const target = testDb()
    await applyImport(testCtx(target), await previewImport(target, await buildExport(db, 'test')), 'replace')
    expect(await listPlanEdits(target)).toEqual(await listPlanEdits(db))
  })
})

import { describe, expect, it } from 'vitest'
import { fixedClock, testCtx, testDb } from '../../test/fixtures'
import { acceptIntervention, deloadWindows, isKept, isTrial, listInterventions, planDeload, rejectIntervention, reviewIntervention, stopIntervention, triesLift, undoDecision, undoIntervention, type InterventionDraft } from './interventions'

const D = (over: Partial<InterventionDraft> = {}): InterventionDraft => ({
  liftKey: 'bench',
  kind: 'add-backoff',
  title: 'Add one back-off set to bench sessions',
  hypothesis: 'inadequate-stimulus',
  evidenceIds: ['s1', 's2'],
  exerciseId: null,
  reviewDays: 21,
  test: 'Success: estimate up after three weeks.',
  analysisStatus: 'plateau',
  ...over,
})

describe('interventions repository', () => {
  it('accepts one change per lift at a time, with a review date; ends with an outcome', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const a = await acceptIntervention(ctx, D())
    expect(a).toMatchObject({ status: 'active', liftKey: 'bench' })
    expect(a.reviewOn).not.toBeNull()
    await expect(acceptIntervention(ctx, D({ kind: 'heavy-single', title: 'Weekly single' }))).rejects.toMatchObject({ code: 'state' })
    // Another lift is fine.
    await acceptIntervention(ctx, D({ liftKey: 'squat' }))
    const { after } = await reviewIntervention(ctx, a.id, { outcome: 'no-change', action: 'stop' })
    expect(after).toMatchObject({ status: 'completed', outcome: 'no-change' })
    await expect(reviewIntervention(ctx, a.id, { outcome: 'worse', action: 'stop' })).rejects.toMatchObject({ code: 'state' })
    const audit = await db.auditEvents.where('[entity+entityId]').equals(['intervention', a.id]).toArray()
    expect(audit.map((x) => x.action)).toEqual(['accept', 'update'])
  })

  it('keeps the one plan day a change is for', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    expect(await acceptIntervention(ctx, D({ liftKey: 'squat', dayKey: 'C' }))).toMatchObject({ dayKey: 'C' })
    expect(await acceptIntervention(ctx, D())).not.toHaveProperty('dayKey')
    expect((await listInterventions(db)).map((i) => i.dayKey)).toEqual(expect.arrayContaining(['C', undefined]))
  })

  it('undo takes back a yes or a no, but not a change that has ended', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const yes = await acceptIntervention(ctx, D())
    await undoIntervention(ctx, yes.id)
    const no = await rejectIntervention(ctx, D())
    await undoIntervention(ctx, no.id)
    expect(await listInterventions(db)).toEqual([])
    // The lift is free for another change again.
    const next = await acceptIntervention(ctx, D({ kind: 'heavy-single' }))
    await reviewIntervention(ctx, next.id, { outcome: 'improved', action: 'stop' })
    await expect(undoIntervention(ctx, next.id)).rejects.toMatchObject({ code: 'state' })
    expect(await listInterventions(db)).toHaveLength(1)
  })

  it('a rejection is only a preference record: no review date, no training data touched', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const before = { sets: await db.sets.count(), sessions: await db.sessions.count(), slots: await db.slots.count() }
    const r = await rejectIntervention(ctx, D())
    expect(r).toMatchObject({ status: 'rejected', reviewOn: null })
    expect({ sets: await db.sets.count(), sessions: await db.sessions.count(), slots: await db.slots.count() }).toEqual(before)
    // A rejection doesn't block accepting something else.
    await expect(acceptIntervention(ctx, D({ kind: 'heavy-single' }))).resolves.toMatchObject({ status: 'active' })
  })

  it('planned deloads become windows for the engine and can run alongside a lift change', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    await acceptIntervention(ctx, D())
    const d = await planDeload(ctx, 7)
    // Seven days, today included. Normal training is back on the day after.
    expect(d).toMatchObject({ startedOn: '2026-11-02', reviewOn: '2026-11-09' })
    expect(deloadWindows(await listInterventions(db))).toEqual([{ from: '2026-11-02', to: '2026-11-08' }])
    await stopIntervention(ctx, d.id)
    expect(deloadWindows(await listInterventions(db))).toEqual([])
  })

  it('a lighter week that ends early still counts as lighter for the days it had', async () => {
    const db = testDb()
    const clock = fixedClock()
    const ctx = testCtx(db, clock)
    const d = await planDeload(ctx, 7)
    clock.advance(3 * 86_400_000)
    const decision = await stopIntervention(ctx, d.id)
    expect(deloadWindows(await listInterventions(db))).toEqual([{ from: '2026-11-02', to: '2026-11-04' }])
    await undoDecision(ctx, decision)
    expect(deloadWindows(await listInterventions(db))).toEqual([{ from: '2026-11-02', to: '2026-11-08' }])
  })

  it('a change that is kept stays in the plan and makes room for the next one', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const a = await acceptIntervention(ctx, D())
    const decision = await reviewIntervention(ctx, a.id, { outcome: 'improved', action: 'keep' })
    expect(decision.after).toMatchObject({ status: 'active', outcome: 'improved', reviewOn: null })
    expect([isKept(decision.after), isTrial(decision.after)]).toEqual([true, false])
    // It had its review.
    await expect(reviewIntervention(ctx, a.id, { outcome: 'worse', action: 'stop' })).rejects.toMatchObject({ code: 'state' })
    const next = await acceptIntervention(ctx, D({ kind: 'heavy-single' }))
    expect(isTrial(next)).toBe(true)
    // Back to a trial would make two at once.
    await expect(undoDecision(ctx, decision)).rejects.toMatchObject({ code: 'state' })
    // Taken out later, what it did stays on record.
    expect((await stopIntervention(ctx, a.id)).after).toMatchObject({ status: 'completed', outcome: 'improved' })
  })

  it('two weeks for sleep and food are being tried for every lift, any other shared change is not', async () => {
    const ctx = testCtx(testDb())
    const shared = await acceptIntervention(ctx, D({ liftKey: 'all', kind: 'recovery-focus' }))
    const own = await acceptIntervention(ctx, D({ liftKey: 'squat' }))
    expect(['bench', 'squat', 'deadlift'].map((l) => triesLift(shared, l as 'bench'))).toEqual([true, true, true])
    expect(['bench', 'squat', 'deadlift'].map((l) => triesLift(own, l as 'bench'))).toEqual([false, true, false])
    expect(triesLift({ ...shared, kind: 'deload' }, 'bench')).toBe(false)
    expect(triesLift({ ...shared, status: 'abandoned' }, 'bench')).toBe(false)
  })

  it('more time moves the review; every decision can be taken back exactly once', async () => {
    const db = testDb()
    const clock = fixedClock()
    const ctx = testCtx(db, clock)
    const a = await acceptIntervention(ctx, D())
    clock.advance(21 * 86_400_000)
    const more = await reviewIntervention(ctx, a.id, { outcome: 'no-change', action: 'extend' })
    expect(more.after).toMatchObject({ status: 'active', outcome: null, reviewOn: '2026-12-21' })
    await undoDecision(ctx, more)
    expect(await db.interventions.get(a.id)).toMatchObject({ status: 'active', outcome: null, reviewOn: a.reviewOn })
    await expect(undoDecision(ctx, more)).rejects.toMatchObject({ code: 'conflict' })
    const stop = await stopIntervention(ctx, a.id)
    expect(stop.after.status).toBe('abandoned')
    await undoDecision(ctx, stop)
    expect(await db.interventions.get(a.id)).toMatchObject({ status: 'active' })
  })
})

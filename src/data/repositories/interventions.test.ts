import { describe, expect, it } from 'vitest'
import { testCtx, testDb } from '../../test/fixtures'
import { abandonIntervention, acceptIntervention, completeIntervention, deloadWindows, listInterventions, planDeload, rejectIntervention, undoIntervention, type InterventionDraft } from './interventions'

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
  it('accepts one change per lift at a time, with a review date; completes with an outcome', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const a = await acceptIntervention(ctx, D())
    expect(a).toMatchObject({ status: 'active', liftKey: 'bench' })
    expect(a.reviewOn).not.toBeNull()
    await expect(acceptIntervention(ctx, D({ kind: 'heavy-single', title: 'Weekly single' }))).rejects.toMatchObject({ code: 'state' })
    // Another lift is fine.
    await acceptIntervention(ctx, D({ liftKey: 'squat' }))
    const done = await completeIntervention(ctx, a.id, 'improved')
    expect(done).toMatchObject({ status: 'completed', outcome: 'improved' })
    await expect(completeIntervention(ctx, a.id, 'worse')).rejects.toMatchObject({ code: 'state' })
    const audit = await db.auditEvents.where('[entity+entityId]').equals(['intervention', a.id]).toArray()
    expect(audit.map((x) => x.action)).toEqual(['accept', 'update'])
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
    await completeIntervention(ctx, next.id, 'improved')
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
    const windows = deloadWindows(await listInterventions(db))
    expect(windows).toEqual([{ from: d.startedOn, to: d.reviewOn }])
    await abandonIntervention(ctx, d.id)
    expect(deloadWindows(await listInterventions(db))).toEqual([])
  })
})

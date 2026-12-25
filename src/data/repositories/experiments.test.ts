import { describe, expect, it } from 'vitest'
import { fixedClock, testCtx, testDb } from '../../test/fixtures'
import { migrateTables } from '../exportImport'
import {
  decideExperiment,
  deleteExperiment,
  listExperiments,
  pauseExperiment,
  resumeExperiment,
  startExperiment,
  stopExperiment,
  updateReported,
  type ExperimentDraft,
} from './experiments'
import { listInterventions } from './interventions'

const DAY = 86_400_000

const D = (over: Partial<ExperimentDraft> = {}): ExperimentDraft => ({
  templateId: 'paused-bench',
  variable: 'paused-bench',
  liftKey: 'bench',
  title: 'Paused bench for secondary bench work',
  hypothesis: 'Paused bench for secondary bench work improves my comparable bench.',
  change: 'Make one bench session a week a paused bench.',
  safety: 'Stop if the shoulder complains.',
  evidenceIds: ['plateau:bench'],
  weeks: 4,
  planChange: {
    liftKey: 'bench',
    kind: 'variation',
    title: 'Paused bench for secondary bench work',
    hypothesis: null,
    evidenceIds: [],
    exerciseId: 'paused-bench',
    reviewDays: 28,
    test: 'Comparable bench estimate after four weeks.',
    analysisStatus: null,
  },
  ...over,
})

const RESULT = (verdict: 'improved' | 'inconclusive' | 'insufficient' = 'improved') => ({
  verdict,
  headline: 'Up about 4 kg.',
  effectKg: 4,
  low: 1,
  high: 7,
  baselineN: 10,
  followN: 8,
  computedOn: '2026-11-30',
})

describe('experiments repository', () => {
  it('starting makes exactly one linked plan change, with baseline and review windows', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const e = await startExperiment(ctx, D())
    expect(e).toMatchObject({
      status: 'active',
      liftKey: 'bench',
      startedOn: '2026-11-02',
      reviewOn: '2026-11-30',
      baselineStart: '2026-09-21',
      baselineEnd: '2026-11-01',
    })
    const ivs = await listInterventions(db)
    expect(ivs).toHaveLength(1)
    expect(ivs[0]).toMatchObject({
      id: e.interventionId,
      status: 'active',
      kind: 'variation',
      exerciseId: 'paused-bench',
    })
    const audit = await db.auditEvents
      .where('[entity+entityId]')
      .equals(['experiment', e.id])
      .toArray()
    expect(audit[0]!.summary).toMatch(/plan changed/)
  })

  it('one experiment per lift; a template without a plan change touches no plan', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    await startExperiment(ctx, D())
    await expect(
      startExperiment(ctx, D({ templateId: 'rest-duration', planChange: null })),
    ).rejects.toMatchObject({ code: 'state' })
    const squat = await startExperiment(
      ctx,
      D({
        liftKey: 'squat',
        templateId: 'rest-duration',
        variable: 'rest-duration',
        planChange: null,
      }),
    )
    expect(squat.interventionId).toBeNull()
    expect(await listInterventions(db)).toHaveLength(1)
    await expect(
      startExperiment(ctx, D({ liftKey: 'deadlift', planChange: null, weeks: 20 })),
    ).rejects.toMatchObject({ code: 'validation' })
  })

  it('a plan-change clash with an active plateau change refuses the whole start (atomic)', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    await startExperiment(
      ctx,
      D({ liftKey: 'squat', planChange: { ...D().planChange!, liftKey: 'squat' } }),
    )
    await stopExperiment(ctx, (await listExperiments(db))[0]!.id, { undoPlanChange: false })
    // The squat intervention is still active, so a second plan change on squat must fail…
    await expect(
      startExperiment(
        ctx,
        D({ liftKey: 'squat', planChange: { ...D().planChange!, liftKey: 'squat' } }),
      ),
    ).rejects.toMatchObject({ code: 'state' })
    // …and leave no half-made experiment behind.
    expect((await listExperiments(db)).map((e) => e.status)).toEqual(['stopped'])
  })

  it('pausing excludes days and moves the review back by the paused time', async () => {
    const db = testDb()
    const clock = fixedClock()
    const ctx = testCtx(db, clock)
    const e = await startExperiment(ctx, D({ planChange: null }))
    clock.advance(7 * DAY)
    const p = await pauseExperiment(ctx, e.id)
    expect(p.status).toBe('paused')
    await expect(pauseExperiment(ctx, e.id)).rejects.toMatchObject({ code: 'state' })
    clock.advance(5 * DAY)
    const r = await resumeExperiment(ctx, e.id)
    expect(r.status).toBe('active')
    expect(r.pauses).toEqual([{ start: '2026-11-09', end: '2026-11-13' }])
    expect(r.reviewOn).toBe('2026-12-05')
  })

  it('revert rolls the plan change back; keep leaves it; training data is never touched', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const counts = async () => ({
      sets: await db.sets.count(),
      sessions: await db.sessions.count(),
      programs: await db.programs.count(),
    })
    const before = await counts()
    const a = await startExperiment(ctx, D())
    const done = await decideExperiment(ctx, a.id, 'revert', RESULT())
    expect(done).toMatchObject({ status: 'completed', decision: 'revert', endedOn: '2026-11-02' })
    // Out of the plan, with what the experiment found.
    expect(await db.interventions.get(a.interventionId!)).toMatchObject({ status: 'completed', outcome: 'improved' })
    await expect(decideExperiment(ctx, a.id, 'keep', RESULT())).rejects.toMatchObject({
      code: 'state',
    })

    const b = await startExperiment(ctx, D())
    const kept = await decideExperiment(ctx, b.id, 'keep', RESULT('inconclusive'))
    expect(kept.status).toBe('inconclusive')
    // Still in the plan, and nothing asks about it a second time.
    expect(await db.interventions.get(b.interventionId!)).toMatchObject({ status: 'active', outcome: 'inconclusive', reviewOn: null })
    expect(await counts()).toEqual(before)
  })

  it('ended before there was anything to see, the plan change counts as stopped, not as tried', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const e = await startExperiment(ctx, D())
    await decideExperiment(ctx, e.id, 'revert', RESULT('insufficient'))
    expect(await db.interventions.get(e.interventionId!)).toMatchObject({ status: 'abandoned', outcome: null })
  })

  it('stopping undoes the plan change by default; reported confounders are stored', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const e = await startExperiment(ctx, D())
    const rep = await updateReported(ctx, e.id, {
      sleep: true,
      technique: false,
      otherProgramming: true,
      note: 'Travel week',
    })
    expect(rep.reported).toMatchObject({ sleep: true, otherProgramming: true })
    const s = await stopExperiment(ctx, e.id, { undoPlanChange: true })
    expect(s.status).toBe('stopped')
    expect((await db.interventions.get(e.interventionId!))!.status).toBe('abandoned')
  })

  it('only finished experiments can be deleted, permanently', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const e = await startExperiment(ctx, D({ planChange: null }))
    await expect(deleteExperiment(ctx, e.id)).rejects.toMatchObject({ code: 'state' })
    await stopExperiment(ctx, e.id, { undoPlanChange: true })
    await deleteExperiment(ctx, e.id)
    expect(await db.experiments.get(e.id)).toBeUndefined()
    expect(await listExperiments(db)).toEqual([])
  })

  it('v6 export files import with an empty experiments table', () => {
    expect(migrateTables({ coachThreads: [] }, 6).experiments).toEqual([])
    expect(migrateTables({ experiments: [{ id: 'x' }] }, 7).experiments).toEqual([{ id: 'x' }])
  })
})

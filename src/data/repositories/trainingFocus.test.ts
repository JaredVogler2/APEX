import { describe, expect, it } from 'vitest'
import { reviewInvestigationCheck } from '../../domain/strength/focusReview'
import { localDateOf } from '../../domain/time/time'
import { fixedClock, testCtx, testDb } from '../../test/fixtures'
import { applyImport, buildExport, previewImport } from '../exportImport'
import { endSession, logSet, sessionBundle, startSession, substituteSlot } from './sessions'
import {
  acknowledgeTrainingFocusFollowup,
  adjustTrainingFocus,
  advanceTrainingFocus,
  getActiveTrainingFocus,
  listTrainingFocuses,
  pauseTrainingFocus,
  resumeTrainingFocus,
  reviewTrainingFocus,
  startTrainingFocus,
  stopTrainingFocus,
  type TrainingFocusDraft,
} from './trainingFocus'

const oneDay = 86_400_000
const draft: TrainingFocusDraft = {
  title: 'Core bracing',
  region: 'abs',
  exerciseId: 'plank',
  lifts: ['squat', 'deadlift'],
  goalIds: ['goal-total'],
  goalTitles: ['1,000 lb total'],
  evidence: [
    { kind: 'brace-report', summary: 'Lost position in two squat sessions.', lift: 'squat' },
  ],
  baseline: [
    {
      id: 'plank-time',
      label: 'Plank hold',
      kind: 'capacity',
      tracking: 'duration',
      exerciseId: 'plank',
      observations: [{ value: 20, localDate: '2026-10-30', sessionId: 'session-baseline' }],
    },
  ],
}

describe('training focus persistence', () => {
  it('keeps one open focus, moves a review date through a pause, and preserves a closed result', async () => {
    const db = testDb()
    const clock = fixedClock()
    const ctx = testCtx(db, clock)
    const focus = await startTrainingFocus(ctx, draft)
    expect(focus).toMatchObject({
      status: 'active',
      trialNumber: 1,
      reviewOn: '2026-11-30',
      ...draft,
    })
    await expect(startTrainingFocus(ctx, draft)).rejects.toThrow(/already|open/i)
    await expect(pauseTrainingFocus(ctx, focus.id, focus.rev + 1)).rejects.toThrow(/changed/i)
    const paused = await pauseTrainingFocus(ctx, focus.id, focus.rev)
    expect(await getActiveTrainingFocus(db)).toMatchObject({ status: 'paused' })
    clock.advance(5 * oneDay)
    const resumed = await resumeTrainingFocus(ctx, focus.id, paused.rev)
    expect(resumed).toMatchObject({
      status: 'active',
      reviewOn: '2026-12-05',
      pauses: [{ startedOn: '2026-11-02', endedOn: '2026-11-07' }],
    })
    await expect(
      reviewTrainingFocus(ctx, focus.id, resumed.rev, {
        action: 'maintenance',
        verdict: 'insufficient',
        summary: 'More observations needed.',
      }),
    ).rejects.toThrow(/resolved review/i)
    clock.advance(28 * oneDay)
    const done = await reviewTrainingFocus(ctx, focus.id, resumed.rev, {
      action: 'maintenance',
      verdict: 'resolved',
      summary: 'Capacity and transfer targets met.',
      dose: { completedSets: 11, plannedSets: 12, completedSessions: 6 },
    })
    expect(done).toMatchObject({
      status: 'closed',
      endedOn: '2026-12-05',
      reviews: [{ action: 'maintenance', nextReviewOn: '2027-01-02', trialNumber: 1 }],
    })
    expect(await getActiveTrainingFocus(db)).toBeUndefined()
    expect(await listTrainingFocuses(db)).toEqual([done])
    await expect(acknowledgeTrainingFocusFollowup(ctx, done.id, done.rev)).rejects.toThrow(/due/)
    clock.advance(28 * oneDay)
    const checked = await acknowledgeTrainingFocusFollowup(ctx, done.id, done.rev)
    expect(checked.reviews.at(-1)).toMatchObject({
      nextReviewOn: '2027-01-02',
      followupCheckedOn: '2027-01-02',
    })

    const exportData = await buildExport(db, 'fixture')
    const restoredDb = testDb()
    const preview = await previewImport(restoredDb, exportData)
    await applyImport(testCtx(restoredDb), preview, 'replace')
    expect(await listTrainingFocuses(restoredDb)).toEqual([checked])
  })

  it('freezes the accepted trial when adjusting and keeps backup merges from replacing a newer review', async () => {
    const db = testDb()
    const clock = fixedClock()
    const ctx = testCtx(db, clock)
    const focus = await startTrainingFocus(ctx, draft)
    const olderBackup = await buildExport(db, 'fixture')
    clock.advance(28 * oneDay)
    const adjusted = await adjustTrainingFocus(ctx, focus.id, focus.rev, {
      ...draft,
      exerciseId: 'pallof-press',
      baseline: [],
    })
    expect(adjusted).toMatchObject({
      trialNumber: 2,
      exerciseId: 'pallof-press',
      previousTrials: [{ trialNumber: 1, exerciseId: 'plank', baseline: draft.baseline }],
      reviews: [{ action: 'adjust', verdict: 'reassess', trialNumber: 1 }],
    })
    const stopped = await stopTrainingFocus(ctx, adjusted.id, adjusted.rev)
    const preview = await previewImport(db, olderBackup)
    await applyImport(ctx, preview, 'merge')
    expect(await getActiveTrainingFocus(db)).toBeUndefined()
    expect(await listTrainingFocuses(db)).toEqual([stopped])
  })

  it('keeps a same-exercise equipment substitution assigned and rejects stale attribution', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const focus = await startTrainingFocus(ctx, draft)
    const assignment = { focusId: focus.id, focusTrial: focus.trialNumber }
    const session = await startSession(ctx, {
      kind: 'generated',
      title: 'Focus workout',
      timeBudgetMin: 45,
      slots: [focus.trialNumber + 1, focus.trialNumber].map((focusTrial) => ({
        exerciseId: 'plank',
        equipmentId: null,
        role: 'accessory',
        prescription: [],
        supersetGroup: null,
        focusId: focus.id,
        focusTrial,
      })),
    })
    const bundle = await sessionBundle(db, session.id)
    expect(bundle?.slots[0]?.focusId).toBeUndefined()
    expect(bundle?.slots[1]).toMatchObject(assignment)
    const tagged = bundle!.slots[1]!
    const replacement = await substituteSlot(ctx, tagged.id, 'plank', 'equipment-busy')
    expect(replacement).toMatchObject({ ...assignment, substitutedFrom: tagged.id })
    const different = await substituteSlot(ctx, replacement.id, 'push-up', 'preference')
    expect(different).toMatchObject({ substitutedFrom: replacement.id })
    expect(different.focusId).toBeUndefined()
    expect(await db.slots.where('focusId').equals(focus.id).count()).toBe(2)
  })

  it('records only fresh measured checks and starts a separate linked training trial', async () => {
    const db = testDb()
    const clock = fixedClock()
    const ctx = testCtx(db, clock)
    async function hold(durationSec: number, durationMeasured: boolean) {
      const session = await startSession(ctx, {
        kind: 'freeform',
        title: 'Plank check',
        timeBudgetMin: 15,
        slots: [],
      })
      await logSet(ctx, {
        opId: `hold-${session.id}`,
        sessionId: session.id,
        slotId: null,
        exerciseId: 'plank',
        equipmentId: null,
        setType: 'timed',
        side: 'both',
        entered: null,
        reps: null,
        durationSec,
        durationMeasured,
        rir: null,
        rpe: null,
        restAfterSec: null,
      })
      await endSession(ctx, session.id, { reason: 'completed' })
      return session.id
    }
    const investigation = {
      candidateId: 'trunk-bracing',
      checkId: 'trunk-hold',
      stage: 'check',
      title: 'Compare bracing capacity',
      instructions: 'Use the same setup and record the actual hold.',
      measurementIds: ['plank-time'],
      decision: { measurementId: 'plank-time', supportsWhen: 'below', threshold: 30 },
    } as const
    const checkDraft: TrainingFocusDraft = {
      ...draft,
      investigation: { ...investigation, measurementIds: [...investigation.measurementIds] },
    }
    await hold(60, true)
    clock.advance(3_600_000)
    const focus = await startTrainingFocus(ctx, checkDraft)
    clock.advance(oneDay)
    const first = await hold(21, true)
    clock.advance(oneDay)
    await hold(60, false)
    async function report() {
      return reviewInvestigationCheck({
        focus,
        asOf: localDateOf(clock.now(), clock.timeZone()),
        sets: await db.sets.toArray(),
        sessions: await db.sessions.toArray(),
      })!
    }
    const trainingDraft: TrainingFocusDraft = {
      ...checkDraft,
      investigation: { ...checkDraft.investigation!, stage: 'training' },
    }
    const insufficient = await report()
    expect(insufficient).toMatchObject({
      outcome: 'more-data',
      measurements: [{ evidenceIds: [first] }],
    })
    await expect(
      advanceTrainingFocus(ctx, focus.id, focus.rev, trainingDraft, insufficient),
    ).rejects.toThrow(/two comparable sessions/i)
    clock.advance(oneDay)
    const second = await hold(23, true)
    const supported = await report()
    expect(supported).toMatchObject({
      outcome: 'supports',
      measurements: [{ followup: 22, followupCount: 2, evidenceIds: [first, second] }],
    })
    await expect(
      advanceTrainingFocus(ctx, focus.id, focus.rev, trainingDraft, {
        ...supported,
        outcome: 'mixed',
      }),
    ).rejects.toThrow(/evidence changed/i)
    const advanced = await advanceTrainingFocus(ctx, focus.id, focus.rev, trainingDraft, supported)
    expect(advanced).toMatchObject({
      id: focus.id,
      trialNumber: 2,
      investigation: { stage: 'training', checkId: 'trunk-hold', candidateId: 'trunk-bracing' },
      previousTrials: [
        { trialNumber: 1, investigation: { stage: 'check', checkId: 'trunk-hold' } },
      ],
      reviews: [
        { trialNumber: 1, investigationOutcome: 'supports', measurements: supported.measurements },
      ],
    })
    const restored = testDb()
    const preview = await previewImport(restored, await buildExport(db, 'fixture'))
    await applyImport(testCtx(restored), preview, 'replace')
    expect(await getActiveTrainingFocus(restored)).toEqual(advanced)
  })
})

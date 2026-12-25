import { describe, expect, it } from 'vitest'
import { onboardedDb } from '../../test/fixtures'
import { computeDashboard } from '../../domain/analytics/dashboard'
import { newId } from '../../domain/ids/ids'
import { addDays } from '../../domain/time/time'
import { loadDashboardInput } from '../analyticsInput'
import {
  addSlot,
  adjustRestTimer,
  deleteSession,
  deleteSet,
  draftsFromSession,
  endSession,
  fitSession,
  getActiveSession,
  logSet,
  pauseSession,
  restoreSession,
  restoreSet,
  resumeSession,
  sessionBundle,
  setActiveSlot,
  skipSlot,
  startSession,
  substituteSlot,
  undoFit,
  updateSet,
  updateSlotPrescription,
  type LogSetInput,
} from './sessions'
import type { PlannedSet } from '../records'
import type { RepoCtx } from '../repo'

const work = (reps: number, lbs: number | null, rest = 180): PlannedSet => ({
  setType: 'working',
  targetReps: reps,
  targetRepsMax: null,
  targetLoadKg: lbs === null ? null : lbs * 0.45359237,
  targetRir: 2,
  targetDurationSec: null,
  restSec: rest,
  tempo: null,
  side: 'both',
})

async function setup() {
  const env = await onboardedDb()
  const session = await startSession(env.ctx, {
    kind: 'freeform',
    title: 'Test session',
    timeBudgetMin: 50,
    slots: [
      {
        exerciseId: 'bench-press',
        equipmentId: null,
        role: 'main',
        prescription: [work(5, 225), work(5, 225)],
        supersetGroup: null,
      },
      {
        exerciseId: 'copenhagen-plank',
        equipmentId: null,
        role: 'resilience',
        prescription: [
          {
            ...work(0, null, 60),
            setType: 'timed',
            targetReps: null,
            targetDurationSec: 20,
            side: 'left',
          },
        ],
        supersetGroup: null,
      },
    ],
  })
  const bundle = (await sessionBundle(env.db, session.id))!
  return { ...env, session, bundle }
}

function benchSet(sessionId: string, slotId: string, over: Partial<LogSetInput> = {}): LogSetInput {
  return {
    opId: newId(),
    sessionId,
    slotId,
    exerciseId: 'bench-press',
    equipmentId: null,
    setType: 'working',
    side: 'both',
    entered: { value: 225, unit: 'lb' },
    reps: 5,
    durationSec: null,
    durationMeasured: false,
    rir: 2,
    rpe: null,
    restAfterSec: 180,
    standard: { pause: 'paused', gear: 'raw' },
    ...over,
  }
}

describe('sessions', () => {
  it('starts one in-progress session at a time', async () => {
    const { ctx, session, db } = await setup()
    expect((await getActiveSession(db))?.id).toBe(session.id)
    await expect(
      startSession(ctx, { kind: 'freeform', title: 'x', timeBudgetMin: 50, slots: [] }),
    ).rejects.toMatchObject({ code: 'state' })
  })

  it('rejects unknown exercises', async () => {
    const { ctx } = await onboardedDb()
    await expect(
      startSession(ctx, {
        kind: 'freeform',
        title: 'x',
        timeBudgetMin: 50,
        slots: [
          {
            exerciseId: 'no-such-lift',
            equipmentId: null,
            role: 'main',
            prescription: [],
            supersetGroup: null,
          },
        ],
      }),
    ).rejects.toMatchObject({ code: 'reference' })
  })

  it('logs sets idempotently (duplicate tap) and starts a deadline rest timer', async () => {
    const { ctx, clock, session, bundle, db } = await setup()
    const input = benchSet(session.id, bundle.slots[0]!.id)
    const a = await logSet(ctx, input)
    const b = await logSet(ctx, input)
    expect(a.duplicate).toBe(false)
    expect(b.duplicate).toBe(true)
    expect(b.set.id).toBe(a.set.id)
    expect(await db.sets.count()).toBe(1)
    const s = (await db.sessions.get(session.id))!
    expect(s.restTimer?.deadlineAt).toBe(clock.now() + 180_000)
    expect(a.set.loadKg).toBeCloseTo(102.0582833, 6)
    expect(a.set.entered).toEqual({ value: 225, unit: 'lb' })
    expect(a.set.restBeforeSec).toBeNull() // never inferred without a measured start
  })

  it('counts brace-loss observations once per lift and completed workout', async () => {
    const { ctx, clock, session, bundle, db } = await setup()
    const slotId = bundle.slots[0]!.id
    const { set: work } = await logSet(ctx, benchSet(session.id, slotId, { stickingPoint: 'midrange' }))
    expect(work.braceLoss).toBeUndefined()
    const marked = await updateSet(ctx, work.id, {
      braceAssessment: 'lost',
      phaseAssessment: { phase: 'midrange', outcome: 'limited' },
    }, work.rev)
    expect(marked).toMatchObject({
      braceAssessment: 'lost',
      braceLoss: true,
      phaseAssessment: { phase: 'midrange', outcome: 'limited' },
      stickingPoint: 'midrange',
    })
    const { set: missed } = await logSet(
      ctx,
      benchSet(session.id, slotId, { completed: false, reps: 0, failedReps: 1, braceLoss: true }),
    )
    const readInput = () => loadDashboardInput(db, clock.now(), clock.timeZone())
    expect(computeDashboard(await readInput()).braceObservations).toEqual([])
    await endSession(ctx, session.id, { reason: 'completed' })
    const input = await readInput()
    const liftObservation = { lift: 'bench', sessionId: session.id, localDate: session.localDate }
    expect(computeDashboard(input).braceObservations).toEqual([liftObservation])

    const held = await updateSet(ctx, marked.id, {
      braceAssessment: 'held',
      phaseAssessment: { phase: 'midrange', outcome: 'controlled' },
    }, marked.rev)
    expect(held).toMatchObject({
      braceAssessment: 'held',
      braceLoss: false,
      phaseAssessment: { phase: 'midrange', outcome: 'controlled' },
    })
    expect(computeDashboard(await readInput()).braceObservations).toEqual([liftObservation])

    for (const change of [
      { setType: 'warmup' },
      { standard: { pause: 'touch-and-go' as const } },
      { localDate: addDays(input.asOf, 1) },
      { localDate: addDays(input.asOf, -84) },
    ]) {
      const sets = [{ ...missed, ...change }]
      expect(computeDashboard({ ...input, sets }).braceObservations).toEqual([])
    }

    const abandoned = { ...session, status: 'abandoned' as const }
    expect(computeDashboard({ ...input, sessions: [abandoned] }).braceObservations).toEqual([])
    await deleteSet(ctx, missed.id)
    expect(computeDashboard(await readInput()).braceObservations).toEqual([])
  })

  it('marks a slot done when its planned sets are logged, and active after the first', async () => {
    const { ctx, clock, session, bundle, db } = await setup()
    const slotId = bundle.slots[0]!.id
    await logSet(ctx, benchSet(session.id, slotId))
    expect((await db.slots.get(slotId))!.status).toBe('active')
    clock.advance(200_000)
    await logSet(ctx, benchSet(session.id, slotId))
    expect((await db.slots.get(slotId))!.status).toBe('done')
  })

  it('records timed holds with measured duration and no reps', async () => {
    const { ctx, session, bundle } = await setup()
    const r = await logSet(ctx, {
      opId: newId(),
      sessionId: session.id,
      slotId: bundle.slots[1]!.id,
      exerciseId: 'copenhagen-plank',
      equipmentId: null,
      setType: 'timed',
      side: 'left',
      entered: null,
      reps: null,
      durationSec: 22.4,
      durationMeasured: true,
      rir: null,
      rpe: null,
      restAfterSec: 60,
    })
    expect(r.set).toMatchObject({
      reps: null,
      durationSec: 22.4,
      durationMeasured: true,
      loadKg: null,
      side: 'left',
      loadConvention: 'none',
    })
    const noted = await updateSet(ctx, r.set.id, { note: 'Confirmed time' }, r.set.rev)
    expect(noted.durationMeasured).toBe(true)
    const corrected = await updateSet(ctx, r.set.id, { durationSec: 21.5 }, noted.rev)
    expect(corrected).toMatchObject({ durationSec: 21.5, durationMeasured: false })
  })

  it('validates impossible input (RIR vs RPE conflict, timed set without duration)', async () => {
    const { ctx, session, bundle } = await setup()
    await expect(
      logSet(ctx, benchSet(session.id, bundle.slots[0]!.id, { rir: 3, rpe: 10 })),
    ).rejects.toMatchObject({ code: 'validation' })
    await expect(
      logSet(
        ctx,
        benchSet(session.id, bundle.slots[0]!.id, {
          setType: 'timed',
          reps: null,
          durationSec: null,
        }),
      ),
    ).rejects.toMatchObject({ code: 'validation' })
  })

  it('edits, deletes and undoes sets without corrupting slot status', async () => {
    const { ctx, clock, session, bundle, db } = await setup()
    const slotId = bundle.slots[0]!.id
    const a = await logSet(ctx, benchSet(session.id, slotId))
    clock.advance(1000)
    await logSet(ctx, benchSet(session.id, slotId))
    const edited = await updateSet(
      ctx,
      a.set.id,
      { reps: 4, entered: { value: 230, unit: 'lb' } },
      a.set.rev,
    )
    expect(edited.reps).toBe(4)
    expect(edited.loadKg).toBeCloseTo(230 * 0.45359237, 9)
    const withRom = await updateSet(ctx, a.set.id, { romNote: 'Pain-free to parallel', isometricAngle: null }, edited.rev)
    expect(withRom.romNote).toBe('Pain-free to parallel')
    await expect(updateSet(ctx, a.set.id, { reps: 3 }, a.set.rev)).rejects.toMatchObject({
      code: 'conflict',
    })
    await deleteSet(ctx, a.set.id)
    expect((await db.slots.get(slotId))!.status).toBe('active')
    await restoreSet(ctx, a.set.id)
    expect((await db.slots.get(slotId))!.status).toBe('done')
    const audit = await db.auditEvents
      .where('[entity+entityId]')
      .equals(['set', a.set.id])
      .toArray()
    expect(audit.map((x) => x.action)).toEqual(['create', 'update', 'update', 'delete', 'restore'])
  })

  it('substitutes an exercise, keeping the original as skipped and clearing loads', async () => {
    const { ctx, session, bundle, db } = await setup()
    const next = await substituteSlot(ctx, bundle.slots[0]!.id, 'db-bench', 'equipment-busy')
    const fresh = (await sessionBundle(db, session.id))!
    expect(fresh.slots.map((s) => [s.exerciseId, s.status])).toEqual([
      ['bench-press', 'skipped'],
      ['db-bench', 'pending'],
      ['copenhagen-plank', 'pending'],
    ])
    expect(next.substitutedFrom).toBe(bundle.slots[0]!.id)
    expect(next.prescription.every((p) => p.targetLoadKg === null)).toBe(true)
    expect((await db.sessions.get(session.id))!.activeSlotId).toBe(next.id)
  })

  it('swaps in only the sets still to do, one for each side when the new exercise is one-sided', async () => {
    const { ctx, clock, session, bundle } = await setup()
    const slot = bundle.slots[0]!
    clock.advance(1000)
    const { set } = await logSet(ctx, benchSet(session.id, slot.id))
    clock.advance(1000)
    await deleteSet(ctx, (await logSet(ctx, benchSet(session.id, slot.id))).set.id)
    const next = await substituteSlot(ctx, slot.id, 'db-row', 'equipment-busy')
    expect(next.prescription.map((p) => p.side)).toEqual(slot.prescription.slice(1).flatMap(() => ['left', 'right']))
    expect((await sessionBundle(ctx.db, session.id))!.sets.map((s) => s.id)).toEqual([set.id])
  })

  it('adds exercises mid-session and skips with a reason', async () => {
    const { ctx, session, bundle, db } = await setup()
    const added = await addSlot(
      ctx,
      session.id,
      {
        exerciseId: 'face-pull',
        equipmentId: null,
        role: 'accessory',
        prescription: [work(12, null, 60)],
        supersetGroup: null,
      },
      { position: 1 },
    )
    expect(added.addedMidSession).toBe(true)
    await skipSlot(ctx, bundle.slots[1]!.id, 'time')
    const fresh = (await sessionBundle(db, session.id))!
    expect(fresh.slots.map((s) => s.exerciseId)).toEqual([
      'bench-press',
      'face-pull',
      'copenhagen-plank',
    ])
    expect(fresh.slots[2]!.skipReason).toBe('time')
  })

  it('pauses, adjusts the timer and ends early with reasons on unfinished work', async () => {
    const { ctx, clock, session, bundle, db } = await setup()
    await logSet(ctx, benchSet(session.id, bundle.slots[0]!.id))
    await adjustRestTimer(ctx, session.id, 15)
    expect((await db.sessions.get(session.id))!.restTimer!.durationSec).toBe(195)
    await pauseSession(ctx, session.id)
    clock.advance(60_000)
    await resumeSession(ctx, session.id)
    const s = (await db.sessions.get(session.id))!
    expect(s.pauses).toEqual([{ start: s.pauses[0]!.start, end: s.pauses[0]!.start + 60_000 }])
    const ended = await endSession(ctx, session.id, {
      reason: 'time',
      nextSessionNote: 'Start with bench',
    })
    expect(ended.status).toBe('completed')
    expect(ended.nextSessionNote).toBe('Start with bench')
    const fresh = (await sessionBundle(db, session.id))!
    expect(fresh.slots.map((x) => [x.status, x.skipReason])).toEqual([
      ['done', null],
      ['skipped', 'time'],
    ])
    await expect(logSet(ctx, benchSet(session.id, bundle.slots[0]!.id))).rejects.toMatchObject({
      code: 'state',
    })
  })

  it('ending with no sets marks the session abandoned', async () => {
    const { ctx, session } = await setup()
    expect((await endSession(ctx, session.id, { reason: 'other' })).status).toBe('abandoned')
  })

  it('soft-deletes and restores a session with its sets', async () => {
    const { ctx, session, bundle, db } = await setup()
    await logSet(ctx, benchSet(session.id, bundle.slots[0]!.id))
    await endSession(ctx, session.id, { reason: 'completed' })
    await deleteSession(ctx, session.id)
    expect((await db.sets.toArray()).every((s) => s.deletedAt !== null)).toBe(true)
    await restoreSession(ctx, session.id)
    expect((await sessionBundle(db, session.id))!.sets).toHaveLength(1)
  })

  it('requires confirmation for the current sets and restores a discarded workout as finished', async () => {
    const { ctx, clock, session, bundle, db } = await setup()
    await logSet(ctx, benchSet(session.id, bundle.slots[0]!.id))
    await pauseSession(ctx, session.id)
    clock.advance(60_000)
    await expect(deleteSession(ctx, session.id, { confirmedActiveSetCount: 0 })).rejects.toMatchObject({
      code: 'conflict',
    })
    expect((await getActiveSession(db))?.id).toBe(session.id)
    expect((await sessionBundle(db, session.id))?.sets).toHaveLength(1)

    await deleteSession(ctx, session.id, { confirmedActiveSetCount: 1 })
    expect(await getActiveSession(db)).toBeUndefined()
    expect((await sessionBundle(db, session.id))?.sets).toEqual([])
    await restoreSession(ctx, session.id)

    const restored = (await sessionBundle(db, session.id))!
    expect(restored.session).toMatchObject({
      deletedAt: null,
      status: 'completed',
      endedAt: clock.now(),
      activeSlotId: null,
      pauses: [{ end: clock.now() }],
    })
    expect(restored.slots.map((slot) => slot.status)).toEqual(['done', 'skipped'])
    expect(restored.sets).toHaveLength(1)
    expect(await getActiveSession(db)).toBeUndefined()
  })

  it('repeats a previous session from what was actually performed', async () => {
    const { ctx, clock, session, bundle } = await setup()
    await logSet(
      ctx,
      benchSet(session.id, bundle.slots[0]!.id, { reps: 6, entered: { value: 230, unit: 'lb' } }),
    )
    clock.advance(1000)
    await endSession(ctx, session.id, { reason: 'completed' })
    const drafts = draftsFromSession((await sessionBundle(ctx.db, session.id))!)
    expect(drafts).toHaveLength(1)
    expect(drafts[0]!.prescription[0]).toMatchObject({ targetReps: 6, setType: 'working' })
    expect(drafts[0]!.prescription[0]!.targetLoadKg).toBeCloseTo(230 * 0.45359237, 9)
  })
})

describe('fitting a running workout to the time left', () => {
  const hold = { ...work(0, null, 60), setType: 'timed' as const, targetReps: null, targetDurationSec: 30 }
  async function running() {
    const env = await onboardedDb()
    const session = await startSession(env.ctx, {
      kind: 'generated', title: 'Bench heavy', timeBudgetMin: 50, planEstimateSec: 2900, pace: 1.1,
      slots: [
        { exerciseId: 'bench-press', equipmentId: null, role: 'main', prescription: [work(5, 225), work(5, 225), work(5, 225)], supersetGroup: null, priority: 1 },
        { exerciseId: 'leg-extension-iso', equipmentId: null, role: 'resilience', prescription: [hold, hold], supersetGroup: null, priority: 4, due: true },
        { exerciseId: 'barbell-row', equipmentId: null, role: 'accessory', prescription: [work(10, 135, 90), work(10, 135, 90), work(10, 135, 90)], supersetGroup: null, priority: 2 },
      ],
    })
    const slots = async () => (await sessionBundle(env.db, session.id))!.slots
    const now = async () => (await db().get(session.id))!
    const db = () => env.db.sessions
    return { ...env, session, slots, now }
  }

  it('keeps what the planner knows about each exercise, and the pace it counted with', async () => {
    const { slots, now } = await running()
    expect((await slots()).map((s) => [s.priority, s.due])).toEqual([[1, undefined], [4, true], [2, undefined]])
    expect((await now()).pace).toBe(1.1)
  })

  it('leaves out and shortens in one step, and takes it back in one step', async () => {
    const { ctx, clock, session, slots, now } = await running()
    clock.advance(10 * 60_000)
    const was = await slots()
    const { changes, before } = await fitSession(ctx, session.id, 14)
    expect(changes.map((c) => [c.exerciseId, c.kind])).toEqual([['barbell-row', 'out']])
    const row = (await slots())[2]!
    expect(row).toMatchObject({ status: 'skipped', skipReason: 'time' })
    expect(row.fullPrescription).toHaveLength(3)
    expect((await now()).timeBudgetMin).toBe(24)
    await undoFit(ctx, before)
    expect((await slots()).map(({ rev: _r, updatedAt: _u, ...s }) => s)).toEqual(was.map(({ rev: _r, updatedAt: _u, ...s }) => s))
    expect((await now()).timeBudgetMin).toBe(50)
  })

  it('moves on when the exercise under way is left out, and back again', async () => {
    const { ctx, session, slots, now } = await running()
    const row = (await slots())[2]!
    await setActiveSlot(ctx, session.id, row.id)
    const { before } = await fitSession(ctx, session.id, 14)
    expect((await now()).activeSlotId).toBe((await slots())[0]!.id)
    await undoFit(ctx, before)
    expect((await now()).activeSlotId).toBe(row.id)
  })

  it('brings everything back, with time for it', async () => {
    const { ctx, clock, session, slots, now } = await running()
    clock.advance(45 * 60_000)
    await fitSession(ctx, session.id, 5)
    expect((await slots()).filter((s) => s.status === 'skipped')).toHaveLength(2)
    const { changes } = await fitSession(ctx, session.id, null)
    expect(changes.length).toBeGreaterThan(1)
    expect((await slots()).map((s) => [s.prescription.length, s.status, s.fullPrescription])).toEqual([[3, 'pending', undefined], [2, 'pending', undefined], [3, 'pending', undefined]])
    expect((await now()).timeBudgetMin).toBeGreaterThan(60)
  })

  it('keeps sets logged after fitting when it is taken back', async () => {
    const { ctx, clock, session, slots } = await running()
    const { before } = await fitSession(ctx, session.id, 6)
    const [bench] = await slots()
    expect(bench!.prescription).toHaveLength(2)
    for (let i = 0; i < 2; i++) {
      clock.advance(180_000)
      await logSet(ctx, benchSet(session.id, bench!.id))
    }
    expect((await slots())[0]!.status).toBe('done')
    await undoFit(ctx, before)
    expect((await slots())[0]).toMatchObject({ status: 'active' })
    expect((await slots())[0]!.prescription).toHaveLength(3)
    expect((await sessionBundle(ctx.db, session.id))!.sets).toHaveLength(2)
  })

  it('an exercise picked by hand comes back whole and counts as the athlete’s choice', async () => {
    const { ctx, session, slots } = await running()
    await fitSession(ctx, session.id, 14)
    const row = (await slots())[2]!
    await setActiveSlot(ctx, session.id, row.id)
    const back = (await slots())[2]!
    expect(back).toMatchObject({ status: 'pending', skipReason: null, chosen: true })
    expect(back.prescription).toHaveLength(3)
    expect(back.fullPrescription).toBeUndefined()
  })

  it('more time never brings back what the athlete left out for pain, nor does taking the fit back', async () => {
    const pain = {
      skipped: async (ctx: RepoCtx, id: string) => void (await skipSlot(ctx, id, 'pain')),
      swapped: async (ctx: RepoCtx, id: string) => void (await substituteSlot(ctx, id, 'chest-supported-row', 'pain')),
    }
    for (const [how, leaveOut] of Object.entries(pain))
      for (const more of ['everything', 'some', 'undo'] as const) {
        const { ctx, session, slots, now } = await running()
        const bench = (await slots())[0]!
        await setActiveSlot(ctx, session.id, bench.id)
        const { before } = await fitSession(ctx, session.id, 6)
        expect((await slots())[0]!.fullPrescription).toHaveLength(3)
        await leaveOut(ctx, bench.id)
        if (more === 'undo') await undoFit(ctx, before)
        else await fitSession(ctx, session.id, more === 'everything' ? null : 30)
        const [after, ...rest] = await slots()
        expect(after, `${how}, ${more}`).toMatchObject({ exerciseId: 'bench-press', status: 'skipped', skipReason: 'pain' })
        expect((await now()).activeSlotId, `${how}, ${more}`).not.toBe(bench.id)
        expect(rest.some((s) => s.exerciseId === 'barbell-row' && s.status === 'pending'), `${how}, ${more}`).toBe(true)
        // Picked again by hand, it is whole.
        await setActiveSlot(ctx, session.id, bench.id)
        expect((await slots())[0]).toMatchObject({ status: 'pending', prescription: bench.prescription })
      }
  })

  it('takes sets the athlete changed as the plan', async () => {
    const { ctx, session, slots } = await running()
    await fitSession(ctx, session.id, 6)
    const bench = (await slots())[0]!
    expect(bench.fullPrescription).toHaveLength(3)
    await updateSlotPrescription(ctx, bench.id, bench.prescription.map((p) => ({ ...p, targetLoadKg: 90 })))
    // Taken back, the sets left out for time can come back too.
    await updateSlotPrescription(ctx, bench.id, bench.prescription, bench.fullPrescription)
    expect((await slots())[0]!.fullPrescription).toHaveLength(3)
    await updateSlotPrescription(ctx, bench.id, bench.prescription.map((p) => ({ ...p, targetLoadKg: 90 })))
    await fitSession(ctx, session.id, null)
    expect((await slots())[0]!.prescription.map((p) => p.targetLoadKg)).toEqual([90, 90])
  })

  it('does nothing to a workout that has ended', async () => {
    const { ctx, session } = await running()
    const { before } = await fitSession(ctx, session.id, 14)
    await endSession(ctx, session.id, { reason: 'time' })
    await expect(fitSession(ctx, session.id, 20)).rejects.toMatchObject({ code: 'state' })
    await expect(undoFit(ctx, before)).rejects.toMatchObject({ code: 'state' })
  })
})

import { describe, expect, it, vi } from 'vitest'
import { getExercise } from '../../domain/catalog/catalog'
import { estimateLoggedEnergy } from '../../domain/energy/workout'
import { fixedClock, testCtx, testDb } from '../../test/fixtures'
import { applyImport, buildExport, previewImport } from '../exportImport'
import { addBodyMass, deleteBodyMass, listBodyMass } from './body'
import { addEquipment, removeEquipment } from './equipment'
import { deleteCustomExercise, saveCustomExercise, type CustomExerciseInput } from './exercises'
import { importPaperWorkout, type PaperSet, type PaperWorkout } from './paperWorkout'
import { deleteSession, getActiveSession, sessionBundle, startSession } from './sessions'

const bench: PaperSet = {
  exerciseId: 'bench-press',
  setType: 'working',
  side: 'both',
  load: 125,
  reps: 5,
  durationSec: null,
}

const sheet: PaperWorkout = {
  date: '2026-07-12',
  time: '18:30',
  minutes: 50,
  unit: 'lb',
  title: 'Push day',
  sets: [bench],
}

describe('paper workout import', () => {
  it('saves the reviewed workout in local history without disturbing a live session', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const active = await startSession(ctx, {
      title: 'Live',
      kind: 'freeform',
      slots: [],
      timeBudgetMin: 50,
    })
    const saved = await importPaperWorkout(ctx, {
      ...sheet,
      notes: 'Evening',
      sets: [
        { ...bench, setType: 'warmup', load: 45 },
        {
          ...bench,
          rir: 2,
          painScore: 0,
          note: 'Paused',
          standard: { pause: 'paused', gear: 'raw' },
        },
        {
          ...bench,
          exerciseId: 'copenhagen-plank',
          load: null,
          setType: 'timed',
          side: 'left',
          durationSec: 25,
          reps: null,
        },
        { ...bench, reps: 0 },
      ],
    })
    expect(await getActiveSession(db)).toEqual(active)
    expect(await db.bodyMetrics.count()).toBe(0)
    const bundle = (await sessionBundle(db, saved.id))!
    expect(bundle.session).toMatchObject({
      title: sheet.title,
      notes: 'Evening',
      status: 'completed',
      kind: 'freeform',
      paper: true,
      source: 'import',
      tz: 'America/Chicago',
      localDate: sheet.date,
      startedAt: Date.UTC(2026, 6, 12, 23, 30),
      endedAt: Date.UTC(2026, 6, 13, 0, 20),
      restTimer: null,
    })
    expect(estimateLoggedEnergy(bundle.session, bundle.sets, 75)).toBeNull()
    expect(bundle.slots.map((s) => s.exerciseId)).toEqual([
      'bench-press',
      'copenhagen-plank',
      'bench-press',
    ])
    expect(bundle.slots.every((s) => s.status === 'done' && s.source === 'import')).toBe(true)
    expect(bundle.sets.map((s) => s.slotId)).toEqual([0, 0, 1, 2].map((n) => bundle.slots[n]!.id))
    expect(bundle.sets[1]).toMatchObject({
      entered: { value: 125, unit: 'lb' },
      source: 'import',
      localDate: sheet.date,
      verification: 'none',
      bodyMassKg: null,
      standard: { pause: 'paused', gear: 'raw' },
      restBeforeSec: null,
      planned: null,
      rir: 2,
      painScore: 0,
      note: 'Paused',
    })
    expect(bundle.sets[1]!.loadKg).toBeCloseTo(56.69904625, 7)
    expect(bundle.sets[2]).toMatchObject({
      side: 'left',
      reps: null,
      durationSec: 25,
      durationMeasured: false,
      completed: true,
    })
    expect(bundle.sets[3]).toMatchObject({ completed: false, failedReps: 1, standard: null })
    expect(bundle.sets.map((s) => s.completedAt)).toEqual(
      [3, 2, 1, 0].map((ms) => saved.endedAt! - ms),
    )
    expect(
      await db.auditEvents.where('[entity+entityId]').equals(['session', saved.id]).first(),
    ).toMatchObject({
      action: 'import',
      actor: 'import',
    })
  })

  it('handles assistance, bands and custom exercises in the correct database', async () => {
    const db = testDb('demo')
    const ctx = testCtx(db)
    const { id: _id, ...row } = getExercise('lateral-raise')!
    const own = await saveCustomExercise(ctx, {
      ...(row as unknown as CustomExerciseInput),
      name: 'Custom',
    })
    const saved = await importPaperWorkout(ctx, {
      ...sheet,
      unit: 'kg',
      sets: [
        { ...bench, exerciseId: 'assisted-pull-up', load: 10 },
        { ...bench, exerciseId: 'band-pull-apart', load: null, bandLabel: 'Red' },
        { ...bench, exerciseId: own.id, load: 2.5, rpe: 8, failedReps: 1 },
      ],
    })
    expect(saved.source).toBe('demo')
    const { sets } = (await sessionBundle(db, saved.id))!
    expect(sets[0]).toMatchObject({ source: 'demo', loadKg: null, assistanceKg: 10 })
    expect(sets[1]).toMatchObject({ loadKg: null, bandLabel: 'Red' })
    expect(sets[2]).toMatchObject({
      loadKg: 2.5,
      entered: { value: 2.5, unit: 'kg' },
      loadConvention: 'per-hand',
      rpe: 8,
      failedReps: 1,
      completed: true,
    })
    await deleteCustomExercise(ctx, own.id)
    await expect(
      importPaperWorkout(ctx, {
        ...sheet,
        time: '19:00',
        sets: [{ ...bench, exerciseId: own.id }],
      }),
    ).rejects.toMatchObject({ code: 'reference' })
  })

  it('serializes duplicate saves, and allows a fresh import after deleting the old one', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const weighed = { ...sheet, bodyWeight: 175.5 }
    const results = await Promise.allSettled([
      importPaperWorkout(ctx, weighed),
      importPaperWorkout(ctx, weighed),
    ])
    expect(results.filter((r) => r.status === 'rejected')).toMatchObject([
      { reason: { code: 'conflict' } },
    ])
    expect(await db.sessions.count()).toBe(1)
    expect(await db.sets.count()).toBe(1)
    const original = (await db.sessions.toArray())[0]!
    await deleteSession(ctx, original.id)
    expect((await importPaperWorkout(ctx, weighed)).id).not.toBe(original.id)
    expect(await db.bodyMetrics.count()).toBe(1)
  })

  it('tracks body weight at workout start and snapshots it on each reviewed set', async () => {
    const db = testDb()
    const saved = await importPaperWorkout(testCtx(db), {
      ...sheet,
      bodyWeight: 178.5,
      sets: [bench, { ...bench, exerciseId: 'pull-up', load: 0 }],
    })
    const [weight] = await listBodyMass(db)
    expect(weight).toMatchObject({
      measuredAt: saved.startedAt,
      localDate: sheet.date,
      tz: saved.tz,
      source: 'import',
      entered: { value: 178.5, unit: 'lb' },
    })
    expect(weight!.valueKg).toBeCloseTo(178.5 * 0.45359237, 7)
    const bundle = (await sessionBundle(db, saved.id))!
    expect(bundle.sets.map((s) => s.bodyMassKg)).toEqual([weight!.valueKg, weight!.valueKg])
  })

  it('reuses a same-day weigh-in in different units without overwriting it', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const existing = await addBodyMass(ctx, {
      measuredAt: Date.UTC(2026, 6, 12, 12),
      entered: { value: 200, unit: 'lb' },
    })
    const saved = await importPaperWorkout(ctx, { ...sheet, unit: 'kg', bodyWeight: 90.7 })
    expect(await listBodyMass(db)).toEqual([existing])
    expect((await sessionBundle(db, saved.id))!.sets[0]!.bodyMassKg).toBe(90.7)
  })

  it('protects different weights recorded in the same minute and ignores deleted weigh-ins', async () => {
    const db = testDb('demo')
    const ctx = testCtx(db)
    const earlier = await addBodyMass(ctx, {
      measuredAt: Date.UTC(2026, 6, 12, 23, 30, 45),
      entered: { value: 85, unit: 'kg' },
    })
    const weighed = { ...sheet, unit: 'kg' as const, bodyWeight: 83.5 }
    await expect(importPaperWorkout(ctx, weighed)).rejects.toMatchObject({ code: 'conflict' })
    expect(await listBodyMass(db)).toEqual([earlier])
    expect(await db.sessions.count()).toBe(0)
    await deleteBodyMass(ctx, earlier.id)
    const saved = await importPaperWorkout(ctx, weighed)
    expect(await listBodyMass(db)).toMatchObject([
      { source: 'demo', valueKg: 83.5, measuredAt: saved.startedAt },
    ])
  })

  it('rejects out-of-range body weights and rolls back the weigh-in if a later row fails', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    for (const bodyWeight of [0, 40, 900]) {
      await expect(importPaperWorkout(ctx, { ...sheet, bodyWeight })).rejects.toMatchObject({
        code: 'validation',
      })
    }
    await expect(
      importPaperWorkout(ctx, {
        ...sheet,
        bodyWeight: 200,
        sets: [bench, { ...bench, reps: 999 }],
      }),
    ).rejects.toMatchObject({ code: 'validation' })
    expect(await db.sessions.count()).toBe(0)
    expect(await db.bodyMetrics.count()).toBe(0)
    expect(await db.auditEvents.count()).toBe(0)
  })

  it('keeps loads on different machines separate even if one is no longer available', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const common = { kind: 'machine-selectorized', unit: 'lb' } as const
    const a = await addEquipment(ctx, { ...common, name: 'Old gym', available: false })
    const b = await addEquipment(ctx, { ...common, name: 'New gym', available: true })
    const row = { ...bench, exerciseId: 'lat-pulldown' }
    const saved = await importPaperWorkout(ctx, {
      ...sheet,
      sets: [a.id, a.id, b.id, null].map((equipmentId) => ({ ...row, equipmentId })),
    })
    const { sets, slots } = (await sessionBundle(db, saved.id))!
    expect(slots.map((s) => s.equipmentId)).toEqual([a.id, b.id, null])
    expect(sets.map((s) => s.equipmentId)).toEqual([a.id, a.id, b.id, null])
    expect(sets.map((s) => s.slotId)).toEqual([0, 0, 1, 2].map((n) => slots[n]!.id))
  })

  it('rejects missing, mismatched or deleted machine references before saving', async () => {
    const ctx = testCtx(testDb())
    const machine = await addEquipment(ctx, {
      kind: 'cable',
      unit: 'kg',
      name: 'Cable station',
      available: true,
    })
    const row = { ...bench, exerciseId: 'seated-cable-row', equipmentId: machine.id }
    for (const bad of [
      { ...row, equipmentId: 'missing' },
      { ...row, exerciseId: 'lat-pulldown' },
    ]) {
      await expect(importPaperWorkout(ctx, { ...sheet, sets: [bench, bad] })).rejects.toMatchObject(
        {
          code: 'reference',
        },
      )
    }
    await removeEquipment(ctx, machine.id)
    await expect(importPaperWorkout(ctx, { ...sheet, sets: [row] })).rejects.toMatchObject({
      code: 'reference',
    })
    expect(await ctx.db.sessions.count()).toBe(0)
  })

  it('rejects nonexistent dates and clock times, future workouts, and incomplete or inconsistent rows', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    const invalid: Partial<PaperWorkout>[] = [
      { date: '2026-02-29' },
      { time: '24:01' },
      { date: '2026-03-08', time: '02:30' },
      { date: '2026-11-02', time: '08:45' },
      { minutes: 0 },
      { sets: [] },
      { sets: [bench, { ...bench, load: null }] },
      { sets: [{ ...bench, reps: null }] },
      { sets: [{ ...bench, reps: 1.5 }] },
      { sets: [{ ...bench, rir: 7, rpe: 10 }] },
      { sets: [{ ...bench, load: 4000 }] },
      { sets: [{ ...bench, exerciseId: 'copenhagen-plank', load: null }] },
      {
        sets: [
          {
            ...bench,
            exerciseId: 'copenhagen-plank',
            load: null,
            setType: 'timed',
            reps: null,
            durationSec: 25,
          },
        ],
      },
    ]
    for (const patch of invalid)
      await expect(importPaperWorkout(ctx, { ...sheet, ...patch })).rejects.toMatchObject({
        code: 'validation',
      })
    expect(await db.sessions.count()).toBe(0)
    expect(await db.auditEvents.count()).toBe(0)
  })

  it('preserves the local date in a time zone with a fractional UTC offset', async () => {
    const ctx = testCtx(testDb(), fixedClock(undefined, 'Asia/Kathmandu'))
    const saved = await importPaperWorkout(ctx, { ...sheet, time: '00:00' })
    expect(saved.startedAt).toBe(Date.UTC(2026, 6, 11, 18, 15))
    expect(saved.localDate).toBe(sheet.date)
  })

  it('keeps the workout and linked exercise history through a backup and restore', async () => {
    const db = testDb()
    const saved = await importPaperWorkout(testCtx(db), sheet)
    const target = testDb()
    const backup = JSON.parse(JSON.stringify(await buildExport(db, 'test')))
    await applyImport(testCtx(target), await previewImport(target, backup), 'merge')
    expect(await sessionBundle(target, saved.id)).toEqual(await sessionBundle(db, saved.id))
  })

  it('rolls back the entire transaction on write failure', async () => {
    const db = testDb()
    const ctx = testCtx(db)
    vi.spyOn(db.auditEvents, 'add').mockRejectedValueOnce(
      new DOMException('Full', 'QuotaExceededError'),
    )
    await expect(importPaperWorkout(ctx, sheet)).rejects.toMatchObject({ code: 'quota' })
    expect(await db.sessions.count()).toBe(0)
    expect(await db.slots.count()).toBe(0)
    expect(await db.sets.count()).toBe(0)
  })
})

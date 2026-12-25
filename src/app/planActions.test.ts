import { describe, expect, it } from 'vitest'
import { activeEdits, declinedKeys, listPlanEdits } from '../data/repositories/planEdits'
import { getActiveProgram } from '../data/repositories/programs'
import { changeToday, getSetting } from '../data/repositories/settings'
import { NOTHING_CHOSEN, SETTINGS } from '../data/settings'
import { exerciseName, getExercise } from '../domain/catalog/catalog'
import { applyEdits } from '../domain/planner/edits'
import { templateById } from '../domain/planner/templates'
import { localDateOf } from '../domain/time/time'
import { onboardedDb } from '../test/fixtures'
import { tendonKey } from '../domain/planner/tendon'
import { changeEveryWeek, changeForToday, keepEveryWeek, putBack, resumeTendonWork, settleExtra, startPlan, stopTendonWork, withTodayEdits, type PlanView } from './planActions'
import { newestChoice, todayFrom } from './useToday'

const apex4 = templateById('apex-4')!
const view = (over: Partial<PlanView> = {}): PlanView => ({ baseTemplate: apex4, template: apex4, planEdits: [], plan: { dayKey: 'U1' }, ...over })
const swap = { kind: 'swap' as const, exerciseId: 'bench-press', withExerciseId: 'db-bench' }

describe('changes for today', () => {
  it('belong to the day they were made on and leave the weekly plan alone', async () => {
    const { db, ctx } = await onboardedDb()
    await changeForToday(ctx, view(), [swap])
    expect((await getSetting(db, SETTINGS.today))!.edits).toEqual([{ kind: 'swap', exerciseId: 'bench-press', withExerciseId: 'db-bench', dayKey: 'U1' }])
    expect(await listPlanEdits(db)).toEqual([])
  })

  it('swapping back leaves nothing behind, and other days keep theirs', () => {
    const current = [{ ...swap, dayKey: 'U1' }, { kind: 'remove' as const, exerciseId: 'deadlift', dayKey: 'L2' }]
    expect(withTodayEdits(view(), current, [{ kind: 'swap', exerciseId: 'db-bench', withExerciseId: 'bench-press' }])).toEqual([current[1]])
  })

  it('undo restores exactly what was there', async () => {
    const { db, ctx } = await onboardedDb()
    await changeForToday(ctx, view(), [swap])
    const undo = await changeForToday(ctx, view(), [{ kind: 'add', exerciseId: 'lateral-raise', sets: 2 }])
    expect((await getSetting(db, SETTINGS.today))!.edits).toHaveLength(2)
    await undo()
    expect((await getSetting(db, SETTINGS.today))!.edits).toHaveLength(1)
  })

  it('lapse the next day', async () => {
    const { db, ctx, clock } = await onboardedDb()
    await changeToday(ctx, () => ({ budgetMin: 30, readiness: 'low' }))
    const stored = await getSetting(db, SETTINGS.today)
    expect(todayFrom(stored, '2026-11-02')).toMatchObject({ budgetMin: 30, readiness: 'low' })
    expect(todayFrom(stored, '2026-11-03')).toEqual({ dayKey: null, budgetMin: null, readiness: null, edits: [] })
    clock.advance(86_400_000)
    await changeToday(ctx, () => ({ budgetMin: 40 }))
    expect(await getSetting(db, SETTINGS.today)).toMatchObject({ date: '2026-11-03', budgetMin: 40, readiness: null })
  })

  it('a tap shows at once, and gives way to what was saved', () => {
    const at = (rev: number, budgetMin: number) => ({ ...NOTHING_CHOSEN, date: '2026-11-02', rev, budgetMin })
    expect(newestChoice(at(1, 30), null)?.budgetMin).toBe(30)
    // Two quick taps: the first save arriving must not undo the second tap on screen.
    expect(newestChoice(at(2, 40), at(1, 30))?.budgetMin).toBe(40)
    expect(newestChoice(at(2, 40), at(2, 40))).toEqual(at(2, 40))
    // Starting a workout, undo or another tab saved something newer.
    expect(newestChoice(at(2, 40), at(3, 60))?.budgetMin).toBe(60)
    expect(newestChoice(null, null)).toBeNull()
  })

  it('a damaged value is ignored instead of planned', async () => {
    const { db } = await onboardedDb()
    await db.settings.put({ key: 'training.today', value: { date: '2026-11-02', rev: 1, budgetMin: 999, dayKey: null, readiness: 'normal', edits: [] }, updatedAt: 1 })
    expect(await getSetting(db, SETTINGS.today)).toBeNull()
  })
})

describe('changes for every week', () => {
  it('are saved with a readable title, and undo removes them', async () => {
    const { db, ctx } = await onboardedDb()
    const undo = await changeEveryWeek(ctx, view(), { ...swap, dayKey: 'U1' })
    const [saved] = activeEdits(await listPlanEdits(db))
    expect(saved).toMatchObject({ dayKey: 'U1', templateId: 'apex-4', origin: 'athlete', title: `${exerciseName('db-bench')} instead of Bench press on ${apex4.days[0]!.label}` })
    await undo()
    expect(activeEdits(await listPlanEdits(db))).toEqual([])
  })

  it('today’s change can become permanent, and that can be undone too', async () => {
    const { db, ctx } = await onboardedDb()
    await changeForToday(ctx, view(), [swap])
    const today = (await getSetting(db, SETTINGS.today))!.edits
    const undo = await keepEveryWeek(ctx, view(), today, { exerciseId: 'db-bench' })
    expect((await getSetting(db, SETTINGS.today))!.edits).toEqual([])
    expect(activeEdits(await listPlanEdits(db))).toMatchObject([{ kind: 'swap', withExerciseId: 'db-bench', dayKey: 'U1' }])
    await undo()
    expect((await getSetting(db, SETTINGS.today))!.edits).toHaveLength(1)
    expect(activeEdits(await listPlanEdits(db))).toEqual([])
  })

  const press = { kind: 'swap' as const, exerciseId: 'db-bench', withExerciseId: 'machine-chest-press' }

  it('a second swap for today still knows the lift it replaces', async () => {
    const { db, ctx } = await onboardedDb()
    await changeForToday(ctx, view(), [swap])
    await changeForToday(ctx, view(), [press])
    const today = (await getSetting(db, SETTINGS.today))!.edits
    expect(today).toMatchObject([{ kind: 'swap', exerciseId: 'bench-press', withExerciseId: 'machine-chest-press', dayKey: 'U1' }])

    const undo = await putBack(ctx, { exerciseId: 'machine-chest-press', today: true }, 'U1')
    expect((await getSetting(db, SETTINGS.today))!.edits).toEqual([])
    await undo()

    await keepEveryWeek(ctx, view(), today, { exerciseId: 'machine-chest-press' })
    expect(activeEdits(await listPlanEdits(db))).toMatchObject([{ kind: 'swap', exerciseId: 'bench-press', withExerciseId: 'machine-chest-press', dayKey: 'U1' }])
    expect((await getSetting(db, SETTINGS.today))!.edits).toEqual([])
  })

  it('kept every week, a swap keeps the sets chosen for it', async () => {
    const { db, ctx } = await onboardedDb()
    await changeForToday(ctx, view(), [swap])
    await changeForToday(ctx, view(), [{ kind: 'sets', exerciseId: 'db-bench', sets: 5 }])
    const undo = await keepEveryWeek(ctx, view(), (await getSetting(db, SETTINGS.today))!.edits, { exerciseId: 'db-bench' })
    const saved = activeEdits(await listPlanEdits(db))
    expect(applyEdits(apex4, saved, getExercise).template.days[0]!.slots[0]).toMatchObject({ exerciseId: 'db-bench', sets: 5 })
    await undo()
    expect(activeEdits(await listPlanEdits(db))).toEqual([])
    expect((await getSetting(db, SETTINGS.today))!.edits).toHaveLength(2)
  })

  it('what is put back or kept on one day leaves the other days alone', async () => {
    const { db, ctx } = await onboardedDb()
    await changeForToday(ctx, view(), [swap])
    await changeForToday(ctx, view({ plan: { dayKey: 'U2' } }), [swap])
    await putBack(ctx, { exerciseId: 'db-bench', today: true }, 'U2')
    expect((await getSetting(db, SETTINGS.today))!.edits).toMatchObject([{ withExerciseId: 'db-bench', dayKey: 'U1' }])
  })

  it('keeping what stands in for the plan’s own extra work leaves that extra out today', async () => {
    const { db, ctx } = await onboardedDb()
    await changeForToday(ctx, view(), [{ kind: 'add', exerciseId: 'db-curl', sets: 2, insteadOf: 'rear-delt-fly' }])
    await keepEveryWeek(ctx, view(), (await getSetting(db, SETTINGS.today))!.edits, { exerciseId: 'db-curl' })
    expect(activeEdits(await listPlanEdits(db))).toMatchObject([{ kind: 'add', exerciseId: 'db-curl', sets: 2, dayKey: 'U1' }])
    expect((await getSetting(db, SETTINGS.today))!.edits).toMatchObject([{ kind: 'remove', exerciseId: 'rear-delt-fly', dayKey: 'U1' }])
  })

  it('a test set is for today; kept every week it becomes an ordinary exercise on that day', async () => {
    const { db, ctx } = await onboardedDb()
    await changeForToday(ctx, view(), [{ kind: 'add', exerciseId: 'romanian-deadlift', check: true }])
    const today = (await getSetting(db, SETTINGS.today))!.edits
    expect(today).toMatchObject([{ kind: 'add', exerciseId: 'romanian-deadlift', check: true, dayKey: 'U1' }])
    expect(applyEdits(apex4, today, getExercise).template.days[0]!.slots.find((s) => s.exerciseId === 'romanian-deadlift')).toMatchObject({ scheme: 'check' })
    await keepEveryWeek(ctx, view(), today, { exerciseId: 'romanian-deadlift' })
    const [saved] = activeEdits(await listPlanEdits(db))
    expect(saved).toMatchObject({ kind: 'add', exerciseId: 'romanian-deadlift', sets: null, dayKey: 'U1' })
    expect(saved).not.toHaveProperty('check', true)
    const weekly = applyEdits(apex4, [saved!], getExercise).template.days.flatMap((d) => d.slots).filter((s) => s.exerciseId === 'romanian-deadlift')
    expect(weekly.length).toBeGreaterThan(0)
    expect(weekly.every((s) => s.scheme !== 'check')).toBe(true)
  })

  it('putting an exercise back ends the change behind it', async () => {
    const { db, ctx } = await onboardedDb()
    await changeEveryWeek(ctx, view(), swap)
    const saved = activeEdits(await listPlanEdits(db))
    const mine = applyEdits(apex4, saved, getExercise).template
    const slot = mine.days[0]!.slots[0]!
    expect(slot).toMatchObject({ exerciseId: 'db-bench', editId: saved[0]!.id })
    const undo = await putBack(ctx, slot)
    expect(activeEdits(await listPlanEdits(db))).toEqual([])
    await undo()
    expect(activeEdits(await listPlanEdits(db))).toHaveLength(1)
  })
})

describe('another weekly plan', () => {
  it('drops the day and changes picked for today with the plan they were for; undo brings back both', async () => {
    const { db, ctx } = await onboardedDb()
    await startPlan(ctx, { templateId: 'apex-4', minutesPerSession: 50 })
    await changeToday(ctx, () => ({ dayKey: 'L1', budgetMin: 30, readiness: 'low' }))
    await changeForToday(ctx, view({ plan: { dayKey: 'L1' } }), [{ kind: 'add', exerciseId: 'lateral-raise', sets: 2 }])
    const undo = await startPlan(ctx, { templateId: 'apex-3', minutesPerSession: 60 })
    // How the athlete feels has nothing to do with the plan.
    expect(await getSetting(db, SETTINGS.today)).toMatchObject({ dayKey: null, budgetMin: null, readiness: 'low', edits: [] })
    await undo()
    expect(await getActiveProgram(db)).toMatchObject({ templateId: 'apex-4', minutesPerSession: 50 })
    expect(await getSetting(db, SETTINGS.today)).toMatchObject({ dayKey: 'L1', budgetMin: 30, readiness: 'low', edits: [{ exerciseId: 'lateral-raise' }] })
  })

  it('other minutes for the same plan keep the day and its changes', async () => {
    const { db, ctx } = await onboardedDb()
    await startPlan(ctx, { templateId: 'apex-4', minutesPerSession: 50 })
    await changeToday(ctx, () => ({ dayKey: 'L1', budgetMin: 30 }))
    await startPlan(ctx, { templateId: 'apex-4', minutesPerSession: 60 })
    expect(await getSetting(db, SETTINGS.today)).toMatchObject({ dayKey: 'L1', budgetMin: null })
  })
})

describe('work the plan added to even out the week', () => {
  const slot = { exerciseId: 'lateral-raise', role: 'accessory', priority: 3, optional: true, prescription: [], rationale: '', from: 'balance', region: 'side-delts' } as const

  it('kept every week becomes a normal change, on the same day and for the same reason', async () => {
    const { db, ctx } = await onboardedDb()
    const undo = await settleExtra(ctx, view(), { ...slot, prescription: [] }, { exerciseId: 'lateral-raise', sets: 4 })
    expect(activeEdits(await listPlanEdits(db))).toMatchObject([{ kind: 'add', exerciseId: 'lateral-raise', sets: 4, dayKey: 'U1', templateId: 'apex-4', suggestionKey: 'region-sets:side-delts', reason: 'For side delts.' }])
    await undo()
    expect(activeEdits(await listPlanEdits(db))).toEqual([])
  })

  it('taken out for good, that muscle is left as it is until the "no" lapses', async () => {
    const { db, ctx, clock } = await onboardedDb()
    const undo = await settleExtra(ctx, view(), { ...slot, prescription: [] }, 'leave-out')
    const declined = async () => [...declinedKeys(await listPlanEdits(db), localDateOf(clock.now(), clock.timeZone()))]
    expect(await declined()).toEqual(['region-sets:side-delts'])
    expect(activeEdits(await listPlanEdits(db))).toEqual([])
    clock.advance(57 * 86_400_000)
    expect(await declined()).toEqual([])
    clock.advance(-57 * 86_400_000)
    await undo()
    expect(await declined()).toEqual([])
  })
})

describe('the weekly tendon work of a lift', () => {
  const slot = { exerciseId: 'leg-extension-iso', role: 'resilience', priority: 2, optional: false, due: true, prescription: [], rationale: '', from: 'tendon', tendonFor: 'squat' } as const
  const state = async (db: Awaited<ReturnType<typeof onboardedDb>>['db'], date = '2026-11-02') => ({ declined: [...declinedKeys(await listPlanEdits(db), date)], edits: activeEdits(await listPlanEdits(db)) })

  it('another tendon exercise becomes a fixed part of the plan', async () => {
    const { db, ctx } = await onboardedDb()
    const undo = await settleExtra(ctx, view({ plan: { dayKey: 'L1' } }), { ...slot, prescription: [] }, { exerciseId: 'spanish-squat', sets: 2 })
    expect(await state(db)).toMatchObject({ declined: [], edits: [{ kind: 'add', exerciseId: 'spanish-squat', dayKey: 'L1', purpose: 'tendon', suggestionKey: tendonKey('squat'), reason: 'Weekly tendon work for your squat.' }] })
    await undo()
    expect(await state(db)).toEqual({ declined: [], edits: [] })
  })

  it('something else in its place means no tendon work for that lift; undo brings back both', async () => {
    const { db, ctx } = await onboardedDb()
    const undo = await settleExtra(ctx, view({ plan: { dayKey: 'L1' } }), { ...slot, prescription: [] }, { exerciseId: 'plank', sets: 2 })
    expect(await state(db)).toMatchObject({ declined: [tendonKey('squat')], edits: [{ exerciseId: 'plank' }] })
    await undo()
    expect(await state(db)).toEqual({ declined: [], edits: [] })
  })

  it('can be stopped and brought back, each with a way back', async () => {
    const { db, ctx } = await onboardedDb()
    await settleExtra(ctx, view({ plan: { dayKey: 'L1' } }), { ...slot, prescription: [] }, 'leave-out')
    expect((await state(db)).declined).toEqual([tendonKey('squat')])
    const undoResume = await resumeTendonWork(ctx, 'squat')
    expect((await state(db)).declined).toEqual([])
    await undoResume()
    expect((await state(db)).declined).toEqual([tendonKey('squat')])
    // The other lifts were never touched.
    const undoStop = await stopTendonWork(ctx, 'bench', 'overhead-triceps-extension')
    expect((await state(db)).declined.sort()).toEqual([tendonKey('bench'), tendonKey('squat')])
    await undoStop()
    expect((await state(db)).declined).toEqual([tendonKey('squat')])
  })
})

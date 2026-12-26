import { describe, expect, it } from 'vitest'
import { getExercise } from '../catalog/catalog'
import { refitWords, refitWorkout, type RefitSlot } from './refit'
import { remainingPlanSec, type LoggedSetLike, type PlannedSetLike } from './state'

const P = (setType: PlannedSetLike['setType'], over: Partial<PlannedSetLike> = {}): PlannedSetLike => ({
  setType, targetReps: 5, targetRepsMax: null, targetLoadKg: 80, targetRir: 2, targetDurationSec: null, restSec: 180, tempo: null, side: 'both', ...over,
})
const warm = P('warmup', { restSec: 60 })
const hold = P('timed', { targetReps: null, targetDurationSec: 30, restSec: 60 })
const light = P('working', { targetReps: 10, restSec: 90 })
let order = 0
const slot = (id: string, exerciseId: string, role: RefitSlot['role'], prescription: PlannedSetLike[], over: Partial<RefitSlot> = {}): RefitSlot => ({
  id, exerciseId, role, prescription, order: order++, status: 'pending', priority: { main: 1, secondary: 2, accessory: 3, resilience: 4 }[role] as 1, ...over,
})
/** Bench, squat, tendon work the week needs, two accessories and an optional hold. */
const workout = (): RefitSlot[] => [
  slot('bench', 'bench-press', 'main', [warm, warm, P('top'), P('backoff'), P('backoff'), P('backoff')]),
  slot('squat', 'back-squat', 'secondary', [warm, P('working'), P('working'), P('working')]),
  slot('hold', 'leg-extension-iso', 'resilience', [hold, hold], { due: true }),
  slot('row', 'barbell-row', 'accessory', [light, light, light], { priority: 2 }),
  slot('raise', 'lateral-raise', 'accessory', [light, light, light]),
  slot('extra', 'wall-sit', 'resilience', [hold, hold]),
]
const done = (s: RefitSlot, n: number): LoggedSetLike[] =>
  s.prescription.slice(0, n).map((p, i) => ({ id: `${s.id}${i}`, slotId: s.id, exerciseId: s.exerciseId, setType: p.setType, side: p.side, loadKg: 80, reps: p.targetReps, durationSec: p.targetDurationSec, rir: null, completed: true, completedAt: i }))
const left = (slots: RefitSlot[], sets: LoggedSetLike[] = []) => remainingPlanSec(slots, sets, getExercise)
const fit = (slots: RefitSlot[], leftSec: number, sets: LoggedSetLike[] = [], pace?: number) => refitWorkout({ slots, sets, leftSec, exerciseOf: getExercise, ...(pace ? { pace } : {}) })
/** The workout as it stands after a fit was stored. */
const apply = (slots: RefitSlot[], r: ReturnType<typeof fit>): RefitSlot[] =>
  slots.map((s) => {
    const c = r.changes.find((x) => x.slotId === s.id)
    if (!c) return s
    const { fullPrescription: _was, ...rest } = s
    return { ...rest, prescription: c.prescription, status: c.kind === 'out' ? 'skipped' : 'pending', ...(c.fullPrescription ? { fullPrescription: c.fullPrescription } : {}) }
  })
const kinds = (r: ReturnType<typeof fit>) => Object.fromEntries(r.changes.map((c) => [c.slotId, c.kind === 'out' ? 'out' : `${c.sets}/${c.of}`]))

describe('fitting the rest of a workout to the time left', () => {
  it('changes nothing when everything fits', () => {
    const slots = workout()
    const r = fit(slots, left(slots))
    expect(r).toMatchObject({ changes: [], fits: true })
    expect(r.remainingSec).toBeCloseTo(left(slots), 5)
  })

  it('goes in the same order as a new plan: extras first, tendon work the week needs and the lifts last', () => {
    const slots = workout()
    const all = left(slots)
    expect(kinds(fit(slots, all - 60))).toEqual({ extra: 'out' })
    expect(kinds(fit(slots, all - 5 * 60))).toMatchObject({ extra: 'out', row: '2/3', raise: '2/3' })
    expect(kinds(fit(slots, all - 14 * 60))).toMatchObject({ extra: 'out', raise: 'out' })
    const short = kinds(fit(slots, 30 * 60))
    expect(short).toMatchObject({ extra: 'out', raise: 'out', row: 'out' })
    expect(short).not.toHaveProperty('bench')
    // With hardly any time the main lift keeps its warm-ups and two work sets, whatever the clock says.
    const last = fit(slots, 5 * 60)
    expect(kinds(last)).toEqual({ extra: 'out', raise: 'out', row: 'out', hold: 'out', squat: 'out', bench: '2/4' })
    expect(last.fits).toBe(false)
    expect(last.changes.find((c) => c.slotId === 'bench')!.prescription.map((p) => p.setType)).toEqual(['warmup', 'warmup', 'top', 'backoff'])
  })

  it('never takes away what is done, and lets an exercise that was started end with a set', () => {
    const slots = workout()
    const sets = [...done(slots[0]!, 6), ...done(slots[1]!, 3)]
    const r = fit(slots, 0, sets)
    // Two of three squat sets are done: the third goes, the exercise stays.
    expect(kinds(r)).toEqual({ squat: '2/3', hold: 'out', row: 'out', raise: 'out', extra: 'out' })
    expect(r.remainingSec).toBe(0)
    // Only warmed up so far: at least one set.
    expect(kinds(fit(slots, 0, [...done(slots[0]!, 6), ...done(slots[1]!, 1)]))).toMatchObject({ squat: '1/3' })
  })

  it('brings back what was left out when there is more time, and only that', () => {
    const slots = workout()
    const cut = apply(slots, fit(slots, 30 * 60))
    const more = fit(cut, Infinity)
    expect(more.changes.every((c) => c.kind === 'back' || c.kind === 'longer')).toBe(true)
    const again = apply(cut, more)
    expect(again.map((s) => s.prescription.length)).toEqual(slots.map((s) => s.prescription.length))
    expect(again.some((s) => s.fullPrescription || s.status === 'skipped')).toBe(false)
    // A step in between gives the same result as going there directly.
    const half = left(slots) - 8 * 60
    expect(left(apply(cut, fit(cut, half)))).toBeCloseTo(left(apply(slots, fit(slots, half))), 5)
  })

  it('leaves alone what the athlete skipped, and keeps their own choices longest', () => {
    const slots = workout()
    const skipped = slots.map((s) => (s.id === 'row' ? { ...s, status: 'skipped' as const } : s))
    expect(fit(skipped, Infinity).changes).toEqual([])
    expect(kinds(fit(skipped, 5 * 60))).not.toHaveProperty('row')
    const chosen = slots.map((s) => (s.id === 'raise' ? { ...s, chosen: true } : s))
    expect(kinds(fit(chosen, left(slots) - 8 * 60))).toEqual({ extra: 'out', row: 'out' })
  })

  it('counts with the athlete’s own pace', () => {
    const slots = workout()
    const time = left(slots)
    expect(fit(slots, time).changes).toEqual([])
    expect(fit(slots, time, [], 1.3).changes.length).toBeGreaterThan(1)
  })

  it('works for workouts that were not planned by APEX', () => {
    const slots = workout().map(({ priority: _p, due: _d, ...s }) => s)
    expect(kinds(fit(slots, 12 * 60))).toMatchObject({ extra: 'out', raise: 'out', row: 'out' })
    expect(fit([slot('x', 'bench-press', 'main', [])], 0).changes).toEqual([])
  })

  it('says it in plain words', () => {
    const slots = workout()
    expect(refitWords(fit(slots, left(slots) - 5 * 60).changes)).toEqual(['Leaves out wall sit.', 'Fewer sets of barbell row (2 of 3) and dumbbell lateral raise (2 of 3).'])
    const cut = apply(slots, fit(slots, left(slots) - 5 * 60))
    expect(refitWords(fit(cut, Infinity).changes)).toEqual(['Brings back wall sit, 3 sets of barbell row and 3 sets of dumbbell lateral raise.'])
    expect(refitWords([])).toEqual([])
  })
})

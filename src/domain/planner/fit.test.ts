import { describe, expect, it } from 'vitest'
import type { PlannedSetLike } from '../session/state'
import { estimateSession } from '../timing/timeModel'
import { dropLastSet, fitToTime, workSets } from './fit'
import type { PlannedSlot } from './generate'

const set = (over: Partial<PlannedSetLike> = {}): PlannedSetLike => ({ setType: 'working', targetReps: 8, targetRepsMax: null, targetLoadKg: 50, targetRir: 2, targetDurationSec: null, restSec: 120, tempo: null, side: 'both', ...over })
const slot = (exerciseId: string, role: PlannedSlot['role'], priority: PlannedSlot['priority'], sets = 3, over: Partial<PlannedSlot> = {}): PlannedSlot => ({ exerciseId, role, priority, optional: priority >= 3, prescription: Array.from({ length: sets }, () => set()), rationale: '', ...over })
const main = { ...slot('bench-press', 'main', 1), prescription: [set({ setType: 'warmup' }), set({ setType: 'top' }), set({ setType: 'backoff' }), set({ setType: 'backoff' }), set({ setType: 'backoff' })] }
const session = [
  main,
  slot('close-grip-bench', 'secondary', 2),
  slot('db-row', 'accessory', 2),
  slot('db-curl', 'accessory', 3),
  slot('lateral-raise', 'accessory', 2, 3, { editId: 'e1' }),
  slot('wrist-extension-slow', 'resilience', 4, 2),
  slot('external-rotation', 'resilience', 4, 2),
]
const estimate = (xs: readonly PlannedSlot[]) => estimateSession(xs.map((s) => ({ setupSec: 60, secPerRep: 3, sets: s.prescription.map((p) => ({ reps: p.targetReps ?? 8, durationSec: p.targetDurationSec, restSec: p.restSec, tempo: null })) })))
const fit = (minutes: number, slots: readonly PlannedSlot[] = session, need?: (s: PlannedSlot) => number) => fitToTime({ slots, budgetSec: minutes * 60, estimate, nameOf: (id) => id, ...(need ? { need } : {}) })
const ids = (r: { slots: PlannedSlot[] }) => r.slots.map((s) => s.exerciseId)

describe('fitting a session to the time available', () => {
  it('changes nothing when it fits', () => {
    const r = fit(180)
    expect(r.slots).toEqual(session)
    expect(r).toMatchObject({ trimmed: [], fits: true })
  })

  it('what goes at a budget has already gone at every shorter one', () => {
    const order = ['external-rotation', 'db-curl', 'wrist-extension-slow', 'db-row', 'close-grip-bench']
    let before = new Set<string>()
    for (let m = 120; m >= 10; m--) {
      const left = ids(fit(m))
      const gone = new Set(order.filter((id) => !left.includes(id)))
      for (const id of before) expect(gone.has(id)).toBe(true)
      // Always the first few of one fixed order.
      expect([...gone]).toEqual(order.slice(0, gone.size))
      // An accepted change outlasts all of the plan's own support work, and may come back later.
      if (!left.includes('lateral-raise')) expect(gone.size).toBeGreaterThanOrEqual(4)
      before = gone
    }
    expect(before.size).toBe(order.length)
  })

  it('minutes left over go back to due tendon work and accepted changes, never past the time', () => {
    const due = session.map((s) => (s.exerciseId === 'wrist-extension-slow' ? { ...s, due: true } : s))
    const at = (m: number) => fit(m, due)
    const back = [...Array(60).keys()].map((k) => at(k + 12)).filter((r) => r.fits && !ids(r).includes('close-grip-bench'))
    // The second lift is out, and what it left behind is used.
    expect(back.some((r) => ids(r).includes('wrist-extension-slow'))).toBe(true)
    expect(back.some((r) => ids(r).includes('lateral-raise'))).toBe(true)
    for (const r of back) {
      expect(new Set(ids(r)).size).toBe(r.slots.length)
      expect(r.trimmed.length).toBe(new Set(r.trimmed.map((t) => t.exerciseId)).size)
      for (const s of r.slots) expect(workSets(s.prescription)).toBeGreaterThan(0)
      // An exercise that is in the session is never also listed as left out.
      for (const t of r.trimmed.filter((x) => ids(r).includes(x.exerciseId))) expect(t.what).toMatch(/: \d+ of \d+ sets$/)
    }
  })

  it('never shortens a rest or a warm-up and always keeps the main lift', () => {
    for (let m = 10; m <= 90; m += 5) {
      const r = fit(m)
      expect(ids(r)[0]).toBe('bench-press')
      const lift = r.slots[0]!.prescription
      expect(lift.filter((s) => s.setType === 'warmup')).toHaveLength(1)
      expect(lift.filter((s) => s.setType === 'top')).toHaveLength(1)
      for (const s of r.slots.flatMap((x) => x.prescription)) expect(s.restSec).toBe(120)
      if (r.fits) expect(r.estimate.total).toBeLessThanOrEqual(m * 60)
    }
    expect(fit(10).fits).toBe(false)
  })

  it('tendon work that is still due outlasts accessories and accepted changes', () => {
    const due = session.map((s) => (s.exerciseId === 'wrist-extension-slow' ? { ...s, due: true } : s))
    for (let m = 90; m >= 15; m--) {
      const left = ids(fit(m, due))
      if (!left.includes('wrist-extension-slow')) for (const id of ['db-row', 'db-curl']) expect(left).not.toContain(id)
    }
  })

  it('drops the optional exercise the week needs least', () => {
    const two = [main, slot('db-curl', 'accessory', 3), slot('standing-calf-raise', 'accessory', 3)]
    const minutes = Math.floor(estimate(two.slice(0, 2)).total / 60) + 1
    expect(ids(fit(minutes, two, (s) => (s.exerciseId === 'standing-calf-raise' ? 5 : 0)))).toEqual(['bench-press', 'standing-calf-raise'])
    expect(ids(fit(minutes, two, (s) => (s.exerciseId === 'db-curl' ? 5 : 0)))).toEqual(['bench-press', 'db-curl'])
  })

  it('says what was left out, once per exercise and reason', () => {
    const r = fit(45)
    expect(new Set(r.trimmed.map((t) => t.exerciseId + t.reason)).size).toBe(r.trimmed.length)
  })
})

describe('counting and dropping sets', () => {
  const pair = [set({ side: 'left' }), set({ side: 'right' })]
  it('a left and right pair is one set, and goes together', () => {
    expect(workSets([...pair, ...pair])).toBe(2)
    expect(dropLastSet([...pair, ...pair])).toEqual(pair)
  })
  it('an extra set for one side goes on its own', () => {
    expect(workSets([...pair, set({ side: 'left' })])).toBe(2)
    expect(dropLastSet([...pair, set({ side: 'left' })])).toEqual(pair)
  })
  it('a top set is never dropped', () => {
    expect(dropLastSet([set({ setType: 'top' })])).toBeNull()
  })
})

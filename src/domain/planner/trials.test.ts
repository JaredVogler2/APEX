import { describe, expect, it } from 'vitest'
import { withWeek, plannerInput } from '../../test/plannerInput'
import { SimAthlete } from '../../test/athlete'
import { followPlan } from '../../test/followPlan'
import { epley } from '../strength/e1rm'
import type { MeasureSources } from './changes'
import { trialRoom, type PlanContext } from './fixes'
import { extraLiftDay, planSession, type PlannerInput, type SessionPlan } from './generate'
import type { LastSet } from './progression'
import { TEMPLATES, templateById, type LiftKey } from './templates'
import { liftSets as weekSets, plannedWeek } from './week'

/** An accepted change has to show in the workouts it was accepted for. Saying yes to nothing is the bug these guard against. */
type Trial = PlannerInput['interventions'][number]
const trial = (kind: string, liftKey = 'squat', exerciseId: string | null = null): Trial => ({ liftKey, kind, exerciseId })
const LIFTS: LiftKey[] = ['bench', 'squat', 'deadlift']

const work = (p: SessionPlan, pick: (s: SessionPlan['slots'][number]) => boolean = () => true) => p.slots.filter(pick).flatMap((s) => s.prescription.filter((x) => x.setType !== 'warmup'))
/** Every day of a plan with and without changes, long enough that nothing is trimmed. */
const days = (templateId: string, interventions: Trial[] = [], over: Partial<PlannerInput> = {}) =>
  templateById(templateId)!.days.map((d) => planSession(plannerInput({ templateId, dayKey: d.key, budgetMin: 90, interventions, ...over })))
const liftSets = (plans: readonly SessionPlan[], lift: LiftKey) => plans.reduce((n, p) => n + work(p, (s) => s.lift === lift).length, 0)

describe('a change that was accepted changes the workouts', () => {
  it('a lighter week makes every day lighter, whatever week the plan is in', () => {
    for (const t of TEMPLATES) {
      const normal = days(t.id)
      const lighter = days(t.id, [trial('deload', 'all')])
      for (const [i, p] of lighter.entries()) {
        const before = normal[i]!
        expect(p.phase, t.id).toBe('review')
        expect(p.notes.join(' ')).toMatch(/Lighter week, as you asked/)
        const mains = (x: SessionPlan) => work(x, (s) => s.role === 'main' || s.role === 'secondary')
        expect(mains(p).length, `${t.id} ${p.dayKey}`).toBeLessThan(mains(before).length)
        expect(Math.min(...mains(p).map((s) => s.targetRir!))).toBeGreaterThan(Math.min(...mains(before).map((s) => s.targetRir!)))
      }
    }
  })

  it('one week with less of a lift: about a third fewer of its sets, the rest untouched', () => {
    for (const t of TEMPLATES)
      for (const lift of LIFTS) {
        const before = days(t.id)
        const after = days(t.id, [trial('reduce-volume', lift)])
        const [had, has] = [liftSets(before, lift), liftSets(after, lift)]
        expect(has / had, `${t.id} ${lift}`).toBeGreaterThanOrEqual(0.55)
        expect(has / had, `${t.id} ${lift}`).toBeLessThanOrEqual(0.8)
        for (const other of LIFTS.filter((l) => l !== lift)) expect(liftSets(after, other), `${t.id} ${other}`).toBe(liftSets(before, other))
        // The weight stays: it is the amount of work that drops.
        const top = (ps: SessionPlan[]) => ps.flatMap((p) => p.slots.filter((s) => s.lift === lift)).map((s) => s.prescription.find((x) => x.setType !== 'warmup')!.targetLoadKg)
        expect(top(after)).toEqual(top(before))
      }
  })

  it('spreading a lift out adds a light day for it and takes a set off the heavy one', () => {
    let spread = 0
    for (const t of TEMPLATES)
      for (const lift of LIFTS) {
        const extra = extraLiftDay(t, lift)
        const before = days(t.id)
        const after = days(t.id, [trial('redistribute-frequency', lift)])
        const trained = (ps: SessionPlan[]) => ps.filter((p) => p.slots.some((s) => s.lift === lift)).map((p) => p.dayKey)
        if (!extra) {
          // Every day trains it already: nothing to spread, so nothing changes and it is not offered.
          expect(after, `${t.id} ${lift}`).toEqual(before)
          continue
        }
        spread++
        expect(trained(after).sort(), `${t.id} ${lift}`).toEqual([...trained(before), extra].sort())
        expect(liftSets(after, lift) - liftSets(before, lift), `${t.id} ${lift}`).toBeLessThanOrEqual(1)
      }
    expect(spread).toBeGreaterThan(5)
  })

  it('one more back-off set is one more set, on the first day with the lift each time', () => {
    for (const t of TEMPLATES) {
      const before = days(t.id)
      const after = days(t.id, [trial('add-backoff', 'bench')])
      expect(liftSets(after, 'bench'), t.id).toBeGreaterThan(liftSets(before, 'bench'))
    }
  })

  it('an extra exercise comes on two days a week at most, away from each other', () => {
    for (const t of TEMPLATES) {
      const after = days(t.id, [trial('accessory', 'bench', 'skull-crusher')])
      const on = after.filter((p) => p.slots.some((s) => s.exerciseId === 'skull-crusher')).map((p) => p.dayKey)
      expect(on.length, t.id).toBeGreaterThanOrEqual(1)
      expect(on.length, t.id).toBeLessThanOrEqual(2)
    }
  })
})

const measure: MeasureSources = { asOf: '2026-10-05', weeks: [], estimateKg: () => null, tendonSessions: () => null, sideGap: () => null }
const context = (templateId: string, usualMin: number): PlanContext => {
  const input = withWeek(plannerInput({ templateId }), undefined, usualMin)
  return { input, usualMin, week: plannedWeek(input, usualMin), measure, formatKg: (kg) => `${Math.round(kg)} kg` }
}

describe('every other option', () => {
  it('shows in the workouts wherever it is offered', () => {
    const shown: Record<string, number> = {}
    for (const t of TEMPLATES) {
      const c = context(t.id, 90)
      for (const lift of LIFTS)
        for (const [kind, exerciseId] of [['heavy-single', null], ['technique-practice', null], ['rep-range-lower', null], ['variation', { bench: 'spoto-press', squat: 'tempo-squat', deadlift: 'deficit-deadlift' }[lift]]] as const) {
          const change = trial(kind, lift, exerciseId)
          const changed = JSON.stringify(days(t.id, [change])) !== JSON.stringify(days(t.id))
          // Null: it would change nothing, or push out too much, and isn't offered.
          if (trialRoom(change as never, c) === null) continue
          expect(changed, `${t.id} ${lift} ${kind}`).toBe(true)
          shown[kind] = (shown[kind] ?? 0) + 1
        }
    }
    for (const kind of ['heavy-single', 'technique-practice', 'rep-range-lower', 'variation']) expect(shown[kind], kind).toBeGreaterThan(5)
  })

  it('keeps the weight where it is, or raises it in smaller steps, when that is what was accepted', () => {
    // An easy last set: the weight would go up.
    const lastSet = (): LastSet => ({ loadKg: 60, reps: 8, rir: 4, missed: false })
    for (const t of TEMPLATES) {
      const loads = (kinds: Trial[]) => days(t.id, kinds, { lastSet }).flatMap((p) => p.slots.filter((s) => s.exerciseId === 'bench-press' && s.role === 'main').flatMap((s) => s.prescription.filter((x) => x.setType !== 'warmup').slice(0, 1).map((x) => x.targetLoadKg!)))
      const usual = loads([])
      expect(Math.max(...usual), t.id).toBeGreaterThan(60)
      for (const kind of ['hold-load', 'recovery-focus']) expect(Math.max(...loads([trial(kind, 'bench')])), `${t.id} ${kind}`).toBeLessThanOrEqual(60)
      const smaller = loads([trial('smaller-increments', 'bench')])
      expect(smaller.reduce((a, b) => a + b, 0), `${t.id} smaller steps`).toBeLessThan(usual.reduce((a, b) => a + b, 0))
      expect(Math.max(...smaller)).toBeGreaterThan(60)
    }
  })
})

describe('what an option costs in a normal week', () => {
  it('is unknown (null) for one that would change nothing', () => {
    // Bench is trained on all three days of APEX 3, so it cannot be spread further.
    expect(trialRoom(trial('redistribute-frequency', 'bench') as never, context('apex-3', 50))).toBeNull()
    // Advice that changes no exercise costs nothing.
    expect(trialRoom(trial('log-effort', 'bench') as never, context('apex-3', 50))).toEqual({ cost: '' })
  })

  it('names what a new variation takes the place of', () => {
    expect(trialRoom(trial('variation', 'bench', 'close-grip-bench') as never, context('apex-3', 60))!.cost).toMatch(/^It takes the place of Long-pause bench on Deadlift \+ bench volume\.$/)
    // The lift itself makes way on one day and stays on the others.
    expect(trialRoom(trial('variation', 'bench', 'paused-bench') as never, context('novice-3', 50))!.cost).toBe('It takes the place of Bench press on Squat + bench 2.')
  })
})

describe('one more set for a lift that stopped improving', () => {
  const more = (lift: LiftKey, dayKey?: string) => ({ ...trial('add-backoff', lift), ...(dayKey ? { dayKey } : {}) }) as Parameters<typeof trialRoom>[0]
  const sets = (c: PlanContext, change?: ReturnType<typeof more>) => {
    const week = change ? plannedWeek({ ...c.input, interventions: [change] }, c.usualMin) : c.week
    return LIFTS.map((l) => weekSets(week, l))
  }

  it('has room for every lift in the usual plan at 50 minutes', () => {
    const c = context('apex-3', 50)
    const [bench, squat, deadlift] = sets(c)
    for (const lift of LIFTS) expect(trialRoom(more(lift), c), lift).not.toBeNull()
    // The bench has sets to spare: the deadlift gets one of them, and the offer says so.
    expect(sets(c, more('deadlift'))).toEqual([bench! - 1, squat, deadlift! + 1])
    expect(trialRoom(more('deadlift'), c)).toEqual({ cost: 'It means fewer sets of Long-pause bench on Deadlift + bench volume.' })
  })

  it('takes nothing from a lift that needs its sets itself, or that has few', () => {
    expect(trialRoom(more('deadlift'), context('apex-3', 50), ['deadlift', 'bench'])).toBeNull()
    // Two days a week: eight bench sets, none to spare.
    const two = context('apex-2', 50)
    expect(sets(two)[0]).toBeLessThan(10)
    expect(trialRoom(more('deadlift'), two)).toBeNull()
  })

  it('goes on one day when every day with the lift is too much', () => {
    const c = context('apex-3', 50)
    const room = trialRoom(more('squat'), c)!
    expect(c.input.template.days.map((d) => d.key)).toContain(room.dayKey)
    expect(sets(c, more('squat', room.dayKey))).toEqual([sets(c)[0], sets(c)[1]! + 1, sets(c)[2]])
    // Longer workouts have room for it on both days.
    const longer = context('apex-3', 60)
    expect(trialRoom(more('squat'), longer)!.dayKey).toBeUndefined()
    expect(sets(longer, more('squat'))[1]).toBe(sets(longer)[1]! + 2)
  })

  it('stays with the lift when another plan has it on other days', () => {
    // Day B of APEX 3 has no squat.
    const [a, b, c] = days('apex-3', [more('squat', 'B')])
    const plain = days('apex-3')
    expect(liftSets([a!, b!, c!], 'squat')).toBe(liftSets(plain, 'squat') + 2)
    expect(liftSets(days('apex-3', [more('squat', 'C')]), 'squat')).toBe(liftSets(plain, 'squat') + 1)
  })
})

describe('back-off sets', () => {
  const heavy = (last: LastSet | null, over: Partial<PlannerInput> = {}) => {
    const p = planSession(plannerInput({ templateId: 'apex-3', dayKey: 'A', lastSet: (id) => (id === 'bench-press' ? last : null), ...over }))
    const sets = p.slots.find((s) => s.exerciseId === 'bench-press')!.prescription
    return { top: sets.find((s) => s.setType === 'top')!, backs: sets.filter((s) => s.setType === 'backoff') }
  }
  /** Reps left when a set of these reps is done by someone with this max. */
  const left = (max: number, load: number, reps: number) => 30 * (max / load - 1) - reps

  it('leave one more rep than the top set, by weight as well as on paper', () => {
    for (const e1rmKg of [80, 100, 120, 160, 200]) {
      const { top, backs } = heavy(null, { lifts: { bench: { e1rmKg, baseline: null } } })
      expect(backs.length).toBeGreaterThan(0)
      const max = epley(top.targetLoadKg!, top.targetReps! + top.targetRir!)
      for (const b of backs) {
        expect(b).toMatchObject({ targetReps: 5, targetRir: top.targetRir! + 1 })
        // One jump of rounding at most, always on the lighter side.
        expect(left(max, b.targetLoadKg!, 5)).toBeGreaterThanOrEqual(b.targetRir! - 0.01)
        expect(left(max, b.targetLoadKg!, 5)).toBeLessThan(b.targetRir! + 1.6)
      }
    }
  })

  it('go by what the last top set showed when it was harder than planned', () => {
    const asPlanned = heavy({ loadKg: 90, reps: 3, rir: 2, missed: false })
    const harder = heavy({ loadKg: 90, reps: 3, rir: 0, missed: false })
    expect(harder.backs[0]!.targetLoadKg!).toBeLessThan(asPlanned.backs[0]!.targetLoadKg!)
    expect(left(epley(90, 3), harder.backs[0]!.targetLoadKg!, 5)).toBeGreaterThanOrEqual(harder.backs[0]!.targetRir! - 0.01)
  })

  it('stay at the effort they ask for through weeks without progress', () => {
    const athlete = new SimAthlete({ maxKg: { 'bench-press': 100, 'back-squat': 150, deadlift: 180 }, weeklyGain: 0 })
    const { sessions } = followPlan({ templateId: 'apex-3', athlete, weeks: 12 })
    const done = sessions.flatMap((s) => s.sets.filter((x) => x.exerciseId === 'bench-press' && x.setType === 'backoff' && x.rir !== null))
    const off = done.map((x) => x.rir! - x.planned!.targetRir!)
    expect(done.length).toBeGreaterThan(20)
    expect(Math.abs(off.reduce((a, b) => a + b, 0) / off.length)).toBeLessThanOrEqual(1)
    expect(off.filter((d) => Math.abs(d) > 1).length / off.length).toBeLessThan(0.15)
  })
})

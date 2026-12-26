import { describe, expect, it } from 'vitest'
import { plannerInput, withWeek } from '../../test/plannerInput'
import { getExercise } from '../catalog/catalog'
import { evaluateSafety, type RestrictionLike, type SymptomLike } from '../resilience/safety'
import { planSession, type PlannedSlot, type PlannerInput } from './generate'
import { checkWork, supportWork } from './prescribe'
import type { LastHold, LastSet } from './progression'
import { TEMPLATES, templateById } from './templates'

const DAY = '2026-10-05'
const LIFTS = ['bench', 'squat', 'deadlift'] as const
const limit = (exerciseId: string, maxLoadKg: number): RestrictionLike => ({ id: 'r', regions: [], exerciseIds: [exerciseId], patterns: [], rule: 'max-load', maxLoadKg, startsOn: DAY, reviewOn: null, active: true, origin: 'clinician', deletedAt: null })
const sore = (region: SymptomLike['region'], pain: number): SymptomLike => ({ id: 's', at: Date.parse(`${DAY}T08:00:00Z`), localDate: DAY, region, pain, quality: 'ache', morningStiffnessMin: null, redFlags: { suddenPop: false, severeWeakness: false, lossOfFunction: false, numbness: false, rapidSwelling: false, worsening: false, systemic: false }, deletedAt: null })
const last = (over: Partial<LastSet> = {}): LastSet => ({ loadKg: 60, reps: 12, shownReps: 14, rir: 2, missed: false, plannedRir: 2, cleanSessions: 1, missedSessions: 0, ...over })
const held = (over: Partial<LastHold> = {}): LastHold => ({ durationSec: 60, loadKg: 20, plannedSec: 60, completed: true, painScore: null, ...over })
const heaviest = (s: Pick<PlannedSlot, 'prescription'>) => Math.max(0, ...s.prescription.map((x) => x.targetLoadKg ?? 0))
const workSets = (s: Pick<PlannedSlot, 'prescription'> | undefined) => s?.prescription.filter((x) => x.setType !== 'warmup') ?? []

describe('a weight limit', () => {
  it('holds for every planned set: warm-ups, back-offs, heavy singles, tendon work, carries and extras', () => {
    const singles = LIFTS.map((liftKey) => ({ liftKey, kind: 'heavy-single' as const, exerciseId: null }))
    let checked = 0
    for (const t of TEMPLATES)
      for (const d of t.days) {
        // Every exercise has a log heavy enough for the limit to matter.
        const input = plannerInput({ templateId: t.id, dayKey: d.key, budgetMin: 75, interventions: singles, lastSet: () => last(), lastHold: () => held(), exerciseE1rm: () => 85 })
        for (const slot of planSession(withWeek(input, undefined, 75)).slots) {
          if (heaviest(slot) < 5) continue
          const cap = Math.round(heaviest(slot) * 0.7)
          const capped = planSession(withWeek({ ...input, constraints: evaluateSafety([], [limit(slot.exerciseId, cap)], DAY) }, undefined, 75)).slots.find((s) => s.exerciseId === slot.exerciseId)
          if (!capped) continue
          checked++
          expect(heaviest(capped), `${t.id} ${d.key} ${slot.exerciseId}`).toBeLessThanOrEqual(cap + 1e-6)
          expect(capped.rationale, `${t.id} ${d.key} ${slot.exerciseId}`).toMatch(/Capped by a restriction/)
        }
      }
    expect(checked).toBeGreaterThan(100)
  })

  it('a test set starts no heavier than allowed, and does not ask for more', () => {
    const w = checkWork(getExercise('front-squat')!, plannerInput(), 1, false, 40)
    expect(heaviest(w)).toBeLessThanOrEqual(40)
    expect(w.rationale).toMatch(/Capped by a restriction/)
    expect(w.rationale).not.toMatch(/add weight/)
  })
})

describe('one-sided work', () => {
  const work = (id: string, over: Partial<PlannerInput>) => supportWork(getExercise(id)!, plannerInput(over), 'build', { sets: 2, role: 'accessory', hold: false, maxLoadKg: null })
  it('starts lighter after a break on the side that had it, not on the other', () => {
    const w = work('db-row', {
      lastSet: (_id, _reps, q) => last({ loadKg: 30, reps: 10, daysBefore: 7, restSince: q?.side === 'left' ? 45 : 4 }),
      daysSinceTrained: (_id, side) => (side === 'left' ? 45 : 4),
    })
    const [left, right] = (['left', 'right'] as const).map((side) => w.prescription.find((s) => s.side === side)!.targetLoadKg!)
    expect(right).toBe(30)
    expect(left).toBeLessThan(28)
    expect(w.prescription.map((s) => s.side)).toEqual(['left', 'right', 'left', 'right'])
    expect(w.rationale).toMatch(/Each side follows its own log, weaker side first.*45 days/)
  })
  it('leaves the weight open for a side without recent sets instead of handing it the other one’s', () => {
    const w = work('db-row', {
      lastSet: (_id, _reps, q) => (q?.side === 'left' ? null : last({ loadKg: 30, reps: 10 })),
      newestWork: (_id, side) => (side === 'left' ? null : { showedKg: 42, daysBefore: 7, restSince: 4, heaviestKg: 30 }),
    })
    expect(w.prescription.find((s) => s.side === 'left')!.targetLoadKg).toBeNull()
    expect(w.rationale).toMatch(/No recent sets for your left side to go by/)
  })
  it('holds follow each side as well', () => {
    const w = work('suitcase-carry', { lastHold: (_id, side) => held(side === 'right' ? { durationSec: 20, plannedSec: 30 } : { durationSec: 30, plannedSec: 30 }) })
    const [right, left] = [w.prescription[0]!, w.prescription[1]!]
    expect([right.side, left.side]).toEqual(['right', 'left'])
    expect(right.targetDurationSec!).toBeLessThan(left.targetDurationSec!)
  })
})

describe('what a trial adds to a lift', () => {
  const plan = (kind: string, over: Partial<PlannerInput> = {}) => workSets(planSession(plannerInput({ templateId: 'apex-3', dayKey: 'A', budgetMin: 90, interventions: [{ liftKey: 'bench', kind, exerciseId: null }], ...over })).slots.find((s) => s.exerciseId === 'bench-press'))
  const plain = (over: Partial<PlannerInput> = {}) => workSets(planSession(plannerInput({ templateId: 'apex-3', dayKey: 'A', budgetMin: 90, ...over })).slots.find((s) => s.exerciseId === 'bench-press'))
  it.each(['heavy-single', 'add-backoff', 'technique-practice'])('%s waits for a normal week, a normal day and a lift that is free to go up', (kind) => {
    const hold = evaluateSafety([], [{ ...limit('bench-press', 0), rule: 'no-progression', maxLoadKg: null }], DAY)
    expect(plan(kind).length).toBeGreaterThan(plain().length)
    for (const over of [{ weekIndex: 3 }, { readiness: 'low' as const }, { constraints: hold }]) expect(plan(kind, over), JSON.stringify(Object.keys(over))).toEqual(plain(over))
  })
  it('a heavy single is never below the top set it is meant to top', () => {
    // The last top set was far heavier than the estimate says: the single would come out lighter.
    const sets = plan('heavy-single', { lifts: { ...plannerInput().lifts, bench: { e1rmKg: 90, baseline: null } }, lastSet: () => last({ loadKg: 95, reps: 5 }) })
    expect(sets.some((s) => s.targetReps === 1)).toBe(false)
  })
})

describe('a test set', () => {
  const template = { ...templateById('apex-3')!, days: templateById('apex-3')!.days.map((d) => ({ ...d, slots: [...d.slots, { exerciseId: 'front-squat', role: 'accessory' as const, scheme: 'check' as const, priority: 3 as const, sets: 1 }] })) }
  it('is left out while the area it loads is sore, and never swapped for a test of something else', () => {
    const p = planSession(plannerInput({ template, dayKey: 'A', budgetMin: 90, constraints: evaluateSafety([sore('knee', 5)], [], DAY) }))
    expect(p.slots.some((s) => s.scheme === 'check')).toBe(false)
    expect(p.warnings.join(' ')).toMatch(/Front squat: the test set waits after your check-in: it loads your knee/i)
    expect(planSession(plannerInput({ template, dayKey: 'A', budgetMin: 90 })).slots.some((s) => s.exerciseId === 'front-squat' && s.scheme === 'check')).toBe(true)
  })
  it('starts lighter after weeks without that lift and the one it is compared with', () => {
    const at = (days: number | null) => heaviest(checkWork(getExercise('front-squat')!, plannerInput({ daysSinceTrained: () => days })))
    expect(at(60)).toBeLessThan(at(4))
    expect(at(null)).toBe(at(4))
  })
})

import { describe, expect, it } from 'vitest'
import { allExercises, getExercise } from '../catalog/catalog'
import type { Inventory } from '../catalog/graph'
import { checkExercise, evaluateSafety, type SymptomLike } from '../resilience/safety'
import type { PlannedSetLike } from '../session/state'
import type { LocalDate } from '../time/time'
import { estimateSession } from '../timing/timeModel'
import { adaptSession } from './adapt'
import { planSession, type PlannerInput, type SessionPlan } from './generate'
import { restAfter } from './prescribe'
import { topTarget } from './progression'
import { SCHEMES, TEMPLATES, templateById } from './templates'
import { weekReview, type ProgramSessionLike } from './weekly'
import { withWeek } from '../../test/plannerInput'

const AS_OF = '2026-11-28'
const FULL: Inventory = { kinds: new Set(['barbell', 'plates', 'rack', 'bench', 'dumbbells', 'cable', 'machine-selectorized', 'machine-plate-loaded', 'bodyweight-station', 'band']) as Inventory['kinds'] }
const NO_FLAGS = { suddenPop: false, severeWeakness: false, lossOfFunction: false, numbness: false, rapidSwelling: false, worsening: false, systemic: false }
const SY = (region: SymptomLike['region'], pain: number, over: Partial<SymptomLike> = {}): SymptomLike => ({ id: `s-${region}-${pain}`, at: Date.parse(`${AS_OF}T08:00:00Z`), localDate: AS_OF, region, pain, quality: 'ache', morningStiffnessMin: null, redFlags: NO_FLAGS, deletedAt: null, ...over })

const base = (over: Partial<PlannerInput> = {}): PlannerInput => ({
  template: templateById('apex-3')!,
  dayKey: 'A',
  weekIndex: 0,
  budgetMin: 50,
  pool: allExercises(),
  inventory: FULL,
  constraints: evaluateSafety([], [], AS_OF),
  exposure: new Map(),
  lifts: { bench: { e1rmKg: 120, baseline: null }, squat: { e1rmKg: 160, baseline: null }, deadlift: { e1rmKg: 190, baseline: null } },
  lastSet: () => null,
  exerciseE1rm: () => null,
  incrementKg: () => 2.5,
  barKg: (id) => (getExercise(id)?.equipment.includes('barbell') ? 20 : null),
  interventions: [],
  readiness: 'normal',
  ...over,
})

const mainTop = (p: ReturnType<typeof planSession>, id: string) => p.slots.find((s) => s.exerciseId === id)?.prescription.find((x) => x.setType === 'top' || x.setType === 'working')

describe('planner — time budgets', () => {
  it.each([20, 30, 50, 75])('%i minutes: fits the budget or says why not; rests are never cut', (min) => {
    const p = planSession(base({ budgetMin: min }))
    if (p.feasible) expect(p.estimate.total).toBeLessThanOrEqual(min * 60)
    else expect(p.warnings.join(' ')).toMatch(/rests are never cut/)
    // Main lift always first, never dropped for time.
    expect(p.slots[0]!.exerciseId).toBe('bench-press')
    for (const s of p.slots) {
      const ex = getExercise(s.exerciseId)!
      for (const set of s.prescription.filter((x) => x.setType !== 'warmup')) expect(set.restSec).toBeGreaterThanOrEqual(Math.min(...ex.typical.restSec) - 60)
    }
  })

  it('rest follows how hard a set is, never how much time there is', () => {
    const bench = getExercise('bench-press')!
    const [low, high] = bench.typical.restSec
    expect([low, high]).toEqual([150, 240])
    const rest = (role: 'main' | 'secondary', reps: number, rir: number, novice = false) => restAfter(bench, role, { reps, rir }, novice)
    expect(rest('main', 3, 2)).toBe(240)
    expect(rest('main', 5, 2)).toBe(195)
    // Three or more left in reserve, or the first year of training: three minutes.
    expect(rest('main', 5, 3)).toBe(180)
    expect(rest('main', 3, 2, true)).toBe(180)
    expect(rest('secondary', 6, 2)).toBe(195)
    expect(rest('secondary', 5, 3)).toBe(150)
    // The same sets get the same rests in a short and in a long workout.
    const rests = (m: number) => planSession(base({ budgetMin: m })).slots[0]!.prescription.filter((s) => s.setType !== 'warmup').map((s) => s.restSec)
    expect(rests(75)).toEqual([240, 180, 180, 180])
    for (const m of [20, 30, 50]) expect(rests(75).slice(0, rests(m).length)).toEqual(rests(m))
    // And no main lift in any plan ever gets less than three minutes, or its own lower limit when that is less.
    for (const template of TEMPLATES)
      for (const d of template.days)
        for (const s of planSession(base({ template, dayKey: d.key, budgetMin: 60 })).slots.filter((x) => x.role === 'main'))
          for (const set of s.prescription.filter((x) => x.setType !== 'warmup')) expect(set.restSec).toBeGreaterThanOrEqual(Math.min(180, getExercise(s.exerciseId)!.typical.restSec[1]))
  })

  it('more time never means less work; less time trims optional work first', () => {
    const counts = [20, 30, 50, 75].map((m) => planSession(base({ budgetMin: m })))
    const sets = counts.map((p) => p.slots.reduce((t, s) => t + s.prescription.length, 0))
    for (let i = 1; i < sets.length; i++) expect(sets[i]!).toBeGreaterThanOrEqual(sets[i - 1]!)
    const p30 = counts[1]!
    expect(p30.trimmed.length).toBeGreaterThan(0)
    expect(p30.trimmed[0]!.reason).toMatch(/optional|accessory|tendon/)
  })

  it('tendon work the week needs outranks accessories; an extra only fills spare minutes', () => {
    const tendon = { items: [{ lift: 'bench' as const, exerciseId: 'overhead-triceps-extension', dayKey: 'A', tissues: ['distal-triceps' as const] }], without: [], log: { daysSince: {}, trained: new Set<string>(), firstWorkout: 0 } }
    for (const min of [30, 40, 45, 50, 60]) {
      const p = planSession(base({ budgetMin: min, tendon }))
      const accessories = p.slots.filter((s) => s.role === 'accessory').length
      const due = p.slots.filter((s) => s.due)
      if (accessories) expect(due.map((s) => s.exerciseId), `${min} min`).toEqual(['overhead-triceps-extension'])
      // Extras never show up while an accessory is missing or shortened, and are not reported as left out.
      if (p.trimmed.some((t) => /accessory/.test(t.reason)) && p.slots.some((s) => s.from === 'suggested')) expect(p.budgetSec - p.estimate.total, `${min} min`).toBeLessThan(150)
      expect(p.trimmed.map((t) => t.reason)).not.toContain('Time: optional tendon work left out')
    }
  })

  it('time accounting matches the session time model, including warm-ups', () => {
    const p = planSession(base({ budgetMin: 75 }))
    const items = p.slots.map((s) => {
      const ex = getExercise(s.exerciseId)!
      return { setupSec: ex.typical.setupSec, secPerRep: ex.typical.secPerRep, sets: s.prescription.map((x) => ({ reps: x.targetReps ?? ex.typical.repRange[0], durationSec: x.targetDurationSec, restSec: x.restSec, tempo: x.tempo })) }
    })
    expect(p.estimate).toEqual(estimateSession(items))
    expect(p.slots[0]!.prescription.filter((x) => x.setType === 'warmup').length).toBeGreaterThanOrEqual(3)
  })

  it('a very short budget keeps the main lift and reports infeasibility instead of compressing', () => {
    const p = planSession(base({ budgetMin: 12 }))
    expect(p.feasible).toBe(false)
    expect(p.slots.map((s) => s.exerciseId)).toEqual(['bench-press'])
    const work = p.slots[0]!.prescription.filter((x) => x.setType === 'backoff')
    expect(work.length).toBe(1)
  })
})

describe('planner — inputs and safety', () => {
  it.each(['normal', 'low'] as const)('unknown baseline with %s readiness matches the prescribed effort', (readiness) => {
    const p = planSession(base({ lifts: {}, readiness }))
    const top = mainTop(p, 'bench-press')!
    expect(top.targetLoadKg).toBeNull()
    expect(top.targetRir).toBe(readiness === 'low' ? 3 : 2)
    expect(p.slots[0]!.rationale).toContain(`for ${top.targetReps} reps with ${top.targetRir} to spare`)
    // A few sets to find the weight: the empty bar, then heavier each time. No invented numbers.
    const warm = p.slots[0]!.prescription.filter((x) => x.setType === 'warmup')
    expect(warm.map((x) => [x.targetReps, x.targetLoadKg])).toEqual([[8, 20], [5, null], [3, null]])
    expect(p.slots[0]!.rationale).toContain('Start with the empty bar and add weight each warm-up set')
  })

  it('a user-confirmed baseline is used (rounded down) when there is no history', () => {
    const p = planSession(base({ lifts: { bench: { e1rmKg: null, baseline: { loadKg: 100, reps: 5 } } } }))
    // Baseline 100 × 5 → e1RM 116.7; heavy top triple at RIR 2 = 116.7 / (1 + 5/30) = 100.0
    expect(mainTop(p, 'bench-press')!.targetLoadKg).toBe(100)
    expect(p.slots[0]!.rationale).not.toMatch(/No history/)
  })

  it('no bench available: bench work is swapped for an available alternative with a reason', () => {
    const inv: Inventory = { kinds: new Set(['barbell', 'plates', 'rack', 'dumbbells', 'cable', 'bodyweight-station']) as Inventory['kinds'] }
    const p = planSession(base({ inventory: inv }))
    expect(p.slots.map((s) => s.exerciseId)).not.toContain('bench-press')
    expect(p.warnings.some((w) => /Bench press → .*equipment not available/.test(w))).toBe(true)
    expect(p.slots[0]!.substitutedFor).toBe('bench-press')
  })

  it('symptoms take precedence: nothing planned loads a paused area; urgent pauses everything', () => {
    const elbowStop = evaluateSafety([SY('elbow', 6, { quality: 'sharp' })], [], AS_OF)
    const p = planSession(base({ constraints: elbowStop }))
    for (const s of p.slots) expect(checkExercise(getExercise(s.exerciseId)!, elbowStop).mode).not.toBe('blocked')
    expect(p.warnings.some((w) => /Bench press/.test(w))).toBe(true)
    const urgent = evaluateSafety([SY('chest', 0, { redFlags: { ...NO_FLAGS, systemic: true } })], [], AS_OF)
    const u = planSession(base({ constraints: urgent }))
    expect(u.blocked).toBe(true)
    expect(u.slots).toEqual([])
  })

  it('a replacement is trained in its own rep range, never with the heavy sets of the lift it stands in for', () => {
    for (const region of ['elbow', 'knee', 'shoulder', 'lower-back', 'hip'] as const)
      for (const t of TEMPLATES)
        for (const d of t.days) {
          const p = planSession(base({ template: t, dayKey: d.key, constraints: evaluateSafety([SY(region, 8, { quality: 'sharp' })], [], AS_OF) }))
          for (const s of p.slots.filter((x) => x.substitutedFor)) {
            const ex = getExercise(s.exerciseId)!
            const reps = s.prescription.flatMap((x) => (x.setType !== 'warmup' && x.targetReps !== null ? [x.targetReps] : []))
            if (ex.category !== 'competition' && ex.category !== 'variation') expect(Math.min(...reps, 99), `${t.id} ${d.key} ${s.exerciseId} for ${s.substitutedFor}`).toBeGreaterThanOrEqual(Math.min(ex.typical.repRange[0], 5))
          }
        }
  })

  it('a hold (no-progression restriction) never increases load, even after an easy session', () => {
    const hold = evaluateSafety([], [{ id: 'r', regions: [], exerciseIds: ['back-squat'], patterns: [], rule: 'no-progression', maxLoadKg: null, startsOn: '2026-11-01', reviewOn: null, active: true, origin: 'clinician', deletedAt: null }], AS_OF)
    expect(checkExercise(getExercise('back-squat')!, hold).mode).toBe('hold')
    const easy = { loadKg: 100, reps: 5, rir: 4, missed: false }
    const free = planSession(base({ budgetMin: 75, lastSet: (id) => (id === 'back-squat' ? easy : null) }))
    const held = planSession(base({ budgetMin: 75, constraints: hold, lastSet: (id) => (id === 'back-squat' ? easy : null) }))
    expect(mainTop(free, 'back-squat')!.targetLoadKg!).toBeGreaterThan(100)
    expect(mainTop(held, 'back-squat')!.targetLoadKg!).toBeLessThanOrEqual(100)
    expect(held.slots.find((s) => s.exerciseId === 'back-squat')!.rationale).toMatch(/No increase today/)
  })

  it('low readiness: lighter, more reserve, one fewer back-off', () => {
    const normal = planSession(base({ budgetMin: 75 }))
    const low = planSession(base({ budgetMin: 75, readiness: 'low' }))
    const n = normal.slots[0]!.prescription
    const l = low.slots[0]!.prescription
    expect(l.find((x) => x.setType === 'top')!.targetLoadKg!).toBeLessThan(n.find((x) => x.setType === 'top')!.targetLoadKg!)
    expect(l.find((x) => x.setType === 'top')!.targetRir!).toBe(n.find((x) => x.setType === 'top')!.targetRir! + 1)
    expect(l.filter((x) => x.setType === 'backoff').length).toBe(n.filter((x) => x.setType === 'backoff').length - 1)
  })

  it('no exercise is planned twice in a session (duplicate exposure)', () => {
    for (const t of ['novice-3', 'apex-3', 'apex-4', 'advanced-4']) {
      const tpl = templateById(t)!
      for (const d of tpl.days) {
        const ids = planSession(base({ template: tpl, dayKey: d.key, budgetMin: 75 })).slots.map((s) => s.exerciseId)
        expect(new Set(ids).size).toBe(ids.length)
      }
    }
  })

  it('is deterministic', () => {
    expect(planSession(base())).toEqual(planSession(base()))
  })
})

describe('planner — accepted goal focus', () => {
  const goalFocus = { region: 'abs', exerciseId: 'plank' } as const

  it('exchanges one accessory for focus work and preserves other slots, exact rests, and the time limit', () => {
    const input = base({ budgetMin: 75 })
    const normal = planSession(input)
    const focused = planSession({ ...input, goalFocus })
    const focus = focused.slots.find((slot) => slot.exerciseId === goalFocus.exerciseId)!
    expect(focus.rationale).toMatch(/Goal focus for Abs & obliques/)
    expect(focus.prescription).toHaveLength(2)
    expect(focus.prescription.every((set) => set.setType === 'timed' && set.targetDurationSec === 30 && set.targetReps === null && set.restSec === 30)).toBe(true)
    expect(focused.slots.filter((slot) => slot !== focus)).toEqual(normal.slots.filter((slot) => slot.exerciseId !== 'triceps-pushdown'))
    expect(focused.estimate.total).toBeLessThanOrEqual(focused.budgetSec)
  })

  it('never takes the place of an exercise the athlete chose: it is added when there is room, or waits', () => {
    const tpl = templateById('apex-3')!
    const chosen = (mark: { today: true } | { editId: string }) => ({ ...tpl, days: tpl.days.map((d) => ({ ...d, slots: d.slots.map((s) => (s.exerciseId === 'triceps-pushdown' ? { ...s, exerciseId: 'hammer-curl', ...mark } : s)) })) })
    for (const mark of [{ today: true as const }, { editId: 'e1' }]) {
      const input = base({ template: chosen(mark), budgetMin: 90 })
      const roomy = planSession({ ...input, goalFocus })
      expect(roomy.slots.map((s) => s.exerciseId)).toEqual(expect.arrayContaining(['hammer-curl', 'plank']))
      expect(roomy.notes).toContain('Plank is added as your goal focus.')
      expect(roomy.estimate.total).toBeLessThanOrEqual(roomy.budgetSec)
      const tight = planSession({ ...input, budgetMin: 48, goalFocus })
      expect(tight.slots.some((s) => s.exerciseId === 'hammer-curl')).toBe(planSession({ ...input, budgetMin: 48 }).slots.some((s) => s.exerciseId === 'hammer-curl'))
      expect(tight.estimate.total).toBeLessThanOrEqual(tight.budgetSec)
    }
  })

  it('uses a shorter focus exercise when the normal accessory was trimmed for time', () => {
    const input = base({ budgetMin: 31 })
    const normal = planSession(input)
    const focused = planSession({ ...input, goalFocus })
    expect(normal.trimmed.some((item) => item.exerciseId === 'triceps-pushdown')).toBe(true)
    expect(focused.slots.find((slot) => slot.exerciseId === 'plank')?.prescription).toHaveLength(2)
    // The spare minutes go to the focus before any optional extra.
    const written = (p: SessionPlan) => p.slots.filter((slot) => slot.exerciseId !== 'plank' && slot.from !== 'suggested')
    expect(written(focused)).toEqual(written(normal))
    expect(focused.estimate.total).toBeLessThanOrEqual(focused.budgetSec)
  })

  it('uses an existing focus exercise without stacking work and lightens its dose during review', () => {
    const input = base({ template: templateById('novice-3')!, weekIndex: 3, budgetMin: 75, goalFocus })
    const focused = planSession(input)
    const matching = focused.slots.filter((slot) => slot.exerciseId === goalFocus.exerciseId)
    expect(matching).toHaveLength(1)
    expect(matching[0]!.prescription).toHaveLength(1)
    expect(matching[0]!.prescription[0]!.setType).toBe('timed')
  })

  it('preserves the normal plan on tight budgets, low readiness, and safety holds', () => {
    const held = evaluateSafety([], [{ id: 'r', regions: [], exerciseIds: ['plank'], patterns: [], rule: 'no-progression', maxLoadKg: null, startsOn: AS_OF, reviewOn: null, active: true, origin: 'clinician', deletedAt: null }], AS_OF)
    for (const input of [base({ budgetMin: 12 }), base({ readiness: 'low' }), base({ constraints: held })]) {
      const target = planSession({ ...input, goalFocus })
      expect(target.slots).toEqual(planSession(input).slots)
      expect(target.notes.join(' ')).toMatch(/Goal focus deferred/)
    }
  })

  it('requires primary muscle involvement and the equipment for the chosen exercise', () => {
    const input = base({ budgetMin: 75, inventory: { kinds: new Set([...FULL.kinds].filter((kind) => kind !== 'cable')) } })
    const normal = planSession(input)
    for (const focus of [{ ...goalFocus, exerciseId: 'pallof-press' }, { ...goalFocus, exerciseId: 'db-curl' }]) {
      const target = planSession({ ...input, goalFocus: focus })
      expect(target.slots).toEqual(normal.slots)
      expect(target.notes.join(' ')).toMatch(/Goal focus deferred/)
    }
  })

  it('keeps phase and setup checks inside regular training without changing main work', () => {
    const input = base({ budgetMin: 75 })
    const original = planSession(input)
    const planned = planSession({ ...input, goalFocus: {
      region: 'abs', exerciseId: 'bench-press', focusId: 'brace-check', focusTrial: 1,
      check: { title: 'Bench setup check', instructions: 'Record brace on a comparable work set.' },
    } })
    expect(planned.slots).toEqual(original.slots)
    expect(planned.notes).toContain('Bench setup check is logged during your usual training. Record brace on a comparable work set.')
  })
})

describe('planner — suggested goal work', () => {
  const autoGoalWork = { region: 'abs', exerciseId: 'plank', lifts: ['bench', 'squat'] } as const

  it('fits two timed sets in a trimmed accessory slot without changing the rest of the plan', () => {
    const input = base({ budgetMin: 31 })
    const original = planSession(input)
    const planned = planSession({ ...input, autoGoalWork })
    const added = planned.slots.find((slot) => slot.exerciseId === 'plank')
    expect(original.trimmed.some((item) => item.exerciseId === 'triceps-pushdown')).toBe(true)
    expect(added).toMatchObject({
      optional: true,
      rationale: expect.stringMatching(/^Suggested goal work for Abs & obliques/),
      prescription: [
        expect.objectContaining({ setType: 'timed', targetDurationSec: 30, restSec: 30 }),
        expect.objectContaining({ setType: 'timed', targetDurationSec: 30, restSec: 30 }),
      ],
    })
    const written = (p: SessionPlan) => p.slots.filter((slot) => slot.exerciseId !== 'plank' && slot.from !== 'suggested')
    expect(written(planned)).toEqual(written(original))
    expect(planned.estimate.total).toBeLessThanOrEqual(planned.budgetSec)
  })

  it('checks the lifts that remain after time trimming', () => {
    const input = base({ budgetMin: 25 })
    const original = planSession(input)
    expect(original).toMatchObject({ feasible: true })
    expect(original.slots.some((slot) => slot.lift === 'squat')).toBe(false)
    const planned = planSession({ ...input, autoGoalWork: { ...autoGoalWork, lifts: ['squat'] } })
    expect(planned.slots).toEqual(original.slots)
    expect(planned.notes).toContain('Suggested goal work deferred because none of the linked lifts are scheduled today.')
  })

  it('honors the chosen focus even when there is also a suggestion', () => {
    const input = base({ budgetMin: 75, goalFocus: { region: 'triceps', exerciseId: 'triceps-pushdown' } })
    const planned = planSession({ ...input, autoGoalWork })
    expect(planned).toEqual(planSession(input))
    expect(planned.slots.find((slot) => slot.exerciseId === 'triceps-pushdown')?.rationale).toMatch(/^Goal focus for Triceps/)
  })

  it('keeps a matching main or supporting exercise as regular work', () => {
    const template = templateById('apex-3')!
    const day = template.days[0]!
    const input = base({
      budgetMin: 75,
      template: {
        ...template,
        days: [{
          ...day,
          slots: day.slots.map((slot) => slot.role === 'secondary' ? { ...slot, exerciseId: 'goblet-squat' } : slot),
        }],
      },
    })
    const original = planSession(input)
    expect(original.slots.find((slot) => slot.exerciseId === 'goblet-squat')?.role).toBe('secondary')
    expect(planSession({ ...input, autoGoalWork: { region: 'quads', exerciseId: 'goblet-squat', lifts: ['squat'] } })).toEqual(original)
  })

  it.each([
    [base({ readiness: 'low' }), autoGoalWork, 'readiness is low'],
    [base({ budgetMin: 12 }), autoGoalWork, 'there is no time'],
    [
      base({ inventory: { kinds: new Set([...FULL.kinds].filter((kind) => kind !== 'cable')) } }),
      { ...autoGoalWork, exerciseId: 'pallof-press' },
      'the equipment for the exercise is unavailable',
    ],
  ] as const)('preserves the original slots when a suggestion cannot fit %s', (input, suggestion, reason) => {
    const planned = planSession({ ...input, autoGoalWork: suggestion })
    expect(planned.slots).toEqual(planSession(input).slots)
    expect(planned.notes.some((note) => note.startsWith(`Suggested goal work deferred because ${reason}`))).toBe(true)
  })
})

describe('planner — progression, plateau changes and lighter weeks', () => {
  it('progress: linear adds the smallest jump after a smooth session; a miss holds', () => {
    const tpl = templateById('novice-3')!
    const smooth = planSession(base({ template: tpl, lastSet: (id) => (id === 'bench-press' ? { loadKg: 80, reps: 5, rir: 3, missed: false } : null) }))
    expect(mainTop(smooth, 'bench-press')!.targetLoadKg).toBe(82.5)
    const missed = planSession(base({ template: tpl, lastSet: (id) => (id === 'bench-press' ? { loadKg: 80, reps: 4, rir: 0, missed: true } : null) }))
    expect(mainTop(missed, 'bench-press')!.targetLoadKg).toBe(80)
  })

  it('missed reps on a top set: about 5% lighter next time (top-set strategy)', () => {
    const t = topTarget({ strategy: 'top-set-backoff', scheme: SCHEMES.heavy, e1rmKg: 120, baseline: null, last: { loadKg: 105, reps: 2, rir: 0, missed: true }, incrementKg: 2.5, hold: false, maxLoadKg: null, readinessLow: false, phase: 'build' })
    expect(t.loadKg!).toBeLessThanOrEqual(105 * 0.95)
    expect(t.reasons.join(' ')).toMatch(/Missed reps/)
  })

  it('increases are capped at +5% over the last comparable top set', () => {
    const t = topTarget({ strategy: 'top-set-backoff', scheme: SCHEMES.heavy, e1rmKg: 150, baseline: null, last: { loadKg: 100, reps: 3, rir: 2, missed: false }, incrementKg: 2.5, hold: false, maxLoadKg: null, readinessLow: false, phase: 'build' })
    expect(t.loadKg!).toBeLessThanOrEqual(105)
  })

  it('accepted plateau changes: variation replaces the secondary bench work; add-backoff adds a set', () => {
    const p = planSession(base({ dayKey: 'B', budgetMin: 75, interventions: [{ liftKey: 'bench', kind: 'variation', exerciseId: 'close-grip-bench' }] }))
    expect(p.slots.map((s) => s.exerciseId)).toContain('close-grip-bench')
    expect(p.slots.map((s) => s.exerciseId)).not.toContain('paused-bench')
    const more = planSession(base({ budgetMin: 75, interventions: [{ liftKey: 'bench', kind: 'add-backoff', exerciseId: null }] }))
    const normal = planSession(base({ budgetMin: 75 }))
    expect(more.slots[0]!.prescription.filter((x) => x.setType === 'backoff').length).toBe(normal.slots[0]!.prescription.filter((x) => x.setType === 'backoff').length + 1)
  })

  it('a variation never stacks onto days without secondary work, so tendon work is kept', () => {
    const iv = [{ liftKey: 'bench', kind: 'variation', exerciseId: 'close-grip-bench' }]
    const { tendon } = withWeek(base())
    for (const d of templateById('apex-3')!.days) {
      const before = planSession(base({ dayKey: d.key, tendon }))
      const after = planSession(base({ dayKey: d.key, tendon, interventions: iv }))
      const hadSecondary = d.slots.some((s) => s.role === 'secondary' && s.lift === 'bench')
      expect(after.slots.filter((s) => s.role === 'secondary').length, d.key).toBe(before.slots.filter((s) => s.role === 'secondary').length)
      expect(after.slots.filter((s) => s.due).length, d.key).toBe(before.slots.filter((s) => s.due).length)
      expect(after.slots.some((s) => s.exerciseId === 'close-grip-bench'), d.key).toBe(hadSecondary)
    }
  })

  it('in a plan without a second bench exercise, a variation takes over the lightest bench day, set for set', () => {
    const iv = [{ liftKey: 'bench', kind: 'variation', exerciseId: 'close-grip-bench' }]
    // Foundations trains the bench the same way every day; five days have heavy, medium and volume.
    for (const [id, day] of [['novice-3', 'C'], ['novice-2', 'B'], ['novice-4', 'U2'], ['apex-5', 'D5'], ['apex-6', 'D5']] as const) {
      const template = templateById(id)!
      for (const d of template.days.filter((x) => x.slots.some((s) => s.lift === 'bench'))) {
        const plan = (interventions: typeof iv) => planSession(base({ template, dayKey: d.key, budgetMin: 75, interventions })).slots.filter((s) => s.lift === 'bench')
        const [before, after] = [plan([]), plan(iv)]
        expect(after.map((s) => s.exerciseId), `${id} ${d.key}`).toEqual([d.key === day ? 'close-grip-bench' : 'bench-press'])
        expect(after[0]!.prescription.filter((s) => s.setType !== 'warmup').length, `${id} ${d.key}`).toBe(before[0]!.prescription.filter((s) => s.setType !== 'warmup').length)
      }
    }
  })

  it('a squat trained once a week keeps its day; a variation is added to it', () => {
    const template = { ...templateById('apex-2')!, days: templateById('apex-2')!.days.map((d) => ({ ...d, slots: d.slots.map((s) => (s.exerciseId === 'back-squat' ? { ...s, role: 'main' as const } : s)) })) }
    const p = planSession(base({ template, dayKey: 'A', budgetMin: 90, interventions: [{ liftKey: 'squat', kind: 'variation', exerciseId: 'paused-squat' }] }))
    expect(p.slots.filter((s) => s.lift === 'squat').map((s) => s.exerciseId)).toEqual(['back-squat', 'paused-squat'])
  })

  it('lighter week: fewer sets, more reserve', () => {
    const build = planSession(base({ budgetMin: 75, weekIndex: 0 }))
    const review = planSession(base({ budgetMin: 75, weekIndex: 3 }))
    expect(review.phase).toBe('review')
    expect(review.slots[0]!.prescription.filter((x) => x.setType === 'backoff').length).toBeLessThan(build.slots[0]!.prescription.filter((x) => x.setType === 'backoff').length)
    expect(review.notes.join(' ')).toMatch(/Lighter week/)
  })
})

describe('in-session adaptation', () => {
  const rx = planSession(base({ budgetMin: 75 })).slots[0]!.prescription
  const common = { role: 'main' as const, prescription: rx, incrementKg: 2.5, safety: 'ok' as const }
  const top = rx.find((x) => x.setType === 'top')!
  const back = rx.find((x) => x.setType === 'backoff')!
  const set = { setType: 'top', reps: 3, loadKg: top.targetLoadKg, rir: null as number | null, completed: true, painScore: null }
  /** What is offered after the warm-ups and one top set. */
  const after = (over: Partial<typeof set>, more: Partial<Parameters<typeof adaptSession>[0]> = {}) =>
    adaptSession({ ...common, logged: [...rx.filter((x) => x.setType === 'warmup').map((w) => ({ ...set, setType: 'warmup', reps: w.targetReps!, loadKg: w.targetLoadKg })), { ...set, ...over }], ...more })
  const next = (a: ReturnType<typeof adaptSession>, from = rx.findIndex((x) => x.setType === 'top') + 1) => (a[0]?.kind === 'reduce-load' ? a[0].prescription.slice(from).map((x) => x.targetLoadKg) : [])

  it('pain stops the exercise and suppresses every other suggestion', () => {
    const a = adaptSession({ ...common, logged: [{ setType: 'top', reps: 3, loadKg: top.targetLoadKg, rir: 2, completed: true, painScore: 5 }] })
    expect(a).toEqual([expect.objectContaining({ kind: 'stop-exercise' })])
  })

  it('a missed or much harder top set lowers the remaining sets ~5% (needs confirmation)', () => {
    const missed = after({ reps: 2, rir: 0 })
    expect(missed[0]).toMatchObject({ kind: 'reduce-load', consequential: true })
    // 92.5 kg planned for the back-offs, less 5%, on plates that exist.
    expect(back.targetLoadKg).toBe(92.5)
    expect(missed[0]).toMatchObject({ loadKg: 87.5 })
    expect(next(missed)).toEqual(rx.filter((x) => x.setType === 'backoff').map(() => 87.5))
    expect(after({ reps: 3, rir: 0 })[0]).toMatchObject({ kind: 'reduce-load', loadKg: 87.5, reason: expect.stringMatching(/Harder than planned \(0 left, 2 planned\)/) as string })
    expect(after({ reps: 3, rir: 1 })).toEqual([])
  })

  it('a set that was far short lowers them by what it showed', () => {
    const five = { ...top, targetReps: 8 }
    const far = adaptSession({ ...common, prescription: [five, { ...five }], logged: [{ ...set, reps: 3, rir: 0, loadKg: 100 }] })
    // Three reps show 110; eight with one over need 130: 85% of the planned weight.
    expect(far[0]).toMatchObject({ kind: 'reduce-load', loadKg: Math.floor((top.targetLoadKg! * 110) / 130 / 2.5) * 2.5 })
  })

  it('one set asks once: taken back and logged again, it lowers or raises nothing further', () => {
    const again = (a: ReturnType<typeof adaptSession>, over: Partial<typeof set>) => after(over, { prescription: (a[0] as { prescription: typeof rx }).prescription })
    for (const over of [{ reps: 2, rir: 0 }, { reps: 3, rir: 0 }, { reps: 3, rir: 2, loadKg: top.targetLoadKg! * 0.88 }, { reps: 3, rir: 4 }]) {
      const first = after(over)
      expect(first, JSON.stringify(over)).toHaveLength(1)
      expect(again(first, over), JSON.stringify(over)).toEqual([])
    }
    const five = { ...top, targetReps: 5, targetRir: 3, targetLoadKg: 125 }
    const missed = (prescription: PlannedSetLike[], loads: number[]) => adaptSession({ ...common, prescription, logged: loads.map((loadKg, n) => ({ ...set, reps: 3, rir: 0, loadKg, planned: { ...five, targetLoadKg: n ? 112.5 : 125 } })) })
    expect(missed([five, five, five], [125])[0]).toMatchObject({ kind: 'reduce-load', loadKg: 112.5 })
    const lowered = [five, { ...five, targetLoadKg: 112.5 }, { ...five, targetLoadKg: 112.5 }]
    expect(missed(lowered, [125])).toEqual([])
    // The lighter one missed as well is news.
    expect(missed(lowered, [125, 112.5])[0]).toMatchObject({ kind: 'reduce-load', loadKg: 102.5 })
  })

  it('a heavier single by choice changes nothing', () => {
    expect(after({ reps: 1, rir: 0, loadKg: top.targetLoadKg! * 1.1 })).toEqual([])
  })

  it('a lighter weight by choice takes the back-offs along, but not sets planned at the same weight', () => {
    const light = after({ reps: 3, rir: 2, loadKg: top.targetLoadKg! * 0.88 })
    expect(light[0]).toMatchObject({ kind: 'reduce-load', loadKg: Math.floor((back.targetLoadKg! * 0.88) / 2.5) * 2.5, reason: expect.stringMatching(/You took less weight than planned/) as string })
    expect(adaptSession({ ...common, prescription: [top, { ...top }], logged: [{ ...set, reps: 3, rir: 2, loadKg: top.targetLoadKg! * 0.88 }] })).toEqual([])
  })

  it('changes one side only, and names a weight where the plan left it open', () => {
    const side = (s: 'left' | 'right', kg: number | null) => ({ ...top, setType: 'working' as const, side: s, targetReps: 8, targetRir: 2, targetLoadKg: kg })
    const rows = [side('left', 40), side('right', 50), side('left', 40), side('right', 50)]
    const a = adaptSession({ ...common, role: 'accessory', prescription: rows, logged: [{ ...set, setType: 'working', reps: 7, rir: 0, loadKg: 40 }] })
    expect(next(a, 1)).toEqual([50, 37.5, 50])
    const open = adaptSession({ ...common, role: 'accessory', prescription: [side('left', null), side('left', null)], logged: [{ ...set, setType: 'working', reps: 8, rir: 0, loadKg: 40 }] })
    expect(open[0]).toMatchObject({ kind: 'reduce-load', loadKg: 37.5 })
  })

  it('a much easier top set allows one small increment, but not under a hold or above a limit', () => {
    const easy = { reps: 3, rir: 4 }
    expect(after(easy)[0]).toMatchObject({ kind: 'increase-load', loadKg: back.targetLoadKg! + 2.5 })
    expect(after(easy, { safety: 'hold' })).toEqual([])
    expect(after(easy, { maxLoadKg: back.targetLoadKg! })).toEqual([])
    expect(after({ reps: 3, rir: null })).toEqual([])
  })
})

describe('weekly review', () => {
  const tpl = templateById('apex-3')!
  const S = (id: string, title: string, localDate: string): ProgramSessionLike => ({ id, programId: 'p1', title, localDate, status: 'completed', startedAt: Date.parse(`${localDate}T18:00:00Z`), endedAt: Date.parse(`${localDate}T18:48:00Z`), pauses: [], planEstimateSec: 2900, deletedAt: null })

  it('continues from the last completed day; missed days are not stacked', () => {
    // Week of Nov 23: only day A done (Mon). Day B was missed; next is still B.
    const r = weekReview(tpl, { id: 'p1', startedOn: '2026-11-02' }, [S('a', tpl.days[0]!.label, '2026-11-23')], AS_OF)
    expect(r.nextDay.key).toBe('B')
    expect(r.done).toBe(1)
    expect(r.days.map((d) => d.status)).toEqual(['done', 'next', 'later'])
    expect(r.message).toMatch(/aren’t doubled up/)
    expect(r.sessions[0]).toMatchObject({ plannedMin: 48, actualMin: 48 })
  })

  it('speaks of missed days only once the week can no longer be completed', () => {
    const on = (asOf: LocalDate, ...done: LocalDate[]) => weekReview(tpl, { id: 'p1', startedOn: '2026-11-02' }, done.map((d, i) => S(`${i}`, tpl.days[i]!.label, d)), asOf).message
    // Three workouts with a day of rest in between: Monday and Tuesday still leave room for all of them.
    expect(on('2026-11-23')).toBe(`0 of 3 workouts this week. Next: ${tpl.days[0]!.label}.`)
    expect(on('2026-11-24')).not.toMatch(/Missed/)
    expect(on('2026-11-26')).toMatch(/^0 of 3 workouts this week\. .*Missed days aren’t doubled up/)
    // Today's own workout is done, so it is no longer one of the days left.
    expect(on('2026-11-25', '2026-11-23', '2026-11-25')).not.toMatch(/Missed/)
    expect(on('2026-11-27', '2026-11-23', '2026-11-25', '2026-11-27')).toMatch(/^Week complete: 3 of 3/)
  })

  it('block week and adherence history', () => {
    const r = weekReview(tpl, { id: 'p1', startedOn: '2026-11-02' }, [S('a', tpl.days[0]!.label, '2026-11-09'), S('b', tpl.days[1]!.label, '2026-11-11'), S('c', tpl.days[2]!.label, '2026-11-13')], AS_OF)
    expect(r.blockWeek).toBe(4)
    expect(r.phase).toBe('review')
    expect(r.adherence.find((w) => w.weekStart === '2026-11-09')).toMatchObject({ done: 3, target: 3 })
    expect(r.nextDay.key).toBe('A')
  })
})

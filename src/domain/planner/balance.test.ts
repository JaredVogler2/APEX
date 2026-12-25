import { describe, expect, it } from 'vitest'
import { SimAthlete } from '../../test/athlete'
import { followPlan, plannedLoads, START } from '../../test/followPlan'
import { plannerInput, withWeek } from '../../test/plannerInput'
import { BODY_REGIONS, regionSets, REGION_INFO } from '../body/muscleBalance'
import { getExercise } from '../catalog/catalog'
import type { MuscleSets } from '../load/metrics'
import { evaluateSafety } from '../resilience/safety'
import { epley } from '../strength/e1rm'
import { addDays } from '../time/time'
import { covered, coverScore, weekTargets, withPlanned } from './coverage'
import { workSets } from './fit'
import { planSession, type PlannerInput, type SessionPlan } from './generate'
import { TEMPLATES } from './templates'
import { doneLately, plannedWeek, restOfWeek, weekContext, type DoneWork } from './week'

const maxKg = { 'bench-press': 100, 'back-squat': 140, deadlift: 170 }
const extras = (p: SessionPlan) => p.slots.filter((s) => s.from === 'balance')
const day = (input: PlannerInput, dayKey: string) => planSession({ ...input, dayKey })
const names = (p: SessionPlan) => p.slots.map((s) => s.exerciseId)

describe('how well a week covers the body', () => {
  it('gives most credit to the first sets and none past the target', () => {
    expect(covered(0, 4)).toBe(0)
    expect(covered(2, 4)).toBe(0.75)
    expect(covered(4, 4)).toBe(1)
    expect(covered(40, 4)).toBe(1)
    expect(covered(1, 4) - covered(0, 4)).toBeGreaterThan(covered(4, 4) - covered(3, 4))
  })

  it('asks for more pulling when there is a lot of pressing, and more where there is a goal', () => {
    const pressing: MuscleSets = { 'pec-sternal': 20, 'front-delt': 20 }
    expect(weekTargets({})['upper-back']).toBe(8)
    expect(weekTargets(pressing)['upper-back']).toBe(12)
    expect(weekTargets(pressing)['rear-delts']).toBe(7)
    expect(weekTargets({}, { raise: { calves: 10 } }).calves).toBe(10)
    expect(weekTargets({}, { scale: 0.5 })['upper-back']).toBe(4)
  })

  it('counts planned work once and leaves out warm-ups and muscles the athlete ignores', () => {
    const p = planSession(plannerInput())
    const week = withPlanned({}, p.slots, getExercise)
    const bench = p.slots.find((s) => s.exerciseId === 'bench-press')!
    expect(bench.prescription.some((s) => s.setType === 'warmup')).toBe(true)
    expect(week['pec-sternal']).toBeGreaterThanOrEqual(workSets(bench.prescription))
    const rules = { targets: weekTargets(week) }
    expect(coverScore(week, { ...rules, ignore: new Set(BODY_REGIONS) })).toBe(0)
    expect(coverScore(week, rules)).toBeGreaterThan(coverScore({}, rules))
  })
})

describe('evening out the week', () => {
  const input = withWeek(plannerInput())

  it('without a week the plan is used as written', () => {
    for (const d of input.template.days) expect(extras(day(plannerInput(), d.key))).toEqual([])
  })

  it('gives muscles the plan leaves out some direct work', () => {
    const before = plannedWeek(plannerInput(), 50)
    const after = plannedWeek(input, 50)
    expect(before.sets('side-delts')).toBe(0)
    expect(before.sets('calves')).toBe(0)
    expect(after.sets('side-delts')).toBeGreaterThanOrEqual(3)
    expect(after.sets('calves')).toBeGreaterThanOrEqual(3)
  })

  it('says why, in whole numbers a person can check', () => {
    const [x] = extras(day(input, 'A'))
    expect(x).toMatchObject({ role: 'accessory', optional: true, priority: 3, region: 'side-delts' })
    expect(x!.rationale).toMatch(/^Side delts: no work in the rest of your week; a typical week has at least 4\./)
  })

  it('never goes over time, never takes main, tendon, accepted or goal work, in any plan at any length', () => {
    for (const t of TEMPLATES)
      for (const budgetMin of [20, 30, 40, 50, 60, 75]) {
        const plain = plannerInput({ template: t, budgetMin })
        const even = withWeek(plain, undefined, budgetMin)
        for (const d of t.days) {
          const a = day(plain, d.key)
          const b = day(even, d.key)
          expect(b.estimate.total <= b.budgetSec || !b.feasible, `${t.id} ${d.key} ${budgetMin}`).toBe(true)
          expect(new Set(names(b)).size).toBe(b.slots.length)
          expect(b.slots.length).toBeLessThanOrEqual(Math.max(8, a.slots.length))
          expect(extras(b).length).toBeLessThanOrEqual(2)
          for (const s of a.slots.filter((x) => x.role === 'main' || x.role === 'secondary'))
            expect(b.slots.find((x) => x.exerciseId === s.exerciseId)?.prescription, `${t.id} ${d.key} ${budgetMin} ${s.exerciseId}`).toEqual(s.prescription)
          // Everything that gave way is listed.
          for (const s of a.slots.filter((x) => !names(b).includes(x.exerciseId))) expect(b.trimmed.some((x) => x.exerciseId === s.exerciseId), `${t.id} ${d.key} ${budgetMin} ${s.exerciseId}`).toBe(true)
        }
      }
  })

  it('leaves accepted changes alone even when they are low on the list', () => {
    const template = { ...input.template, days: input.template.days.map((d) => ({ ...d, slots: d.slots.map((s) => (s.role === 'accessory' ? { ...s, editId: 'mine' } : s)) })) }
    const mine = withWeek(plannerInput({ template }))
    for (const d of template.days) {
      const plain = planSession({ ...plannerInput({ template }), dayKey: d.key })
      const kept = plain.slots.filter((s) => s.editId).map((s) => [s.exerciseId, workSets(s.prescription)])
      expect(day(mine, d.key).slots.filter((s) => s.editId).map((s) => [s.exerciseId, workSets(s.prescription)])).toEqual(kept)
    }
  })

  it('respects muscles left alone, hidden exercises, equipment and symptoms', () => {
    const only = (over: Partial<PlannerInput>) => withWeek(plannerInput(over)).template.days.flatMap((d) => extras(day(withWeek(plannerInput(over)), d.key)))
    expect(only({ leaveAsIs: new Set(['side-delts', 'calves']) }).map((s) => s.region)).not.toEqual(expect.arrayContaining(['side-delts']))
    expect(only({ avoid: new Set(['lateral-raise']) }).map((s) => s.exerciseId)).not.toContain('lateral-raise')
    expect(only({ inventory: { kinds: new Set(['barbell', 'rack', 'bench']), ids: new Set() } as never }).map((s) => s.exerciseId)).not.toContain('lateral-raise')
    const sore = evaluateSafety([{ id: 's', kind: 'local', regions: ['shoulder'], tissues: ['rotator-cuff'], side: 'left', severity: 7, onset: 'sudden', aggravatedBy: [], suddenPop: false, visibleSwellingOrBruising: false, lossOfStrength: false, radiatingNumbness: false, systemicFlags: [], occurredAt: 1, localDate: '2026-10-05', sessionId: null, status: 'open', followUps: [] } as never], [], '2026-10-05')
    for (const s of only({ constraints: sore })) expect(getExercise(s.exerciseId)!.tissues.some((t) => t.id === 'rotator-cuff' && t.level !== 'low')).toBe(false)
  })

  it('adds nothing on a day that feels rough, and less in a lighter week', () => {
    for (const d of input.template.days) expect(extras(day({ ...input, readiness: 'low' }, d.key))).toEqual([])
    const build = extras(day(input, 'A'))[0]!
    const review = extras(day({ ...input, weekIndex: 3 }, 'A'))[0]!
    expect(review.exerciseId).toBe(build.exerciseId)
    expect(workSets(review.prescription)).toBeLessThan(workSets(build.prescription))
  })

  it('gives the same plan for the same inputs', () => {
    expect(day(withWeek(plannerInput()), 'A')).toEqual(day(withWeek(plannerInput()), 'A'))
  })

  it('left out for today means left out, not swapped for something else', () => {
    const [x] = extras(day(input, 'A'))
    const p = day({ ...input, skip: new Set([x!.exerciseId]) }, 'A')
    expect(names(p)).not.toContain(x!.exerciseId)
    expect(extras(p).filter((s) => s.region === x!.region)).toEqual([])
  })

  it('is listed as left out when time is short', () => {
    const p = day({ ...input, budgetMin: 45 }, 'A')
    expect(extras(p)).toEqual([])
    expect(p.trimmed.filter((t) => t.exerciseId === 'lateral-raise')).toEqual([{ exerciseId: 'lateral-raise', what: 'Dumbbell lateral raise', reason: 'Time: optional accessory left out' }])
  })

  it('puts a muscle goal ahead of ordinary gaps', () => {
    const goal = plannedWeek(withWeek(plannerInput({ moreFor: { calves: 9 } })), 60)
    expect(goal.sets('calves')).toBeGreaterThan(plannedWeek(input, 60).sets('calves'))
    expect(goal.days.flatMap((d) => extras(d)).find((s) => s.region === 'calves')!.rationale).toMatch(/your goal asks for 9/)
  })
})

describe('what is left of the week', () => {
  const input = plannerInput()
  const week = weekContext(input, 50)
  const doneOf = (keys: string[], share: number): NonNullable<typeof week.done> => {
    const muscles: MuscleSets = {}
    for (const k of keys) for (const [m, n] of Object.entries(week.days.get(k)!.muscles) as [keyof MuscleSets, number][]) muscles[m] = (muscles[m] ?? 0) + n * share
    return { muscles, days: new Set(keys) }
  }

  it('counts every other plan day once', () => {
    const r = restOfWeek(week, 'A')
    expect(r.muscles).toEqual(r.planned)
    const others = ['B', 'C'].flatMap((k) => Object.values(week.days.get(k)!.muscles)).reduce((a, b) => a + b, 0)
    expect(Object.values(r.planned).reduce((a, b) => a + b, 0)).toBeCloseTo(others, 6)
  })

  it('small differences and lighter weeks change nothing; work cut short does', () => {
    expect(restOfWeek({ ...week, done: doneOf(['B'], 0.6) }, 'A').muscles).toEqual(restOfWeek(week, 'A').planned)
    expect(restOfWeek({ ...week, done: doneOf(['B'], 1.5) }, 'A').muscles).toEqual(restOfWeek(week, 'A').planned)
    const short = restOfWeek({ ...week, done: doneOf(['B'], 0.2) }, 'A')
    expect(regionSets(short.muscles, 'upper-back')).toBeLessThan(regionSets(short.planned, 'upper-back'))
  })

  it('reads the last six days of the log, by plan day', () => {
    const set = (sessionId: string, localDate: string, o: Partial<DoneWork> = {}): DoneWork => ({ sessionId, localDate, exerciseId: 'face-pull', setType: 'working', completed: true, ...o })
    const done = doneLately([set('new', '2026-10-05'), set('edge', '2026-09-29'), set('old', '2026-09-28'), set('new', '2026-10-05', { setType: 'warmup' }), set('new', '2026-10-05', { completed: false }), set('later', '2026-10-06')], { asOf: '2026-10-05', dayOf: (id) => ({ new: 'A', old: 'C', later: 'B' })[id] ?? null, exerciseOf: getExercise })
    expect(done.days).toEqual(new Set(['A']))
    expect(done.muscles['rear-delt']).toBe(2)
  })

  it('catches up on a session that was cut short, with spare minutes only', () => {
    // Day B was a quick bench and squat: no pulling at all.
    const done = { muscles: { 'pec-sternal': 3, quads: 3 } as MuscleSets, days: new Set(['B']) }
    const roomy = plannerInput({ budgetMin: 75, dayKey: 'C' })
    const p = planSession(withWeek(roomy, done, 50))
    const usual = planSession(withWeek(roomy, undefined, 50))
    const added = extras(p).filter((s) => !names(usual).includes(s.exerciseId))
    expect(added.length).toBeGreaterThan(0)
    for (const s of added) expect(s.rationale).toMatch(/^.+: work was cut short earlier this week\./)
    expect(p.estimate.total).toBeLessThanOrEqual(p.budgetSec)
    // With no minutes left over, nothing is pushed out to make room for it.
    const tight = { ...roomy, budgetMin: 40 }
    expect(names(planSession(withWeek(tight, done, 50)))).toEqual(names(planSession(withWeek(tight, undefined, 50))))
  })
})

describe('week after week', () => {
  const run = (templateId: string, minutes: number) => followPlan({ templateId, athlete: new SimAthlete({ maxKg }), weeks: 9, minutes, balance: true })

  it('keeps the same extra work on the same day, so it can progress', () => {
    for (const id of ['novice-3', 'apex-3', 'apex-4', 'apex-5']) {
      const f = run(id, 50)
      for (const key of new Set(f.sessions.map((s) => s.plan.dayKey))) {
        // From week 2 on: before that there are no loads to time warm-ups with.
        const weekly = f.sessions.filter((s) => s.plan.dayKey === key && s.week >= 5).map((s) => extras(s.plan).map((x) => x.exerciseId).join())
        expect(new Set(weekly).size, `${id} ${key}: ${weekly.join(' | ')}`).toBe(1)
      }
    }
  }, 30_000)

  it('the athlete gets stronger at that work', () => {
    const f = run('novice-3', 50)
    const best = (week: number) => Math.max(...f.log.filter((s) => s.exerciseId === 'lateral-raise' && s.localDate >= addDays(START, week * 7) && s.localDate < addDays(START, week * 7 + 7)).map((s) => epley(s.loadKg!, s.reps!)))
    expect(plannedLoads(f, 'lateral-raise')).toHaveLength(8) // every week once there is a weight
    expect(best(8)).toBeGreaterThan(best(0))
  })

  it('covers the week better without giving up tendon work', () => {
    for (const id of ['novice-3', 'apex-3', 'advanced-4']) {
      const athlete = () => new SimAthlete({ maxKg })
      const on = followPlan({ templateId: id, athlete: athlete(), weeks: 7, balance: true }).sessions.filter((s) => s.week === 5)
      const off = followPlan({ templateId: id, athlete: athlete(), weeks: 7 }).sessions.filter((s) => s.week === 5)
      const tendon = (xs: typeof on) => xs.flatMap((s) => s.plan.slots.filter((x) => x.role === 'resilience')).length
      const score = (xs: typeof on) => {
        const m = withPlanned({}, xs.flatMap((s) => s.plan.slots), getExercise)
        return coverScore(m, { targets: weekTargets(m) })
      }
      expect(score(on), id).toBeGreaterThan(score(off))
      expect(tendon(on), id).toBeGreaterThanOrEqual(tendon(off))
    }
  }, 30_000)

  it('every region has a name the reasons can use', () => {
    for (const r of BODY_REGIONS) expect(REGION_INFO[r].label.length).toBeLessThan(20)
  })
})

import { describe, expect, it } from 'vitest'
import { plannerInput, withWeek } from '../../test/plannerInput'
import { BODY_REGIONS } from '../body/muscleBalance'
import { allExercises, getExercise } from '../catalog/catalog'
import { COMPETITION_LIFT, SUPPORT_LIFTS, type LiftComparison } from '../strength/ratios'
import type { SideGap } from '../strength/sideBalance'
import type { MeasureSources } from './changes'
import { applyEdits } from './edits'
import { checkOffer, fixMuscle, fixSide, hasExtraSet, liftFix, muscleFix, sideStart, sideValue, weekWith, type PlanContext } from './fixes'
import { planSession, type PlannerInput } from './generate'
import { TEMPLATES } from './templates'
import { plannedWeek } from './week'

const measure: MeasureSources = { asOf: '2026-10-05', weeks: [], estimateKg: () => null, tendonSessions: () => null, sideGap: () => null }
/** `balanced: false` is a plan used as written, without the automatic evening out. */
const context = (over: Parameters<typeof plannerInput>[0] = {}, usualMin = 50, balanced = true): PlanContext => {
  const input: PlannerInput = balanced ? withWeek(plannerInput(over), undefined, usualMin) : plannerInput(over)
  return { input, usualMin, week: plannedWeek(input, usualMin), measure, formatKg: (kg) => `${Math.round(kg)} kg` }
}
const gap = (over: Partial<SideGap> = {}): SideGap => ({
  exerciseId: 'db-row', by: 'load', weaker: 'left', gapPct: 24, left: 38, right: 50, sessions: 6, behind: 6, status: 'act', trend: 'steady', first: '2026-09-01', last: '2026-10-01', sessionIds: [], ...over,
})

describe('more work for a muscle', () => {
  it('stays quiet when the plan already covers it', () => {
    const c = context()
    for (const r of BODY_REGIONS.filter((x) => c.week.sets(x) >= 8)) expect(fixMuscle(r, c), r).toBeNull()
  })

  it('says what the plan gives now, what the change really adds, and what it costs', () => {
    const c = context({ templateId: 'novice-3' }, 50, false)
    const fix = fixMuscle('side-delts', c)!
    expect(fix).toMatchObject({ kind: 'add', purpose: 'muscle', origin: 'balance', suggestionKey: 'region-sets:side-delts' })
    const { week } = weekWith(c, fix)
    expect(week.sets('side-delts')).toBeGreaterThanOrEqual(c.week.sets('side-delts') + 2)
    expect(fix.evidence.find((e) => e.label === 'With this change')!.value).toMatch(new RegExp(`^${week.sets('side-delts')} set`))
    expect(fix.reason).toBe('Your plan gives side delts about 0 sets a week. A typical week has at least 4.')
    expect(fix.cost).toMatch(/^It (takes the place of|adds about|means fewer sets of)/)
    expect(fix.prediction).toMatchObject({ metric: 'region-sets', target: 'side-delts', baseline: 0 })
    expect(fix.prediction!.expected).toBeLessThanOrEqual(week.sets('side-delts'))
  })

  it('says when there is no room, no exercise, or no need', () => {
    expect(muscleFix('calves', context({ templateId: 'novice-3' }, 30))).toEqual({ fix: null, because: 'no-room' })
    expect(muscleFix('chest', context())).toEqual({ fix: null, because: 'enough' })
    const calf = new Set(allExercises().filter((e) => e.primary.some((m) => m === 'gastrocnemius' || m === 'soleus')).map((e) => e.id))
    expect(muscleFix('calves', context({ templateId: 'novice-3', avoid: calf }))).toEqual({ fix: null, because: 'no-exercise' })
  })

  it('uses another day when the one that suits it best is full', () => {
    const c = context({ templateId: 'apex-3' }, 45, false)
    const usual = weekWith(c, { kind: 'add', exerciseId: 'lateral-raise', sets: 3, timesPerWeek: 1 })
    expect(usual.week.sets('side-delts')).toBeLessThan(3)
    const fix = fixMuscle('side-delts', c)!
    expect(fix).toMatchObject({ kind: 'add', exerciseId: 'lateral-raise' })
    expect(usual.days).not.toContain(fix.dayKey)
    const day = c.week.days.find((d) => d.dayKey === fix.dayKey)!
    expect(fix.title).toBe(`Dumbbell lateral raise on ${day.title}, ${fix.sets} sets`)
    expect(weekWith(c, fix).week.sets('side-delts')).toBe(3)
  })

  it('every fix it offers, in every plan, really helps and still fits the time', () => {
    for (const t of TEMPLATES)
      for (const [minutes, balanced] of [[40, true], [50, true], [40, false], [50, false]] as const) {
        const c = context({ template: t }, minutes, balanced)
        for (const r of BODY_REGIONS) {
          const fix = fixMuscle(r, c)
          if (!fix) continue
          const { week, days } = weekWith(c, fix)
          expect(days.length, `${t.id} ${r}`).toBeGreaterThan(0)
          // The title says how often; every one of those days really has it.
          for (const k of days) expect(week.days.find((d) => d.dayKey === k)!.slots.some((s) => s.exerciseId === fix.exerciseId), `${t.id} ${minutes} ${r} ${k}`).toBe(true)
          expect(week.sets(r) - c.week.sets(r), `${t.id} ${minutes} ${r}`).toBeGreaterThanOrEqual(1)
          week.days.forEach((d, i) => expect(d.estimate.total <= d.budgetSec || !c.week.days[i]!.feasible, `${t.id} ${minutes} ${r}`).toBe(true))
          const tendon = (w: typeof week) => w.days.flatMap((d) => d.slots.filter((s) => s.due)).length
          expect(tendon(week), `${t.id} ${minutes} ${r}`).toBeGreaterThanOrEqual(tendon(c.week))
          // The main lifts stay.
          week.days.forEach((d, i) => expect(d.slots.filter((s) => s.role === 'main').map((s) => s.exerciseId)).toEqual(c.week.days[i]!.slots.filter((s) => s.role === 'main').map((s) => s.exerciseId)))
        }
      }
  }, 30_000)

  it('a muscle goal asks for its own number', () => {
    const fix = fixMuscle('biceps', context({ templateId: 'apex-4', moreFor: { biceps: 14 } }, 60, false))!
    expect(fix).toMatchObject({ purpose: 'goal', origin: 'goal' })
    expect(fix.reason).toMatch(/Your goal asks for 14\./)
  })
})

describe('more work for the weaker side', () => {
  it('goes on the exercise that showed the gap, when it is in the plan', () => {
    const c = context({}, 60)
    const fix = fixSide(gap(), c)!
    expect(fix).toMatchObject({ kind: 'sets', exerciseId: 'db-row', side: 'left', purpose: 'side', title: 'One-arm dumbbell row: one extra left set', suggestionKey: 'side-gap:db-row' })
    expect(fix.reason).toMatch(/^Your left side was behind in 6 of 6 workouts, by about 24%\./)
    expect(fix.evidence.slice(0, 2)).toEqual([{ label: 'Left', value: '38 kg est. max' }, { label: 'Right', value: '50 kg est. max' }])
    expect(fix.prediction).toMatchObject({ metric: 'side-gap', baseline: 24, expected: 12 })
    const day = weekWith(c, fix).week.days.find((d) => d.slots.some((s) => s.exerciseId === 'db-row'))!
    const row = day.slots.find((s) => s.exerciseId === 'db-row')!.prescription.filter((s) => s.setType !== 'warmup')
    expect(row.filter((s) => s.side === 'left').length).toBe(row.filter((s) => s.side === 'right').length + 1)
  })

  it('takes a set off the stronger side instead when the day is full', () => {
    const c = context({}, 45)
    const fix = fixSide(gap(), c)!
    expect(fix).toMatchObject({ kind: 'sets', exerciseId: 'db-row', side: 'left', sets: 1, title: 'One-arm dumbbell row: 1 set and one more on the left' })
    const row = weekWith(c, fix).week.days.flatMap((d) => d.slots).find((s) => s.exerciseId === 'db-row')!.prescription.filter((s) => s.setType !== 'warmup')
    expect(row.map((s) => s.side)).toEqual(['left', 'right', 'left'])
  })

  it('never costs tendon work, and gives up one exercise at most', () => {
    for (const t of TEMPLATES)
      for (const minutes of [30, 40, 50, 60])
        for (const exerciseId of ['db-row', 'step-up', 'side-plank']) {
          const c = context({ template: t }, minutes)
          const fix = fixSide(gap({ exerciseId }), c)
          if (!fix) continue
          const { week } = weekWith(c, fix)
          const count = (w: typeof week, tendon: boolean) => new Set(w.days.flatMap((d) => d.slots.flatMap((s) => (!!s.due === tendon && s.from !== 'suggested' && s.exerciseId !== exerciseId ? [s.exerciseId] : [])))).size
          const where = `${t.id} ${minutes} ${exerciseId}`
          expect(count(week, true), where).toBeGreaterThanOrEqual(count(c.week, true))
          expect(count(week, false), where).toBeGreaterThanOrEqual(count(c.week, false) - 1)
        }
  })

  it('adds the exercise once a week when the plan does not have it', () => {
    const fix = fixSide(gap({ exerciseId: 'step-up' }), context({}, 75))!
    expect(fix).toMatchObject({ kind: 'add', exerciseId: 'step-up', timesPerWeek: 1, side: 'left' })
    expect(fix.title).toMatch(/^Step-up once a week, 2 sets and one more on the left$/i)
    const { template } = applyEdits(context().input.template, [{ ...fix, id: 'x' }], getExercise)
    expect(template.days.flatMap((d) => d.slots).find((s) => s.exerciseId === 'step-up')).toMatchObject({ extraSide: 'left', sets: 2 })
  })

  it('isn’t offered again once the plan has it, but the other side still can be', () => {
    const c = context({}, 60)
    expect(hasExtraSet(gap(), c)).toBe(false)
    const { template } = applyEdits(c.input.template, [{ ...fixSide(gap(), c)!, id: 'x' }], getExercise)
    const after = context({ template }, 60)
    expect(hasExtraSet(gap(), after)).toBe(true)
    expect(fixSide(gap(), after)).toBeNull()
    expect(hasExtraSet(gap({ weaker: 'right' }), after)).toBe(false)
    // An exercise that isn't in the plan has nothing extra.
    expect(hasExtraSet(gap({ exerciseId: 'step-up' }), after)).toBe(false)
  })

  it('stays quiet about small or closing gaps and exercises that are not an option', () => {
    expect(fixSide(gap({ status: 'watch' }), context())).toBeNull()
    expect(fixSide(gap({ trend: 'closing' }), context())).toBeNull()
    expect(fixSide(gap(), context({ avoid: new Set(['db-row']) }))).toBeNull()
    expect(fixSide(gap(), context({ inventory: { kinds: new Set(['barbell']) } as never }))).toBeNull()
  })

  it('shows each side in the units it was compared in', () => {
    const f = (kg: number) => `${kg} kg`
    expect(sideValue(gap(), 'left', f)).toBe('38 kg est. max')
    expect(sideValue(gap({ by: 'reps', left: 8 }), 'left', f)).toBe('8 reps')
    expect(sideValue(gap({ by: 'time', left: 24.4 }), 'left', f)).toBe('24 s')
  })
})

const weak = (exerciseId: string, over: Partial<LiftComparison> = {}): LiftComparison => {
  const s = SUPPORT_LIFTS.find((x) => x.exerciseId === exerciseId)
  const lift = s?.against ?? (Object.entries(COMPETITION_LIFT).find(([, id]) => id === exerciseId)![0] as LiftComparison['lift'])
  return {
    exerciseId, kind: s ? 'support' : 'total', lift, status: 'low', pct: s ? s.low - 12 : 29, low: s?.low ?? 32.4, high: s?.high ?? 38.3, basis: s?.basis ?? 'meets', percentile: null, behindPct: 13, sure: true,
    kg: 78, againstKg: 100, sessions: [], entered: false, points: s?.points ?? 'more work for the lift itself', region: s?.region ?? 'quads', train: s?.train ?? { bench: ['bench-press', 'close-grip-bench'], squat: ['back-squat', 'paused-squat', 'leg-press'], deadlift: ['romanian-deadlift', 'back-extension'] }[lift], ...over,
  }
}

describe('work for a lift that was always behind', () => {
  it('takes the place of another version of the lift, and says what the number points to', () => {
    const c = context({ templateId: 'apex-4' }, 50)
    const { fix } = liftFix(weak('front-squat'), c)
    expect(fix).toMatchObject({ kind: 'swap', exerciseId: 'paused-squat', withExerciseId: 'front-squat', dayKey: 'L2', purpose: 'weakness', origin: 'limiter', suggestionKey: 'e1rm:front-squat', reviewDays: 42 })
    expect(fix!.title).toBe('Front squat instead of Paused squat on Deadlift heavy')
    expect(fix!.reason).toBe('Your front squat is 58% of your squat. Typical is 70 to 90%. That usually points to the quads and holding your torso upright.')
    expect(fix!.prediction).toMatchObject({ metric: 'e1rm', target: 'front-squat', baseline: 78, expected: 80.3 })
    expect(fix!.evidence.map((e) => e.value)).toEqual(['78 kg est.', '100 kg est.', '58%', '70 to 90%'])
  })

  it('gives a competition lift another day of its own, never two on one day', () => {
    // Squat is trained once a week here, so a second day is the obvious answer when there is time.
    const { fix } = liftFix(weak('back-squat'), context({ templateId: 'apex-2' }, 75))
    expect(fix).toMatchObject({ kind: 'add', exerciseId: 'back-squat', timesPerWeek: 2 })
    expect(fix!.reason).toContain('Your squat is 29% of your total. For 8 in 10 lifters it is 32 to 38%')
    // Where every day already trains the squat or is full, one more set on a day it has.
    expect(liftFix(weak('back-squat'), context({ templateId: 'apex-4' }, 60)).fix).toMatchObject({ kind: 'sets', exerciseId: 'back-squat', sets: 5, title: 'Back squat: 5 sets on Squat heavy' })
    // Fewer sets of tendon work are a price it names; that work never goes altogether.
    expect(liftFix(weak('back-squat'), context({ templateId: 'apex-3' }, 40)).fix).toMatchObject({ kind: 'sets', exerciseId: 'paused-squat', cost: 'It means fewer sets of Overhead triceps extension, slow and Leg extension isometric hold on Bench medium + squat light.' })
    // And with no room for either without cutting another lift short, it says so.
    expect(liftFix(weak('back-squat'), context({ templateId: 'apex-3' }, 30))).toEqual({ fix: null, because: 'no-room' })
  })

  it('needs a finding two workouts agree on, and an exercise that is an option', () => {
    const c = context({ templateId: 'apex-4' }, 60)
    expect(liftFix(weak('front-squat', { sure: false }), c).fix).toBeNull()
    expect(liftFix(weak('front-squat', { status: 'typical' }), c)).toEqual({ fix: null, because: 'enough' })
    const none = context({ templateId: 'apex-4', avoid: new Set(SUPPORT_LIFTS.find((s) => s.exerciseId === 'front-squat')!.train) }, 60)
    expect(liftFix(weak('front-squat'), none)).toEqual({ fix: null, because: 'no-exercise' })
  })

  it('every change it offers really happens, keeps the main lifts and tendon work, and fits', () => {
    let offered = 0
    for (const t of TEMPLATES)
      for (const minutes of [40, 50, 60]) {
        const c = context({ template: t }, minutes)
        for (const id of [...SUPPORT_LIFTS.map((s) => s.exerciseId), ...Object.values(COMPETITION_LIFT)]) {
          const { fix } = liftFix(weak(id), c)
          if (!fix) continue
          offered++
          const at = `${t.id} ${minutes} ${id}`
          const { week, days } = weekWith(c, fix)
          for (const k of days) expect(week.days.find((d) => d.dayKey === k)!.slots.some((s) => s.exerciseId === (fix.withExerciseId ?? fix.exerciseId)), at).toBe(true)
          const tendon = (w: typeof week) => w.days.flatMap((d) => d.slots.filter((s) => s.due)).length
          expect(tendon(week), at).toBeGreaterThanOrEqual(tendon(c.week))
          week.days.forEach((d, i) => {
            expect(d.estimate.total <= d.budgetSec || !c.week.days[i]!.feasible, at).toBe(true)
            expect(d.slots.filter((s) => s.role === 'main').map((s) => s.exerciseId), at).toEqual(c.week.days[i]!.slots.filter((s) => s.role === 'main').map((s) => s.exerciseId))
          })
        }
      }
    expect(offered).toBeGreaterThan(60)
  }, 30_000)
})

describe('a test set', () => {
  const edit = { kind: 'add', exerciseId: 'front-squat', sets: 1, check: true } as const
  const withCheck = (input: PlannerInput) => planSession({ ...input, template: applyEdits(input.template, [{ ...edit, dayKey: input.dayKey }], getExercise).template })
  const input = withWeek(plannerInput({ templateId: 'apex-4', budgetMin: 60 }), undefined, 60)

  it('is one set of five after the lifts, starting where a low result would be', () => {
    const plan = withCheck(input)
    const at = plan.slots.findIndex((s) => s.exerciseId === 'front-squat')
    expect(plan.slots.slice(0, at).every((s) => s.role === 'main' || s.role === 'secondary')).toBe(true)
    const work = plan.slots[at]!.prescription.filter((s) => s.setType !== 'warmup')
    expect(work).toHaveLength(1)
    // 70% of a 140 kg squat for five with two left.
    expect(work[0]).toMatchObject({ setType: 'top', targetReps: 5, targetRir: 2 })
    expect(work[0]!.targetLoadKg).toBeGreaterThan(75)
    expect(work[0]!.targetLoadKg).toBeLessThanOrEqual(98 / (1 + 7 / 30) + 0.01)
    expect(plan.slots[at]!.prescription.some((s) => s.setType === 'warmup')).toBe(true)
    expect(plan.slots[at]!.rationale).toBe('Test set, to compare with your back squat: 5 reps with about 2 left. Log how many you had left. If it was easy, add weight and do one more.')
    expect(plan.estimate.total).toBeLessThanOrEqual(plan.budgetSec)
  })

  it('says how long it takes and what gives way, and stays quiet when that is too much', () => {
    const check = { exerciseId: 'front-squat', lift: 'squat', again: false } as const
    const at = (templateId: string, minutes: number, dayKey?: string) => checkOffer(withWeek(plannerInput({ templateId, budgetMin: minutes, ...(dayKey ? { dayKey } : {}) }), undefined, minutes), check)
    const roomy = at('apex-4', 75)!
    expect(roomy).toMatchObject({ ...check, instead: [], edit: { kind: 'add', exerciseId: 'front-squat', sets: 1, check: true } })
    expect(roomy.minutes).toBeGreaterThan(4)
    expect(roomy.minutes).toBeLessThan(10)
    // In fifty minutes one day of the week still has room, for a trade.
    expect(at('apex-3', 50, 'C')!.instead).toHaveLength(1)
    expect(at('apex-3', 50, 'A')).toBeNull()
    // Two main lifts in 30 minutes leave no room for a test.
    expect(at('apex-3', 30)).toBeNull()
    // It never costs a lift or the day's last tendon work, and at most two extras.
    for (const t of TEMPLATES)
      for (const minutes of [40, 50, 60])
        for (const d of t.days) {
          const input = withWeek(plannerInput({ template: t, budgetMin: minutes, dayKey: d.key }), undefined, minutes)
          if (d.slots.some((s) => s.exerciseId === 'front-squat')) continue
          const offer = checkOffer(input, check)
          if (!offer) continue
          const [before, after] = [planSession(input), planSession({ ...input, template: applyEdits(t, [{ ...offer.edit, dayKey: d.key }], getExercise).template })]
          const missing = before.slots.filter((s) => !after.slots.some((x) => x.exerciseId === s.exerciseId))
          const where = `${t.id} ${minutes} ${d.key}`
          expect(missing.map((s) => getExercise(s.exerciseId)!.name), where).toEqual(offer.instead)
          expect(missing.length, where).toBeLessThanOrEqual(2)
          expect(missing.some((s) => s.role === 'main' || s.role === 'secondary'), where).toBe(false)
          expect(after.slots.filter((s) => s.due).length, where).toBe(before.slots.filter((s) => s.due).length)
        }
  })

  it('without a number to compare with, the athlete picks the weight', () => {
    const plan = withCheck({ ...input, lifts: {} })
    const slot = plan.slots.find((s) => s.exerciseId === 'front-squat')!
    expect(slot.prescription).toMatchObject([{ setType: 'top', targetLoadKg: null }])
  })
})

describe('a first one-sided exercise', () => {
  it('trades one exercise for its one-sided version, for plans that have none', () => {
    let offered = 0
    for (const t of TEMPLATES) {
      const c = context({ template: t })
      const fix = sideStart(c)
      const has = t.days.some((d) => d.slots.some((s) => getExercise(s.exerciseId)?.laterality === 'unilateral'))
      if (has) expect(fix, t.id).toBeNull()
      if (!fix) continue
      offered++
      expect(getExercise(fix.withExerciseId!)?.laterality, t.id).toBe('unilateral')
      expect(fix).toMatchObject({ kind: 'swap', purpose: 'side', origin: 'sides', suggestionKey: 'side-gap:start', prediction: null })
      const { week } = weekWith(c, fix)
      const day = week.days.find((d) => d.dayKey === fix.dayKey)!
      expect(day.slots.some((s) => s.exerciseId === fix.withExerciseId), t.id).toBe(true)
      expect(day.estimate.total, t.id).toBeLessThanOrEqual(day.budgetSec)
      expect(sideStart(context({ template: applyEdits(t, [fix], getExercise).template })), t.id).toBeNull()
    }
    expect(offered).toBeGreaterThan(2)
  })

  it('needs an exercise the athlete can do', () => {
    const oneSided = new Set(allExercises().filter((e) => e.laterality === 'unilateral').map((e) => e.id))
    expect(sideStart(context({ templateId: 'apex-3', avoid: oneSided }))).toBeNull()
  })
})

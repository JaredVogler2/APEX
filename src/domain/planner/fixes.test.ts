import { describe, expect, it } from 'vitest'
import { plannerInput, withWeek } from '../../test/plannerInput'
import { BODY_REGIONS } from '../body/muscleBalance'
import { allExercises, getExercise } from '../catalog/catalog'
import type { SideGap } from '../strength/sideBalance'
import type { MeasureSources } from './changes'
import { applyEdits } from './edits'
import { fixMuscle, fixSide, muscleFix, sideValue, weekWith, type PlanContext } from './fixes'
import type { PlannerInput } from './generate'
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
    expect(fix.reason).toMatch(/^Your plan gives side delts about 0 sets a week\. A typical week has at least 4\. It (takes the place of|adds about)/)
    expect(fix.prediction).toMatchObject({ metric: 'region-sets', target: 'side-delts', baseline: 0 })
    expect(fix.prediction!.expected).toBeLessThanOrEqual(week.sets('side-delts'))
  })

  it('says when there is no room, no exercise, or no need', () => {
    expect(muscleFix('calves', context({ templateId: 'novice-3' }, 30))).toEqual({ fix: null, because: 'no-room' })
    expect(muscleFix('chest', context())).toEqual({ fix: null, because: 'enough' })
    const calf = new Set(allExercises().filter((e) => e.primary.some((m) => m === 'gastrocnemius' || m === 'soleus')).map((e) => e.id))
    expect(muscleFix('calves', context({ templateId: 'novice-3', avoid: calf }))).toEqual({ fix: null, because: 'no-exercise' })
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
          const tendon = (w: typeof week) => w.days.flatMap((d) => d.slots.filter((s) => s.role === 'resilience')).length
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

describe('an extra set for the weaker side', () => {
  it('goes on the exercise that showed the gap, when it is in the plan', () => {
    const c = context()
    const fix = fixSide(gap(), c)!
    expect(fix).toMatchObject({ kind: 'sets', exerciseId: 'db-row', side: 'left', purpose: 'side', title: 'One-arm dumbbell row: one extra left set', suggestionKey: 'side-gap:db-row' })
    expect(fix.reason).toMatch(/^Your left side was behind in 6 of 6 workouts, by about 24%\./)
    expect(fix.evidence.slice(0, 2)).toEqual([{ label: 'Left', value: '38 kg est. max' }, { label: 'Right', value: '50 kg est. max' }])
    expect(fix.prediction).toMatchObject({ metric: 'side-gap', baseline: 24, expected: 12 })
    const day = weekWith(c, fix).week.days.find((d) => d.slots.some((s) => s.exerciseId === 'db-row'))!
    const row = day.slots.find((s) => s.exerciseId === 'db-row')!.prescription.filter((s) => s.setType !== 'warmup')
    expect(row.filter((s) => s.side === 'left').length).toBe(row.filter((s) => s.side === 'right').length + 1)
  })

  it('adds the exercise once a week when the plan does not have it', () => {
    const fix = fixSide(gap({ exerciseId: 'step-up' }), context())!
    expect(fix).toMatchObject({ kind: 'add', exerciseId: 'step-up', timesPerWeek: 1, side: 'left' })
    expect(fix.title).toMatch(/^Step-up once a week, 2 sets and one more on the left$/i)
    const { template } = applyEdits(context().input.template, [{ ...fix, id: 'x' }], getExercise)
    expect(template.days.flatMap((d) => d.slots).find((s) => s.exerciseId === 'step-up')).toMatchObject({ extraSide: 'left', sets: 2 })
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

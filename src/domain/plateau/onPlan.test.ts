import { describe, expect, it } from 'vitest'
import { plannerInput, withWeek } from '../../test/plannerInput'
import type { PlanContext } from '../planner/fixes'
import { plannedWeek } from '../planner/week'
import type { InterventionKind, InterventionOption } from './interventions'
import { fitReport, needsTimeText, needyLifts, optionDetail } from './onPlan'
import type { PlateauReport } from './report'

const context = (templateId: string, usualMin = 50): PlanContext => {
  const input = withWeek(plannerInput({ templateId }), undefined, usualMin)
  return { input, usualMin, week: plannedWeek(input, usualMin), measure: { asOf: '2026-10-05', weeks: [], estimateKg: () => null, tendonSessions: () => null, sideGap: () => null }, formatKg: String }
}
const option = (kind: InterventionKind, exerciseId?: string): InterventionOption => ({ kind, title: kind, detail: 'What to do.', test: 'Success: up.', reviewDays: 21, fatigue: 0, minutesPerWeek: 0, evidence: 'limited', progressesLoad: false, addresses: [], score: 0.3, ...(exerciseId ? { exerciseId } : {}) })
const report = (options: InterventionOption[]): PlateauReport => ({ lift: 'bench', asOf: '2026-11-30', analysis: { status: 'plateau' } as never, hypotheses: [], options, recommended: options[0] ?? null, reviewOn: null, safety: 'ok' })

describe('options for a stalled lift, tried on the athlete’s own week', () => {
  it('leaves out what would change nothing and recommends the next one', () => {
    // Every day of this plan has bench work, so there is no other day to spread it to.
    const r = fitReport(report([option('redistribute-frequency'), option('variation', 'close-grip-bench')]), context('apex-3'))
    expect(r.options.map((o) => o.kind)).toEqual(['variation'])
    expect(r.recommended?.kind).toBe('variation')
    expect(r.reviewOn).toBe('2026-12-21')
  })

  it('says once what an option costs, however often it is tried', () => {
    const c = context('apex-3')
    const once = fitReport(report([option('variation', 'close-grip-bench')]), c)
    expect(optionDetail(once.recommended!)).toBe('What to do. It takes the place of long-pause bench on Deadlift + bench volume.')
    expect(fitReport(once, c)).toEqual(once)
    expect(optionDetail(option('log-effort'))).toBe('What to do.')
  })

  it('puts one more set on one day when there is no room on every day, and says which', () => {
    const squat = { ...report([option('add-backoff')]), lift: 'squat' as const }
    const r = fitReport(squat, context('apex-3'))
    const { dayKey, title, detail } = r.recommended!
    const day = context('apex-3').input.template.days.find((d) => d.key === dayKey)!
    expect(title).toBe('Add one squat back-off set a week')
    expect(detail).toBe(`On ${day.label}, after the top set: one more lighter set that leaves about 3 reps.`)
    expect(fitReport(r, context('apex-3'))).toEqual(r)
    expect(fitReport(squat, context('apex-3', 60)).recommended).toMatchObject({ title: 'add-backoff' })
    expect(fitReport(squat, context('apex-3', 60)).recommended!.dayKey).toBeUndefined()
  })

  it('names the first choice when only the time is missing', () => {
    const c = context('apex-2')
    const deadlift = { ...report([option('add-backoff'), option('smaller-increments')]), lift: 'deadlift' as const }
    const r = fitReport(deadlift, c)
    expect(r.recommended?.kind).toBe('smaller-increments')
    expect(r.needsTime).toEqual({ kind: 'add-backoff', title: 'add-backoff', minutes: 60 })
    expect(needsTimeText(r.needsTime!, c.usualMin)).toBe('“add-backoff” would be the first choice, but your 50 minutes are full. It fits from 60 minutes.')
    // Nothing to say about time when the first choice fits, or when no time would help.
    expect(fitReport(deadlift, context('apex-2', 60)).needsTime).toBeUndefined()
    expect(fitReport(report([option('redistribute-frequency'), option('log-effort')]), context('apex-3')).needsTime).toBeUndefined()
  })

  it('knows which lifts have no sets to spare', () => {
    const with_ = (lift: PlateauReport['lift'], status: string) => ({ lift, analysis: { status } as never })
    expect(needyLifts([with_('bench', 'plateau'), with_('squat', 'progressing'), with_('deadlift', 'regression')])).toEqual(['bench', 'deadlift'])
    // Not clearly going up is not enough to give one away.
    expect(needyLifts([with_('bench', 'stable'), with_('squat', 'insufficient'), with_('deadlift', 'deload')])).toEqual(['bench', 'squat', 'deadlift'])
  })

  it('keeps four at most and recommends nothing when nothing fits', () => {
    const c = context('apex-3', 60)
    expect(fitReport(report([option('log-effort'), option('keep-standard'), option('recovery-focus'), option('hold-load'), option('smaller-increments')]), c).options).toHaveLength(4)
    const none = fitReport(report([option('redistribute-frequency')]), c)
    expect(none).toMatchObject({ options: [], recommended: null, reviewOn: null })
    // A lift that goes up has no options, and stays that way.
    const fine = report([])
    expect(fitReport(fine, c)).toBe(fine)
  })
})

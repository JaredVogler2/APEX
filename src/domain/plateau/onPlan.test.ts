import { describe, expect, it } from 'vitest'
import { plannerInput, withWeek } from '../../test/plannerInput'
import type { PlanContext } from '../planner/fixes'
import { plannedWeek } from '../planner/week'
import type { InterventionKind, InterventionOption } from './interventions'
import { fitReport, optionDetail } from './onPlan'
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
    expect(optionDetail(once.recommended!)).toBe('What to do. It takes the place of Long-pause bench on Deadlift + bench volume.')
    expect(fitReport(once, c)).toEqual(once)
    expect(optionDetail(option('log-effort'))).toBe('What to do.')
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

import { describe, expect, it } from 'vitest'
import { plannerInput } from '../../test/plannerInput'
import { inEffect } from './changes'
import { TEMPLATES, templateById } from './templates'
import { weekContext } from './week'
import { lighterWeeks, weekReview, type ProgramSessionLike } from './weekly'

describe('a normal week of the plan', () => {
  it('stays the same while one week is lighter, so the extra exercises are still there afterwards', () => {
    for (const t of TEMPLATES) {
      const normal = weekContext(plannerInput({ templateId: t.id }), 50)
      for (const kind of ['deload', 'reduce-volume']) expect(weekContext(plannerInput({ templateId: t.id, interventions: [{ liftKey: kind === 'deload' ? 'all' : 'bench', kind, exerciseId: null }] }), 50), `${t.id} ${kind}`).toEqual(normal)
      expect(weekContext(plannerInput({ templateId: t.id, readiness: 'low', weekIndex: 3 }), 50), t.id).toEqual(normal)
    }
  })
})

describe('how long an accepted change lasts', () => {
  it('a lighter week ends on its last day; less of one lift lasts a week; the rest stays until it is stopped', () => {
    const on = (kind: string, asOf: string, reviewOn: string | null = '2026-12-08') => inEffect({ kind, startedOn: '2026-12-01', reviewOn }, asOf)
    expect([on('deload', '2026-12-07'), on('deload', '2026-12-08'), on('deload', '2026-12-08', null)]).toEqual([true, false, false])
    expect([on('reduce-volume', '2026-12-07', '2026-12-15'), on('reduce-volume', '2026-12-08', '2026-12-15')]).toEqual([true, false])
    expect(on('variation', '2027-02-01', '2026-12-29')).toBe(true)
  })

  it('every fourth week of each plan was a lighter one, counted from when that plan started', () => {
    const one = { id: 'p1', startedOn: '2026-10-05' }
    expect(lighterWeeks([one], '2026-12-28')).toEqual([
      { from: '2026-10-26', to: '2026-11-01' },
      { from: '2026-11-23', to: '2026-11-29' },
      { from: '2026-12-21', to: '2026-12-27' },
    ])
    // Another plan starts its own count, and cuts the old one short.
    expect(lighterWeeks([{ id: 'p2', startedOn: '2026-11-25' }, one], '2026-12-28')).toEqual([
      { from: '2026-10-26', to: '2026-11-01' },
      { from: '2026-11-23', to: '2026-11-24' },
      { from: '2026-12-16', to: '2026-12-22' },
    ])
    expect(lighterWeeks([one], '2026-10-20')).toEqual([])
  })
})

describe('how many workouts happened', () => {
  it('leaves out the week the plan started halfway through', () => {
    const t = templateById('apex-3')!
    const done = (localDate: string): ProgramSessionLike => ({ id: localDate, programId: 'p1', title: '', dayKey: 'A', localDate, status: 'completed', startedAt: Date.parse(`${localDate}T18:00:00Z`), endedAt: null, pauses: [], planEstimateSec: null, deletedAt: null })
    // Started on a Thursday: one workout that week is not a week with two missed ones.
    const review = weekReview(t, { id: 'p1', startedOn: '2026-11-05' }, ['2026-11-06', '2026-11-09', '2026-11-11', '2026-11-13'].map(done), '2026-11-17')
    expect(review.adherence).toEqual([{ weekStart: '2026-11-09', done: 3, target: 3 }])
  })
})

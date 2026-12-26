import { describe, expect, it } from 'vitest'
import { weeklyEstimates } from './weeklyEstimates'

describe('weekly estimates', () => {
  const kg = (lifts: Parameters<typeof weeklyEstimates>[0], weeks = 8) => weeklyEstimates(lifts, '2026-12-06', weeks).map((p) => p.kg)
  const day = (localDate: string, estimate: number) => ({ localDate, at: Date.parse(localDate), estimate, missed: false })
  const recent = day('2026-11-24', 100)
  const improved = day('2026-12-05', 110)
  it('shows recent weekly estimates when there is less than eight weeks of history', () => {
    expect(kg([[recent, improved], [recent], [recent]])).toEqual([300, 310])
  })
  it('omits the trend if one lift only has old or future estimates', () => {
    expect(kg([[recent], [recent], [day('2026-08-01', 100), day('2026-12-09', 105)]])).toEqual([])
  })
  it('ends today and goes back no further than asked', () => {
    expect(weeklyEstimates([[recent, improved]], '2026-12-06', 1)).toEqual([{ on: '2026-12-06', kg: 110 }])
    expect(kg([])).toEqual([])
  })
  it('falls again when a lift does', () => {
    const missed = { ...day('2026-12-05', 90), missed: true }
    expect(kg([[recent, missed], [recent], [recent]])).toEqual([300, 290])
  })
})

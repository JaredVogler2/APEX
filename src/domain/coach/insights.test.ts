import { describe, expect, it } from 'vitest'
import { testDb } from '../../test/fixtures'
import { seedDemo } from '../../data/demo'
import { loadDashboardInput } from '../../data/analyticsInput'
import { computeDashboard } from '../analytics/dashboard'
import { deterministicInsights } from './insights'

describe('deterministic insights', () => {
  it('asks a new athlete to log a first session (no invented data)', async () => {
    const d = computeDashboard(await loadDashboardInput(testDb(), Date.UTC(2026, 10, 28), 'UTC'))
    const ins = deterministicInsights(d, { unit: 'lb', daysPerWeek: 4 })
    expect(ins.map((i) => i.id)).toEqual(['start'])
  })
  it('derives evidence-linked, ordered insights from history', async () => {
    const db = testDb('demo')
    await seedDemo(db, Date.UTC(2026, 10, 28, 12))
    const d = computeDashboard(await loadDashboardInput(db, Date.UTC(2026, 10, 28, 12), 'UTC'))
    const ins = deterministicInsights(d, { unit: 'lb', daysPerWeek: 4 })
    expect(ins.length).toBeGreaterThanOrEqual(3)
    const trend = ins.find((i) => i.id === 'trend-bench')!
    expect(trend.evidence.length).toBeGreaterThanOrEqual(4)
    for (let i = 1; i < ins.length; i++)
      expect(ins[i - 1]!.priority).toBeGreaterThanOrEqual(ins[i]!.priority)
    expect(deterministicInsights(d, { unit: 'lb', daysPerWeek: 4 })).toEqual(ins)
  }, 60_000)
})

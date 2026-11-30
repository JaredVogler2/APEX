import { describe, expect, it } from 'vitest'
import { testDb } from '../test/fixtures'
import { seedDemo } from './demo'
import { loadDashboardInput } from './analyticsInput'
import { computeDashboard } from '../domain/analytics/dashboard'
import { computeDashboardAsync, revisionOf } from '../workers/analyticsClient'
import { updateSet } from './repositories/sessions'
import { ctxFor } from './repo'

const NOW = Date.UTC(2026, 10, 28, 12)

describe('dashboard over demo history', () => {
  it('derives lifts, goals, body trend and weekly load with evidence', async () => {
    const db = testDb('demo')
    await seedDemo(db, NOW)
    const input = await loadDashboardInput(db, NOW, 'UTC')
    const d = computeDashboard(input)
    const bench = d.lifts.find((l) => l.lift === 'bench')!
    expect(bench.points.length).toBeGreaterThanOrEqual(15)
    expect(bench.trend.status).toBe('ok')
    expect(bench.trend.slopePerWeek!).toBeGreaterThan(0)
    expect(bench.latestE1rm).not.toBeNull()
    const total = d.goals.find((g) => g.kind === 'total')!
    // Only the bench has a confirmed single in demo data → no verified total; estimate is separate.
    expect(total.rollingTotalKg).toBeNull()
    expect(total.estimatedTotalKg).not.toBeNull()
    const benchGoal = d.goals.find((g) => g.kind === 'lift')!
    expect(benchGoal.lines[0]!.best).not.toBeNull()
    expect(d.body.enoughData).toBe(true)
    expect(d.weeks.length).toBeGreaterThanOrEqual(8)
    expect(d.totalSessions).toBeGreaterThanOrEqual(25)
    expect(d.supporting).not.toBeNull()
  }, 60_000)

  it('edits change the revision and recompute (no stale cache)', async () => {
    const db = testDb('demo')
    await seedDemo(db, NOW)
    const before = await loadDashboardInput(db, NOW, 'UTC')
    const a = await computeDashboardAsync(before)
    const single = (await db.sets.toArray()).find((s) => s.verification === 'self-confirmed')!
    await updateSet(
      ctxFor(db, 'user', { now: () => NOW + 1000, timeZone: () => 'UTC' }),
      single.id,
      { verification: 'none' },
    )
    const after = await loadDashboardInput(db, NOW, 'UTC')
    expect(revisionOf(after)).not.toBe(revisionOf(before))
    const b = await computeDashboardAsync(after)
    expect(a.goals.find((g) => g.kind === 'lift')!.lines[0]!.best).not.toBeNull()
    expect(b.goals.find((g) => g.kind === 'lift')!.lines[0]!.best).toBeNull()
  }, 60_000)

  it('isolates cached evidence between databases with the same revision', async () => {
    const first = testDb('demo')
    const second = testDb('demo')
    await seedDemo(first, NOW)
    await seedDemo(second, NOW)
    const a = await loadDashboardInput(first, NOW, 'UTC')
    const b = await loadDashboardInput(second, NOW, 'UTC')
    expect(revisionOf(a)).toBe(revisionOf(b))
    const firstResult = await computeDashboardAsync(a)
    const secondResult = await computeDashboardAsync(b)
    const firstEvidence = firstResult.braceObservations[0]!.sessionId
    const secondEvidence = secondResult.braceObservations[0]!.sessionId
    expect(firstEvidence).not.toBe(secondEvidence)
    expect(await second.sessions.get(secondEvidence)).toBeDefined()
    expect(await second.sessions.get(firstEvidence)).toBeUndefined()
  }, 60_000)
})

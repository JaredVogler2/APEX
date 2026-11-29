import { describe, expect, it } from 'vitest'
import { testDb } from '../test/fixtures'
import { seedDemo } from './demo'
import { DATA_TABLES } from './db'
import { loadDashboardInput } from './analyticsInput'
import { computeDashboard } from '../domain/analytics/dashboard'
import { goalPriorities } from '../domain/strength/goalPriorities'

describe('demo data', () => {
  it('fills only the demo database, with every record marked demo', async () => {
    const db = testDb('demo')
    const now = Date.UTC(2026, 10, 28, 12)
    await seedDemo(db, now)
    const sessions = await db.sessions.toArray()
    expect(sessions.length).toBeGreaterThanOrEqual(25)
    expect(sessions.every((s) => s.status === 'completed')).toBe(true)
    for (const t of DATA_TABLES) {
      const rows = (await db.table(t).toArray()) as { source?: string }[]
      for (const r of rows) if (r.source !== undefined) expect(r.source, t).toBe('demo')
    }
    const singles = (await db.sets.toArray()).filter(
      (s) => s.reps === 1 && s.verification === 'self-confirmed',
    )
    expect(singles.length).toBe(1)
    const dash = computeDashboard(await loadDashboardInput(db, now))
    expect(dash.braceObservations).toHaveLength(6)
    expect(goalPriorities(dash, {}).priorities[0]).toMatchObject({
      title: 'Core bracing',
      exerciseId: 'plank',
      confidence: 'supported',
      lifts: expect.arrayContaining(['bench', 'squat', 'deadlift']),
      goals: expect.arrayContaining(['1,000 lb total', '315 lb bench']),
    })
  }, 60_000)

  it('refuses to run against the real database', async () => {
    await expect(seedDemo(testDb('real'))).rejects.toMatchObject({ code: 'state' })
  })
})

describe('demo atomicity', () => {
  it('writes the profile last and rolls back completely on failure', async () => {
    const db = testDb('demo')
    // Simulate a failure mid-way by closing over an invalid "now" (NaN breaks validation).
    await expect(seedDemo(db, Number.NaN)).rejects.toBeTruthy()
    expect(await db.sessions.count()).toBe(0)
    expect(await db.profiles.count()).toBe(0)
    expect(await db.bodyMetrics.count()).toBe(0)
  })
})

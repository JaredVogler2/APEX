/**
 * Long-history performance guard: two years of synthetic training (demo generator) through the
 * same input loader and pure analytics the app runs in its worker. The bound is generous (CI
 * machines vary); the measured time is printed for the build report.
 */
import { describe, expect, it } from 'vitest'
import { testDb } from '../test/fixtures'
import { loadDashboardInput } from './analyticsInput'
import { seedDemo } from './demo'
import { computeDashboard } from '../domain/analytics/dashboard'

const NOW = Date.UTC(2026, 10, 28, 12)

describe('long history', () => {
  it('two years of training: dashboard analytics stay fast', async () => {
    const db = testDb('demo')
    await seedDemo(db, NOW, 104)
    const input = await loadDashboardInput(db)
    expect(input.sets.length).toBeGreaterThan(3000)
    const t0 = performance.now()
    const dash = computeDashboard(input)
    const ms = performance.now() - t0
    // Reported for the build log (stderr: the lint rule reserves stdout logging).
    console.error(
      `[perf] ${input.sets.length} sets / ${input.sessions.length} sessions → dashboard in ${Math.round(ms)} ms`,
    )
    expect(dash.totalSessions).toBeGreaterThan(200)
    expect(ms).toBeLessThan(4000)
  }, 120_000)
})

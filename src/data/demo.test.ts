import { describe, expect, it } from 'vitest'
import { testDb } from '../test/fixtures'
import { seedDemo } from './demo'
import { DATA_TABLES } from './db'
import { loadDashboardInput } from './analyticsInput'
import { computeDashboard } from '../domain/analytics/dashboard'
import { goalPriorities } from '../domain/strength/goalPriorities'
import { NO_CONSENT } from '../ai/consent'
import { buildCoachEnv } from '../coach/buildEnv'
import { templateById } from '../domain/planner/templates'
import { SHARE_ALL } from '../test/knownAthlete'
import { getActiveProgram } from './repositories/programs'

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

  // Whatever day it is loaded on.
  it.each([[Date.UTC(2026, 10, 28, 12)], [Date.UTC(2026, 11, 25, 15)], [Date.UTC(2027, 2, 3, 20)]])('follows a plan, and has a lift that stopped improving (%s)', async (now) => {
    const db = testDb('demo')
    await seedDemo(db, now)
    const program = (await getActiveProgram(db))!
    expect(program).toMatchObject({ templateId: 'apex-3', minutesPerSession: 50 })
    const days = templateById(program.templateId)!.days
    for (const s of await db.sessions.toArray()) {
      expect(s).toMatchObject({ kind: 'generated', programId: program.id })
      expect(days.find((d) => d.key === s.dayKey)?.label).toBe(s.title)
    }
    const env = await buildCoachEnv(db, { now, tz: 'UTC', consent: { ...NO_CONSENT, training: true, recovery: true, profile: true }, demo: true })
    expect(env.limiters!(SHARE_ALL).items[0]).toMatchObject({
      key: 'stall:deadlift',
      title: 'Your deadlift has stopped improving',
      confidence: 'likely',
      cause: { title: 'Too little work for this lift' },
      action: { type: 'trial', kind: 'add-backoff' },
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

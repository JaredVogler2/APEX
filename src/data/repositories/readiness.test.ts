import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { startPlannedSession } from '../../app/startPlan'
import { CASES, knownAthlete } from '../../test/knownAthlete'
import { readFeelings, saveReadiness } from './readiness'
import { changeToday } from './settings'

describe('how the athlete felt before a workout', () => {
  it('is saved with the workout only when they said it', async () => {
    const s = await knownAthlete(CASES.onTrack)
    const start = async () => startPlannedSession(s.ctx, (await s.again()).planner!.plan, { programId: s.env.programs[0]!.id, budgetMin: 50 })
    const quiet = await start()
    expect(quiet.readinessId).toBeNull()
    expect(await s.db.readiness.count()).toBe(0)
    await s.db.sessions.update(quiet.id, { status: 'completed' })

    await changeToday(s.ctx, (t) => ({ ...t, readiness: 'low' }))
    const said = await start()
    expect(await s.db.readiness.toArray()).toMatchObject([{ id: said.readinessId, sessionId: said.id, energy: 2, sleepHours: null, deletedAt: null }])
    // The answer was for this workout. The next one asks again.
    expect((await s.again()).planner!.input.readiness).toBe('normal')
    // The audit trail says that it was logged, not what.
    const audit = (await s.db.auditEvents.toArray()).filter((a) => a.entity === 'readiness')
    expect(audit).toHaveLength(1)
    expect(JSON.stringify(audit)).not.toMatch(/low|run down|energy/i)
  })

  it('counts the last answer per finished workout of the past four weeks', async () => {
    const s = await knownAthlete(CASES.onTrack)
    const feel = (session: string, feeling: 'low' | 'normal' | 'good') => saveReadiness(s.ctx, feeling, { id: `r-${session}-${feeling}`, sessionId: session })
    const recent = s.env.dashboard.asOf
    await feel('s23', 'low')
    await feel('s22', 'normal')
    await feel('s21', 'good')
    // Too long ago, and a workout that does not exist.
    await feel('s1', 'low')
    await feel('nowhere', 'low')
    // Today is a Monday, so the workout of the Monday four weeks ago is just outside.
    expect(await readFeelings(s.db, recent)).toEqual({ runDown: 1, fine: 2, workouts: 11 })
  })
})

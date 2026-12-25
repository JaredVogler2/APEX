import { beforeAll, describe, expect, it } from 'vitest'
import { NO_CONSENT } from '../ai/consent'
import { seedDemo } from '../data/demo'
import type { ApexDB } from '../data/db'
import { setHidden } from '../data/repositories/exercises'
import { activeEdits, listPlanEdits } from '../data/repositories/planEdits'
import { startProgram } from '../data/repositories/programs'
import { ctxFor } from '../data/repo'
import { evaluateSafety } from '../domain/resilience/safety'
import { testDb } from '../test/fixtures'
import { buildCoachEnv } from './buildEnv'
import type { CoachEnv } from './env'
import { applyProposal, buildPlanEdit, declineProposal, parseProposals, ProposalError, ProposalStore, type PlanEditInput, type PlanEditProposal } from './proposals'
import { runTool } from './tools'

const NOW = Date.UTC(2026, 10, 28, 12)
const clock = { now: () => NOW, timeZone: () => 'UTC' }
const consent = { ...NO_CONSENT, training: true }
const envOf = (db: ApexDB) => buildCoachEnv(db, { now: NOW, tz: 'UTC', consent, demo: true })
const propose = (env: CoachEnv, input: Partial<PlanEditInput>) =>
  buildPlanEdit(env, { change: 'add', exerciseId: 'lateral-raise', purpose: 'muscle', reason: 'Side delts get little work.', ...input }) as PlanEditProposal

describe('coach plan-change proposals', () => {
  let db: ApexDB
  let env: CoachEnv
  beforeAll(async () => {
    db = testDb('demo')
    await seedDemo(db, NOW)
    await startProgram(ctxFor(db, 'user', clock), { templateId: 'apex-4', minutesPerSession: 50 })
    env = await envOf(db)
  }, 60_000)
  const refuses = (input: Partial<PlanEditInput>, why: RegExp, e: CoachEnv = env) => {
    expect(() => propose(e, input)).toThrow(ProposalError)
    expect(() => propose(e, input)).toThrow(why)
  }

  it('works out the days, the target and the review itself', () => {
    const p = propose(env, { sets: 3, timesPerWeek: 2 })
    expect(p.title).toBe('Dumbbell lateral raise twice a week, 3 sets')
    expect(p.days).toHaveLength(2)
    expect(p.reviewDays).toBe(28)
    expect(p.prediction).toMatchObject({ metric: 'region-sets', target: 'side-delts' })
    // One of the two days already has three sets of it, so the week gains three.
    expect(p.prediction!.expected).toBeCloseTo(p.prediction!.baseline! + 3, 5)
    expect(p.suggestionKey).toBe('region-sets:side-delts')
    expect(parseProposals([JSON.parse(JSON.stringify(p))])).toEqual([p])
  })

  it('refuses anything unknown, unavailable, unsafe or without effect', async () => {
    refuses({ exerciseId: 'made-up' }, /Unknown exerciseId/)
    refuses({ dayKey: 'Z9' }, /Unknown dayKey/)
    refuses({ change: 'remove', exerciseId: 'leg-extension-made-up' }, /Unknown/)
    refuses({ change: 'sets', exerciseId: 'seated-calf-raise', sets: 4 }, /Not in your current plan/)
    refuses({ change: 'sets', exerciseId: 'bench-press' }, /how many sets/)
    refuses({ change: 'sets', exerciseId: 'bench-press', side: 'left' }, /one side at a time/)
    const pain = evaluateSafety(
      [{ id: 's', at: 1, localDate: env.asOf, region: 'shoulder', pain: 8, quality: 'sharp', morningStiffnessMin: null, redFlags: { suddenPop: false, severeWeakness: false, lossOfFunction: false, numbness: false, rapidSwelling: false, worsening: false, systemic: false }, deletedAt: null }],
      [],
      env.asOf,
    )
    refuses({ exerciseId: 'overhead-press', purpose: 'goal' }, /safety rule/, { ...env, resilience: { ...env.resilience, constraints: pain } })
    const db2 = testDb('demo')
    await seedDemo(db2, NOW)
    await setHidden(ctxFor(db2, 'user', clock), 'lateral-raise', true)
    refuses({}, /asked never to plan/, await envOf(db2))
  }, 60_000)

  it('never takes a main lift out, but may swap it for the same lift', () => {
    refuses({ change: 'remove', exerciseId: 'back-squat', purpose: 'comfort' }, /main lift/)
    refuses({ change: 'swap', exerciseId: 'back-squat', withExerciseId: 'bench-press', purpose: 'comfort' }, /main lift/)
    const p = propose(env, { change: 'swap', exerciseId: 'back-squat', withExerciseId: 'front-squat', purpose: 'comfort', dayKey: env.planner!.template.days.find((d) => d.slots.some((s) => s.exerciseId === 'back-squat' && s.role === 'main'))!.key })
    expect(p.prediction).toBeNull()
    expect(p.days).toHaveLength(1)
  })

  it('changes nothing until accepted, applies once, and reaches the plan', async () => {
    const p = propose(env, {})
    expect(await listPlanEdits(db)).toEqual([])
    const ctx = ctxFor(db, 'coach-proposal', clock)
    const first = await applyProposal(ctx, p)
    expect(first.proposal.status).toBe('accepted')
    await applyProposal(ctx, first.proposal)
    const [saved, ...rest] = activeEdits(await listPlanEdits(db))
    expect(rest).toEqual([])
    expect(saved).toMatchObject({ origin: 'coach', purpose: 'muscle', reason: 'Side delts get little work.', exerciseId: 'lateral-raise', prediction: p.prediction })
    const next = await envOf(db)
    expect(next.planner!.template.days.filter((d) => d.slots.some((s) => s.exerciseId === 'lateral-raise')).map((d) => d.label)).toEqual(p.days)
    refuses({}, /already has that much/, next)
    refuses({ sets: 5 }, /already has a change for this/, next)
    const program = await runTool('get_program', {}, ['get_program'], next, { proposals: new ProposalStore() })
    expect((program.result!.data as { changes: unknown[] }).changes).toMatchObject([{ change: p.title, suggestedBy: 'Coach', target: { what: 'Side delts' } }])
  }, 60_000)

  it('a declined idea stays away, whoever has it next', async () => {
    const db2 = testDb('demo')
    await seedDemo(db2, NOW)
    const e = await envOf(db2)
    const declined = await declineProposal(ctxFor(db2, 'user', clock), propose(e, { exerciseId: 'standing-calf-raise' }))
    expect(declined.status).toBe('rejected')
    expect(activeEdits(await listPlanEdits(db2))).toEqual([])
    // Another exercise for the same muscle counts as the same idea.
    refuses({ exerciseId: 'seated-calf-raise' }, /turned one down/, await envOf(db2))
  }, 60_000)

  it('is out of date once the plan is switched', async () => {
    const db2 = testDb('demo')
    await seedDemo(db2, NOW)
    const ctx = ctxFor(db2, 'coach-proposal', clock)
    const p = propose(await envOf(db2), {})
    await startProgram(ctx, { templateId: 'apex-3', minutesPerSession: 50 })
    expect((await applyProposal(ctx, p)).proposal.status).toBe('stale')
    expect(await listPlanEdits(db2)).toEqual([])
  }, 60_000)
})

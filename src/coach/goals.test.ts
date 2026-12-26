import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { NO_CONSENT } from '../ai/consent'
import { removeGoal, saveGoalDraft, USUAL_RULES } from '../app/goalActions'
import type { GoalContent } from '../domain/goals/types'
import { goalFacts, goalLine, goalOutlook } from '../domain/goals/words'
import { CASES, knownAthlete, type KnownAthlete } from '../test/knownAthlete'
import type { CoachEnv } from './env'
import { localAnswer } from './local'
import { ProposalStore } from './proposals'
import { runTool, TOOL_NAMES } from './tools'

interface GoalRow {
  ref: string
  title: string
  kind: string
  outlook: string
  facts: string[]
  needsWork: boolean
}
const TRAINING = { ...NO_CONSENT, training: true }
const goalsFor = async (env: CoachEnv) => {
  const r = await runTool('get_goal_status', {}, TOOL_NAMES, env, { proposals: new ProposalStore() })
  return { rows: (r.result!.data as { goals: GoalRow[] }).goals, evidence: r.result!.evidence }
}

describe('goals from the coach', () => {
  let k: KnownAthlete
  let env: CoachEnv
  beforeAll(async () => {
    k = await knownAthlete(CASES.benchStalled)
    const add = (content: GoalContent, targetDate: string | null = null) => saveGoalDraft(k.ctx, { content, targetDate, rules: USUAL_RULES })
    await add({ kind: 'muscle', region: 'biceps', setsPerWeek: 10 })
    await add({ kind: 'tendon', lift: 'squat', daysPerWeek: 2 })
    await add({ kind: 'lift', lift: 'bench', entered: { value: 250, unit: 'lb' } }, '2027-03-01')
    env = await k.again()
  })

  it('are the ones on the screens, in the same words', async () => {
    const { rows, evidence } = await goalsFor(env)
    expect(rows.map((r) => r.title)).toEqual(env.goals.map((v) => v.goal.title))
    env.goals.forEach((v, i) => {
      expect(rows[i]!.outlook).toBe(goalOutlook(v, env.asOf))
      for (const f of goalFacts(v, env.unit, env.asOf)) expect(rows[i]!.facts.some((x) => x.startsWith(`${f.label}: ${f.value}`))).toBe(true)
      // Each one leads to its own page.
      expect(evidence.find((e) => e.id === rows[i]!.ref)?.link).toEqual({ route: 'goal', id: v.goal.id })
    })
  })

  it('keep tendon work to themselves until recovery is shared', async () => {
    const withheld = await goalsFor({ ...env, consent: TRAINING })
    expect(withheld.rows.map((r) => r.kind)).toEqual(['total', 'lift', 'lift', 'muscle'])
    expect(JSON.stringify(withheld)).not.toMatch(/tendon/i)
    const shared = await goalsFor({ ...env, consent: { ...TRAINING, recovery: true } })
    expect(shared.rows.map((r) => r.title)).toContain('Squat tendons: 2 days a week')
  })

  it('without AI: what needs attention first, then the one change that matters most', async () => {
    const a = await localAnswer({ id: 'goal-status', params: {} }, env)
    const behind = env.goals.find((v) => v.goal.title === '250 lb bench')!
    expect(a.answer.headline).toMatch(/^\d of 5 goals needs? attention: .*250 lb bench/)
    expect(a.answer.points[0]!.text).toContain('250 lb bench')
    expect(goalLine(behind, 'lb', env.asOf)).toContain('likely by Mar 1, 2027')
    const last = a.answer.points.at(-1)!
    expect(last).toMatchObject({ type: 'recommendation', evidence: ['limiter:stall:bench'] })
    expect(last.text).toMatch(/^What matters most now: your bench press has stopped improving\. Try the close-grip/)
    expect(a.proposals.map((p) => p.kind)).toEqual(['intervention'])
    expect(a.answer.points.map((p) => p.text).join(' ')).not.toMatch(/undefined|NaN|\.\./)
  })

  it('without AI: a forecast with what it rests on, and no promise', async () => {
    const a = await localAnswer({ id: 'forecast', params: {} }, env)
    expect(a.answer.headline).toMatch(/not a promise/)
    // Weekly goals have no date to forecast.
    expect(a.answer.points.map((p) => p.text).join(' ')).not.toMatch(/Biceps|tendons/)
    expect(a.answer.points.some((p) => p.type === 'uncertainty' && /your own log/.test(p.text))).toBe(true)
  })

  it('says so when there are none', async () => {
    const none = await knownAthlete({ ...CASES.onTrack, weeks: 4 })
    for (const v of none.env.goals) await removeGoal(none.ctx, v.goal.id)
    const a = await localAnswer({ id: 'goal-status', params: {} }, await none.again())
    expect(a.answer).toMatchObject({ kind: 'insufficient-data', headline: 'No goals set yet.' })
  })
})

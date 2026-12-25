/**
 * The coach and “For you” answer “what is holding me back?” from the same ranked list as the Progress
 * screen: the same first finding, the same change, and nothing the athlete hasn't agreed to share.
 */
import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { NO_CONSENT, type Consent } from '../ai/consent'
import { getActiveProgram } from '../data/repositories/programs'
import { activeEdits, listPlanEdits } from '../data/repositories/planEdits'
import { listInterventions } from '../data/repositories/interventions'
import { addSymptom, NO_RED_FLAGS } from '../data/repositories/symptoms'
import type { Limiter } from '../domain/insights/limiters'
import { CASES, knownAthlete, type AthleteCase, type KnownAthlete } from '../test/knownAthlete'
import type { CoachEnv } from './env'
import { localAnswer } from './local'
import { applyProposal, buildFromLimiter, ProposalStore } from './proposals'
import { localSuggestions, type SuggestionInput } from './suggestions'
import { unsafe } from './unsafeText'
import { runTool, TOOL_NAMES } from './tools'

const TRAINING: Consent = { ...NO_CONSENT, training: true }
const shared = (env: CoachEnv, consent: Consent = TRAINING): CoachEnv => ({ ...env, consent })
const run = async (name: string, env: CoachEnv) => {
  const r = await runTool(name, {}, TOOL_NAMES, env, { proposals: new ProposalStore() })
  expect(r.ok, r.error).toBe(true)
  return r.result!
}
interface Finding {
  ref: string
  rank: number
  title: string
  suggestedChange: Record<string, unknown> | null
}
const elbowPain: NonNullable<AthleteCase['sim']>['setup'] = async (ctx, on) => {
  on('2026-12-25')
  await addSymptom(ctx, { phase: 'after', region: 'elbow', side: 'right', pain: 5, quality: 'ache', morningStiffnessMin: null, redFlags: NO_RED_FLAGS } as never)
}

describe('what the coach reads', () => {
  let stalled: KnownAthlete
  let hurt: KnownAthlete
  beforeAll(async () => {
    stalled = await knownAthlete(CASES.benchStalled)
    hurt = await knownAthlete({ ...CASES.benchStalled, sim: { setup: elbowPain } })
  }, 60_000)

  it('is the ranked list of the Progress screen, in its order, with evidence that resolves', async () => {
    const { data, evidence } = await run('get_limiters', shared(stalled.env, { ...TRAINING, recovery: true, profile: true, nutrition: true }))
    const findings = (data as { findings: Finding[] }).findings
    expect(findings.map((f) => f.ref)).toEqual(stalled.answer.items.map((x) => `limiter:${x.key}`))
    expect(findings.map((f) => f.rank)).toEqual(findings.map((_, i) => i + 1))
    expect(findings[0]).toMatchObject({ title: stalled.answer.items[0]!.title })
    expect(findings[0]!.suggestedChange).toBeTruthy()
    expect(evidence.map((e) => e.id)).toEqual(findings.map((f) => f.ref))
  })

  it('leaves out pain that was not shared, and says the list may be incomplete', async () => {
    const full = shared(hurt.env, { ...TRAINING, recovery: true, profile: true })
    expect(JSON.stringify((await run('get_limiters', full)).data)).toMatch(/Elbow pain/)
    const { data, evidence } = await run('get_limiters', shared(hurt.env))
    expect(JSON.stringify([data, evidence])).not.toMatch(/elbow|pain|symptom/i)
    expect(data).toMatchObject({ incomplete: expect.stringContaining('Recovery data is not shared') })
  })
})

describe('the change that goes with a finding', () => {
  const top = async (c: AthleteCase) => {
    const s = await knownAthlete(c)
    const item = s.answer.items[0]!
    return { s, item, proposal: buildFromLimiter(s.env, item) }
  }

  it('a stalled lift becomes a trial that runs once the athlete says yes', async () => {
    const { s, item, proposal } = await top(CASES.benchStalled)
    expect(proposal).toMatchObject({ kind: 'intervention', status: 'pending', lift: 'bench', draft: { liftKey: 'bench', kind: 'variation', exerciseId: 'close-grip-bench' } })
    // Nothing is written until it is accepted.
    expect(await listInterventions(s.db)).toEqual([])
    expect((await applyProposal(s.ctx, proposal!)).proposal.status).toBe('accepted')
    expect(await listInterventions(s.db)).toMatchObject([{ liftKey: 'bench', kind: 'variation', status: 'active' }])
    expect((await s.answerAgain()).items.map((x) => x.key)).not.toContain(item.key)
  })

  it('a weak lift becomes a change to the weekly plan', async () => {
    const { s, proposal } = await top(CASES.weakBench)
    expect(proposal).toMatchObject({ kind: 'plan-edit', edit: { kind: 'sets', exerciseId: 'bench-press' } })
    await applyProposal(s.ctx, proposal!)
    expect(activeEdits(await listPlanEdits(s.db))).toMatchObject([{ exerciseId: 'bench-press', origin: 'coach' }])
  })

  it('missed workouts become a plan for the days that do happen', async () => {
    const { s, proposal } = await top(CASES.missesWorkouts)
    expect(proposal).toMatchObject({ kind: 'program-change' })
    await applyProposal(s.ctx, proposal!)
    expect((await getActiveProgram(s.db))!.templateId).toBe('apex-2')
  })

  it('a finding that only points somewhere has nothing to accept', async () => {
    const { env, answer } = await knownAthlete(CASES.benchStalled)
    const item = answer.items[0]!
    const pointing: Limiter = { ...item, action: { type: 'open', to: 'resilience', title: 'See what helps', detail: '' } as never }
    expect(buildFromLimiter(env, pointing)).toBeNull()
    expect(buildFromLimiter(env, { ...item, action: null })).toBeNull()
  })
})

describe('the on-device review', () => {
  const review = async (c: AthleteCase) => {
    const s = await knownAthlete(c)
    return { s, r: await localAnswer({ id: 'full-review', params: {} }, s.env) }
  }

  it('opens with the first finding and ends in one change to accept', async () => {
    const { s, r } = await review(CASES.benchStalled)
    expect(r.answer.headline).toBe(`${s.answer.items[0]!.title}.`)
    const advice = r.answer.points.filter((p) => p.type === 'recommendation')
    expect(advice).toHaveLength(1)
    expect(advice[0]!.text).toMatch(/close-grip bench press/i)
    expect(r.proposals).toMatchObject([{ kind: 'intervention', lift: 'bench' }])
    expect(r.answer.points.length).toBeLessThanOrEqual(8)
    for (const p of r.answer.points) for (const id of p.evidence) expect(r.evidence.some((e) => e.id === id), id).toBe(true)
  })

  it('says so when nothing is in the way, and names what goes up', async () => {
    const { r } = await review(CASES.onTrack)
    expect(r.answer.headline).toBe('Nothing is holding you back right now. Keep going.')
    expect(r.answer.summary).toMatch(/Bench.*\. .*[Ss]quat.*\.$/)
    expect(r.proposals).toEqual([])
  })

  it('works for every known problem without a single dangling sentence, and so does the weekly review', async () => {
    for (const [name, c] of Object.entries(CASES) as [string, AthleteCase][]) {
      const { s, r } = await review(c)
      const week = await localAnswer({ id: 'weekly-review', params: {} }, s.env)
      for (const { answer, evidence } of [r, week]) {
        for (const text of [answer.headline, answer.summary, ...answer.points.map((p) => p.text)].filter(Boolean)) {
          expect(text, name).toMatch(/[.!?]$/)
          expect(text, name).not.toMatch(/undefined|null|NaN|\.\.|\s{2}/)
          // What an AI may not say, APEX doesn't say either.
          expect(unsafe(text), text).toBeNull()
        }
        for (const p of answer.points) for (const id of p.evidence) expect(evidence.some((e) => e.id === id), id).toBe(true)
      }
    }
  }, 90_000)

  it('of the week leads with its one decision, and with a change to accept only if that is the decision', async () => {
    const week = async (c: AthleteCase) => localAnswer({ id: 'weekly-review', params: {} }, (await knownAthlete(c)).env)
    const stalled = await week(CASES.benchStalled)
    expect(stalled.answer.headline).toBe('Your bench press has stopped improving.')
    expect(stalled.answer.points[0]).toMatchObject({ type: 'recommendation', text: 'Try the close-grip bench press for your bench.' })
    expect(stalled.proposals).toMatchObject([{ kind: 'intervention', lift: 'bench' }])
    expect(stalled.answer.points.map((p) => p.text).join(' ')).toMatch(/Bench press: as expected\. \d+ lb now\. Expected about \d+ lb/)
    const fine = await week(CASES.onTrack)
    expect(fine.answer.points.map((p) => p.type)).not.toContain('recommendation')
    expect(fine.proposals).toEqual([])
    expect((await week({ ...CASES.onTrack, weeks: 0 })).answer.kind).toBe('insufficient-data')
  }, 30_000)
})

describe('For you', () => {
  const base = (env: CoachEnv, over: Partial<SuggestionInput> = {}): SuggestionInput => ({ now: env.now, dashboard: env.dashboard, plateau: env.plateau, resilience: env.resilience, review: null, lastSession: null, reviewed: new Set(), dismissed: {}, ...over })
  const about = (s: ReturnType<typeof localSuggestions>) => s.filter((x) => x.kind === 'limiter' || x.kind === 'plateau')

  it('shows the first finding once, with its likely cause for a lift', async () => {
    const { env, answer } = await knownAthlete(CASES.benchStalled)
    const [s, ...more] = about(localSuggestions(base(env, { answer })))
    expect(more).toEqual([])
    expect(s).toMatchObject({ kind: 'plateau', id: 'answer:stall:bench', title: answer.items[0]!.title, action: 'Investigate', intent: { id: 'why-plateau', params: { lift: 'bench' } }, route: 'progress' })
    expect(s!.body).toMatch(/Most likely: the same work for a long time\.$/)
    // Put aside for a few days like any other suggestion.
    expect(about(localSuggestions(base(env, { answer, dismissed: { [s!.id]: env.now + 1 } })))).toEqual([])
  })

  it('opens Progress for other findings and Recovery for pain', async () => {
    const short = await knownAthlete(CASES.shortWorkouts)
    expect(about(localSuggestions(base(short.env, { answer: short.answer })))).toMatchObject([{ kind: 'limiter', id: 'answer:time', intent: null, route: 'progress' }])
    const hurt = await knownAthlete({ ...CASES.benchStalled, sim: { setup: elbowPain } })
    expect(about(localSuggestions(base(hurt.env, { answer: hurt.answer })))).toMatchObject([{ kind: 'limiter', route: 'resilience' }])
  })

  it('leaves pain that stops training to the safety notice above it', async () => {
    const { env, answer } = await knownAthlete({
      templateId: 'apex-3',
      sim: {
        setup: async (ctx, on) => {
          on('2026-11-29')
          await addSymptom(ctx, { phase: 'after', region: 'knee', side: 'right', pain: 8, quality: 'sharp', morningStiffnessMin: null, redFlags: NO_RED_FLAGS } as never)
        },
      },
    })
    const list = localSuggestions(base(env, { answer }))
    expect(list[0]!.kind).toBe('safety')
    expect(about(list)).toEqual([])
  })

  it('says nothing when nothing stands out', async () => {
    const { env, answer } = await knownAthlete(CASES.onTrack)
    expect(about(localSuggestions(base(env, { answer })))).toEqual([])
  })

  it('leads with the weekly review while it is unread, and lists what it says only once', async () => {
    const { env, answer } = await knownAthlete(CASES.benchStalled)
    const weekly = { start: '2026-12-21', range: 'Dec 21 to 27', title: 'Your bench press has stopped improving' }
    const list = localSuggestions(base(env, { answer, weekly }))
    const week = list.find((s) => s.kind === 'week')!
    expect(week).toMatchObject({ id: 'week:2026-12-21', title: 'Your weekly review is ready', body: 'Dec 21 to 27. Your bench press has stopped improving.', intent: null, route: 'weekly-review' })
    expect(about(list)).toEqual([])
    // Put aside, the finding itself is back; opened, there is nothing left to say about the week.
    const aside = localSuggestions(base(env, { answer, weekly, dismissed: { [week.id]: env.now + 1 } }))
    expect(aside.some((s) => s.kind === 'week')).toBe(false)
    expect(about(aside)).toHaveLength(1)
    expect(localSuggestions(base(env, { answer, weekly: null })).some((s) => s.kind === 'week')).toBe(false)
  })
})

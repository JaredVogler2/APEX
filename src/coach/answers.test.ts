/**
 * Every answer APEX gives without AI, for simulated athletes with one known problem: whole sentences,
 * nothing left undefined, and the same advice as the screens it stands next to.
 */
import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { startTrial } from '../app/planActions'
import { addSymptom, NO_RED_FLAGS } from '../data/repositories/symptoms'
import { addDays, dayNumber, weekStart } from '../domain/time/time'
import { CASES, knownAthlete, type AthleteCase, type KnownAthlete } from '../test/knownAthlete'
import { INTENTS, type IntentCall, type IntentId } from './intents'
import { localAnswer, type LocalResult } from './local'
import { ProposalStore } from './proposals'
import { runTool, TOOL_NAMES } from './tools'
import { unsafe } from './unsafeText'

/** An athlete whose elbow started to hurt today. */
const ELBOW: AthleteCase = {
  ...CASES.benchStalled,
  sim: {
    setup: async (ctx, on) => {
      on('2026-12-25')
      await addSymptom(ctx, { phase: 'after', region: 'elbow', side: 'right', pain: 5, quality: 'ache', morningStiffnessMin: null, redFlags: NO_RED_FLAGS } as never)
    },
  },
}
const WHO = { ...CASES, elbow: ELBOW }
type Who = keyof typeof WHO
const PARAMS: Partial<Record<IntentId, Record<string, unknown>[]>> = {
  'why-plateau': [{ lift: 'bench' }, { lift: 'squat' }, { lift: 'deadlift' }],
  'explain-trends': [{}, { lift: 'bench' }],
  'allocate-minutes': [{ minutes: 30 }, { minutes: 50 }],
  'support-lift': [{ lift: 'bench' }, { lift: 'squat' }, { lift: 'deadlift' }],
  'compare-blocks': [{ weeks: 4 }],
  'explain-load': [{ exerciseId: 'bench-press' }],
  'technique-cues': [{ exerciseId: 'bench-press' }],
  substitute: [{ exerciseId: 'back-squat' }],
  'shorten-session': [{ minutes: 20 }],
}
const athletes = {} as Record<Who, KnownAthlete>
beforeAll(async () => {
  for (const [name, c] of Object.entries(WHO) as [Who, AthleteCase][]) athletes[name] = await knownAthlete(c)
}, 120_000)

const ask = (who: Who, id: IntentId, params: Record<string, unknown> = {}) => localAnswer({ id, params } as IntentCall, athletes[who].env)
const texts = ({ answer: a }: LocalResult) => [a.headline, a.summary, ...a.points.map((p) => p.text), ...a.needs].filter(Boolean)
const all = (r: LocalResult) => texts(r).join(' ')
const advice = (r: LocalResult) => r.answer.points.filter((p) => p.type === 'recommendation').map((p) => p.text)

describe('every answer without AI', () => {
  it('is made of whole sentences, with dates and numbers a person can read', async () => {
    for (const name of Object.keys(WHO) as Who[])
      for (const id of Object.keys(INTENTS) as IntentId[])
        for (const params of PARAMS[id] ?? [{}]) {
          const r = await ask(name, id, params)
          const where = `${name} ${id} ${JSON.stringify(params)}`
          for (const text of texts(r)) {
            expect(text, where).toMatch(/[.!?]$/)
            expect(text, where).not.toMatch(/undefined|null|NaN|\.\.|\s{2}|\b\d{4}-\d{2}-\d{2}\b|: \./)
            expect(unsafe(text), `${where}: ${text}`).toBeNull()
          }
          for (const p of r.answer.points) for (const e of p.evidence) expect(r.evidence.some((x) => x.id === e), `${where} ${e}`).toBe(true)
        }
  }, 60_000)
})

describe('why a lift stands where it does', () => {
  it('offers a change only where the plateau check recommends one', async () => {
    for (const name of Object.keys(WHO) as Who[])
      for (const { lift, recommended, analysis } of athletes[name].env.plateau!.reports) {
        const r = await ask(name, 'why-plateau', { lift })
        if (!recommended) expect([advice(r), r.proposals], `${name} ${lift} ${analysis.status}`).toEqual([[], []])
        else expect(advice(r).length, `${name} ${lift}`).toBeLessThanOrEqual(1)
      }
  })

  it('gives lifts that stopped together one change, not one each', async () => {
    const first = athletes.allStalled.answer.items[0]!
    expect(first.key).toBe('all-lifts')
    for (const lift of ['bench', 'squat', 'deadlift']) {
      const r = await ask('allStalled', 'why-plateau', { lift })
      expect(advice(r)).toEqual([expect.stringMatching(/^One change for all of them: Two weeks for sleep and food\./)])
      expect(r.proposals).toEqual([])
    }
  })

  it('names what is being tried instead of a second change, also when it is for every lift', async () => {
    const one = await knownAthlete(CASES.benchStalled)
    const stop = one.env.plateau!.reports.find((r) => r.lift === 'bench')!.recommended!
    await startTrial(one.ctx, { liftKey: 'bench', kind: stop.kind, title: stop.title, hypothesis: null, evidenceIds: [], exerciseId: stop.exerciseId ?? null, reviewDays: stop.reviewDays, test: stop.test, analysisStatus: 'plateau' })
    const trying = await localAnswer({ id: 'why-plateau', params: { lift: 'bench' } }, await one.again())
    expect(all(trying)).toMatch(/You are already trying something: try the close-grip bench press for your bench\. The next look is on [A-Z][a-z]{2} \d+\./)
    expect([advice(trying), trying.proposals]).toEqual([[], []])

    const three = await knownAthlete(CASES.allStalled)
    await startTrial(three.ctx, { liftKey: 'all', kind: 'recovery-focus', title: 'Two weeks for sleep and food', hypothesis: 'recovery', evidenceIds: [], exerciseId: null, reviewDays: 14, test: 'Worked if a lift beats its recent best after the two weeks.', analysisStatus: 'plateau' })
    const waiting = await localAnswer({ id: 'why-plateau', params: { lift: 'squat' } }, await three.again())
    expect(all(waiting)).toMatch(/You are already trying something: two weeks for sleep and food\./)
    expect([advice(waiting), waiting.proposals]).toEqual([[], []])
  }, 30_000)

  it('does not say "keep going" about a lift that loads a painful area', async () => {
    const hurt = await ask('elbow', 'why-plateau', { lift: 'deadlift' })
    expect(all(hurt)).toMatch(/You reported symptoms in an area this lift loads/)
    expect(all(hurt)).not.toMatch(/Keep going/)
    expect(all(await ask('elbow', 'why-plateau', { lift: 'squat' }))).toMatch(/No change needed\. Keep going\./)
  })

  it('asks for logged effort only where it is missing', async () => {
    const few = await ask('missesWorkouts', 'why-plateau', { lift: 'deadlift' })
    expect(few.answer.kind).toBe('insufficient-data')
    expect(few.answer.summary).toBe('No change needed. APEX can judge it after a few more workouts.')
    expect(all(few)).toMatch(/Missing: at least 4 comparable workouts over 3 weeks\./)
    expect(advice(few)).toEqual([])
  })
})

describe('looking back', () => {
  it('compares full weeks only, so a week that has just begun is no step back', async () => {
    const { env } = athletes.benchStalled
    const r = await runTool('compare_blocks', { weeks: 4 }, TOOL_NAMES, env, { proposals: new ProposalStore() })
    const { recent, previous } = r.result!.data as Record<'recent' | 'previous', { from: string; to: string; workouts: number; workSets: number; setsWithEffort: number }>
    expect(recent.to).toBe(addDays(weekStart(env.asOf), -1))
    expect(dayNumber(recent.to) - dayNumber(recent.from)).toBe(27)
    expect(previous.to).toBe(addDays(recent.from, -1))
    expect([recent.workouts, previous.workouts]).toEqual([12, 12])
    expect((await ask('benchStalled', 'compare-blocks', { weeks: 4 })).answer.headline).toBe('12 workouts in the last 4 full weeks, as many as in the 4 before.')
  })

  it('says that it cannot compare how hard sets were, instead of "0 hard sets"', async () => {
    const text = all(await ask('noEffort', 'compare-blocks', { weeks: 4 }))
    expect(text).toMatch(/Work sets: \d+, before that \d+\. Too few have reps in reserve to compare how hard they were\./)
    expect(text).not.toMatch(/Hard sets/)
  })

  it('counts work sets in a workout, not warm-ups, and explains an easy one in a lighter week', async () => {
    const { env } = athletes.benchStalled
    const [last] = await env.data.recentSessions(1)
    const work = (await env.data.setsForSession(last!.id)).filter((s) => s.deletedAt === null && s.completed && s.setType !== 'warmup')
    const count = work.reduce((t, s) => t + (s.side === 'both' ? 1 : 0.5), 0)
    const r = await ask('benchStalled', 'review-session')
    expect(r.answer.headline).toContain(`: ${count} work sets in `)
    expect(r.answer.summary).toMatch(/It was a lighter week, so easier sets were the plan\.$/)
    expect(all(await ask('noEffort', 'review-session'))).toMatch(/You didn’t log the reps you had left/)
  })
})

describe('plan and tendons', () => {
  it('puts the plan first that the ranked answer asks for', async () => {
    const r = await ask('missesWorkouts', 'compare-plans')
    expect(r.answer.headline).toBe('You are on APEX 1,000 (4 days).')
    expect(advice(r)).toEqual([expect.stringMatching(/^You miss many of your planned workouts\. .*Switch to a plan for 2 days\.$/)])
    expect(r.proposals).toMatchObject([{ kind: 'program-change' }])
    // Nothing to change: no other plan is pushed, and the ones for the same level come first.
    const fine = await ask('weakBench', 'compare-plans')
    expect(fine.answer.headline).toBe('You are on APEX 1,000 (3 days), the plan APEX picks for your experience and days.')
    expect(advice(fine)).toEqual([])
    expect(fine.answer.points[0]!.text).toMatch(/^APEX 1,000 \(2 days\)/)
  })

  it('counts one-sided sets per side', async () => {
    expect(all(await ask('elbow', 'why-today'))).toMatch(/Copenhagen plank \(short lever\): 2 × 20 s each side\./)
  })

  it('puts symptoms before how much a tendon got', async () => {
    const r = await ask('elbow', 'explain-exposure')
    expect(r.answer.headline).toBe('Symptoms come first for your elbows & triceps.')
    expect(all(r)).toMatch(/Elbows & triceps: no more weight until a check-in shows the symptoms settling\./)
    expect(all(await ask('elbow', 'review-conditioning'))).toMatch(/no more weight until a check-in/)
    expect((await ask('benchStalled', 'explain-exposure')).answer.headline).toBe('Your tendon load is in its usual range.')
  })

  it('groups what helps a lift by where it slows down, and says what is planned already', async () => {
    const points = (await ask('benchStalled', 'support-lift', { lift: 'bench' })).answer.points.map((p) => p.text)
    expect(points[0]).toMatch(/^Off the chest: /)
    expect(points[1]).toMatch(/^At lockout: close-grip bench press/)
    expect(points.at(-1)).toMatch(/^Already in your plan: /)
  })
})

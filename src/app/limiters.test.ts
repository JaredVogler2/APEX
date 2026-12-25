import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { acceptIntervention, planDeload, reviewIntervention } from '../data/repositories/interventions'
import { acceptPlanEdit, reviewPlanEdit } from '../data/repositories/planEdits'
import { addSymptom, NO_RED_FLAGS } from '../data/repositories/symptoms'
import { setSetting } from '../data/repositories/settings'
import { SETTINGS } from '../data/settings'
import type { Limiter, LimiterAnswer } from '../domain/insights/limiters'
import { TEMPLATES } from '../domain/planner/templates'
import type { PlateauAnalysis } from '../domain/plateau/engine'
import { CASES, knownAthlete, type AthleteCase } from '../test/knownAthlete'
import type { SimOptions } from '../test/simState'
import { limiterAnswer, limiterHideKey } from './useLimiters'

/**
 * Each simulated athlete has one known problem. The answer has to name that problem first and offer
 * something that addresses it.
 */
const novice = { onboarding: { experience: 'novice' as const } }
const keys = (a: LimiterAnswer) => a.items.map((x) => x.key)
const action = <T extends NonNullable<Limiter['action']>['type']>(x: Limiter | undefined, type: T) => {
  expect(x?.action?.type).toBe(type)
  return x!.action as Extract<Limiter['action'], { type: T }>
}
/** The answer if the plateau check had come out differently, for every lift or one of them. */
const again = ({ profile, dashboard: dash, resilience, plateau, planner, now }: Awaited<ReturnType<typeof knownAthlete>>['env'], change: (a: PlateauAnalysis) => PlateauAnalysis, only?: string) =>
  limiterAnswer({ profile: profile!, dash, resilience, plateau: { ...plateau!, reports: plateau!.reports.map((r) => (only && r.lift !== only ? r : { ...r, analysis: change(r.analysis) })) }, planner: planner!, weightGoal: null, hidden: {}, now })
const pain = (region: string, score: number, quality: string, on: string): SimOptions['setup'] => async (ctx, at) => {
  at(on)
  await addSymptom(ctx, { phase: 'after', region, side: 'right', pain: score, quality, morningStiffnessMin: null, redFlags: NO_RED_FLAGS } as never)
}

describe('what is holding this athlete back?', () => {
  it('nothing, when every lift goes up and the plan covers the rest', async () => {
    for (const c of [CASES.onTrack, { templateId: 'apex-4', weeks: 12, athlete: { weeklyGain: 0.006 } }]) {
      const { answer } = await knownAthlete(c)
      expect(answer).toMatchObject({ state: 'on-track', items: [] })
      expect(answer.good.map((g) => g.lift)).toEqual(['bench', 'squat', 'deadlift'])
    }
  })

  it('too little to say in the first week', async () => {
    const { answer } = await knownAthlete({ templateId: 'novice-3', weeks: 1, sim: novice })
    expect(answer).toMatchObject({ state: 'learning', items: [] })
    expect(answer.needs).toEqual(expect.arrayContaining([{ lift: 'bench', text: '3 of 4 workouts' }]))
  })

  it('pain, before anything else', async () => {
    const elbow = await knownAthlete({ ...CASES.benchStalled, sim: { setup: pain('elbow', 5, 'ache', '2026-12-25') } })
    expect(elbow.answer.state).toBe('limited')
    expect(elbow.answer.items[0]).toMatchObject({ kind: 'pain', title: 'Elbow pain is holding back your bench press and deadlift', details: 'resilience' })
    // The stalled bench press waits: nothing is added to it while the elbow hurts.
    expect(keys(elbow.answer)).not.toContain('stall:bench')
    const knee = await knownAthlete({ templateId: 'apex-3', sim: { setup: pain('knee', 8, 'sharp', '2026-11-29') } })
    expect(knee.answer).toMatchObject({ state: 'stop', items: [{ kind: 'stop', title: 'Your knee needs attention first' }] })
  })

  it('workouts that are missed: a plan for the days that do happen', async () => {
    const { answer } = await knownAthlete(CASES.missesWorkouts)
    expect(keys(answer)).toEqual(['consistency'])
    expect(answer.items[0]!.why).toContain('8 of 16')
    expect(action(answer.items[0], 'plan')).toMatchObject({ templateId: 'apex-2', title: 'Switch to a plan for 2 days' })
  })

  it('time away from training', async () => {
    const { answer } = await knownAthlete({ templateId: 'apex-3', sim: { asOf: '2026-12-21' } })
    expect(answer.items[0]).toMatchObject({ key: 'away:2026-11-27', title: 'No workout in the last 24 days' })
  })

  it('workouts too short for a lift; just a hint when the lifts still go up', async () => {
    const twenty = await knownAthlete(CASES.shortWorkouts)
    expect(twenty.answer.state).toBe('holding')
    expect(twenty.answer.items[0]).toMatchObject({ key: 'time', title: 'Your workouts are too short for your squat' })
    expect(action(twenty.answer.items[0], 'plan').minutes).toBeGreaterThan(20)
    const thirty = await knownAthlete({ templateId: 'apex-3', minutes: 30 })
    expect(thirty.answer).toMatchObject({ state: 'improve', items: [{ key: 'time', confidence: 'possible' }] })
    // One answer for the sets, the muscles and the tendon work that don't fit.
    expect(thirty.answer.items[0]!.why).toContain('no room for your upper back, or for tendon work for your bench press')
    expect(thirty.answer.items[0]!.evidence).toContainEqual({ label: 'Tendon work', value: 'none for your bench press' })
    expect(action(thirty.answer.items[0], 'plan')).toMatchObject({ minutes: 50, detail: expect.stringContaining('with room for the rest') })
  })

  it('one lift that stopped while the others go up: a variation of it', async () => {
    const { answer } = await knownAthlete(CASES.benchStalled)
    expect(answer.state).toBe('holding')
    const [top] = answer.items
    expect(top).toMatchObject({ key: 'stall:bench', confidence: 'clear', cause: { title: 'The same work for a long time' }, details: 'plateau' })
    expect(top!.cause!.facts).toContain('The same plan still works for your squat and deadlift.')
    expect(action(top, 'trial')).toMatchObject({ lift: 'bench', kind: 'variation', exerciseId: 'close-grip-bench' })
    expect(answer.good.map((g) => g.lift)).toEqual(['squat', 'deadlift'])
  })

  it('a lift that stopped lately isn’t clear yet, and the answer says so', async () => {
    const flatSince = (week: number) => knownAthlete({ templateId: 'apex-3', weeks: 13, athlete: { weeklyGain: 0.008, turns: { 'bench-press': { week, gain: 0 } } } })
    const early = (await flatSince(8)).answer
    expect(early).toMatchObject({ state: 'on-track', items: [], good: [{ lift: 'squat' }, { lift: 'deadlift' }], unclear: [{ lift: 'bench', text: expect.stringMatching(/^Not clear yet \(about [5-7] in 10 that it goes up\)$/) }] })
    const { answer, env } = await flatSince(5)
    expect(answer.items[0]).toMatchObject({ key: 'stall:bench', title: 'Your bench press has stopped improving', confidence: 'likely', why: expect.stringMatching(/^No clear gain for about [789] weeks, over \d+ workouts\.$/) })
    expect(answer.items[0]!.judged).toEqual({ asked: 'Your bench press may have stopped improving', odds: 'About 6 in 10 that it didn’t gain over the last four weeks' })
    expect(answer.unclear).toEqual([])
    // A close call is said to be one, and comes after what is surer.
    const close = again(env, (a) => ({ ...a, confidence: 'low' }), 'bench')
    expect(close).toMatchObject({ state: 'improve', items: [{ key: 'stall:bench', title: 'Your bench press may have stopped improving', confidence: 'possible' }] })
  })

  it('doubts about every lift add up to one answer about all of them', async () => {
    const { env } = await knownAthlete(CASES.allStalled)
    const odds = (gaining: number) => again(env, (a) => ({ ...a, status: gaining < 0.5 ? 'plateau' : 'stable', confidence: 'low', metrics: { ...a.metrics, odds: { gaining, still: 1 - gaining, falling: 0, beforehand: 0.63 } } }))
    expect(odds(0.45).items[0]).toMatchObject({ key: 'all-lifts', title: 'Your bench press, squat and deadlift may have stalled together', confidence: 'possible' })
    expect(odds(0.45).items[0]!.judged!.odds).toBe('About 6 in 10 that none of them gained over the last four weeks')
    expect(odds(0.3).items[0]).toMatchObject({ key: 'all-lifts', title: 'Your bench press, squat and deadlift stalled together', confidence: 'clear' })
    expect(odds(0.6)).toMatchObject({ items: [], unclear: [{ lift: 'bench' }, { lift: 'squat' }, { lift: 'deadlift' }] })
  })

  it('a lift that goes down: less of it for a week, not one more exercise', async () => {
    const { answer } = await knownAthlete(CASES.squatFalling)
    expect(answer.items[0]).toMatchObject({ key: 'stall:squat', title: 'Your squat is going down', cause: { title: 'Tiredness that has built up' } })
    expect(action(answer.items[0], 'trial').kind).toBe('reduce-volume')
  })

  it('lifts that stop together: what they share, one answer instead of three', async () => {
    const { answer } = await knownAthlete(CASES.allStalled)
    expect(answer.items[0]).toMatchObject({ key: 'all-lifts', lifts: ['bench', 'squat', 'deadlift'] })
    expect(answer.items.filter((x) => x.kind === 'lift' || x.kind === 'all-lifts')).toHaveLength(1)
    // The plan had a lighter week eight days before, so rest from training is not what is missing.
    expect(action(answer.items[0], 'trial')).toMatchObject({ lift: 'all', kind: 'recovery-focus' })
  })

  it('lifts that stop together while weight is lost: food first, or nothing at all when it is the goal', async () => {
    const { env } = await knownAthlete(CASES.allStalled)
    const { profile, dashboard: dash, resilience, plateau, planner, now } = env
    const losing = (weightGoal: 'lose' | 'gain' | null) => limiterAnswer({ profile: profile!, dash, resilience, plateau: { ...plateau!, weightPctPerWeek: -0.8 }, planner: planner!, weightGoal, hidden: {}, now }).items[0]!
    expect(action(losing(null), 'trial')).toMatchObject({ kind: 'recovery-focus', title: 'Eat enough to hold your weight for two weeks' })
    expect(action(losing('gain'), 'trial').title).toMatch(/Eat enough/)
    expect(losing('lose')).toMatchObject({ key: 'all-lifts', title: 'Your bench press, squat and deadlift hold steady while you lose weight', action: null })
  })

  it('a lift that was always behind the others: one more set of it', async () => {
    const up = await knownAthlete(CASES.weakBench)
    expect(up.answer.state).toBe('improve')
    expect(up.answer.items[0]).toMatchObject({ key: 'e1rm:bench-press', title: 'Your bench press is behind your other lifts' })
    expect(action(up.answer.items[0], 'edit').edit).toMatchObject({ kind: 'sets', exerciseId: 'bench-press' })
    // Behind and stalled is one finding.
    const stuck = await knownAthlete({ ...CASES.benchStalled, ...CASES.weakBench })
    expect(stuck.answer.items[0]!.key).toBe('stall:bench')
    expect(stuck.answer.items[0]!.others.map((o) => o.title)).toContain('It is behind your other lifts too')
    expect(keys(stuck.answer)).not.toContain('e1rm:bench-press')
  })

  it('a weaker side: more work for that side', async () => {
    const { answer } = await knownAthlete(CASES.weakLeft)
    expect(answer.items[0]).toMatchObject({ key: 'side-gap:db-row', kind: 'side' })
    expect(action(answer.items[0], 'edit').edit).toMatchObject({ kind: 'sets', exerciseId: 'db-row', side: 'left' })
    // The same arm behind on another exercise is more evidence, not a second finding.
    expect(answer.items.filter((x) => x.kind === 'side')).toHaveLength(1)
    expect(answer.items[0]!.evidence).toContainEqual({ label: 'Also behind', value: 'Side-lying external rotation, about 26%' })
  })

  it('effort that is never logged', async () => {
    const { answer } = await knownAthlete(CASES.noEffort)
    expect(answer.items[0]).toMatchObject({ key: 'effort', kind: 'effort' })
    expect(action(answer.items[0], 'trial').kind).toBe('log-effort')
  })
})

describe('an answer follows what the athlete does with it', () => {
  const stalled: AthleteCase = CASES.benchStalled
  const draft = { liftKey: 'bench' as const, kind: 'variation' as const, title: 'Try the close-grip bench press for your bench', hypothesis: 'same-work', evidenceIds: [], exerciseId: 'close-grip-bench', reviewDays: 28, test: null, analysisStatus: 'plateau' as const }

  it('a change that runs is given time', async () => {
    // An hour covers every muscle, so nothing else is open.
    const { ctx, answerAgain: again } = await knownAthlete({ ...stalled, minutes: 60 })
    await acceptIntervention(ctx, draft)
    expect(await again()).toMatchObject({ state: 'trying', trying: ['bench'], waitingFor: 'change', items: [] })
  })

  it('while it runs, what else is short can still be named', async () => {
    const { ctx, answerAgain: again } = await knownAthlete(stalled)
    await acceptIntervention(ctx, draft)
    const answer = await again()
    expect(answer).toMatchObject({ state: 'improve', trying: ['bench'] })
    expect(keys(answer)).toEqual(['region-sets:side-delts'])
  })

  const reviewed = (outcome: 'improved' | 'no-change', decision: 'keep' | 'stop'): SimOptions['setup'] => async (ctx, at) => {
    at('2026-11-24')
    const { id } = await acceptIntervention(ctx, draft)
    at('2026-12-22')
    await reviewIntervention(ctx, id, { outcome, action: decision })
  }

  it('what was tried without success isn’t suggested again, and the answer says so', async () => {
    const { answer } = await knownAthlete({ ...stalled, sim: { setup: reviewed('no-change', 'stop') } })
    expect(answer.items[0]).toMatchObject({ key: 'stall:bench', tried: [{ title: draft.title, detail: 'From Nov 24: no new best.' }] })
    expect(action(answer.items[0], 'trial').kind).not.toBe('variation')
  })

  it('what worked and was kept makes room for the next change', async () => {
    const { answer } = await knownAthlete({ ...stalled, sim: { setup: reviewed('improved', 'keep') } })
    expect(answer.trying).toEqual([])
    expect(answer.items[0]!.key).toBe('stall:bench')
    // It is in the plan already.
    expect(action(answer.items[0], 'trial').kind).not.toBe('variation')
  })

  it('a plan change that was stopped at its review isn’t suggested right away again', async () => {
    const { answer, ctx, env, answerAgain: again } = await knownAthlete(CASES.weakBench)
    const { edit } = action(answer.items[0], 'edit')
    const { created } = await acceptPlanEdit(ctx, edit, env.planner!.baseTemplate.id)
    await reviewPlanEdit(ctx, created!.id, { verdict: 'not-yet', measured: null, sessionsDone: 8, action: 'stop' })
    expect(keys(await again())).not.toContain('e1rm:bench-press')
  })

  it('a lighter week comes before new changes to the lifts', async () => {
    const { ctx, answerAgain: again } = await knownAthlete(stalled)
    await planDeload(ctx)
    expect((await again()).items.filter((x) => x.kind === 'lift')).toEqual([])
  })

  it('what is put aside stays away; lifts that stalled together then get their own answers', async () => {
    const { answer, ctx, env, answerAgain: again } = await knownAthlete(CASES.allStalled)
    await setSetting(ctx, SETTINGS.suggestionsHidden, { [limiterHideKey(answer.items[0]!.key)]: env.now + 86_400_000 })
    const next = await again()
    expect(keys(next)).not.toContain('all-lifts')
    expect(next.items[0]!.kind).toBe('lift')
    // It is back once the time is over.
    await setSetting(ctx, SETTINGS.suggestionsHidden, { [limiterHideKey('all-lifts')]: env.now - 1 })
    expect(keys(await again())).toContain('all-lifts')
  })

  it('without recovery data it says nothing about pain', async () => {
    const { env } = await knownAthlete({ ...stalled, sim: { setup: pain('elbow', 5, 'ache', '2026-12-25') } })
    const answer = env.limiters!({ recovery: false, profile: false, nutrition: false })
    expect(answer.items.map((x) => x.kind)).not.toContain('pain')
    expect(answer.state).not.toBe('limited')
    expect(JSON.stringify(answer)).not.toMatch(/elbow|pain|symptom/i)
  })
})

describe('every plan', () => {
  it('at 50 minutes is long enough for its own lifts, and a good run needs no changes to them', async () => {
    for (const t of TEMPLATES) {
      const { answer } = await knownAthlete({ templateId: t.id, athlete: { weeklyGain: 0.006 }, sim: t.level === 'novice' ? novice : t.level === 'advanced' ? { onboarding: { experience: 'advanced' } } : {} })
      const found = answer.items.filter((x) => ['time', 'lift', 'all-lifts', 'consistency', 'pain'].includes(x.kind)).map((x) => x.key)
      expect(found, t.id).toEqual([])
    }
  })
})

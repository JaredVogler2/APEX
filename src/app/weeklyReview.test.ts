import { describe, expect, it } from 'vitest'
import type { RepoCtx } from '../data/repo'
import { acceptIntervention } from '../data/repositories/interventions'
import { acceptPlanEdit, type PlanEditDraft } from '../data/repositories/planEdits'
import { addSymptom } from '../data/repositories/symptoms'
import { NO_RED_FLAGS } from '../data/repositories/symptoms'
import { CASES, knownAthlete, SHARE_ALL, type AthleteCase } from '../test/knownAthlete'
import type { WeeklyReview } from './weeklyReview'

/** The review of a simulated athlete, and again after more was written. */
async function reviewed(c: AthleteCase) {
  const k = await knownAthlete(c)
  return { ...k, review: k.env.review!(SHARE_ALL), reviewAgain: async () => (await k.again()).review!(SHARE_ALL) }
}
const start = (ctx: RepoCtx, reviewDays = 28) =>
  acceptIntervention(ctx, { liftKey: 'bench', kind: 'variation', title: 'Try the close-grip bench press for your bench', hypothesis: 'same-work', evidenceIds: [], exerciseId: 'close-grip-bench', reviewDays, test: null, analysisStatus: 'plateau' })

describe('the weekly review of a known athlete', () => {
  it('on track: nothing needs to change, and the lifts go as expected', async () => {
    const { review } = await reviewed({ ...CASES.onTrack, weeks: 6 })
    expect(review).toMatchObject({ ready: true, decision: { kind: 'steady' }, title: 'Nothing stands out', due: null, running: [] })
    // Today is the Monday after six weeks of training.
    expect(review.week).toMatchObject({ start: '2026-11-09', end: '2026-11-15', running: false, planned: 3, workouts: { length: 3 }, lighter: false })
    expect(review.week.bests.map((b) => b.exerciseId).slice(0, 2)).toEqual(['back-squat', 'bench-press'])
    // Four weeks ago the deadlift, trained once a week, had two workouts: too few to expect anything.
    expect(review.checks.map((c) => c.lift).sort()).toEqual(['bench', 'squat'])
    expect(review.checks.filter((c) => c.result === 'below')).toEqual([])
    expect(review.ahead.expected.every((e) => e.from === review.asOf && e.kg > e.thenKg)).toBe(true)
  })

  it('a stalled lift: one change for it, and the other lifts as expected', async () => {
    const { review } = await reviewed(CASES.benchStalled)
    expect(review).toMatchObject({ title: 'Your bench press has stopped improving', decision: { kind: 'change', item: { key: 'stall:bench', action: { type: 'trial' } } } })
    // Expected from a flat log is a flat lift; the stall is news, the number is not.
    expect(review.checks.find((c) => c.lift === 'bench')!.result).toBe('as-expected')
  })

  it('a stall waits for the end of a lighter week', async () => {
    const { review } = await reviewed({ ...CASES.benchStalled, weeks: 11 })
    expect(review).toMatchObject({ decision: { kind: 'trying' }, title: 'Your lighter week comes first', running: [] })
    expect(review.text).toBe('Your bench press stopped improving. A lighter week lets tiredness fade, so APEX judges it again after it.')
  })

  it('knows a lighter week, which has fewer sets', async () => {
    const { week } = (await reviewed(CASES.onTrack)).review
    expect(week).toMatchObject({ start: '2026-11-23', lighter: true })
    expect(week.sets).toBeLessThan(week.usualSets! * 0.95)
  })

  it('missed workouts: the target of the week and the four weeks behind the expectation', async () => {
    const { review } = await reviewed(CASES.missesWorkouts)
    expect(review.week).toMatchObject({ planned: 4, workouts: { length: 2 } })
    expect(review.attendance).toEqual({ done: 8, planned: 16 })
    expect(review.decision).toMatchObject({ kind: 'change', item: { kind: 'consistency' } })
  })

  it('looks at this week once its workouts are done', async () => {
    const { review } = await reviewed({ ...CASES.onTrack, sim: { ...CASES.onTrack.sim, asOf: '2026-11-28' } })
    expect(review.week).toMatchObject({ start: '2026-11-23', running: true, workouts: { length: 3 } })
  })

  it('has nothing to look back on after a week without a workout', async () => {
    const { review } = await reviewed({ ...CASES.onTrack, sim: { ...CASES.onTrack.sim, asOf: '2026-12-08' } })
    expect(review).toMatchObject({ ready: false, week: { start: '2026-11-30', workouts: [], planned: 3, minutes: null } })
  })

  it('says when the next lighter week comes, but not during one', async () => {
    const plan = (asOf: string) => reviewed({ templateId: 'apex-3', weeks: 6, sim: { asOf } })
    // Week 7 of the plan; the eighth is lighter.
    expect((await plan('2026-11-16')).review.ahead.lighterFrom).toBe('2026-11-23')
    const during = (await plan('2026-11-24')).review
    expect(during.ahead.lighterFrom).toBeNull()
  })
})

describe('the review follows what the athlete does', () => {
  const pain = async (ctx: RepoCtx) =>
    void (await addSymptom(ctx, { phase: 'next-day', region: 'elbow', side: 'left', pain: 5, quality: 'ache', morningStiffnessMin: null, redFlags: NO_RED_FLAGS }))

  it('a new change gets a week before the next finding has its turn', async () => {
    const { ctx, review, reviewAgain } = await reviewed({ ...CASES.benchStalled, weeks: 10 })
    expect(review.decision).toMatchObject({ kind: 'change', item: { key: 'stall:bench' } })
    await start(ctx)
    const now = await reviewAgain()
    expect(now).toMatchObject({ title: 'Give your new change a week', decision: { kind: 'wait', why: 'new', held: { key: 'region-sets:side-delts' } } })
    expect(now.running.map((c) => c.title)).toEqual(['Try the close-grip bench press for your bench'])
  })

  it('a change whose date has come is judged right there', async () => {
    let id = ''
    const { review, ctx, reviewAgain } = await reviewed({ ...CASES.benchStalled, sim: { setup: async (ctx, on) => { on('2026-11-24'); id = (await start(ctx)).id } } })
    expect(review).toMatchObject({ title: 'One of your changes is ready to check', decision: { kind: 'review', more: 0, change: { id } }, due: { id, headline: 'No new best yet.', suggested: 'extend' } })
    const undo = await review.due!.decide(ctx, 'stop')
    const next = await reviewAgain()
    expect(next.decision).toMatchObject({ kind: 'change', item: { key: 'stall:bench', tried: [{ title: 'Try the close-grip bench press for your bench' }] } })
    await undo()
    expect((await reviewAgain()).due!.id).toBe(id)
  })

  it('pain comes before a change that is due', async () => {
    const { env } = await reviewed({ ...CASES.benchStalled, sim: { setup: async (ctx, on) => { on('2026-11-24'); await start(ctx); on('2026-12-28'); await pain(ctx) } } })
    expect(env.review!(SHARE_ALL).decision).toMatchObject({ kind: 'safety', item: { kind: 'pain' } })
    // Shared without recovery data, it doesn't let on that something is held back.
    const shared: WeeklyReview = env.review!({ recovery: false, profile: false, nutrition: false })
    expect(shared.decision.kind).toBe('review')
    expect(JSON.stringify(shared)).not.toMatch(/elbow|pain|symptom/i)
  })

  it('three changes at once are enough', async () => {
    const edit = (suggestionKey: string, exerciseId: string): PlanEditDraft => ({ kind: 'add', exerciseId, timesPerWeek: 1, sets: 2, purpose: 'muscle', origin: 'balance', title: exerciseId, reason: 'A gap in your week.', suggestionKey, evidence: [], prediction: null, reviewDays: 42 })
    const { review } = await reviewed({
      ...CASES.benchStalled,
      sim: { setup: async (ctx, on) => { on('2026-12-01'); for (const [k, id] of [['region-sets:side-delts', 'lateral-raise'], ['region-sets:calves', 'standing-calf-raise'], ['region-sets:biceps', 'db-curl']] as const) await acceptPlanEdit(ctx, edit(k, id), 'apex-3') } },
    })
    expect(review.decision).toMatchObject({ kind: 'wait', why: 'many', held: { key: 'stall:bench' } })
    expect(review.running).toHaveLength(3)
  })
})

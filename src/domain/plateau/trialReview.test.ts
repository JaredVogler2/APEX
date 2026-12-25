import { describe, expect, it } from 'vitest'
import { addDays } from '../time/time'
import type { PlateauReport } from './report'
import { reviewTrial, type TrialLike, type TrialSources } from './trialReview'

const START = '2026-11-02'
const trial = (over: Partial<TrialLike> = {}): TrialLike => ({ liftKey: 'bench', kind: 'add-backoff', startedOn: START, reviewOn: '2026-11-23', analysisStatus: 'plateau', ...over })
/** One workout a week: six before the change, then these. */
const points = (after: number[], before = [100, 101, 100, 102, 101, 101]) => [
  ...before.map((estimate, k) => ({ localDate: addDays(START, 7 * (k - before.length)), estimate })),
  ...after.map((estimate, k) => ({ localDate: addDays(START, 7 * k + 1), estimate })),
]
const analysis = (over: Partial<PlateauReport['analysis']['metrics']> = {}, status: PlateauReport['analysis']['status'] = 'plateau') => ({ status, metrics: { newBestOn: '2026-10-19', exposures: 9, ...over } }) as unknown as PlateauReport['analysis']
const sources = (after: number[], over: Partial<TrialSources> = {}): TrialSources => ({
  asOf: '2026-11-23',
  reports: [{ lift: 'bench', analysis: analysis() }],
  lifts: [{ lift: 'bench', points: points(after) }],
  effortSince: () => ({ sets: 0, rated: 0 }),
  formatMax: (kg) => `${kg} kg`,
  ...over,
})
const newBest = { reports: [{ lift: 'bench' as const, analysis: analysis({ newBestOn: '2026-11-10' }) }] }

describe('reviewing a change that was tried on a lift', () => {
  it('a new best since it began: keep it', () => {
    expect(reviewTrial(trial(), sources([102, 106, 105], newBest))).toEqual({
      outcome: 'improved',
      headline: 'Your bench press has a new best since then.',
      detail: 'Best estimate 102 kg before, 106 kg since Nov 2. 3 workouts.',
      workouts: 3,
      suggested: 'keep',
      actions: ['keep', 'extend', 'stop'],
      extendDays: 28,
      over: false,
    })
  })

  it('a step up that the week before began isn’t a new best of the change', () => {
    // The best since it began is below what came before.
    expect(reviewTrial(trial(), sources([104, 103, 104], { ...newBest, lifts: [{ lift: 'bench', points: points([104, 103, 104], [100, 101, 100, 102, 104, 106]) }] }))).toMatchObject({ outcome: 'no-change', headline: 'No new best yet.' })
    expect(reviewTrial(trial(), sources([106], { ...newBest, lifts: [{ lift: 'bench', points: points([]) }] })).outcome).toBe('inconclusive')
  })

  it('no new best: one more round first, then something else', () => {
    const first = reviewTrial(trial(), sources([101, 102, 101]))
    expect(first).toMatchObject({ outcome: 'no-change', headline: 'No new best yet.', suggested: 'extend' })
    expect(first.detail).toContain('one more round is fair')
    const second = reviewTrial(trial({ reviewOn: '2026-12-21' }), sources([101, 102, 101], { asOf: '2026-12-21' }))
    expect(second).toMatchObject({ outcome: 'no-change', suggested: 'stop' })
    expect(second.detail).toContain('Something else is the better bet')
  })

  it('a lift that went down: stop', () => {
    expect(reviewTrial(trial(), sources([97, 98, 97]))).toMatchObject({ outcome: 'worse', headline: 'Your bench press went down.', suggested: 'stop' })
    // Within a percent or two is noise, not a step back.
    expect(reviewTrial(trial(), sources([100, 99.5, 100]))).toMatchObject({ outcome: 'no-change' })
  })

  it('a falling lift that turned around counts, without a new best', () => {
    const falling = { reports: [{ lift: 'bench' as const, analysis: analysis({ newBestOn: '2026-09-14' }, 'regression') }], lifts: [{ lift: 'bench' as const, points: points([99, 100, 101], [104, 102, 100, 98, 97, 96]) }] }
    expect(reviewTrial(trial({ kind: 'variation', analysisStatus: 'regression' }), sources([], falling))).toMatchObject({ outcome: 'improved', headline: 'Your bench press is going up again.', suggested: 'keep' })
    expect(reviewTrial(trial({ kind: 'variation' }), sources([], falling)).outcome).toBe('no-change')
  })

  it('too few workouts say nothing either way', () => {
    expect(reviewTrial(trial(), sources([106], newBest))).toMatchObject({ outcome: 'inconclusive', headline: 'Too few workouts to tell.', detail: 'You trained it once since Nov 2.', suggested: 'extend' })
    expect(reviewTrial(trial(), sources([]))).toMatchObject({ outcome: 'inconclusive', detail: 'Your bench press hasn’t been trained since Nov 2.' })
  })

  it('a week with fewer sets worked when the lift is as good as before; it is over either way', () => {
    const cut = trial({ kind: 'reduce-volume', reviewOn: '2026-11-12', analysisStatus: 'regression' })
    expect(reviewTrial(cut, sources([100, 101.5]))).toMatchObject({ outcome: 'improved', headline: 'Your bench press is back at its best.', actions: ['stop'], over: true })
    expect(reviewTrial(cut, sources([98, 99]))).toMatchObject({ suggested: 'stop', actions: ['stop'] })
  })

  it('holding weights ends once it worked', () => {
    const hold = trial({ kind: 'hold-load', reviewOn: '2026-11-16' })
    expect(reviewTrial(hold, sources([103, 106], newBest))).toMatchObject({ outcome: 'improved', suggested: 'stop', actions: ['extend', 'stop'], extendDays: 14 })
    expect(reviewTrial({ ...hold, reviewOn: '2026-11-30' }, sources([101, 101]))).toMatchObject({ outcome: 'no-change', suggested: 'stop' })
  })

  it('logging effort is judged by the log, not by the lift', () => {
    const log = trial({ liftKey: 'all', kind: 'log-effort', reviewOn: '2026-11-16', analysisStatus: null })
    expect(reviewTrial(log, sources([], { effortSince: () => ({ sets: 40, rated: 30 }) }))).toMatchObject({ outcome: 'improved', detail: 'You logged reps in reserve for 30 of 40 sets since Nov 2.', actions: ['stop'], over: true })
    expect(reviewTrial(log, sources([], { effortSince: () => ({ sets: 40, rated: 5 }) }))).toMatchObject({ outcome: 'no-change', suggested: 'extend', actions: ['extend', 'stop'] })
    expect(reviewTrial(log, sources([]))).toMatchObject({ outcome: 'inconclusive' })
  })

  it('one standard worked when the lift can be judged', () => {
    const same = trial({ kind: 'keep-standard', analysisStatus: 'insufficient' })
    expect(reviewTrial(same, sources([], { reports: [{ lift: 'bench', analysis: analysis({ exposures: 6 }, 'stable') }] }))).toMatchObject({ outcome: 'improved', headline: 'APEX can judge your bench press now.', over: true })
    expect(reviewTrial(same, sources([], { reports: [{ lift: 'bench', analysis: analysis({ exposures: 2 }, 'insufficient') }] }))).toMatchObject({ outcome: 'no-change', detail: '2 workouts can be compared so far.' })
  })

  it('a change for every lift names the ones that moved', () => {
    const all = trial({ liftKey: 'all', kind: 'recovery-focus', reviewOn: '2026-11-16' })
    const lifts = [
      { lift: 'bench' as const, points: points([106, 107]) },
      { lift: 'squat' as const, points: points([101, 101]) },
      // Never trained before the change, so nothing to beat.
      { lift: 'deadlift' as const, points: points([150, 160], []) },
    ]
    const reports = [
      { lift: 'bench' as const, analysis: analysis({ newBestOn: '2026-11-10' }) },
      { lift: 'squat' as const, analysis: analysis() },
      { lift: 'deadlift' as const, analysis: analysis({ newBestOn: '2026-11-10' }) },
    ]
    const r = reviewTrial(all, sources([], { lifts, reports }))
    expect(r).toMatchObject({ outcome: 'improved', headline: 'Your bench press has a new best since then.' })
    expect(r.detail).toMatch(/^Bench press: best estimate/)
  })
})

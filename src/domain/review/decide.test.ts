import { describe, expect, it } from 'vitest'
import type { Limiter, LimiterAnswer, LimiterKind } from '../insights/limiters'
import type { PlanChange } from '../planner/changes'
import { decideWeek } from './decide'
import { decisionWords } from './words'

const asOf = '2026-11-23'
const item = (kind: LimiterKind, action: 'edit' | 'trial' | 'plan' | 'open' | null = 'trial'): Limiter =>
  ({ key: kind, kind, title: `About ${kind}`, why: 'Because.', action: action && { type: action } }) as Limiter
const answer = (items: Limiter[], state: LimiterAnswer['state'] = 'holding'): LimiterAnswer => ({ state, items, trying: ['bench'], waitingFor: 'change', stuck: [], aside: [], good: [], unclear: [], needs: [] })
const change = (over: Partial<PlanChange> = {}): PlanChange => ({
  id: 'c', kind: 'plan', title: 'Lateral raise on Day A', why: '', by: 'Muscle balance', since: '2026-11-02', reviewOn: '2026-12-07', due: false, paused: false, note: null, exerciseId: null, kept: false, ...over,
})
const due = (id: string, reviewOn: string, over: Partial<PlanChange> = {}) => change({ id, reviewOn, due: true, ...over })
const decide = (items: Limiter[], changes: PlanChange[] = [], state?: LimiterAnswer['state']) => decideWeek({ answer: answer(items, state), changes, asOf })

describe('the one decision of the week', () => {
  it('pain comes before everything', () => {
    expect(decide([item('pain', 'open'), item('lift')], [due('a', '2026-11-20')])).toMatchObject({ kind: 'safety', item: { kind: 'pain' } })
    expect(decide([item('stop', null)], [due('a', '2026-11-20')]).kind).toBe('safety')
  })

  it('then the change that has waited longest for its review', () => {
    const d = decide([item('lift')], [due('b', '2026-11-20'), due('a', '2026-11-16'), change()])
    expect(d).toMatchObject({ kind: 'review', change: { id: 'a' }, more: 1 })
    expect(decisionWords(d, answer([])).title).toBe('2 of your changes are ready to check')
    // A paused experiment waits, and a lighter week ends by itself.
    expect(decide([item('lift')], [due('a', '2026-11-16', { paused: true }), due('b', '2026-11-16', { kind: 'lighter-week' })]).kind).toBe('change')
  })

  it('then a week for what was just started', () => {
    const fresh = change({ since: '2026-11-17' })
    const d = decide([item('muscle', 'edit')], [fresh, change({ id: 'old' })])
    expect(d).toEqual({ kind: 'wait', why: 'new', changes: [fresh], until: '2026-11-24', held: item('muscle', 'edit') })
    expect(decisionWords(d, answer([])).text).toContain('You started “Lateral raise on Day A” on Nov 17.')
    expect(decide([item('muscle', 'edit')], [change({ since: '2026-11-16' })]).kind).toBe('change')
  })

  it('and no fourth change on top of three', () => {
    const three = [change({ id: 'a' }), change({ id: 'b', kind: 'plateau' }), change({ id: 'c', kind: 'experiment', reviewOn: '2026-11-30' })]
    expect(decide([item('lift')], three)).toMatchObject({ kind: 'wait', why: 'many', until: '2026-11-30' })
    expect(decide([item('lift')], three.slice(0, 2)).kind).toBe('change')
  })

  it('what the athlete prefers, or decided to keep, doesn’t count as being tried', () => {
    const own = change({ since: '2026-11-20', by: 'You' })
    const kept = change({ since: '2026-11-20', kept: true, reviewOn: null })
    expect(decide([item('lift')], [own, kept, { ...kept, id: 'k' }, { ...kept, id: 'l' }]).kind).toBe('change')
  })

  it('another plan, a lighter week or a page to open needs no waiting', () => {
    const fresh = [change({ since: '2026-11-20' })]
    for (const action of ['plan', 'open'] as const) expect(decide([item('time', action)], fresh).kind, action).toBe('change')
    // Holding steady while losing weight on purpose is news without anything to do.
    expect(decide([item('all-lifts', null)], fresh).kind).toBe('change')
  })

  it('with nothing found, it says how things stand', () => {
    expect(decide([], [], 'on-track')).toEqual({ kind: 'steady' })
    expect(decide([], [], 'trying')).toEqual({ kind: 'trying' })
    expect(decide([], [], 'learning')).toEqual({ kind: 'learning' })
    expect(decisionWords({ kind: 'steady' }, answer([], 'on-track')).title).toBe('Nothing stands out')
  })

  it('doesn’t promise that every lift goes up while one isn’t clear', () => {
    const words = (lifts: LimiterAnswer['unclear'][number]['lift'][]) => decisionWords({ kind: 'steady' }, { ...answer([], 'on-track'), unclear: lifts.map((lift) => ({ lift, text: '' })) })
    expect(words(['bench'])).toEqual({ title: 'Nothing stands out so far', text: 'Good and bad days still hide whether your bench press goes up. Keep going: every workout makes it clearer.' })
    expect(words(['bench', 'squat']).text).toContain('whether your bench press and squat go up')
  })

  it('says it when a lift can’t be judged yet, or when the answer was put aside', () => {
    const words = (over: Partial<LimiterAnswer>, state: LimiterAnswer['state'] = 'on-track') => decisionWords({ kind: 'steady' }, { ...answer([], state), ...over })
    expect(words({ needs: [{ lift: 'deadlift', text: '2 more workouts to judge it' }] })).toEqual({ title: 'Nothing stands out so far', text: 'There aren’t enough recent workouts to judge your deadlift yet.' })
    // A no isn't the same as "all is well".
    expect(decide([], [], 'aside')).toEqual({ kind: 'steady' })
    expect(words({ stuck: [{ lift: 'bench', text: '' }], aside: ['stall:bench'] }, 'aside')).toEqual({
      title: 'Nothing new to suggest',
      text: 'Your bench press still isn’t going up. You turned down or stopped what APEX suggested. It comes back in a few weeks if nothing changes.',
    })
    expect(words({ stuck: [{ lift: 'bench', text: '' }, { lift: 'squat', text: '' }] }, 'aside').text).toMatch(/^Your bench press and squat still aren’t going up\./)
    expect(words({ aside: ['effort'] }, 'aside').text).toMatch(/^There is still something to gain, but you turned down or stopped/)
  })
})

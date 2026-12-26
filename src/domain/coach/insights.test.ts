import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { loadDashboardInput } from '../../data/analyticsInput'
import { seedDemo } from '../../data/demo'
import { testDb } from '../../test/fixtures'
import { CASES, knownAthlete, type AthleteCase } from '../../test/knownAthlete'
import { computeDashboard } from '../analytics/dashboard'
import { deterministicInsights, type Insight, type InsightOptions } from './insights'

const plain: InsightOptions = { unit: 'lb', daysPerWeek: 4, week: null, reports: [] }
const insightsOf = async (c: AthleteCase) => {
  const { env } = await knownAthlete(c)
  const { review } = env.planner!
  const list = deterministicInsights(env.dashboard, { unit: 'lb', daysPerWeek: null, week: { done: review!.done, target: review!.target, next: review!.nextDay.label }, reports: env.plateau!.reports })
  return { env, by: (id: string): Insight | undefined => list.find((i) => i.id === id), list }
}

describe('what the coach tab says about the log', () => {
  it('asks a new athlete to log a first workout (no invented data)', async () => {
    const d = computeDashboard(await loadDashboardInput(testDb(), Date.UTC(2026, 10, 28), 'UTC'))
    expect(deterministicInsights(d, plain).map((i) => i.id)).toEqual(['start'])
  })

  it('is ordered, linked to the log and the same every time', async () => {
    const db = testDb('demo')
    await seedDemo(db, Date.UTC(2026, 10, 28, 12))
    const d = computeDashboard(await loadDashboardInput(db, Date.UTC(2026, 10, 28, 12), 'UTC'))
    const ins = deterministicInsights(d, plain)
    expect(ins.length).toBeGreaterThanOrEqual(2)
    for (let i = 1; i < ins.length; i++) expect(ins[i - 1]!.priority).toBeGreaterThanOrEqual(ins[i]!.priority)
    expect(deterministicInsights(d, plain)).toEqual(ins)
    // Without a weekly plan, the days the athlete wants count.
    expect(ins.find((i) => i.id === 'consistency')!.title).toMatch(/^\d of 4 workouts this week$/)
  }, 60_000)

  it('says about a lift what the plateau check says, with the way to it', async () => {
    const { env, by, list } = await insightsOf(CASES.benchStalled)
    const bench = env.plateau!.reports.find((r) => r.lift === 'bench')!.analysis
    expect(by('trend-bench')).toMatchObject({ title: `Bench press: ${bench.headline.replace(/\.$/, '').replace('No', 'no')}`, action: { route: 'plateau' } })
    expect(by('trend-bench')!.title).toMatch(/^Bench press: no clear gain for about \d+ weeks$/)
    expect(by('trend-squat')).toMatchObject({ title: expect.stringMatching(/^Squat: going up by about [\d.]+ lb a week$/), action: { route: 'lift', liftKey: 'squat' } })
    expect(by('trend-squat')!.evidence.length).toBeGreaterThanOrEqual(4)
    // What needs a look comes first.
    expect(list.indexOf(by('trend-bench')!)).toBeLessThan(list.indexOf(by('trend-squat')!))
  })

  it('counts the workouts of the weekly plan, like Home and the plan do', async () => {
    const { by } = await insightsOf(CASES.onTrack)
    // Lifts that are past what the total needs from them are not set as a target again.
    expect(by('targets')!.body).toMatch(/Your estimates for both are there already\.$/)
    expect(by('consistency')).toMatchObject({ title: '0 of 3 workouts this week', body: expect.stringMatching(/^Next: Squat \+ bench 1\. You trained every week for \d+ weeks\.$/) })
  })

  it('is made of whole sentences for every known problem', async () => {
    for (const [name, c] of Object.entries(CASES) as [string, AthleteCase][])
      for (const i of (await insightsOf(c)).list) {
        expect(i.body, name).toMatch(/[.!?]$/)
        expect(`${i.title} ${i.body}`, name).not.toMatch(/undefined|null|NaN|\.\.|\s{2}/)
      }
  }, 60_000)
})

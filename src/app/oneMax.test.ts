import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { ProposalStore } from '../coach/proposals'
import { TOOL_NAMES } from '../coach/toolNames'
import { runTool } from '../coach/tools'
import { weeklyEstimates } from '../domain/strength/weeklyEstimates'
import { fromKg } from '../domain/units/mass'
import { CASES, knownAthlete } from '../test/knownAthlete'

describe('one estimated max per lift, wherever it is shown', () => {
  it.each(['onTrack', 'benchStalled', 'weakBench', 'noEffort'] as const)('%s: Home, goals, the plan, the plateau check and the coach agree', async (name) => {
    const { env } = await knownAthlete(CASES[name])
    const dash = env.dashboard
    const total = dash.goals.find((g) => g.kind === 'total')!
    const run = await runTool('get_strength_trends', {}, TOOL_NAMES, env, { proposals: new ProposalStore() })
    const said = JSON.stringify(run.result!.data)
    for (const l of dash.lifts) {
      const kg = l.now!.kg
      expect(l.now).toMatchObject({ from: 'log', recent: true })
      expect(env.planner!.input.lifts[l.lift]!.e1rmKg).toBe(kg)
      expect(total.lines.find((x) => x.lift === l.lift)!.estimatedKg).toBe(kg)
      // One of the last three workouts the plateau check lists shows exactly this number.
      const report = env.plateau!.reports.find((r) => r.lift === l.lift)!
      expect(report.analysis.evidence.points.slice(-3).map((p) => p.estimate)).toContain(kg)
      expect(said).toContain(String(Math.round(fromKg(kg, env.unit))))
    }
    const sum = dash.lifts.reduce((t, l) => t + l.now!.kg, 0)
    expect(total.estimatedTotalKg).toBeCloseTo(sum, 9)
    const view = env.goals.find((v) => !v.habit && v.goal.kind === 'total')
    expect(view && !view.habit && view.nowKg).toBeCloseTo(sum, 9)
    expect(weeklyEstimates(dash.lifts.map((l) => l.points), dash.asOf, 8).at(-1)!.kg).toBeCloseTo(sum, 9)
  })
})

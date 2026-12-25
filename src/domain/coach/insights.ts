/**
 * What the Coach tab says about the log without AI. Every line comes from the same numbers as the other
 * screens: a lift stands where the plateau check says it stands, and a week has the plan's workouts.
 * Nothing is invented, and nothing here changes the plan. Pure.
 */
import type { Dashboard, LiftSummary } from '../analytics/dashboard'
import { noChangeText, oddsText } from '../plateau/engine'
import type { PlateauReport } from '../plateau/report'
import { LIFT_NAMES } from '../strength/goalPaths'
import { fromKg, type MassUnit } from '../units/mass'
import { capitalized } from '../words'

export type InsightKind = 'start' | 'goal' | 'trend' | 'data' | 'consistency' | 'body' | 'plan'

export interface Insight {
  id: string
  kind: InsightKind
  priority: number
  title: string
  body: string
  evidence: string[]
  action?: {
    label: string
    route: 'train' | 'plateau' | 'lift' | 'body' | 'goals'
    liftKey?: string
  }
}

export interface InsightOptions {
  unit: MassUnit
  /** Without a weekly plan: how many workouts a week the athlete wants. */
  daysPerWeek: number | null
  /** This week of the weekly plan. */
  week: { done: number; target: number; next: string } | null
  reports: readonly PlateauReport[]
}

export function deterministicInsights(d: Dashboard, { unit, daysPerWeek, week, reports }: InsightOptions): Insight[] {
  const f = (kg: number, digits = 0) => `${fromKg(kg, unit).toLocaleString('en-US', { maximumFractionDigits: digits })} ${unit}`
  if (d.totalSessions === 0)
    return [
      {
        id: 'start',
        kind: 'start',
        priority: 100,
        title: 'Log your first workout',
        body: 'Everything here comes from your own log. After a few workouts you see trends, records and what to work on.',
        evidence: [],
        action: { label: 'Start training', route: 'train' },
      },
    ]
  const out: Insight[] = []
  const benchGoal = d.goals.find((g) => g.kind === 'lift' && g.lines.length === 1 && g.lines[0]!.lift === 'bench')
  const now = d.lifts.find((l) => l.lift === 'bench')!.now
  if (benchGoal && !benchGoal.achieved && !benchGoal.lines[0]!.best && now) {
    const gap = benchGoal.targetKg - now.kg
    out.push({
      id: 'bench-confirm',
      kind: 'goal',
      priority: 80,
      title: gap <= 0 ? `Your bench estimate is at ${f(benchGoal.targetKg)}: a confirmed single makes it count` : `Your bench estimate is ${f(gap)} short of ${f(benchGoal.targetKg)}`,
      body: 'A goal counts once you log a single and confirm that it meets your standard. APEX never asks you to test your max.',
      evidence: now.setId ? [now.setId] : [],
      action: { label: 'See bench progress', route: 'lift', liftKey: 'bench' },
    })
  }
  for (const l of d.lifts) out.push(...liftInsight(l, reports.find((r) => r.lift === l.lift)))
  const recent = d.weeks.slice(-2)
  const unknown = recent.reduce((a, w) => a + w.effortUnknown, 0)
  const workSets = recent.reduce((a, w) => a + w.workSets, 0)
  if (workSets >= 6 && unknown / workSets > 0.5)
    out.push({
      id: 'effort',
      kind: 'data',
      priority: 55,
      title: 'Log reps in reserve for more sets',
      body: `${Math.round((unknown / workSets) * 100)}% of your work sets in the last two weeks have none. One tap after a set tells APEX how hard it was, so your next weights fit better.`,
      evidence: [],
    })
  const done = week?.done ?? d.sessionsThisWeek
  const target = week?.target ?? daysPerWeek
  if (target) {
    const streak = d.streakWeeks > 1 ? `You trained every week for ${d.streakWeeks} weeks.` : ''
    const next = !week ? '' : done >= target ? `Next week starts with ${week.next}.` : `Next: ${week.next}.`
    out.push({
      id: 'consistency',
      kind: 'consistency',
      priority: 40,
      title: `${done} of ${target} workouts this week`,
      body: [next, streak].filter(Boolean).join(' ') || 'Every workout you finish counts.',
      evidence: [],
    })
  }
  if (d.supporting) {
    const { squatKg, deadliftKg, basis } = d.supporting
    const there = (lift: 'squat' | 'deadlift', kg: number) => (d.lifts.find((l) => l.lift === lift)!.now?.kg ?? 0) >= kg
    const [squat, deadlift] = [there('squat', squatKg), there('deadlift', deadliftKg)]
    out.push({
      id: 'targets',
      kind: 'plan',
      priority: 35,
      title: 'Squat and deadlift for your total',
      body: `With your bench goal reached, your total needs about ${f(squatKg)} in the squat and ${f(deadliftKg)} in the deadlift. ${
        squat && deadlift
          ? 'Your estimates for both are there already.'
          : squat || deadlift
            ? `Your ${squat ? 'squat' : 'deadlift'} estimate is there already.`
            : basis === 'your-ratio'
              ? 'That keeps the balance between the two that your log shows.'
              : 'That uses a typical balance between the two, until your log shows yours.'
      }`,
      evidence: [],
      action: { label: 'Open goals', route: 'goals' },
    })
  }
  if (d.body.enoughData && d.body.change28Kg !== null && Math.abs(d.body.change28Kg) >= 1)
    out.push({
      id: 'body',
      kind: 'body',
      priority: 25,
      title: `Body weight ${d.body.change28Kg > 0 ? 'up' : 'down'} ${f(Math.abs(d.body.change28Kg), 1)} in 28 days`,
      body: 'A change in body weight can change how your lifts move. It is no judgement.',
      evidence: d.body.points.slice(-3).map((p) => p.id),
      action: { label: 'Body weight', route: 'body' },
    })
  return out.sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id))
}

/** Where a lift stands, in the words of the plateau check. */
function liftInsight(l: LiftSummary, r: PlateauReport | undefined): Insight[] {
  if (!l.points.length || !r) return []
  const { analysis: a } = r
  const stuck = a.status === 'plateau' || a.status === 'regression'
  const [first, ...rest] = a.headline.split(/(?<=\.) /)
  const odds = oddsText(a)
  const body = [...rest, odds && `${odds}.`, a.status === 'insufficient' ? a.missing[0] : stuck ? 'The plateau check has possible causes and what to try.' : noChangeText(a)]
  return [
    {
      id: `trend-${l.lift}`,
      kind: a.status === 'insufficient' ? 'data' : 'trend',
      priority: stuck ? 60 : a.status === 'insufficient' ? 20 : 50,
      title: `${LIFT_NAMES[l.lift]}: ${first!.replace(/\.$/, '').replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}`,
      body: capitalized(body.filter(Boolean).join(' ')) || 'Open the lift for its sets and estimates.',
      evidence: a.evidence.sessionIds,
      action: stuck ? { label: 'Open the plateau check', route: 'plateau' } : { label: 'Details', route: 'lift', liftKey: l.lift },
    },
  ]
}

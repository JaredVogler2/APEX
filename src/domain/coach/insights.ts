/**
 * Deterministic coach insights (works offline, no AI). Each insight is derived from the dashboard,
 * carries evidence IDs, and never invents data or prescribes beyond conservative suggestions.
 */
import type { Dashboard, LiftSummary } from '../analytics/dashboard'
import { fromKg, type MassUnit } from '../units/mass'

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
    route: 'train' | 'progress' | 'lift' | 'body' | 'goals'
    liftKey?: string
  }
}

const NAME = { bench: 'Bench', squat: 'Squat', deadlift: 'Deadlift' } as const

export function deterministicInsights(
  d: Dashboard,
  opts: { unit: MassUnit; daysPerWeek: number | null },
): Insight[] {
  const u = opts.unit
  const f = (kg: number, digits = 0) =>
    `${fromKg(kg, u).toLocaleString('en-US', { maximumFractionDigits: digits })} ${u}`
  const out: Insight[] = []
  if (d.totalSessions === 0) {
    out.push({
      id: 'start',
      kind: 'start',
      priority: 100,
      title: 'Log your first session',
      body: 'Everything here is computed from your own logs. Start a quick session and the trends, records and plans will follow.',
      evidence: [],
      action: { label: 'Start training', route: 'train' },
    })
    return out
  }
  const benchGoal = d.goals.find(
    (g) => g.kind === 'lift' && g.lines.length === 1 && g.lines[0]!.lift === 'bench',
  )
  const bench = d.lifts.find((l) => l.lift === 'bench')!
  if (benchGoal && !benchGoal.achieved) {
    const best = benchGoal.lines[0]!.best
    const est = bench.latestE1rm
    if (!best && est !== null) {
      const gap = benchGoal.targetKg - est
      out.push({
        id: 'bench-confirm',
        kind: 'goal',
        priority: 80,
        title:
          gap <= 0
            ? 'Your bench estimate is at goal — a confirmed single will make it count'
            : `Estimated bench is ${f(gap)} from ${f(benchGoal.targetKg)}`,
        body: 'Goals count only completed singles you confirm as meeting your standard. Estimates are a guide; APEX never requires a max test.',
        evidence: [bench.points.at(-1)?.e1rmSetId].filter((x): x is string => !!x),
        action: { label: 'See bench progress', route: 'lift', liftKey: 'bench' },
      })
    }
  }
  for (const l of d.lifts) out.push(...trendInsights(l, f))
  const unknownEffort = d.weeks.slice(-2).reduce((a, w) => a + w.effortUnknown, 0)
  const workSets = d.weeks.slice(-2).reduce((a, w) => a + w.workSets, 0)
  if (workSets >= 6 && unknownEffort / workSets > 0.5) {
    out.push({
      id: 'effort',
      kind: 'data',
      priority: 55,
      title: 'Add effort (RIR) to more sets',
      body: `${Math.round((unknownEffort / workSets) * 100)}% of recent work sets have no RIR or RPE. One tap after a set lets APEX separate hard sets from easy ones and adjust loads more precisely.`,
      evidence: [],
    })
  }
  if (opts.daysPerWeek) {
    const gap = opts.daysPerWeek - d.sessionsThisWeek
    out.push({
      id: 'consistency',
      kind: 'consistency',
      priority: 40,
      title: `${d.sessionsThisWeek} of ${opts.daysPerWeek} sessions this week`,
      body:
        gap > 0
          ? `Consistency streak: ${d.streakWeeks} week${d.streakWeeks === 1 ? '' : 's'}. Missed days are rescheduled without stacking extra volume.`
          : `On track this week. Streak: ${d.streakWeeks} week${d.streakWeeks === 1 ? '' : 's'}.`,
      evidence: [],
    })
  }
  if (d.supporting) {
    out.push({
      id: 'targets',
      kind: 'plan',
      priority: 35,
      title: 'Squat and deadlift targets for the total',
      body: `To reach your total without trading away the bench goal: squat ≈ ${f(d.supporting.squatKg)} and deadlift ≈ ${f(d.supporting.deadliftKg)} (${d.supporting.basis === 'your-ratio' ? 'based on your current ratio' : 'default ratio until you have data'}).`,
      evidence: [],
      action: { label: 'Open goals', route: 'progress' },
    })
  }
  if (d.body.enoughData && d.body.change28Kg !== null && Math.abs(d.body.change28Kg) >= 1) {
    out.push({
      id: 'body',
      kind: 'body',
      priority: 25,
      title: `Body-weight trend ${d.body.change28Kg > 0 ? 'up' : 'down'} ${f(Math.abs(d.body.change28Kg), 1)} in 28 days`,
      body: 'Changes in body weight can change strength trends. This is context, not a judgement.',
      evidence: d.body.points.slice(-3).map((p) => p.id),
      action: { label: 'Body weight', route: 'body' },
    })
  }
  return out.sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id))
}

function trendInsights(l: LiftSummary, f: (kg: number, digits?: number) => string): Insight[] {
  if (l.trend.status !== 'ok' || l.trend.slopePerWeek === null) {
    if (l.points.length > 0) {
      return [
        {
          id: `trend-${l.lift}`,
          kind: 'data',
          priority: 20,
          title: `${NAME[l.lift]}: more data needed for a trend`,
          body: l.trend.reason ?? 'Keep logging this lift on your saved standard.',
          evidence: [],
        },
      ]
    }
    return []
  }
  const s = l.trend.slopePerWeek
  if (s > 0.1) {
    return [
      {
        id: `trend-${l.lift}`,
        kind: 'trend',
        priority: 50,
        title: `${NAME[l.lift]} trending up ${f(s, 1)}/week`,
        body: `Estimated max across ${l.trend.n} comparable sessions over ${Math.round(l.trend.spanDays / 7)} weeks.${l.forecast?.status === 'range' ? ` ${l.forecast.note}` : ''}`,
        evidence: l.trend.evidence,
        action: { label: 'Details', route: 'lift', liftKey: l.lift },
      },
    ]
  }
  return [
    {
      id: `trend-${l.lift}`,
      kind: 'trend',
      priority: 60,
      title: `${NAME[l.lift]} estimate is flat or down`,
      body: `No clear rise across ${l.trend.n} sessions (${Math.round(l.trend.spanDays / 7)} weeks). One flat stretch isn't a plateau by itself — the plateau check weighs effort, volume, recovery and consistency.`,
      evidence: l.trend.evidence,
      action: { label: 'Details', route: 'lift', liftKey: l.lift },
    },
  ]
}

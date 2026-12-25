/**
 * Proactive local suggestions. Pure and on-device: they are computed from local data on launch and
 * whenever records change (after a set or session, a new limiter, a check-in, a lighter week),
 * and never start a paid request — acting on one is an explicit tap. IDs embed the state that
 * produced them, so a changed situation yields a new suggestion and stale ones disappear.
 */
import type { PlateauState } from '../app/usePlateau'
import type { ResilienceState } from '../app/useResilience'
import type { Dashboard } from '../domain/analytics/dashboard'
import type { LimiterAnswer } from '../domain/insights/limiters'
import { REGION_LABEL } from '../domain/body/regions'
import type { WeekReview } from '../domain/planner/weekly'
import { summarizeAreas } from '../domain/resilience/groups'
import { isoWeekKey } from '../domain/time/time'
import type { IntentCall } from './intents'

export type SuggestionKind =
  'safety' | 'checkin' | 'week' | 'plateau' | 'limiter' | 'tendon' | 'review' | 'block' | 'goal' | 'experiment'

export interface Suggestion {
  id: string
  kind: SuggestionKind
  priority: number
  title: string
  body: string
  /** One-tap coach action (runs only when tapped) and its button label. */
  intent: IntentCall | null
  action: string | null
  route: 'resilience' | 'plan' | 'progress' | 'goals' | 'lab' | 'weekly-review' | null
  expiresAt: number
}

export interface SuggestionInput {
  now: number
  dashboard: Dashboard
  plateau: PlateauState | null
  /** The ranked answer to “what is holding me back?”. Without one, stalled lifts are listed one by one. */
  answer?: LimiterAnswer | null
  /** The weekly review while it hasn't been opened. It holds the ranked answer, so it stands in for it. */
  weekly?: { start: string; range: string; title: string } | null
  resilience: ResilienceState
  review: WeekReview | null
  lastSession: { id: string; title: string; endedAt: number | null; status: string } | null
  /** Sessions the athlete already reviewed with the coach. */
  reviewed: ReadonlySet<string>
  /** Suggestion id → hidden until (epoch ms). */
  dismissed: Readonly<Record<string, number>>
  /** Running experiments (only when the Strength lab is on). */
  experiments?: readonly { id: string; title: string; status: string; reviewOn: string }[]
}

const DAY = 86_400_000
const LIFT_NAME = { bench: 'Bench press', squat: 'Squat', deadlift: 'Deadlift' } as const

export const SNOOZE_MS = 3 * DAY

export function localSuggestions(input: SuggestionInput): Suggestion[] {
  const { now } = input
  const out: Suggestion[] = []
  const c = input.resilience.constraints

  // Safety always comes first.
  if (c.level === 'urgent') {
    const since = c.regions.find((r) => r.level === 'urgent')?.since ?? input.dashboard.asOf
    out.push({
      id: `safety:urgent:${since}`,
      kind: 'safety',
      priority: 100,
      title: 'Training paused for safety',
      body: 'You reported warning signs. Get medical evaluation before training again.',
      intent: null,
      action: null,
      route: 'resilience',
      expiresAt: now + 7 * DAY,
    })
  } else {
    for (const r of c.regions.filter((x) => x.level === 'stop').slice(0, 2))
      out.push({
        id: `safety:stop:${r.region}:${r.since}`,
        kind: 'safety',
        priority: 95,
        title: `${REGION_LABEL[r.region]} is paused`,
        body: 'Exercises that load it are skipped until a calm check-in.',
        intent: { id: 'safety-check', params: {} },
        action: 'What can I train?',
        route: 'resilience',
        expiresAt: now + 7 * DAY,
      })
  }

  if (input.resilience.prompts.length) {
    const p = input.resilience.prompts[0]!
    out.push({
      id: `checkin:${p.region}:${p.sessionId ?? 'general'}:${input.dashboard.asOf}`,
      kind: 'checkin',
      priority: 85,
      title: `Quick check-in: ${REGION_LABEL[p.region]}`,
      body: p.message,
      intent: null,
      action: null,
      route: 'resilience',
      expiresAt: now + DAY,
    })
  }

  const weeklyId = input.weekly ? `week:${input.weekly.start}` : null
  const weekly = weeklyId && (input.dismissed[weeklyId] ?? 0) <= now ? input.weekly : null
  if (weeklyId && weekly)
    out.push({
      id: weeklyId,
      kind: 'week',
      priority: 72,
      title: 'Your weekly review is ready',
      body: `${weekly.range}. ${weekly.title}.`,
      intent: null,
      action: null,
      route: 'weekly-review',
      expiresAt: now + 7 * DAY,
    })

  // Pain that stops training is above already.
  const top = weekly ? undefined : input.answer?.items.find((x) => x.kind !== 'stop')
  if (top) {
    const lift = top.kind === 'lift' ? top.lifts[0] : undefined
    out.push({
      id: `answer:${top.key}`,
      kind: lift ? 'plateau' : 'limiter',
      priority: 70,
      title: top.title,
      body: top.cause && lift ? `${top.why} Most likely: ${top.cause.title.charAt(0).toLowerCase()}${top.cause.title.slice(1)}.` : top.why,
      intent: lift ? { id: 'why-plateau', params: { lift } } : null,
      action: lift ? 'Investigate' : null,
      route: top.kind === 'pain' ? 'resilience' : 'progress',
      expiresAt: now + 14 * DAY,
    })
  }

  for (const r of input.answer ? [] : (input.plateau?.reports ?? [])) {
    const a = r.analysis
    if (a.status !== 'plateau' && a.status !== 'regression') continue
    out.push({
      id: `plateau:${r.lift}:${a.status}:${a.metrics.newBestOn ?? 'none'}`,
      kind: 'plateau',
      priority: a.status === 'regression' ? 75 : 70,
      title: `${LIFT_NAME[r.lift]} has ${a.status === 'regression' ? 'dipped' : 'stalled'}`,
      body: `${a.headline} Tap to see likely causes and a safe next step.`,
      intent: { id: 'why-plateau', params: { lift: r.lift } },
      action: 'Investigate',
      route: null,
      expiresAt: now + 14 * DAY,
    })
  }

  const week = isoWeekKey(input.dashboard.asOf)
  for (const a of summarizeAreas(input.resilience.exposure, c)) {
    if (a.status.kind !== 'exposure' || (a.status.status !== 'spike' && a.status.status !== 'gap'))
      continue
    const spike = a.status.status === 'spike'
    out.push({
      id: `tendon:${a.group.id}:${a.status.status}:${week}`,
      kind: 'tendon',
      priority: spike ? 65 : 55,
      title: `${a.group.label}: ${spike ? 'load jumped this week' : 'two weeks without load'}`,
      body: spike
        ? 'A sharp rise in connective-tissue load. Worth a look before the next heavy day.'
        : 'A short, easy set helps keep tissues used to load.',
      intent: { id: 'explain-exposure', params: {} },
      action: 'Explain',
      route: null,
      expiresAt: now + 7 * DAY,
    })
  }

  const s = input.lastSession
  if (
    s &&
    s.status === 'completed' &&
    s.endedAt &&
    now - s.endedAt <= 36 * 60 * 60 * 1000 &&
    !input.reviewed.has(s.id)
  )
    out.push({
      id: `review:${s.id}`,
      kind: 'review',
      priority: 60,
      title: `Review “${s.title}”`,
      body: 'What went well, what to watch, and what to adjust next time.',
      intent: { id: 'review-session', params: { sessionId: s.id } },
      action: 'Review',
      route: null,
      expiresAt: s.endedAt + 3 * DAY,
    })

  for (const e of input.experiments ?? []) {
    if (e.status !== 'active' || e.reviewOn > input.dashboard.asOf) continue
    out.push({
      id: `experiment:${e.id}:${e.reviewOn}`,
      kind: 'experiment',
      priority: 58,
      title: 'Experiment ready for review',
      body: `${e.title} — see how it compares with your baseline, then keep, adjust or revert.`,
      intent: null,
      action: null,
      route: 'lab',
      expiresAt: now + 14 * DAY,
    })
  }

  if (input.review?.phase === 'review')
    out.push({
      id: `block:${input.review.weekStart}`,
      kind: 'block',
      priority: 50,
      title: 'Lighter week',
      body: 'Fewer sets and lighter weights this week, so you start the next three fresh.',
      intent: null,
      action: null,
      route: 'plan',
      expiresAt: now + 7 * DAY,
    })

  for (const g of input.dashboard.goals.filter((x) => x.achieved))
    out.push({
      id: `goal:${g.goalId}:achieved`,
      kind: 'goal',
      priority: 40,
      title: `Goal reached: ${g.title}`,
      body: 'Set your next target when you are ready.',
      intent: null,
      action: null,
      route: 'goals',
      expiresAt: now + 30 * DAY,
    })

  const seen = new Set<string>()
  return (
    out
      // Safety notices cannot be hidden; everything else respects snooze/dismiss until it expires.
      .filter(
        (x) =>
          x.expiresAt > now &&
          (x.kind === 'safety' || !((input.dismissed[x.id] ?? 0) > now)) &&
          !seen.has(x.id) &&
          (seen.add(x.id), true),
      )
      .sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id))
  )
}

/** Dismissal map after snoozing or dismissing, pruned of entries that no longer matter. */
export function dismiss(
  map: Readonly<Record<string, number>>,
  s: Suggestion,
  now: number,
  mode: 'snooze' | 'dismiss',
): Record<string, number> {
  const next: Record<string, number> = {}
  for (const [k, v] of Object.entries(map)) if (v > now) next[k] = v
  next[s.id] = mode === 'snooze' ? now + SNOOZE_MS : s.expiresAt
  return next
}

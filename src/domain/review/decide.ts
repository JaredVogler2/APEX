/**
 * The one decision a week's review ends in. Pain comes first, then a change that is due for a look,
 * then time for what was just started, and only then something new. One change at a time is the only
 * way to tell which one helped, and "nothing new this week" is a good result. Pure.
 */
import type { Limiter, LimiterAnswer } from '../insights/limiters'
import { SOURCE_LABEL, type PlanChange } from '../planner/changes'
import { addDays, type LocalDate } from '../time/time'

export type WeeklyDecision =
  /** Pain or a limit decides. */
  | { kind: 'safety'; item: Limiter }
  /** The review date of a change has come; `more` others are due as well. */
  | { kind: 'review'; change: PlanChange; more: number }
  /** Something is running that needs time before the next change. `held` is what comes after it. */
  | { kind: 'wait'; why: 'new' | 'many'; changes: PlanChange[]; until: LocalDate | null; held: Limiter }
  /** The first finding, with one thing to do about it. */
  | { kind: 'change'; item: Limiter }
  /** Nothing to suggest, or a change for the stalled lifts is running, or there is too little to go on. */
  | { kind: 'steady' | 'trying' | 'learning' }

/** A change gets at least this long on its own. */
const SETTLE_DAYS = 7
/** With this many at once, nobody can tell which one helped. */
export const MANY_CHANGES = 3

/** Changes that are being tried: not what the athlete prefers anyway, nor what has had its review. */
export const onTrial = (changes: readonly PlanChange[]): PlanChange[] =>
  changes.filter((c) => !c.kept && !c.paused && c.kind !== 'lighter-week' && (c.kind !== 'plan' || c.by !== SOURCE_LABEL.athlete))

export function decideWeek({ answer, changes, asOf }: { answer: LimiterAnswer; changes: readonly PlanChange[]; asOf: LocalDate }): WeeklyDecision {
  const [top] = answer.items
  if (top && (top.kind === 'stop' || top.kind === 'pain')) return { kind: 'safety', item: top }
  const due = changes.filter((c) => c.due && !c.paused && c.kind !== 'lighter-week').sort((a, b) => a.reviewOn!.localeCompare(b.reviewOn!) || a.id.localeCompare(b.id))
  if (due.length) return { kind: 'review', change: due[0]!, more: due.length - 1 }
  if (!top) return { kind: answer.state === 'trying' || answer.state === 'learning' ? answer.state : 'steady' }
  // Another plan or a lighter week isn't one more change on top, so it needs no waiting.
  if (top.action?.type === 'edit' || top.action?.type === 'trial') {
    const running = onTrial(changes)
    const fresh = running.filter((c) => c.since > addDays(asOf, -SETTLE_DAYS))
    if (fresh.length) return { kind: 'wait', why: 'new', changes: fresh, until: addDays(fresh.map((c) => c.since).sort().at(-1)!, SETTLE_DAYS), held: top }
    if (running.length >= MANY_CHANGES) return { kind: 'wait', why: 'many', changes: running, until: running.flatMap((c) => c.reviewOn ?? []).sort()[0] ?? null, held: top }
  }
  return { kind: 'change', item: top }
}

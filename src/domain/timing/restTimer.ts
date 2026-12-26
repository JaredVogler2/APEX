/**
 * Rest timer as an absolute deadline. Remaining time is derived from the wall clock, so background
 * throttling, screen lock and reloads cannot drift it. The timer informs; it never forces anything.
 */
export interface RestTimerState {
  readonly startedAt: number
  readonly durationSec: number
  readonly deadlineAt: number
  readonly afterSetId: string | null
}

export const MAX_REST_SEC = 1800

export function startRest(
  now: number,
  durationSec: number,
  afterSetId: string | null,
): RestTimerState {
  const d = Math.max(0, Math.min(MAX_REST_SEC, Math.round(durationSec)))
  return { startedAt: now, durationSec: d, deadlineAt: now + d * 1000, afterSetId }
}

/** Seconds left (negative = overtime). */
export function remainingSec(t: RestTimerState, now: number): number {
  return (t.deadlineAt - now) / 1000
}

export function elapsedRestSec(t: RestTimerState, now: number): number {
  return Math.max(0, (now - t.startedAt) / 1000)
}

/**
 * Adds or removes time; never sets the deadline before `now` and never beyond the max. Once the rest is
 * over, more time counts from now, not from when it ended.
 */
export function adjustRest(t: RestTimerState, deltaSec: number, now: number): RestTimerState {
  if (t.deadlineAt <= now) return deltaSec > 0 ? startRest(now, deltaSec, t.afterSetId) : t
  const deadline = Math.max(
    now,
    Math.min(t.startedAt + MAX_REST_SEC * 1000, t.deadlineAt + deltaSec * 1000),
  )
  return { ...t, deadlineAt: deadline, durationSec: Math.round((deadline - t.startedAt) / 1000) }
}

export function restProgress(t: RestTimerState, now: number): number {
  const total = t.deadlineAt - t.startedAt
  if (total <= 0) return 1
  return Math.max(0, Math.min(1, (now - t.startedAt) / total))
}

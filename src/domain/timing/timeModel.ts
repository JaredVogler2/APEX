/**
 * Session time model: general warm-up + per-exercise setup/transition + working time + safe
 * inter-set rest + buffer. Conservative priors come from exercise metadata. How long the athlete's
 * own workouts take (see pace.ts) stretches or shrinks the whole; it never shortens a rest. Used for
 * planning, live "time left" and session review.
 */
export interface TimedSet {
  reps: number | null
  durationSec: number | null
  restSec: number
  tempo?: { ecc: number; pauseBottom: number; con: number; pauseTop: number } | null
}

export interface TimedItem {
  /** Transition into this exercise: walking, loading, adjusting (seconds). */
  setupSec: number
  secPerRep: number
  sets: readonly TimedSet[]
  /** Each listed set is performed once per side. */
  perSide?: boolean
}

export interface TimeModelOptions {
  generalWarmupSec: number
  bufferPct: number
  minBufferSec: number
  /** Real time compared with this model: 1.1 = the athlete's workouts take 10% longer. */
  pace: number
}

export const DEFAULT_TIME_MODEL: TimeModelOptions = {
  generalWarmupSec: 240,
  bufferPct: 0.05,
  minBufferSec: 60,
  pace: 1,
}

export interface ItemTime {
  setup: number
  work: number
  rest: number
  total: number
}

export interface TimeBreakdown {
  generalWarmup: number
  setup: number
  work: number
  rest: number
  buffer: number
  /** Extra time because this athlete's workouts take longer than the model; negative when shorter. */
  pace: number
  total: number
  items: ItemTime[]
}

export function setWorkSec(set: TimedSet, secPerRep: number): number {
  if (set.durationSec !== null && set.durationSec > 0) return set.durationSec
  const perRep = set.tempo
    ? set.tempo.ecc + set.tempo.pauseBottom + set.tempo.con + set.tempo.pauseTop
    : secPerRep
  return Math.max(5, (set.reps ?? 0) * Math.max(1, perRep))
}

export function estimateItem(item: TimedItem): ItemTime {
  const sides = item.perSide ? 2 : 1
  let work = 0
  let rest = 0
  item.sets.forEach((s, i) => {
    work += setWorkSec(s, item.secPerRep) * sides
    // Unilateral: the other side is done back-to-back (switch ~10 s) before resting.
    if (item.perSide) work += 10
    if (i < item.sets.length - 1) rest += s.restSec
  })
  const total = item.setupSec + work + rest
  return { setup: item.setupSec, work, rest, total }
}

export function estimateSession(
  items: readonly TimedItem[],
  opts: Partial<TimeModelOptions> = {},
): TimeBreakdown {
  const o = { ...DEFAULT_TIME_MODEL, ...opts }
  const per = items.map(estimateItem)
  const setup = per.reduce((a, b) => a + b.setup, 0)
  const work = per.reduce((a, b) => a + b.work, 0)
  const rest = per.reduce((a, b) => a + b.rest, 0)
  const generalWarmup = items.length ? o.generalWarmupSec : 0
  const subtotal = generalWarmup + setup + work + rest
  const buffer = items.length ? Math.max(o.minBufferSec, Math.round(subtotal * o.bufferPct)) : 0
  const pace = Math.round((subtotal + buffer) * (o.pace - 1))
  return { generalWarmup, setup, work, rest, buffer, pace, total: subtotal + buffer + pace, items: per }
}

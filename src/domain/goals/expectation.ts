/**
 * Did the last four weeks go as APEX expected? The goals' forecast is made again from the log as it
 * stood back then and held against today's estimated max. The log alone says what was expected, so a
 * check needs no storage, works for training from before this existed, and can't be tidied up later.
 *
 * The range is meant to hold about 8 in 10 times. On 5,760 checks of simulated lifters it held 86%
 * (docs/SCIENCE.md). A lift outside it is worth a word, not an alarm. Pure.
 */
import type { LiftSummary } from '../analytics/dashboard'
import { estimateNow, estimateWorkouts } from '../strength/estimate'
import type { LiftGroup } from '../strength/goals'
import { e1rmTrend } from '../strength/series'
import { typicalYear } from '../strength/typicalGains'
import { addDays, type LocalDate } from '../time/time'
import { strengthLevel, unratedShare } from './board'
import { outlook, ownTrend, valueAfter } from './outlook'

export const CHECK_DAYS = 28
/** The estimated max is the best of three workouts, so an expectation rests on at least as many. */
const LEAST_BEFORE = 3
/** Workouts with the lift since then; one could be a bad day. */
const LEAST_SINCE = 2
/** From the forecast's six-in-ten range to eight in ten. */
const WIDER = 1.2816 / 0.8416

export interface ExpectationInput extends Omit<Parameters<typeof strengthLevel>[0], 'lifts'> {
  lifts: readonly Pick<LiftSummary, 'lift' | 'points' | 'now'>[]
}

export interface LiftExpectation {
  lift: LiftGroup
  /** The day it is made from, and the day it is for. */
  from: LocalDate
  on: LocalDate
  /** Estimated max on the first day, what to expect on the second, and the range for 8 in 10. */
  thenKg: number
  kg: number
  low: number
  high: number
}

export interface LiftCheck extends LiftExpectation {
  nowKg: number
  result: 'above' | 'as-expected' | 'below'
  /** Workouts with the lift in between. */
  workouts: number
}

/** What each lift should show four weeks later, judged only from the log up to `from`. */
export function expectAt(i: ExpectationInput, from: LocalDate): LiftExpectation[] {
  const lifts = i.lifts.map((l) => ({ ...l, kg: estimateNow(l.points, from)?.estimate ?? null }))
  const level = strengthLevel({ ...i, lifts: lifts.map((l) => ({ now: l.kg !== null ? { kg: l.kg } : l.now })) })
  return lifts.flatMap(({ lift, points, kg: thenKg }) => {
    if (thenKg === null || estimateWorkouts(points, from).length < LEAST_BEFORE) return []
    const trend = ownTrend([{ trend: e1rmTrend(points, from), unrated: unratedShare(points, from) }])
    const v = valueAfter(outlook({ nowKg: thenKg, targetKg: thenKg, trend, typical: typicalYear(level, lift) }), CHECK_DAYS / 7)
    const half = (v.high - v.kg) * WIDER
    return [{ lift, from, on: addDays(from, CHECK_DAYS), thenKg, kg: v.kg, low: v.kg - half, high: v.kg + half }]
  })
}

/** The expectation from four weeks before `on` against what the lifts show then. */
export function checkLifts(i: ExpectationInput, on: LocalDate): LiftCheck[] {
  const from = addDays(on, -CHECK_DAYS)
  return expectAt(i, from).flatMap((e) => {
    const { points } = i.lifts.find((l) => l.lift === e.lift)!
    const workouts = estimateWorkouts(points, on).filter((p) => p.localDate > from).length
    const nowKg = estimateNow(points, on)?.estimate ?? null
    if (nowKg === null || workouts < LEAST_SINCE) return []
    return [{ ...e, nowKg, workouts, result: nowKg > e.high ? 'above' : nowKg < e.low ? 'below' : 'as-expected' }]
  })
}

export interface TrackRecord {
  checks: number
  held: number
}

const PERIODS = 6
export const RECORD_WEEKS = (PERIODS * CHECK_DAYS) / 7
/** With fewer checks a share says nothing. */
const LEAST_CHECKS = 6

/** How often the range held over the last six four-week periods. Null with too few of them. */
export function trackRecord(i: ExpectationInput, on: LocalDate): TrackRecord | null {
  const all = Array.from({ length: PERIODS }, (_, k) => checkLifts(i, addDays(on, -CHECK_DAYS * k))).flat()
  return all.length < LEAST_CHECKS ? null : { checks: all.length, held: all.filter((c) => c.result === 'as-expected').length }
}

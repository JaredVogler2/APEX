/**
 * The weekly review: the week's facts, whether the lifts went as expected, and one decision. Worked
 * out from what the other screens already know, so it can never disagree with them. Findings are always
 * as of today, and only the seen week is stored.
 */
import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Profile, SetLog } from '../data/records'
import { SETTINGS } from '../data/settings'
import { loadWeekLog, type WeekLog } from '../data/weekLog'
import type { Dashboard } from '../domain/analytics/dashboard'
import { getExercise } from '../domain/catalog/catalog'
import { CHECK_DAYS, checkLifts, expectAt, trackRecord, type ExpectationInput, type LiftCheck, type LiftExpectation, type TrackRecord } from '../domain/goals/expectation'
import type { LimiterAnswer } from '../domain/insights/limiters'
import { comparableKey, loadIncreasesDifficulty } from '../domain/lifts/comparable'
import type { PlanChange } from '../domain/planner/changes'
import { activeElapsedSec } from '../domain/session/state'
import { decideWeek, onTrial, type WeeklyDecision } from '../domain/review/decide'
import { newBests, weekFacts, type WeekFacts, type WeekSet } from '../domain/review/week'
import { decisionWords } from '../domain/review/words'
import { addDays, dayNumber, type LocalDate } from '../domain/time/time'
import { changeReviews, type DueReview } from './changeReviews'
import { useDb, useProfile, useSetting } from './db-context'
import { useDashboard } from './useDashboard'
import { useLimiters } from './useLimiters'
import { usePlanChanges } from './usePlanChanges'
import type { PlannerState } from './usePlanner'
import { usePlateau, type PlateauState } from './usePlateau'

export interface WeeklyReviewSources {
  profile: Profile
  dash: Dashboard
  planner: PlannerState
  plateau: PlateauState
  /** The ranked answer, with only what may be part of this review. */
  answer: LimiterAnswer
  changes: readonly PlanChange[]
  log: WeekLog
}

export interface WeeklyReview {
  asOf: LocalDate
  week: WeekFacts
  /** The log holds at least one workout. */
  started: boolean
  /** The week has a workout to look back on. */
  ready: boolean
  decision: WeeklyDecision
  title: string
  text: string
  /** The change that is due, when it is judged by the log. Focuses and experiments have their own page. */
  due: DueReview | null
  answer: LimiterAnswer
  /** Each lift today against what the log four weeks ago gave reason to expect. */
  checks: LiftCheck[]
  record: TrackRecord | null
  /** Workouts done and planned in the last four full weeks. */
  attendance: { done: number; planned: number } | null
  /** Changes that are being tried. */
  running: PlanChange[]
  ahead: {
    nextDay: string | null
    /** First day of the plan's next lighter week, when it is within four weeks. */
    lighterFrom: LocalDate | null
    expected: LiftExpectation[]
  }
}

export const workoutsPerWeek = (planner: Pick<PlannerState, 'review'>, profile: Pick<Profile, 'trainingDaysPerWeek'>): number | null => planner.review?.target ?? profile.trainingDaysPerWeek

const weekSet = (s: SetLog): WeekSet => {
  const ex = getExercise(s.exerciseId)
  return { id: s.id, exerciseId: s.exerciseId, sessionId: s.sessionId, key: ex ? comparableKey(ex, s) : s.exerciseId, loadKg: s.loadKg, reps: s.reps, completed: s.completed, setType: s.setType, completedAt: s.completedAt, loadIncreasesDifficulty: loadIncreasesDifficulty(s.loadConvention) }
}

/** Pure: what the lifts were expected to do is judged with today's body weight and the athlete's own level. */
export const expectationInput = (profile: Pick<Profile, 'dotsCategory' | 'experience'>, dash: Pick<Dashboard, 'lifts' | 'body'>): ExpectationInput => ({ lifts: dash.lifts, bodyKg: dash.body.currentKg, category: profile.dotsCategory, experience: profile.experience })

/** The first day of the next lighter week, from the plan's own four-week rhythm. */
function nextLighterWeek({ program, review }: Pick<PlannerState, 'program' | 'review'>, asOf: LocalDate): LocalDate | null {
  if (!program || !review || review.phase === 'review') return null
  const from = addDays(program.startedOn, 7 * (review.weekIndex + 4 - review.blockWeek))
  return dayNumber(from) - dayNumber(asOf) <= CHECK_DAYS ? from : null
}

export function weeklyReview({ profile, dash, planner, plateau, answer, changes, log }: WeeklyReviewSources): WeeklyReview {
  const { asOf } = dash
  const perWeek = workoutsPerWeek(planner, profile)
  const since = planner.program?.startedOn ?? dash.weeks[0]?.start ?? null
  const week = weekFacts({
    week: log.week,
    workouts: log.sessions.map((s) => ({ id: s.id, title: s.title, localDate: s.localDate, minutes: s.endedAt === null ? null : Math.round(activeElapsedSec(s.startedAt, s.pauses, s.endedAt, s.endedAt) / 60) })),
    target: perWeek !== null && since !== null ? { perWeek, since } : null,
    usualMin: planner.program?.minutesPerSession ?? profile.sessionMinutes,
    weeks: dash.weeks,
    lighterWeeks: plateau.lighterWeeks,
    bests: newBests(log.sets.map(weekSet), log.earlier.map(weekSet), (id) => getExercise(id)?.liftGroup ?? null),
  })
  const decision = decideWeek({ answer, changes, asOf })
  const { title, text } = decisionWords(decision, answer)
  const lifts = expectationInput(profile, dash)
  const full = planner.review?.adherence ?? []
  return {
    asOf,
    week,
    started: dash.totalSessions > 0,
    ready: week.workouts.length > 0,
    decision,
    title,
    text,
    due: decision.kind === 'review' ? (changeReviews(planner, plateau, dash, profile.unitSystem).find((d) => d.id === decision.change.id) ?? null) : null,
    answer,
    checks: checkLifts(lifts, asOf),
    record: trackRecord(lifts, asOf),
    attendance: full.length ? { done: full.reduce((t, w) => t + w.done, 0), planned: full.reduce((t, w) => t + w.target, 0) } : null,
    running: onTrial(changes),
    ahead: { nextDay: planner.review?.nextDay.label ?? null, lighterFrom: nextLighterWeek(planner, asOf), expected: expectAt(lifts, asOf) },
  }
}

export interface WeeklyReviewState {
  review: WeeklyReview
  /** Ready, and not opened yet. */
  unread: boolean
  markSeen: () => void
}

/** The review for the plan on screen. Null while loading. */
export function useWeeklyReview(planner: PlannerState | null): WeeklyReviewState | null {
  const { db } = useDb()
  const profile = useProfile()
  const dash = useDashboard()
  const plateau = usePlateau()
  const answer = useLimiters(planner)
  const changes = usePlanChanges(planner?.editEffects)
  const [seen, setSeen] = useSetting(SETTINGS.weeklyReviewSeen)
  const asOf = dash?.asOf
  const perWeek = planner && profile ? workoutsPerWeek(planner, profile) : null
  const log = useLiveQuery(() => (asOf ? loadWeekLog(db, asOf, perWeek) : undefined), [db, asOf, perWeek])
  const review = useMemo(() => (profile && dash && planner && plateau && answer && changes && log ? weeklyReview({ profile, dash, planner, plateau, answer, changes, log }) : null), [profile, dash, planner, plateau, answer, changes, log])
  return useMemo(() => {
    if (!review) return null
    const { start } = review.week
    const unread = review.ready && (seen === null || seen < start)
    return { review, unread, markSeen: () => void (unread && setSeen(start)) }
  }, [review, seen, setSeen])
}

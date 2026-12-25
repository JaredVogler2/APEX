import { useDeferredValue, useMemo } from 'react'
import type { Profile } from '../data/records'
import { activeEdits, declinedKeys, isKeptEdit, settledKeys } from '../data/repositories/planEdits'
import { SETTINGS } from '../data/settings'
import type { Dashboard } from '../domain/analytics/dashboard'
import { findLimiters, withoutWeight, type LimiterAnswer } from '../domain/insights/limiters'
import { levelOf } from '../domain/planner/templates'
import { shareableReport } from '../domain/plateau/report'
import type { EpochMs } from '../domain/time/time'
import { formatEstimate, formatMass, formatToGo, formatTrend } from '../domain/units/mass'
import { useProfile, useSetting } from './db-context'
import { useDashboard } from './useDashboard'
import { useNow } from './useNow'
import type { PlannerState } from './usePlanner'
import { usePlateau, type PlateauState } from './usePlateau'
import { useResilience, type ResilienceState } from './useResilience'

/** Answers put aside share one setting with the coach's suggestions. */
export const limiterHideKey = (key: string) => `limiter:${key}`

export interface LimiterSources {
  profile: Pick<Profile, 'experience' | 'trainingDaysPerWeek' | 'unitSystem'>
  dash: Dashboard
  resilience: Pick<ResilienceState, 'constraints' | 'symptoms'>
  plateau: Omit<PlateauState, 'asOf'>
  planner: PlannerState
  /** What the athlete wants their body weight to do; null without a fueling goal. */
  weightGoal: 'lose' | 'maintain' | 'gain' | null
  /** Until when each answer is put aside. */
  hidden: Readonly<Record<string, EpochMs>>
  now: EpochMs
}

/** What may be part of the answer. On this device, everything; for an AI provider, what the athlete allows. */
export type LimiterShare = Record<'recovery' | 'profile' | 'nutrition', boolean>
const ALL: LimiterShare = { recovery: true, profile: true, nutrition: true }

/** Pure: the ranked answer from what the other screens already work out. `limit` asks for more findings than the screens show. */
export function limiterAnswer({ profile, dash, resilience, plateau, planner, weightGoal, hidden, now }: LimiterSources, share = ALL, limit?: number): LimiterAnswer {
  const { program } = planner
  const unit = profile.unitSystem
  return findLimiters({
    asOf: dash.asOf,
    dash,
    reports: share.recovery && share.profile ? plateau.reports : plateau.reports.map((r) => shareableReport(r, share)),
    safety: resilience.constraints,
    symptoms: resilience.symptoms,
    comparisons: planner.comparisons,
    sides: planner.sides,
    investigation: planner.investigation,
    plan: {
      level: levelOf(profile.experience),
      templateId: planner.baseTemplate.id,
      daysPerWeek: program?.daysPerWeek ?? profile.trainingDaysPerWeek,
      startedOn: program?.startedOn ?? null,
      lighterNow: planner.review?.phase === 'review',
    },
    context: planner.planContext,
    running: new Set(activeEdits(planner.planEdits).flatMap((e) => (e.suggestionKey && !isKeptEdit(e) ? [e.suggestionKey] : []))),
    interventions: share.profile ? plateau.interventions : withoutWeight(plateau.interventions),
    lighterWeeks: plateau.lighterWeeks,
    weight: { goal: share.nutrition ? weightGoal : null, pctPerWeek: share.profile ? plateau.weightPctPerWeek : null },
    withoutPain: !share.recovery,
    focusRegion: planner.goalFocus?.region ?? null,
    declined: settledKeys(planner.planEdits, dash.asOf),
    turnedDown: declinedKeys(planner.planEdits, dash.asOf),
    hidden: new Set(Object.entries(hidden).flatMap(([key, until]) => (until > now && key.startsWith(limiterHideKey('')) ? [key.slice(limiterHideKey('').length)] : []))),
    formatMax: (kg) => formatEstimate(kg, unit),
    formatToGo: (kg) => formatToGo(kg, unit),
    formatGain: (kg) => (kg > 0 && formatTrend(kg, unit) !== 'steady' ? `${formatMass(kg, unit)} a week` : null),
  }, limit)
}

/**
 * "What's holding me back?" for the plan on screen. It tries many changes on a normal week, so it is
 * worked out right after the rest of the screen has appeared.
 */
export function useLimiters(plan: PlannerState | null): LimiterAnswer | null {
  const planner = useDeferredValue(plan, null)
  const profile = useProfile()
  const dash = useDashboard()
  const resilience = useResilience()
  const plateau = usePlateau()
  const [hidden] = useSetting(SETTINGS.suggestionsHidden)
  const [fueling] = useSetting(SETTINGS.fuelingGoal)
  const weightGoal = fueling?.mode ?? null
  const now = useNow(60_000)
  return useMemo(
    () => (profile && dash && resilience && plateau && planner ? limiterAnswer({ profile, dash, resilience, plateau, planner, weightGoal, hidden, now }) : null),
    [profile, dash, resilience, plateau, planner, weightGoal, hidden, now],
  )
}

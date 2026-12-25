import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { Goal, Profile } from '../data/records'
import { listGoals } from '../data/repositories/profile'
import { SETTINGS } from '../data/settings'
import type { Dashboard } from '../domain/analytics/dashboard'
import { goalBoard, strengthLevel, type GoalView } from '../domain/goals/board'
import { goalIdeas, settledAreas, type GoalIdea } from '../domain/goals/ideas'
import { typicalYear } from '../domain/strength/typicalGains'
import { currentTimeZone, dayNumber, weekStart } from '../domain/time/time'
import type { MassUnit } from '../domain/units/mass'
import { useDb, useProfile, useSetting } from './db-context'
import { useDashboard } from './useDashboard'
import { useNow } from './useNow'
import type { PlannerState } from './usePlanner'
import { usePlateau, type PlateauState } from './usePlateau'
import { useResilience, type ResilienceState } from './useResilience'

export interface GoalSources {
  profile: Pick<Profile, 'experience' | 'dotsCategory'>
  dash: Dashboard
  plateau: Pick<PlateauState, 'reports'> | null
  goals: readonly Goal[]
  /** For what a normal week holds. Null leaves that part out. */
  planner: PlannerState | null
  tz: string
}

export const levelNow = ({ profile, dash }: Pick<GoalSources, 'profile' | 'dash'>) =>
  strengthLevel({ lifts: dash.lifts, bodyKg: dash.body.currentKg, category: profile.dotsCategory, experience: profile.experience })

/** Pure: where every active goal stands, from what the other screens already work out. */
export function goalViews({ profile, dash, plateau, goals, planner, tz }: GoalSources): GoalView[] {
  const active = goals.filter((g) => g.status === 'active')
  if (!active.length) return []
  const c = planner?.planContext()
  return goalBoard({
    goals: active,
    dash,
    tz,
    level: levelNow({ profile, dash }),
    stalled: (plateau?.reports ?? []).filter((r) => r.analysis.status === 'plateau' || r.analysis.status === 'regression').map((r) => r.lift),
    plan: c ? { input: c.input, week: c.week } : null,
  })
}

/** Goals that were put aside share one setting with the coach's suggestions. */
export const ideaHideKey = (key: string) => `goal-idea:${key}`

/** Pure: goals worth setting next. */
export function ideasFor({ profile, dash, planner, res, views, unit }: Pick<GoalSources, 'profile' | 'dash' | 'planner'> & { res: Pick<ResilienceState, 'symptoms' | 'constraints'>; views: readonly GoalView[]; unit: MassUnit }): GoalIdea[] {
  const level = levelNow({ profile, dash })
  const review = planner?.review
  const monday = dayNumber(weekStart(dash.asOf))
  return goalIdeas({
    asOf: dash.asOf,
    unit,
    views,
    lifts: dash.lifts,
    typical: (lift) => typicalYear(level, lift),
    trained: planner ? { planned: planner.template.days.length, weeks: (review?.adherence ?? []).filter((w) => dayNumber(w.weekStart) < monday).slice(-4).map((w) => w.done) } : null,
    settled: settledAreas(res.symptoms, res.constraints, dash.asOf),
  })
}

/** The goals themselves, without working out where they stand. Undefined while loading. */
export function useActiveGoals(): Goal[] | undefined {
  const { db } = useDb()
  return useLiveQuery(async () => (await listGoals(db)).filter((g) => g.status === 'active'), [db])
}

export interface GoalsState {
  views: GoalView[]
  /** Finished goals, the newest first. */
  reached: Goal[]
  ideas: GoalIdea[]
}

/** Where every goal stands, on the plan on screen. Null while loading. */
export function useGoals(planner: PlannerState | null): GoalsState | null {
  const { db } = useDb()
  const profile = useProfile()
  const dash = useDashboard()
  const plateau = usePlateau()
  const res = useResilience()
  const [hidden] = useSetting(SETTINGS.suggestionsHidden)
  const now = useNow(60_000)
  const goals = useLiveQuery(() => listGoals(db), [db])
  const views = useMemo(() => (profile && dash && goals ? goalViews({ profile, dash, plateau, goals, planner, tz: currentTimeZone() }) : null), [profile, dash, plateau, goals, planner])
  const ideas = useMemo(() => (profile && dash && res && views ? ideasFor({ profile, dash, planner, res, views, unit: profile.unitSystem }) : []), [profile, dash, planner, res, views])
  return useMemo(
    () =>
      views && goals
        ? {
            views,
            reached: goals.filter((g) => g.status === 'achieved').sort((a, b) => b.updatedAt - a.updatedAt),
            ideas: ideas.filter((i) => (hidden[ideaHideKey(i.key)] ?? 0) <= now),
          }
        : null,
    [views, goals, ideas, hidden, now],
  )
}

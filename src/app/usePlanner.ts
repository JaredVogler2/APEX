import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from './db-context'
import { useCatalog, useEquipment } from './useCatalog'
import { useDashboard } from './useDashboard'
import { useResilience } from './useResilience'
import { listInterventions } from '../data/repositories/interventions'
import { listBaselines, standardFor } from '../data/repositories/profile'
import { getActiveProgram, listPrograms } from '../data/repositories/programs'
import { getSetting } from '../data/repositories/settings'
import { SETTINGS, type GoalFocus } from '../data/settings'
import type {
  Baseline,
  Equipment,
  Intervention,
  Profile,
  Program,
  SessionRecord,
  SetLog,
} from '../data/records'
import type { Dashboard } from '../domain/analytics/dashboard'
import type { CatalogExercise } from '../domain/catalog/types'
import type { Inventory } from '../domain/catalog/graph'
import type { ResilienceState } from './useResilience'
import { getExercise } from '../domain/catalog/catalog'
import { comparableKey } from '../domain/lifts/comparable'
import { planSession, type PlannerInput, type SessionPlan } from '../domain/planner/generate'
import type { LastSet } from '../domain/planner/progression'
import {
  defaultTemplate,
  templateById,
  type LiftKey,
  type ProgramTemplate,
} from '../domain/planner/templates'
import { weekReview, type WeekReview } from '../domain/planner/weekly'
import { estimate1rm } from '../domain/strength/e1rm'
import { goalPriorities, type GoalPriority } from '../domain/strength/goalPriorities'
import { addDays, dayNumber } from '../domain/time/time'

const LB = 0.45359237

export interface PlannerState {
  program: Program | null
  programs: Program[]
  template: ProgramTemplate
  review: WeekReview | null
  goalFocus: GoalFocus | null
  suggestedGoalWork: GoalPriority | null
  autoGoalWork: boolean
  plan: SessionPlan
  input: PlannerInput
}

/** Everything the planner needs, assembled from local data; the plan itself is pure. */
export function usePlanner(opts: {
  dayKey: string | null
  budgetMin: number | null
  readiness: 'low' | 'normal'
}): PlannerState | null {
  const { db } = useDb()
  const profile = useProfile()
  const dash = useDashboard()
  const res = useResilience()
  const { exercises } = useCatalog()
  const { equipment, inventory } = useEquipment()
  const goalSettings = useLiveQuery(async () => {
    const [goalFocus, strengthBenchmarks, autoGoalWork] = await Promise.all([
      getSetting(db, SETTINGS.goalFocus),
      getSetting(db, SETTINGS.strengthBenchmarks),
      getSetting(db, SETTINGS.autoGoalWork),
    ])
    return { goalFocus, strengthBenchmarks, autoGoalWork }
  }, [db])
  const program = useLiveQuery(() => getActiveProgram(db), [db])
  const programs = useLiveQuery(() => listPrograms(db), [db])
  const baselines = useLiveQuery(() => listBaselines(db), [db])
  const interventions = useLiveQuery(() => listInterventions(db), [db])
  const asOf = dash?.asOf ?? null
  const recent = useLiveQuery(async () => {
    if (!asOf) return null
    const since = addDays(asOf, -84)
    const [sets, sessions] = await Promise.all([
      db.sets.where('localDate').aboveOrEqual(since).toArray(),
      db.sessions.where('localDate').aboveOrEqual(since).toArray(),
    ])
    return {
      sets: sets.filter((s) => s.deletedAt === null),
      sessions: sessions.filter((s) => s.deletedAt === null) as SessionRecord[],
    }
  }, [db, asOf])
  const programSessions = useLiveQuery(
    async () =>
      program ? (await db.sessions.toArray()).filter((s) => s.programId === program.id) : [],
    [db, program?.id],
  )

  return useMemo(() => {
    if (
      !profile ||
      !dash ||
      !res ||
      !goalSettings ||
      program === undefined ||
      !programs ||
      !baselines ||
      !interventions ||
      !recent ||
      !programSessions
    )
      return null
    return plannerState(
      {
        profile,
        dash,
        res,
        exercises,
        equipment,
        inventory,
        program,
        programs,
        baselines,
        interventions,
        ...goalSettings,
        recent,
        programSessions,
      },
      { dayKey: opts.dayKey, budgetMin: opts.budgetMin, readiness: opts.readiness },
    )
  }, [
    profile,
    dash,
    res,
    program,
    programs,
    baselines,
    interventions,
    goalSettings,
    recent,
    programSessions,
    exercises,
    equipment,
    inventory,
    opts.dayKey,
    opts.budgetMin,
    opts.readiness,
  ])
}

export interface PlannerSources {
  profile: Profile
  dash: Dashboard
  res: ResilienceState
  exercises: readonly CatalogExercise[]
  equipment: Equipment[] | undefined
  inventory: Inventory
  program: Program | null
  programs: Program[]
  baselines: Baseline[]
  interventions: Intervention[]
  goalFocus?: GoalFocus | null
  strengthBenchmarks: Record<string, number>
  autoGoalWork: boolean
  recent: { sets: SetLog[]; sessions: SessionRecord[] }
  programSessions: SessionRecord[]
}

/** Pure: the planner input and today's plan from local data (shared by the hook and the coach). */
export function plannerState(
  src: PlannerSources,
  opts: { dayKey: string | null; budgetMin: number | null; readiness: 'low' | 'normal' },
): PlannerState {
  const {
    profile,
    dash,
    res,
    exercises,
    equipment,
    inventory,
    program,
    programs,
    baselines,
    interventions,
    goalFocus,
    strengthBenchmarks,
    autoGoalWork,
    recent,
    programSessions,
  } = src
  const unit = profile.unitSystem
  const template =
    (program && templateById(program.templateId)) ||
    defaultTemplate(
      profile.experience === 'new' ? 'novice' : profile.experience,
      profile.trainingDaysPerWeek,
    )
  const review = program
    ? weekReview(template, program, programSessions as SessionRecord[], dash.asOf)
    : null
  const completed = new Set(
    recent.sessions.filter((s) => s.status === 'completed').map((s) => s.id),
  )
  const workSets = recent.sets.filter(
    (s) =>
      completed.has(s.sessionId) && s.setType !== 'warmup' && s.loadKg !== null && s.reps !== null,
  )
  const keyFor = (exerciseId: string) => {
    const ex = getExercise(exerciseId)
    if (!ex) return null
    const st = ex.liftGroup ? standardFor(ex.liftGroup, profile.liftStandards) : null
    return comparableKey(ex, { exerciseId, equipmentId: null, standard: st })
  }
  const comparable = (exerciseId: string) => {
    const ex = getExercise(exerciseId)
    const key = keyFor(exerciseId)
    return ex && key
      ? workSets
          .filter(
            (s) => s.exerciseId === exerciseId && (!ex.liftGroup || comparableKey(ex, s) === key),
          )
          .sort((a, b) => b.completedAt - a.completedAt)
      : []
  }
  const lastSet = (exerciseId: string, reps: number): LastSet | null => {
    const s = comparable(exerciseId).find(
      (x) => Math.abs((x.reps ?? 0) - reps) <= 1 || (x.planned?.targetReps ?? -1) === reps,
    )
    return s
      ? {
          loadKg: s.loadKg!,
          reps: s.reps!,
          rir: s.rir ?? (s.rpe !== null ? 10 - s.rpe : null),
          missed:
            !s.completed ||
            (s.failedReps ?? 0) > 0 ||
            (s.planned?.targetReps != null && s.reps! < s.planned.targetReps),
        }
      : null
  }
  const exerciseE1rm = (exerciseId: string) => {
    const cutoff = dayNumber(dash.asOf) - 56
    let best: number | null = null
    for (const s of comparable(exerciseId)) {
      if (dayNumber(s.localDate) < cutoff) continue
      const e = estimate1rm(s.loadKg!, s.reps!, 'epley', 15)
      if (e !== null && (best === null || e > best)) best = e
    }
    return best
  }
  const latestBaseline = (lift: LiftKey) => {
    const b = baselines
      .filter((x) => x.liftGroup === lift)
      .sort((x, y) => y.createdAt - x.createdAt)[0]
    return b ? { loadKg: b.loadKg, reps: b.reps } : null
  }
  const lifts: PlannerInput['lifts'] = {}
  for (const l of dash.lifts)
    lifts[l.lift] = {
      e1rmKg:
        l.latestE1rm !== null && l.bestE1rm84d !== null
          ? Math.min(l.latestE1rm, l.bestE1rm84d)
          : (l.latestE1rm ?? l.bestE1rm84d),
      baseline: latestBaseline(l.lift),
    }
  const recentHeavyLifts = dash.lifts
    .filter((l) => l.points.some((p) => dayNumber(dash.asOf) - dayNumber(p.localDate) <= 1))
    .map((l) => l.lift)
  const dayKey = opts.dayKey ?? review?.nextDay.key ?? template.days[0]!.key
  const activeGoalFocus =
    goalFocus && goalFocus.startedOn <= dash.asOf && dash.asOf < goalFocus.reviewOn ? goalFocus : null
  const suggestedGoalWork = goalFocus
    ? null
    : (goalPriorities(dash, strengthBenchmarks).priorities.find((p) => p.confidence === 'supported') ?? null)
  const input: PlannerInput = {
    template,
    dayKey,
    weekIndex: review?.weekIndex ?? 0,
    budgetMin: opts.budgetMin ?? program?.minutesPerSession ?? profile.sessionMinutes,
    pool: exercises,
    inventory: (equipment?.length ?? 0) > 0 ? inventory : null,
    constraints: res.constraints,
    exposure: res.exposure,
    lifts,
    lastSet,
    exerciseE1rm,
    incrementKg: (id) => {
      const ex = getExercise(id)
      const inc = ex?.increments?.[unit] ?? (unit === 'lb' ? 5 : 2.5)
      return unit === 'lb' ? inc * LB : inc
    },
    barKg: (id) =>
      getExercise(id)?.equipment.includes('barbell') ? (unit === 'lb' ? 45 * LB : 20) : null,
    interventions: interventions
      .filter((i) => i.status === 'active')
      .map((i) => ({ liftKey: i.liftKey, kind: i.kind, exerciseId: i.exerciseId })),
    ...(activeGoalFocus ? { goalFocus: activeGoalFocus } : {}),
    ...(autoGoalWork && suggestedGoalWork
      ? { autoGoalWork: {
          region: suggestedGoalWork.region,
          exerciseId: suggestedGoalWork.exerciseId,
          lifts: suggestedGoalWork.lifts,
        } }
      : {}),
    readiness: opts.readiness,
    recentHeavyLifts,
  }
  return { program, programs, template, review, goalFocus: activeGoalFocus, suggestedGoalWork, autoGoalWork, plan: planSession(input), input }
}

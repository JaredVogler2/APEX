import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from './db-context'
import { useCatalog, useEquipment } from './useCatalog'
import { useDashboard } from './useDashboard'
import { useResilience } from './useResilience'
import { listPrefs } from '../data/repositories/exercises'
import { listInterventions } from '../data/repositories/interventions'
import { activeEdits, declinedKeys, listPlanEdits } from '../data/repositories/planEdits'
import { listBaselines, listGoals, standardFor } from '../data/repositories/profile'
import { getActiveProgram, listPrograms } from '../data/repositories/programs'
import { getSetting } from '../data/repositories/settings'
import { listTrainingFocuses } from '../data/repositories/trainingFocus'
import { loadRecentWork, RECENT_DAYS, type RecentWork } from '../data/recentWork'
import { SETTINGS } from '../data/settings'
import type {
  Baseline,
  Equipment,
  ExercisePref,
  Goal,
  Intervention,
  PlanEditRecord,
  Profile,
  Program,
  SessionRecord,
  SetLog,
  TrainingFocus,
} from '../data/records'
import type { Dashboard } from '../domain/analytics/dashboard'
import type { CatalogExercise } from '../domain/catalog/types'
import type { Inventory } from '../domain/catalog/graph'
import type { ResilienceState } from './useResilience'
import { getExercise, liftFamily } from '../domain/catalog/catalog'
import { hasMuscleGoal, leftAsIs, planWishes } from '../domain/goals/plan'
import { comparableKey } from '../domain/lifts/comparable'
import { dueReviews, inEffect, type ChangeReview, type MeasureSources } from '../domain/planner/changes'
import { applyEdits, type EditEffect, type PlanEdit } from '../domain/planner/edits'
import { canTrain, checkOffer, type CheckOffer, type PlanContext } from '../domain/planner/fixes'
import { estimateWorkouts } from '../domain/strength/estimate'
import { compareLifts, nextCheck, type CompareInput, type LiftCheck, type LiftComparison, type LiftEvidence } from '../domain/strength/ratios'
import { currentGap, sideGaps, type SideGap } from '../domain/strength/sideBalance'
import { planSession, type PlannerInput, type SessionPlan } from '../domain/planner/generate'
import { trainingHistory, type TrainingHistory } from '../domain/planner/history'
import { COMPETITION } from '../domain/planner/prescribe'
import { checkKey, regionKey } from '../domain/planner/suggest'
import {
  defaultTemplate,
  levelOf,
  templateById,
  type LiftKey,
  type ProgramTemplate,
} from '../domain/planner/templates'
import { TENDON_LIFTS, tendonKey, tendonLog } from '../domain/planner/tendon'
import { planTendonWork } from '../domain/planner/tendonWeek'
import { doneLately, lastTimes, plannedWeek, weekContext } from '../domain/planner/week'
import { nextPlanDay, weekReview, type WeekReview } from '../domain/planner/weekly'
import { targetedDaysPerWeek } from '../domain/resilience/targets'
import { trainingFocusDose } from '../domain/strength/focusReview'
import { goalPriorities, weaknessEvidenceIsFresh, type GoalPriority } from '../domain/strength/goalPriorities'
import { investigateWeaknesses, type WeaknessInvestigation } from '../domain/strength/weaknessInvestigation'
import { addDays, dayNumber, isoWeekKey, type LocalDate } from '../domain/time/time'
import { pacedWorkouts, realPace, type Pace } from '../domain/timing/pace'
import type { TissueId } from '../domain/body/regions'
import { formatEstimate, formatMass } from '../domain/units/mass'

const LB = 0.45359237

export interface PlannerState {
  program: Program | null
  programs: Program[]
  /** The athlete's active goals, in their order. */
  goals: Goal[]
  /** The plan as published, and the athlete's own version of it with their changes applied. */
  baseTemplate: ProgramTemplate
  template: ProgramTemplate
  /** Every stored plan change, and what each active one does to this plan. */
  planEdits: PlanEditRecord[]
  editEffects: EditEffect[]
  /** Changes that are due for a look, with what they did. */
  dueReviews: ChangeReview<PlanEditRecord>[]
  /** Where the numbers a change is judged by stand today. */
  measure: MeasureSources
  review: WeekReview | null
  goalFocus: TrainingFocus | null
  maintenanceFocus: TrainingFocus | null
  goalCandidates: GoalPriority[]
  investigation: WeaknessInvestigation
  suggestedGoalWork: GoalPriority | null
  autoGoalWork: boolean
  /** Optional work goes to the muscles the week leaves short. */
  autoBalance: boolean
  /** How long the athlete's own workouts take; null with too few of them. Used when `usePace` is on. */
  pace: Pace | null
  usePace: boolean
  /** Left against right on one-sided exercises, the biggest gap first. */
  sides: SideGap[]
  /** How the lifts compare with each other: weak spots that were always there. */
  comparisons: LiftComparison[]
  /** The lift worth a short test next, to compare it with the others. */
  nextTest: LiftCheck | null
  /** That test in today's workout, when it fits. */
  test: CheckOffer | null
  plan: SessionPlan
  input: PlannerInput
  /** A normal week of this plan. Worked out the first time it is asked for. */
  planContext: () => PlanContext
}

function once<T>(make: () => T): () => T {
  let made: { value: T } | null = null
  return () => (made ??= { value: make() }).value
}

/** Everything the planner needs, assembled from local data; the plan itself is pure. */
export function usePlanner(opts: {
  dayKey: string | null
  budgetMin: number | null
  readiness: 'low' | 'normal'
  /** Changes for today's workout only. Pass a stable array. */
  todayEdits?: readonly PlanEdit[]
}): PlannerState | null {
  const { db } = useDb()
  const profile = useProfile()
  const dash = useDashboard()
  const res = useResilience()
  const { exercises } = useCatalog()
  const { equipment, inventory } = useEquipment()
  const goalSettings = useLiveQuery(async () => {
    const [focuses, goals, strengthBenchmarks, autoGoalWork, autoBalance, usePace] = await Promise.all([
      listTrainingFocuses(db),
      listGoals(db),
      getSetting(db, SETTINGS.strengthBenchmarks),
      getSetting(db, SETTINGS.autoGoalWork),
      getSetting(db, SETTINGS.autoBalance),
      getSetting(db, SETTINGS.realPace),
    ])
    return {
      goalFocus: focuses.find((focus) => focus.status !== 'closed'),
      closedGoalFocuses: focuses.filter((focus) => focus.status === 'closed'),
      goals,
      strengthBenchmarks,
      autoGoalWork,
      autoBalance,
      usePace,
    }
  }, [db])
  const program = useLiveQuery(() => getActiveProgram(db), [db])
  const programs = useLiveQuery(() => listPrograms(db), [db])
  const baselines = useLiveQuery(() => listBaselines(db), [db])
  const interventions = useLiveQuery(() => listInterventions(db), [db])
  const planEdits = useLiveQuery(() => listPlanEdits(db), [db])
  const prefs = useLiveQuery(() => listPrefs(db), [db])
  const asOf = dash?.asOf ?? null
  const recent = useLiveQuery(
    () => (asOf ? loadRecentWork(db, asOf, goalSettings?.goalFocus?.id) : null),
    [db, asOf, goalSettings?.goalFocus?.id],
  )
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
      !planEdits ||
      !prefs ||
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
        planEdits,
        prefs,
        ...goalSettings,
        recent,
        programSessions,
      },
      { dayKey: opts.dayKey, budgetMin: opts.budgetMin, readiness: opts.readiness, todayEdits: opts.todayEdits },
    )
  }, [
    profile,
    dash,
    res,
    program,
    programs,
    baselines,
    interventions,
    planEdits,
    prefs,
    goalSettings,
    recent,
    programSessions,
    exercises,
    equipment,
    inventory,
    opts.dayKey,
    opts.budgetMin,
    opts.readiness,
    opts.todayEdits,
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
  planEdits?: PlanEditRecord[]
  prefs?: ExercisePref[]
  goals?: Goal[]
  goalFocus?: TrainingFocus | null
  closedGoalFocuses?: TrainingFocus[]
  strengthBenchmarks: Record<string, number>
  autoGoalWork: boolean
  autoBalance?: boolean
  usePace?: boolean
  recent: RecentWork
  programSessions: SessionRecord[]
}

function focusSessionsThisWeek(recent: PlannerSources['recent'], focus: TrainingFocus, date: LocalDate) {
  const week = isoWeekKey(date)
  return trainingFocusDose({
    focus,
    asOf: date,
    sessions: recent.sessions.filter((session) => isoWeekKey(session.localDate) === week),
    slots: recent.focusSlots ?? [],
    sets: recent.sets,
  }).completedSessions
}

/** Pure: the planner input and today's plan from local data (shared by the hook and the coach). */
export function plannerState(
  src: PlannerSources,
  opts: { dayKey: string | null; budgetMin: number | null; readiness: 'low' | 'normal'; todayEdits?: readonly PlanEdit[] },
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
    planEdits = [],
    prefs = [],
    goals = [],
    goalFocus,
    closedGoalFocuses,
    strengthBenchmarks,
    autoGoalWork,
    autoBalance = true,
    usePace = true,
    recent,
    programSessions,
  } = src
  const unit = profile.unitSystem
  const baseTemplate =
    (program && templateById(program.templateId)) ||
    defaultTemplate(levelOf(profile.experience), profile.trainingDaysPerWeek)
  const exerciseOf = (id: string) => exercises.find((e) => e.id === id)
  const own = applyEdits(baseTemplate, activeEdits(planEdits), exerciseOf)
  const template = own.template
  const review = program
    ? weekReview(template, program, programSessions as SessionRecord[], dash.asOf)
    : null
  const completed = new Set(
    recent.sessions.filter((s) => s.status === 'completed').map((s) => s.id),
  )
  const keyFor = (exerciseId: string) => {
    const ex = getExercise(exerciseId)
    if (!ex) return null
    const st = ex.liftGroup ? standardFor(ex.liftGroup, profile.liftStandards) : null
    return comparableKey(ex, { exerciseId, equipmentId: null, standard: st })
  }
  const done = recent.sets.filter((s) => completed.has(s.sessionId))
  // Competition lifts compare only sets done to the athlete's own standard (touch-and-go vs paused).
  const history = trainingHistory(
    done,
    dash.asOf,
    (s) => {
      const ex = getExercise(s.exerciseId)
      return !ex?.liftGroup || comparableKey(ex, s as SetLog) === keyFor(s.exerciseId)
    },
  )
  const latestBaseline = (lift: LiftKey) => {
    const b = baselines.filter((x) => x.liftGroup === lift).sort((x, y) => y.createdAt - x.createdAt)[0]
    return b ? { loadKg: b.loadKg, reps: b.reps } : null
  }
  const lifts: PlannerInput['lifts'] = {}
  for (const l of dash.lifts)
    lifts[l.lift] = {
      // The number every screen shows. Only a deadlift trained in both styles can differ, because the
      // plan needs the max of the style it prescribes. A set typed in at setup stays a baseline.
      e1rmKg: history.estimateKg(COMPETITION[l.lift]) ?? (l.now?.from === 'log' ? l.now.kg : null),
      baseline: latestBaseline(l.lift),
    }
  // The log the plan works from goes back twelve weeks. A lift left for longer than that still says when
  // it was last trained, and a set typed in at setup when it was done.
  const lastDone = (lift: string | null) => {
    const l = dash.lifts.find((x) => x.lift === lift)
    const on = l?.points.findLast((p) => p.localDate <= dash.asOf)?.localDate ?? l?.now?.on
    return on === undefined ? null : Math.max(0, dayNumber(dash.asOf) - dayNumber(on))
  }
  const daysSinceTrained: TrainingHistory['daysSinceTrained'] = (id, side) => history.daysSinceTrained(id, side) ?? lastDone(liftFamily(id))
  const recentHeavyLifts = dash.lifts
    .filter((l) => l.points.some((p) => dayNumber(dash.asOf) - dayNumber(p.localDate) <= 1))
    .map((l) => l.lift)
  // Without a weekly plan, still move through the suggested days instead of repeating the first one.
  const dayKey =
    template.days.find((d) => d.key === opts.dayKey)?.key ??
    review?.nextDay.key ??
    nextPlanDay(template, recent.sessions.filter((s) => s.programId === null)).key
  const activeGoalFocus =
    goalFocus?.status === 'active' &&
    goalFocus.startedOn <= dash.asOf &&
    dash.asOf < goalFocus.reviewOn
      ? goalFocus
      : null
  const goalCandidates = goalPriorities(dash, strengthBenchmarks).priorities.filter((priority) => {
    const closed = closedGoalFocuses?.find((focus) =>
      focus.region === priority.region && focus.exerciseId === priority.exerciseId,
    )
    return !closed?.endedOn || weaknessEvidenceIsFresh(priority, closed.endedOn, dash)
  })
  const investigation = investigateWeaknesses(dash, strengthBenchmarks, [
    ...(goalFocus ? [goalFocus] : []),
    ...(closedGoalFocuses ?? []),
  ])
  const suggestedGoalWork = goalFocus
    ? null
    : (goalCandidates.find((priority) => priority.confidence === 'supported') ?? null)
  const maintenanceFocus = goalFocus || (autoGoalWork && suggestedGoalWork)
    ? null
    : closedGoalFocuses?.find((focus) => {
        const review = focus.reviews.at(-1)
        return review?.action === 'maintenance' && !!review.nextReviewOn && dash.asOf < review.nextReviewOn
      }) ?? null
  const maintenanceThisWeek = maintenanceFocus && recent.sets.some((set) =>
    completed.has(set.sessionId) && set.completed && set.setType !== 'warmup' &&
    set.exerciseId === maintenanceFocus.exerciseId &&
    set.localDate <= dash.asOf && isoWeekKey(set.localDate) === isoWeekKey(dash.asOf),
  )
  const today = (opts.todayEdits ?? []).filter((e) => !e.dayKey || e.dayKey === dayKey).map((e) => ({ ...e, id: undefined, dayKey, templateId: null }))
  const prefIds = (key: 'hidden' | 'favorite') => prefs.filter((p) => p[key]).map((p) => p.id)
  const declined = declinedKeys(planEdits, dash.asOf)
  const active = goals.filter((g) => g.status === 'active')
  const wishes = planWishes(active)
  const usualMin = program?.minutesPerSession ?? profile.sessionMinutes
  const activeCheck = activeGoalFocus?.investigation?.stage === 'check' ? activeGoalFocus.investigation : null
  const pace = realPace(pacedWorkouts(recent.sessions, dash.asOf), recent.sets, recent.slots, exerciseOf)
  const input: PlannerInput = {
    template: applyEdits(template, today, exerciseOf).template,
    dayKey,
    weekIndex: review?.weekIndex ?? 0,
    budgetMin: opts.budgetMin ?? usualMin,
    pool: exercises,
    inventory: (equipment?.length ?? 0) > 0 ? inventory : null,
    constraints: res.constraints,
    exposure: res.exposure,
    lifts,
    ...history.plannerFields,
    daysSinceTrained,
    incrementKg: (id) => {
      const ex = getExercise(id)
      const inc = ex?.increments?.[unit] ?? (unit === 'lb' ? 5 : 2.5)
      return unit === 'lb' ? inc * LB : inc
    },
    barKg: (id) =>
      getExercise(id)?.equipment.includes('barbell') ? (unit === 'lb' ? 45 * LB : 20) : null,
    interventions: interventions
      .filter((i) => i.status === 'active' && inEffect(i, dash.asOf))
      .map((i) => ({ liftKey: i.liftKey, kind: i.kind, exerciseId: i.exerciseId, ...(i.dayKey ? { dayKey: i.dayKey } : {}) })),
    ...(activeGoalFocus ? {
      goalFocus: {
        region: activeGoalFocus.region,
        exerciseId: activeGoalFocus.exerciseId,
        focusId: activeGoalFocus.id,
        focusTrial: activeGoalFocus.trialNumber,
        setsPerSession: activeGoalFocus.dose.setsPerSession,
        weeklyDoseReached:
          focusSessionsThisWeek(recent, activeGoalFocus, dash.asOf) >= activeGoalFocus.dose.sessionsPerWeek,
        ...(activeCheck ? { check: {
          title: activeCheck.title,
          instructions: activeCheck.instructions,
        } } : {}),
      },
    } : {}),
    ...(maintenanceFocus
      ? { autoGoalWork: {
          region: maintenanceFocus.region,
          exerciseId: maintenanceFocus.exerciseId,
          lifts: maintenanceFocus.lifts ?? [],
          maintenance: true,
          weeklyDoseReached: maintenanceThisWeek === true,
        } }
      : autoGoalWork && suggestedGoalWork
      ? { autoGoalWork: {
          region: suggestedGoalWork.region,
          exerciseId: suggestedGoalWork.exerciseId,
          lifts: suggestedGoalWork.lifts,
        } }
      : {}),
    avoid: new Set(prefIds('hidden')),
    prefer: new Set(prefIds('favorite')),
    skip: new Set(today.flatMap((e) => (e.kind === 'remove' || e.kind === 'swap' ? [e.exerciseId] : e.insteadOf ? [e.insteadOf] : []))),
    readiness: opts.readiness,
    recentHeavyLifts,
    leaveAsIs: leftAsIs((r) => declined.has(regionKey(r)), wishes),
    ...(hasMuscleGoal(wishes) ? { moreFor: wishes.muscles } : {}),
    ...(autoBalance ? {} : { goalsOnly: true }),
    ...(usePace && pace && pace.factor !== 1 ? { timeModel: { pace: pace.factor } } : {}),
  }
  // A day counts as done when it was trained under this plan (or, without one, the suggested days).
  const dayOf = new Map(recent.sessions.flatMap((s) => (s.dayKey && (s.programId ?? null) === (program?.id ?? null) ? [[s.id, s.dayKey] as const] : [])))
  const lately = doneLately(done, { asOf: dash.asOf, dayOf: (id) => dayOf.get(id) ?? null, exerciseOf })
  input.lastTimes = lastTimes(done, (id) => dayOf.get(id) ?? null)
  const began = done.length ? Math.max(...done.map((s) => dayNumber(dash.asOf) - dayNumber(s.localDate))) : null
  if (began !== null) input.waited = Object.fromEntries((Object.entries(COMPETITION) as [LiftKey, string][]).map(([lift, id]) => [lift, history.daysSinceTrained(id) ?? began]))
  input.tendon = {
    ...planTendonWork({ ...input, template }, usualMin, { declined: new Set(TENDON_LIFTS.filter((l) => declined.has(tendonKey(l)) && !wishes.tendons.has(l))), more: wishes.tendons }),
    log: tendonLog(done, { asOf: dash.asOf, trained: lately.days, exerciseOf }),
  }
  if (autoBalance || hasMuscleGoal(wishes)) input.week = weekContext({ ...input, template }, usualMin, lately)
  const measure: MeasureSources = {
    asOf: dash.asOf,
    weeks: dash.weeks,
    estimateKg: (id) => (Object.entries(COMPETITION) as [LiftKey, string][]).flatMap(([l, c]) => (c === id ? (lifts[l]?.e1rmKg ?? []) : []))[0] ?? input.exerciseE1rm(id),
    tendonSessions: (tissue, weeks) => targetedDaysPerWeek(done, getExercise, tissue as TissueId, weeks),
    sideGap: (id) => currentGap(done, getExercise, dash.asOf, id),
  }
  const due = dueReviews(planEdits, {
    asOf: dash.asOf,
    effects: own.effects,
    sets: done,
    from: addDays(dash.asOf, -RECENT_DAYS),
    measure,
    formatKg: (kg) => formatMass(kg, unit),
  })
  const plan = planSession(input)
  const evidence = (id: string): LiftEvidence | null => {
    const kg = history.estimateKg(id)
    return kg === null ? null : { kg, sessions: history.estimateSessions(id) }
  }
  /** The number every screen shows. One without a workout in eight weeks counts like one typed in. */
  const strength = (lift: LiftKey): LiftEvidence | null => {
    const l = dash.lifts.find((x) => x.lift === lift)
    if (!l?.now) return null
    const logged = l.now.from === 'log' && l.now.recent
    return { kg: l.now.kg, sessions: logged ? estimateWorkouts(l.points, dash.asOf).map((p) => ({ id: p.sessionId, on: p.localDate })) : [], ...(logged ? {} : { enteredOn: l.now.on }) }
  }
  const main: CompareInput['main'] = { squat: strength('squat'), bench: strength('bench'), deadlift: strength('deadlift') }
  const comparisons = compareLifts({ asOf: dash.asOf, sex: profile.dotsCategory, benchPaused: profile.liftStandards.benchPause === 'paused', main, support: evidence })
  // Tests are for later: in the first months every lift improves with practice. They wait for an
  // ordinary day, a "not now" holds for a week, and lifts that are already in the plan need none.
  const planned = new Set([...template.days.flatMap((d) => d.slots), ...plan.slots].map((s) => s.exerciseId))
  const notNow = planEdits.some((e) => e.status === 'rejected' && e.suggestionKey?.startsWith(checkKey('')) && dayNumber(dash.asOf) - dayNumber(e.endedOn ?? e.startedOn) < 7)
  const canTest = !notNow && !plan.slots.some((s) => s.scheme === 'check') && baseTemplate.level !== 'novice' && plan.phase === 'build' && plan.feasible && !plan.blocked && input.readiness === 'normal'
  const nextTest = canTest
    ? nextCheck(comparisons, {
        asOf: dash.asOf,
        main,
        liftsToday: new Set(plan.slots.flatMap((s) => (s.lift ? [s.lift] : []))),
        canDo: (id) => canTrain(exerciseOf(id), input) && !input.skip?.has(id) && !planned.has(id) && !declined.has(checkKey(id)),
      })
    : null
  const planContext = once((): PlanContext => {
    const base = { ...input, template, skip: undefined }
    return { input: base, usualMin, week: plannedWeek(base, usualMin), measure, formatKg: (kg) => formatEstimate(kg, unit) }
  })
  return { program, programs, goals: active, baseTemplate, template, planEdits, editEffects: own.effects, dueReviews: due, measure, review, goalFocus: goalFocus ?? null, maintenanceFocus, goalCandidates, investigation, suggestedGoalWork, autoGoalWork, autoBalance, pace, usePace, sides: sideGaps(done, getExercise, dash.asOf), comparisons, nextTest, test: nextTest && checkOffer(input, nextTest), plan, input, planContext }
}

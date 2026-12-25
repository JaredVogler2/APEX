/**
 * Builds the coach environment from the database on demand — fresh at every invocation — using
 * the same pure builders as the app's screens (dashboard, resilience, plateau, planner).
 */
import type { Consent } from '../ai/consent'
import { inventoryOf } from '../app/useCatalog'
import { loadFocusReviewSamples } from '../app/useTrainingFocus'
import { plannerState } from '../app/usePlanner'
import { plateauOnPlan, plateauState } from '../app/usePlateau'
import { resilienceState } from '../app/useResilience'
import { limiterAnswer, type LimiterShare } from '../app/useLimiters'
import { weeklyReview, workoutsPerWeek } from '../app/weeklyReview'
import { todayFrom } from '../app/useToday'
import { goalViews } from '../app/useGoals'
import { loadDashboardInput } from '../data/analyticsInput'
import type { ApexDB } from '../data/db'
import { loadRecentWork } from '../data/recentWork'
import { loadWeekLog } from '../data/weekLog'
import { listMemories } from '../data/repositories/coach'
import { listEquipment } from '../data/repositories/equipment'
import { listCustomExercises, listPrefs } from '../data/repositories/exercises'
import { listInterventions } from '../data/repositories/interventions'
import { listPlanEdits } from '../data/repositories/planEdits'
import { readFueling } from '../data/repositories/fueling'
import { getProfile, listBaselines, listGoals } from '../data/repositories/profile'
import { activeProgram, listPrograms } from '../data/repositories/programs'
import { readFeelings } from '../data/repositories/readiness'
import { listExperiments } from '../data/repositories/experiments'
import { getActiveSession } from '../data/repositories/sessions'
import { getSetting } from '../data/repositories/settings'
import { listTrainingFocuses } from '../data/repositories/trainingFocus'
import { listRestrictions, listSymptoms } from '../data/repositories/symptoms'
import type { SessionRecord, SetLog } from '../data/records'
import { planReadiness, SETTINGS } from '../data/settings'
import type { Dashboard } from '../domain/analytics/dashboard'
import { allExercises, setCustomExercises } from '../domain/catalog/catalog'
import type { CatalogExercise } from '../domain/catalog/types'
import { withoutWeight, type LimiterAnswer } from '../domain/insights/limiters'
import { planChanges } from '../domain/planner/changes'
import { reviewInvestigationCheck, reviewTrainingFocus, trainingFocusDose } from '../domain/strength/focusReview'
import { addDays } from '../domain/time/time'
import { computeDashboardAsync } from '../workers/analyticsClient'
import type { CoachData, CoachEnv } from './env'

const live = <T extends { deletedAt: number | null }>(xs: T[]) =>
  xs.filter((x) => x.deletedAt === null)

export function coachData(db: ApexDB): CoachData {
  return {
    session: (id) => db.sessions.get(id),
    async recentSessions(limit) {
      const all = live(
        await db.sessions
          .orderBy('startedAt')
          .reverse()
          .limit(limit * 3 + 10)
          .toArray(),
      )
      return all.filter((s) => s.status !== 'in-progress').slice(0, limit)
    },
    activeSession: () => getActiveSession(db),
    setsForSession: async (id) => live(await db.sets.where('sessionId').equals(id).toArray()),
    slotsForSession: async (id) =>
      live(await db.slots.where('sessionId').equals(id).toArray()).sort(
        (a, b) => a.order - b.order,
      ),
    sets: async (ids) => live((await db.sets.bulkGet([...ids])).filter((s): s is SetLog => !!s)),
    setsSince: async (date) => live(await db.sets.where('localDate').aboveOrEqual(date).toArray()),
  }
}

export async function buildCoachEnv(
  db: ApexDB,
  opts: { now: number; tz: string; consent: Consent; demo: boolean },
): Promise<CoachEnv> {
  const input = await loadDashboardInput(db, opts.now, opts.tz)
  const custom = await listCustomExercises(db, { includeDeleted: true })
  setCustomExercises(custom as unknown as CatalogExercise[])
  const dashboard: Dashboard = await computeDashboardAsync(input)
  const asOf = dashboard.asOf
  const [
    profile,
    equipment,
    programs,
    baselines,
    goals,
    interventions,
    symptoms,
    restrictions,
    memories,
    experiments,
    focuses,
    strengthBenchmarks,
    autoGoalWork,
    autoBalance,
    usePace,
    planEdits,
    prefs,
    storedToday,
    hidden,
  ] = await Promise.all([
    getProfile(db),
    listEquipment(db),
    listPrograms(db),
    listBaselines(db),
    listGoals(db),
    listInterventions(db),
    listSymptoms(db),
    listRestrictions(db),
    listMemories(db),
    listExperiments(db),
    listTrainingFocuses(db),
    getSetting(db, SETTINGS.strengthBenchmarks),
    getSetting(db, SETTINGS.autoGoalWork),
    getSetting(db, SETTINGS.autoBalance),
    getSetting(db, SETTINGS.realPace),
    listPlanEdits(db),
    listPrefs(db),
    getSetting(db, SETTINGS.today),
    getSetting(db, SETTINGS.suggestionsHidden),
  ])
  // The coach talks about the workout the athlete sees: their minutes, their day, their changes.
  const today = todayFrom(storedToday, asOf)
  const goalFocus = focuses.find((focus) => focus.status !== 'closed')
  const reviewDue = !!goalFocus && asOf >= goalFocus.reviewOn
  const [sets70, sessions7, recent, focusSamples, fueling, feelings] = await Promise.all([
    db.sets.where('localDate').aboveOrEqual(addDays(asOf, -70)).toArray(),
    db.sessions.where('localDate').aboveOrEqual(addDays(asOf, -7)).toArray(),
    loadRecentWork(db, asOf, goalFocus?.id),
    goalFocus ? loadFocusReviewSamples(db, goalFocus, asOf, reviewDue) : null,
    readFueling(db, asOf),
    readFeelings(db, asOf),
  ])
  const focusInput = goalFocus && focusSamples ? { focus: goalFocus, asOf, ...focusSamples } : null
  const resilience = resilienceState(
    { sets: live(sets70), sessions: sessions7, symptoms, restrictions },
    asOf,
  )
  const unit = profile?.unitSystem ?? 'lb'
  const judged = plateauState(dashboard, resilience, interventions, unit, { programs, profile, planEdits, prefs, experiments, inventory: inventoryOf(equipment), feelings })
  const exercises = allExercises()
  const program = activeProgram(programs)
  const programSessions = program
    ? ((await db.sessions.toArray()).filter((s) => s.programId === program.id) as SessionRecord[])
    : []
  const planner = profile
    ? plannerState(
        {
          profile,
          dash: dashboard,
          res: resilience,
          exercises,
          equipment,
          inventory: inventoryOf(equipment),
          program,
          programs,
          baselines,
          interventions,
          planEdits,
          prefs,
          goals,
          goalFocus,
          closedGoalFocuses: focuses.filter((focus) => focus.status === 'closed'),
          strengthBenchmarks,
          autoGoalWork,
          autoBalance,
          usePace,
          recent,
          programSessions,
        },
        { dayKey: today.dayKey, budgetMin: today.budgetMin, readiness: planReadiness(today.readiness), todayEdits: today.edits },
      )
    : null
  // Options the athlete's own week has room for, as on the plateau screen.
  const plateau = planner ? plateauOnPlan(judged, planner) : judged
  // Several tools and answers ask for the same ranking, which tries many changes on the plan.
  const known = new Map<string, LimiterAnswer>()
  const ranked = profile && planner
    ? (share: LimiterShare, limit?: number) => {
        const key = [share.recovery, share.profile, share.nutrition, limit].join()
        const answer = known.get(key) ?? limiterAnswer({ profile, dash: dashboard, resilience, plateau: judged, planner, weightGoal: fueling.goal?.mode ?? null, hidden, now: opts.now }, share, limit)
        known.set(key, answer)
        return answer
      }
    : null
  const log = profile && planner ? await loadWeekLog(db, asOf, workoutsPerWeek(planner, profile)) : null
  const changes = (share: LimiterShare) => planChanges({ asOf, edits: planEdits, effects: planner?.editEffects ?? [], interventions: share.profile ? interventions : withoutWeight(interventions), focuses, experiments })
  return {
    now: opts.now,
    asOf,
    unit,
    demo: opts.demo,
    consent: opts.consent,
    profile: profile ?? null,
    dashboard,
    resilience,
    plateau,
    planner,
    goals: profile ? goalViews({ profile, dash: dashboard, plateau: judged, goals, planner, tz: opts.tz }) : [],
    limiters: ranked,
    review: profile && planner && ranked && log ? (share) => weeklyReview({ profile, dash: dashboard, planner, plateau: share.profile ? judged : { ...judged, interventions: withoutWeight(judged.interventions) }, answer: ranked(share), changes: changes(share), log }) : null,
    strengthBenchmarks,
    weaknessHistory: focuses,
    trainingFocus: goalFocus
      ? {
          focus: goalFocus,
          dose: focusInput ? trainingFocusDose(focusInput) : null,
          review: focusInput && reviewDue ? reviewTrainingFocus(focusInput) : null,
          checkReview: focusInput && goalFocus.investigation?.stage === 'check'
            ? reviewInvestigationCheck({ ...focusInput, restricted: false })
            : null,
        }
      : null,
    fueling: { summary: fueling.summary, review: fueling.review },
    programs,
    experiments,
    equipment,
    exercises,
    memories: memories.map((m) => ({
      id: m.id,
      kind: m.kind,
      text: m.text,
      updatedAt: m.updatedAt,
    })),
    data: coachData(db),
  }
}

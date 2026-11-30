/**
 * Builds the coach environment from the database on demand — fresh at every invocation — using
 * the same pure builders as the app's screens (dashboard, resilience, plateau, planner).
 */
import type { Consent } from '../ai/consent'
import { inventoryOf } from '../app/useCatalog'
import { plannerState } from '../app/usePlanner'
import { plateauState } from '../app/usePlateau'
import { resilienceState } from '../app/useResilience'
import { loadDashboardInput } from '../data/analyticsInput'
import type { ApexDB } from '../data/db'
import { listMemories } from '../data/repositories/coach'
import { listEquipment } from '../data/repositories/equipment'
import { listCustomExercises } from '../data/repositories/exercises'
import { listInterventions } from '../data/repositories/interventions'
import { getProfile, listBaselines } from '../data/repositories/profile'
import { listPrograms } from '../data/repositories/programs'
import { listExperiments } from '../data/repositories/experiments'
import { getActiveSession } from '../data/repositories/sessions'
import { getSetting } from '../data/repositories/settings'
import { listRestrictions, listSymptoms } from '../data/repositories/symptoms'
import type { SessionRecord, SetLog } from '../data/records'
import { SETTINGS } from '../data/settings'
import type { Dashboard } from '../domain/analytics/dashboard'
import { allExercises, setCustomExercises } from '../domain/catalog/catalog'
import type { CatalogExercise } from '../domain/catalog/types'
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
  const custom = await listCustomExercises(db)
  setCustomExercises(custom as unknown as CatalogExercise[])
  const dashboard: Dashboard = await computeDashboardAsync(input)
  const asOf = dashboard.asOf
  const [
    profile,
    equipment,
    programs,
    baselines,
    interventions,
    symptoms,
    restrictions,
    memories,
    experiments,
    goalFocus,
    strengthBenchmarks,
    autoGoalWork,
  ] = await Promise.all([
    getProfile(db),
    listEquipment(db),
    listPrograms(db),
    listBaselines(db),
    listInterventions(db),
    listSymptoms(db),
    listRestrictions(db),
    listMemories(db),
    listExperiments(db),
    getSetting(db, SETTINGS.goalFocus),
    getSetting(db, SETTINGS.strengthBenchmarks),
    getSetting(db, SETTINGS.autoGoalWork),
  ])
  const [sets70, sessions7, sets84, sessions84] = await Promise.all([
    db.sets.where('localDate').aboveOrEqual(addDays(asOf, -70)).toArray(),
    db.sessions.where('localDate').aboveOrEqual(addDays(asOf, -7)).toArray(),
    db.sets.where('localDate').aboveOrEqual(addDays(asOf, -84)).toArray(),
    db.sessions.where('localDate').aboveOrEqual(addDays(asOf, -84)).toArray(),
  ])
  const resilience = resilienceState(
    { sets: live(sets70), sessions: sessions7, symptoms, restrictions },
    asOf,
  )
  const unit = profile?.unitSystem ?? 'lb'
  const plateau = plateauState(dashboard, resilience, interventions, unit)
  const exercises = allExercises()
  const program = programs.find((p) => p.status === 'active') ?? null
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
          goalFocus,
          strengthBenchmarks,
          autoGoalWork,
          recent: { sets: live(sets84), sessions: live(sessions84) as SessionRecord[] },
          programSessions,
        },
        { dayKey: null, budgetMin: null, readiness: 'normal' },
      )
    : null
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

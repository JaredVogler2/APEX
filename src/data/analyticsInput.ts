import type { ApexDB } from './db'
import type { DashboardInput } from '../domain/analytics/dashboard'
import { getSetting } from './repositories/settings'
import { isStrengthGoal } from './schema'
import { SETTINGS } from './settings'
import { COMPETITION_STANDARDS, PROFILE_ID } from './repositories/profile'
import { localDateOf } from '../domain/time/time'

export type LoadedDashboardInput = DashboardInput & { databaseName: string }

/** Reads everything the dashboard needs as plain records (read-only, one transaction). */
export async function loadDashboardInput(
  db: ApexDB,
  now = Date.now(),
  tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
): Promise<LoadedDashboardInput> {
  return db.transaction(
    'r',
    [db.sets, db.sessions, db.bodyMetrics, db.goals, db.baselines, db.profiles, db.settings, db.exercises],
    async () => {
      const [sets, sessions, body, goals, baselines, profile, method, maxReps, exercises] = await Promise.all([
        db.sets.toArray(),
        db.sessions.toArray(),
        db.bodyMetrics.toArray(),
        db.goals.toArray(),
        db.baselines.toArray(),
        db.profiles.get(PROFILE_ID),
        getSetting(db, SETTINGS.e1rmMethod),
        getSetting(db, SETTINGS.e1rmMaxReps),
        db.exercises.toArray(),
      ])
      return {
        databaseName: db.name,
        // Archived exercises still describe sets recorded before archival.
        customExercises: exercises,
        sets,
        sessions,
        body: body.map((b) => ({
          id: b.id,
          at: b.measuredAt,
          localDate: b.localDate,
          kg: b.valueKg,
          deletedAt: b.deletedAt,
          updatedAt: b.updatedAt,
        })),
        // Weekly goals are judged on the finished dashboard (see domain/goals/board.ts).
        goals: goals.filter(isStrengthGoal),
        baselines,
        standards: profile?.liftStandards ?? COMPETITION_STANDARDS,
        dotsCategory: profile?.dotsCategory ?? null,
        asOf: localDateOf(now, tz),
        method,
        maxReps,
      }
    },
  )
}

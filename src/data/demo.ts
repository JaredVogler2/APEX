/**
 * Demo data generator. Runs only against the separate `apex-demo` database and marks every record
 * with source "demo". All values are fabricated examples, generated deterministically.
 */
import { mulberry32 } from '../domain/ids/ids'
import { ctxFor } from './repo'
import type { ApexDB } from './db'
import { COMPETITION_STANDARDS, completeOnboarding, getProfile } from './repositories/profile'
import { addBodyComp, addBodyMass } from './repositories/body'
import { RepoError } from './errors'
import { seedDemoBraceObservations, seedDemoTraining } from './demoTraining'

export { seedDemoBraceObservations }

export async function seedDemo(db: ApexDB, now = Date.now(), weeks = 10): Promise<void> {
  if (db.mode !== 'demo')
    throw new RepoError('state', 'Demo data can only be created in demo mode.')
  if (await getProfile(db)) return
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const ctx = ctxFor(db, 'system', { now: () => now, timeZone: () => tz })
  // One atomic transaction: an interrupted run (tab closed, error) leaves no partial demo data.
  // The app only leaves onboarding once the full example history and profile exist.
  await db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) await t.clear()
    const rand = mulberry32(20261128)
    const days = 56
    for (let d = days; d >= 0; d -= 2) {
      const at = now - d * 86_400_000 - 7 * 3_600_000
      const trend = 206 - (days - d) * 0.03
      const value = Math.round((trend + (rand() - 0.5) * 2.4) * 10) / 10
      await addBodyMass(
        { ...ctx, clock: { now: () => at, timeZone: ctx.clock.timeZone } },
        { entered: { value, unit: 'lb' }, context: 'morning' },
      )
    }
    // Example body-composition readings every two weeks (fabricated, demo only).
    for (let d = 56; d >= 0; d -= 14) {
      const at = now - d * 86_400_000 - 7 * 3_600_000 + 60_000
      const bf = Math.round((17.4 - (56 - d) * 0.035 + (rand() - 0.5) * 0.6) * 10) / 10
      await addBodyComp(
        { ...ctx, clock: { now: () => at, timeZone: ctx.clock.timeZone } },
        {
          bodyFatPct: bf,
          method: 'bia-scale',
          weight: null,
          muscle: { value: Math.round((95.5 + (56 - d) * 0.02) * 10) / 10, unit: 'lb' },
        },
      )
    }
    await seedDemoTraining(db, now, weeks)
    await completeOnboarding(ctx, {
      unitSystem: 'lb',
      goalPreset: 'apex',
      benchTarget: { value: 315, unit: 'lb' },
      totalTarget: { value: 1000, unit: 'lb' },
      bodyMass: null,
      experience: 'intermediate',
      trainingDaysPerWeek: 3,
      sessionMinutes: 50,
      dotsCategory: null,
      heightCm: 180.34,
      standards: COMPETITION_STANDARDS,
      baselines: [
        {
          liftGroup: 'squat',
          exerciseId: 'back-squat',
          entered: { value: 315, unit: 'lb' },
          reps: 5,
          rir: 2,
          performedOn: null,
        },
        {
          liftGroup: 'bench',
          exerciseId: 'bench-press',
          entered: { value: 235, unit: 'lb' },
          reps: 5,
          rir: 2,
          performedOn: null,
        },
        {
          liftGroup: 'deadlift',
          exerciseId: 'deadlift',
          entered: { value: 385, unit: 'lb' },
          reps: 3,
          rir: 2,
          performedOn: null,
        },
      ],
      equipmentPreset: 'commercial-lb',
    })
    await seedDemoBraceObservations(db, now)
  })
}

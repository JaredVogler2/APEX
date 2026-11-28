/**
 * Synthetic test helpers. Every value here is fabricated for tests and is not anyone's training data.
 */
import { openDb, type ApexDB } from '../data/db'
import { ctxFor, type RepoCtx } from '../data/repo'
import {
  COMPETITION_STANDARDS,
  completeOnboarding,
  type OnboardingInput,
} from '../data/repositories/profile'
import type { Clock } from '../domain/time/time'

let counter = 0
export function testDb(mode: 'real' | 'demo' = 'real'): ApexDB {
  counter++
  return openDb(mode, `apex-test-${mode}-${counter}-${Math.random().toString(36).slice(2)}`)
}

export function fixedClock(
  start = Date.UTC(2026, 10, 2, 15, 0),
  tz = 'America/Chicago',
): Clock & { advance(ms: number): void; set(ms: number): void } {
  let now = start
  return {
    now: () => now,
    timeZone: () => tz,
    advance(ms: number) {
      now += ms
    },
    set(ms: number) {
      now = ms
    },
  }
}

export function testCtx(db: ApexDB, clock: Clock = fixedClock()): RepoCtx {
  return ctxFor(db, 'user', clock)
}

export const SYNTHETIC_ONBOARDING: OnboardingInput = {
  unitSystem: 'lb',
  goalPreset: 'apex',
  benchTarget: { value: 315, unit: 'lb' },
  totalTarget: { value: 1000, unit: 'lb' },
  bodyMass: { value: 200, unit: 'lb' },
  experience: 'intermediate',
  trainingDaysPerWeek: 4,
  sessionMinutes: 50,
  dotsCategory: null,
  heightCm: null,
  standards: COMPETITION_STANDARDS,
  baselines: [
    {
      liftGroup: 'bench',
      exerciseId: 'bench-press',
      entered: { value: 245, unit: 'lb' },
      reps: 5,
      rir: 2,
      performedOn: null,
    },
  ],
  equipmentPreset: 'commercial-lb',
}

export async function onboardedDb(): Promise<{
  db: ApexDB
  ctx: RepoCtx
  clock: ReturnType<typeof fixedClock>
}> {
  const db = testDb()
  const clock = fixedClock()
  const ctx = testCtx(db, clock)
  await completeOnboarding(ctx, SYNTHETIC_ONBOARDING)
  return { db, ctx, clock }
}

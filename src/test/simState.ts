/**
 * Puts a simulated training log into a test database, the way the app would have stored it, and
 * reads it back through the same code as the screens and the coach. Every number is fabricated.
 */
import { NO_CONSENT } from '../ai/consent'
import { buildCoachEnv } from '../coach/buildEnv'
import type { CoachEnv } from '../coach/env'
import type { ApexDB } from '../data/db'
import type { RepoCtx } from '../data/repo'
import { COMPETITION_STANDARDS, completeOnboarding, standardFor, type OnboardingInput } from '../data/repositories/profile'
import { SessionSchema, SetLogSchema } from '../data/schema'
import { getExercise } from '../domain/catalog/catalog'
import { templateById } from '../domain/planner/templates'
import { addDays, type LocalDate } from '../domain/time/time'
import { fixedClock, SYNTHETIC_ONBOARDING, testCtx, testDb } from './fixtures'
import { START, type Followed } from './followPlan'

export interface SimOptions {
  templateId: string
  minutes?: number
  /** Today; the Monday after the last simulated week when absent. */
  asOf?: LocalDate
  onboarding?: Partial<OnboardingInput>
  /** What the athlete did besides training, such as check-ins or accepted changes. `on` moves the clock. */
  setup?: (ctx: RepoCtx, on: (date: LocalDate) => void) => Promise<void>
}

export interface Simulated {
  db: ApexDB
  ctx: RepoCtx
  /** Everything the screens and the coach work from. */
  env: CoachEnv
  /** The same after more changes were written. */
  again: () => Promise<CoachEnv>
}

const noon = (date: LocalDate) => Date.parse(`${date}T12:00:00Z`)

export async function simulate(f: Followed, o: SimOptions): Promise<Simulated> {
  const db = testDb()
  const clock = fixedClock(noon(START), 'UTC')
  const ctx = testCtx(db, clock)
  const minutes = o.minutes ?? 50
  await completeOnboarding(ctx, {
    ...SYNTHETIC_ONBOARDING,
    baselines: [],
    trainingDaysPerWeek: templateById(o.templateId)!.daysPerWeek,
    sessionMinutes: minutes,
    ...o.onboarding,
    weeklyPlan: { templateId: o.templateId },
  })
  const program = (await db.programs.toArray())[0]!
  const meta = (id: string, at: number) => ({ id, createdAt: at, updatedAt: at, source: 'user', rev: 1, deletedAt: null, tz: 'UTC' })
  await db.sessions.bulkAdd(
    f.sessions.map((s) => {
      const startedAt = Date.parse(`${s.date}T18:00:00Z`)
      return SessionSchema.parse({
        ...meta(`s${s.n}`, startedAt),
        localDate: s.date,
        status: 'completed',
        kind: 'generated',
        title: s.plan.title,
        programId: program.id,
        dayKey: s.plan.dayKey,
        planEstimateSec: Math.round(s.plan.estimate.total),
        startedAt,
        endedAt: s.sets.at(-1)?.completedAt ?? startedAt,
        timeBudgetMin: minutes,
        pauses: [],
        restTimer: null,
        activeSlotId: null,
        endReason: 'completed',
        readinessId: null,
      })
    }),
  )
  await db.sets.bulkAdd(
    f.log.map((s, order) => {
      const ex = getExercise(s.exerciseId)!
      const assisted = ex.loadConvention === 'assistance'
      return SetLogSchema.parse({
        ...meta(`set${order}`, s.completedAt),
        ...s,
        slotId: null,
        equipmentId: null,
        opId: `op${order}`,
        order,
        loadConvention: ex.loadConvention,
        entered: null,
        assistanceKg: assisted ? 20 : null,
        bodyMassKg: null,
        bandLabel: null,
        durationMeasured: s.durationSec !== null,
        tempo: null,
        isometricAngle: null,
        romNote: null,
        standard: ex.liftGroup ? standardFor(ex.liftGroup, COMPETITION_STANDARDS) : null,
        verification: 'none',
        stickingPoint: null,
        techniqueNote: null,
        painRegion: null,
        note: null,
        startedAt: null,
        restBeforeSec: null,
      })
    }),
  )
  const last = f.sessions.at(-1)
  const asOf = o.asOf ?? addDays(START, ((last?.week ?? 0) + 1) * 7)
  await o.setup?.(ctx, (date) => clock.set(noon(date)))
  clock.set(noon(asOf))
  const again = () => buildCoachEnv(db, { now: clock.now(), tz: 'UTC', consent: { ...NO_CONSENT, training: true, recovery: true, profile: true }, demo: false })
  return { db, ctx, env: await again(), again }
}

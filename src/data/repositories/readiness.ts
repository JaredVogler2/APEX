/**
 * How the athlete felt before a workout. A record exists only when they said so; leaving the question
 * alone is not an answer. Health-adjacent: shared with an AI provider only with the "recovery" consent.
 */
import { addDays, localDateOf, type LocalDate } from '../../domain/time/time'
import type { ApexDB } from '../db'
import type { Readiness } from '../records'
import { baseMeta, tx, validate, writeAudit, type RepoCtx } from '../repo'
import { ReadinessSchema } from '../schema'
import type { Today } from '../settings'

export type Feeling = NonNullable<Today['readiness']>

/** On the record's 1 to 5 scale. */
const ENERGY: Record<Feeling, 2 | 3 | 4> = { low: 2, normal: 3, good: 4 }
/** How far back feelings count as evidence. */
export const FEELING_DAYS = 28

export async function saveReadiness(ctx: RepoCtx, feeling: Feeling, { id, sessionId }: { id: string; sessionId: string }): Promise<Readiness> {
  const at = ctx.clock.now()
  const tz = ctx.clock.timeZone()
  const rec = validate(
    ReadinessSchema,
    { ...baseMeta(ctx), id, deletedAt: null, tz, localDate: localDateOf(at, tz), at, sessionId, sleepHours: null, sleepQuality: null, energy: ENERGY[feeling], soreness: null, stress: null },
    'readiness check-in',
  )
  return tx(ctx, [ctx.db.readiness], async () => {
    await ctx.db.readiness.add(rec)
    // Without the answer itself, like other check-ins.
    await writeAudit(ctx, { entity: 'readiness', entityId: rec.id, action: 'create', summary: 'Logged how the workout started' })
    return rec
  })
}

/** Workouts of the last four weeks, and before how many the athlete said they felt run down or fine. */
export interface Feelings {
  runDown: number
  fine: number
  workouts: number
}

export async function readFeelings(db: ApexDB, asOf: LocalDate): Promise<Feelings> {
  const since = addDays(asOf, 1 - FEELING_DAYS)
  const [sessions, records] = await Promise.all([db.sessions.where('localDate').between(since, asOf, true, true).toArray(), db.readiness.toArray()])
  const workouts = new Set(sessions.filter((s) => s.deletedAt === null && s.status === 'completed').map((s) => s.id))
  // The last answer counts for a workout.
  const energy = new Map<string, number>()
  for (const r of records.sort((a, b) => a.at - b.at)) if (r.deletedAt === null && r.energy !== null && r.sessionId && workouts.has(r.sessionId)) energy.set(r.sessionId, r.energy)
  const said = [...energy.values()]
  return { runDown: said.filter((e) => e <= 2).length, fine: said.filter((e) => e >= 3).length, workouts: workouts.size }
}

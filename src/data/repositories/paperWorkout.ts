/** Import the reviewed values only. A photo and unconfirmed readings never enter the database. */
import { getExercise } from '../../domain/catalog/catalog'
import type { CatalogExercise } from '../../domain/catalog/types'
import { newId } from '../../domain/ids/ids'
import { roleFor } from '../../domain/session/drafts'
import { isLocalDate, localDateOf } from '../../domain/time/time'
import { toKg, type MassUnit } from '../../domain/units/mass'
import { RepoError } from '../errors'
import type { Equipment, SessionRecord, SetLog, SetType, Side, Slot } from '../records'
import { baseMeta, tx, validate, writeAudit, type RepoCtx } from '../repo'
import {
  BodyMetricSchema,
  MassUnitSchema,
  SessionSchema,
  SetLogSchema,
  SlotSchema,
} from '../schema'
import { addBodyMass } from './body'

export interface PaperSet {
  exerciseId: string
  equipmentId?: string | null
  setType: SetType
  side: Side
  /** The exercise's own convention, including assistance or weight per hand. */
  load: number | null
  reps: number | null
  durationSec: number | null
  failedReps?: number | null
  rir?: number | null
  rpe?: number | null
  painScore?: number | null
  painRegion?: SetLog['painRegion']
  standard?: SetLog['standard']
  note?: string | null
  bandLabel?: string | null
}

export interface PaperWorkout {
  date: string
  time: string
  minutes: number
  unit: MassUnit
  bodyWeight?: number | null
  title: string
  notes?: string
  sets: PaperSet[]
}

/** A machine that is unavailable now can still be the one used on the sheet. */
export function matchesPaperMachine(ex: CatalogExercise, equipment: Equipment): boolean {
  return (
    ex.comparability === 'equipment-instance' &&
    equipment.deletedAt === null &&
    equipment.kind !== 'plates' &&
    ex.equipment.includes(equipment.kind)
  )
}

/** Resolve the wall clock on the sheet in the workout zone, including across daylight savings. */
function startTime(date: string, time: string, tz: string): number {
  if (!isLocalDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    throw new RepoError('validation', 'Check the workout date and start time.')
  const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
  })
  const wallTime = (ms: number) => {
    const parts = clock.formatToParts(ms)
    const hour = parts.find((p) => p.type === 'hour')!.value
    const minute = parts.find((p) => p.type === 'minute')!.value
    return Date.parse(`${localDateOf(ms, tz)}T${hour}:${minute}:00Z`)
  }
  const wanted = Date.parse(`${date}T${time}:00Z`)
  // Try offsets on both sides of a transition. A skipped hour has no match. A repeated
  // hour uses its first occurrence, as with a local Date constructor.
  for (const sample of [wanted - 86_400_000, wanted + 86_400_000]) {
    const candidate = wanted - (wallTime(sample) - sample)
    if (wallTime(candidate) === wanted) return candidate
  }
  throw new RepoError('validation', 'That start time does not exist in this time zone.')
}

/** Weigh-ins have their own history. Re-importing a deleted workout can reuse a prior reading. */
async function saveWeighIn(ctx: RepoCtx, session: SessionRecord, value: number, unit: MassUnit) {
  const { startedAt, localDate } = session
  const kg = validate(BodyMetricSchema.shape.valueKg, toKg(value, unit), 'body weight')
  const existing = await ctx.db.bodyMetrics
    .where('localDate')
    .equals(localDate)
    .or('measuredAt')
    .between(startedAt, startedAt + 60_000)
    .filter((m) => m.deletedAt === null)
    .toArray()
  let duplicate = false
  for (const m of existing) {
    // Same-day tolerance used by the CSV and Apple Health imports (planImport).
    if (Math.abs(m.valueKg - kg) < 0.05) duplicate = true
    else if (m.measuredAt >= startedAt && m.measuredAt < startedAt + 60_000)
      throw new RepoError(
        'conflict',
        'A different weight is logged at this time. Check your weigh-ins or leave body weight blank.',
      )
  }
  if (!duplicate) await addBodyMass(ctx, { entered: { value, unit }, measuredAt: startedAt })
  return kg
}

export async function importPaperWorkout(
  context: RepoCtx,
  input: PaperWorkout,
): Promise<SessionRecord> {
  const ctx: RepoCtx = { ...context, actor: 'import' }
  const { db, clock } = ctx
  const { date, time, minutes, sets } = input
  if (!sets.length) throw new RepoError('validation', 'Add at least one set.')
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 240)
    throw new RepoError('validation', 'Enter a workout length of 5 to 240 minutes.')
  const unit = validate(MassUnitSchema, input.unit, 'weight unit')
  const tz = clock.timeZone()
  const startedAt = startTime(date, time, tz)
  const endedAt = startedAt + minutes * 60_000
  if (endedAt > clock.now())
    throw new RepoError(
      'validation',
      'Check the date, start time and length. The workout ends in the future.',
    )
  const session = validate(
    SessionSchema,
    {
      ...baseMeta(ctx),
      deletedAt: null,
      tz,
      localDate: date,
      status: 'completed',
      kind: 'freeform',
      paper: true,
      title: input.title.trim() || 'Paper workout',
      notes: input.notes?.trim() || undefined,
      programId: null,
      dayKey: null,
      planEstimateSec: null,
      startedAt,
      endedAt,
      timeBudgetMin: minutes,
      pauses: [],
      restTimer: null,
      activeSlotId: null,
      endReason: 'completed',
      readinessId: null,
    },
    'workout',
  )

  const tables = [db.sessions, db.slots, db.sets, db.exercises, db.equipment, db.bodyMetrics]
  return tx(ctx, tables, async () => {
    // Serialize retries and imports in other tabs. A sheet records time to the nearest minute.
    const matches = await db.sessions
      .where('startedAt')
      .between(startedAt, startedAt + 60_000)
      .toArray()
    if (matches.some((s) => s.deletedAt === null))
      throw new RepoError(
        'conflict',
        'A workout already starts at that time. Check your history before importing again.',
      )

    const bodyMassKg =
      input.bodyWeight == null ? null : await saveWeighIn(ctx, session, input.bodyWeight, unit)
    const slots: Slot[] = []
    const logs: SetLog[] = []
    for (const [order, row] of sets.entries()) {
      const label = `Set ${order + 1}`
      const seeded = getExercise(row.exerciseId)
      // The UI registry may be stale if a custom exercise was deleted in another tab.
      const ex =
        seeded && seeded.source !== 'custom' ? seeded : await db.exercises.get(row.exerciseId)
      if (!ex || ex.deprecated || ('deletedAt' in ex && ex.deletedAt !== null))
        throw new RepoError('reference', `${label} needs an exercise from your library.`)
      const equipmentId = row.equipmentId ?? null
      if (equipmentId !== null) {
        const equipment = await db.equipment.get(equipmentId)
        if (!equipment || !matchesPaperMachine(ex, equipment))
          throw new RepoError('reference', `Check the machine for set ${order + 1}.`)
      }
      const { loadConvention } = ex
      if (ex.laterality === 'unilateral' && row.side === 'both')
        throw new RepoError('validation', `Choose left or right for set ${order + 1}.`)
      const timed = row.setType === 'timed'
      if (timed !== (ex.tracking === 'time'))
        throw new RepoError(
          'validation',
          `${label} needs ${ex.tracking === 'time' ? 'a timed hold' : 'reps'}.`,
        )
      if (
        timed &&
        (row.reps !== null || !row.durationSec || row.durationSec <= 0 || row.failedReps)
      )
        throw new RepoError('validation', `${label} needs seconds only.`)
      if (!timed && (row.durationSec !== null || row.reps === null))
        throw new RepoError('validation', `${label} needs reps. Enter 0 for a missed attempt.`)
      const unloaded = loadConvention === 'none' || loadConvention === 'band'
      const assisted = loadConvention === 'assistance'
      if (unloaded && row.load !== null)
        throw new RepoError('validation', `${label} does not take a weight.`)
      if (
        !unloaded &&
        (row.load === null || (row.load === 0 && !assisted && loadConvention !== 'bodyweight-plus'))
      )
        throw new RepoError('validation', `Enter the weight for set ${order + 1}.`)
      const kg = row.load === null ? null : toKg(row.load, unit)

      // Keep consecutive sets together and preserve the sheet's order for alternating exercises.
      let slot = slots.at(-1)
      if (slot?.exerciseId !== ex.id || slot.equipmentId !== equipmentId) {
        slot = validate(
          SlotSchema,
          {
            ...baseMeta(ctx),
            deletedAt: null,
            sessionId: session.id,
            order: slots.length,
            exerciseId: ex.id,
            equipmentId,
            role: roleFor(ex),
            prescription: [],
            status: 'done',
            skipReason: null,
            substitutedFrom: null,
            supersetGroup: null,
            addedMidSession: false,
          },
          'exercise',
        )
        slots.push(slot)
      }
      logs.push(
        validate(
          SetLogSchema,
          {
            ...baseMeta(ctx),
            deletedAt: null,
            tz,
            localDate: date,
            sessionId: session.id,
            slotId: slot.id,
            exerciseId: ex.id,
            equipmentId,
            opId: newId(),
            order,
            setType: row.setType,
            side: row.side,
            loadConvention,
            loadKg: assisted ? null : kg,
            entered: assisted || row.load === null ? null : { value: row.load, unit },
            assistanceKg: assisted ? kg : null,
            bodyMassKg,
            bandLabel: loadConvention === 'band' ? row.bandLabel?.trim() || null : null,
            reps: row.reps,
            failedReps:
              row.reps === 0 && (row.failedReps == null || row.failedReps === 0)
                ? 1
                : (row.failedReps ?? null),
            completed: row.reps !== 0,
            durationSec: row.durationSec,
            durationMeasured: false,
            rir: row.rir ?? null,
            rpe: row.rpe ?? null,
            tempo: null,
            isometricAngle: null,
            romNote: null,
            standard: ex.liftGroup ? (row.standard ?? null) : null,
            verification: 'none',
            stickingPoint: null,
            techniqueNote: null,
            painScore: row.painScore ?? null,
            painRegion: row.painRegion ?? null,
            note: row.note?.trim() || null,
            planned: null,
            // There is no per-set clock on paper. Keep the rows in order within the last
            // second for history and "last set" lookups that sort by timestamp alone.
            startedAt: null,
            completedAt: endedAt - (sets.length - order - 1),
            restBeforeSec: null,
          },
          `values for set ${order + 1}`,
        ),
      )
    }

    await db.sessions.add(session)
    await db.slots.bulkAdd(slots)
    await db.sets.bulkAdd(logs)
    await writeAudit(ctx, {
      entity: 'session',
      entityId: session.id,
      action: 'import',
      summary: `Imported a paper workout with ${logs.length} sets`,
    })
    return session
  })
}

/**
 * Synthetic demo training history for the separate demo database. Every record is created through
 * the normal validated repositories with a simulated clock, so demo data exercises the same code
 * paths as real data. Values are fabricated and deterministic (seeded RNG). Never runs in real mode.
 */
import { mulberry32, newId } from '../domain/ids/ids'
import { getExercise } from '../domain/catalog/catalog'
import { templateById } from '../domain/planner/templates'
import { defaultPrescription } from '../domain/session/drafts'
import type { ApexDB } from './db'
import { ctxFor } from './repo'
import { PROFILE_ID } from './repositories/profile'
import { startProgram } from './repositories/programs'
import { endSession, logSet, startSession, updateSet } from './repositories/sessions'
import type { PlannedSet, SlotDraft } from './records'
import { RepoError } from './errors'

const DAY = 86_400_000
/** The example athlete follows this plan from the first week on. */
const PLAN = 'apex-3'
const DEMO_BRACE_SEEDED = 'demo.braceObservationsSeeded'
const BRACE_EXAMPLES = [
  { title: 'Bench heavy + squat', exerciseId: 'back-squat', reps: 5 },
  { title: 'Deadlift + bench volume', exerciseId: 'deadlift', reps: 3 },
  { title: 'Bench medium + squat light', exerciseId: 'bench-press', reps: 5 },
  // The titles of example data made before the athlete had a plan.
  { title: 'Bench + squat', exerciseId: 'back-squat', reps: 5 },
  { title: 'Deadlift + paused bench', exerciseId: 'deadlift', reps: 3 },
  { title: 'Bench heavy + front squat', exerciseId: 'bench-press', reps: 2 },
] as const

interface Item {
  exerciseId: string
  sets: number
  reps: number
  /** Load as a fraction of the lift's current e1RM (null = bodyweight/timed). */
  pct?: number
  base?: 'bench' | 'squat' | 'deadlift'
  holdSec?: number
  rir?: number
  role: SlotDraft['role']
  single?: boolean
}

const DAY_A: Item[] = [
  { exerciseId: 'bench-press', sets: 1, reps: 3, pct: 0.86, base: 'bench', rir: 2, role: 'main' },
  { exerciseId: 'bench-press', sets: 3, reps: 5, pct: 0.77, base: 'bench', rir: 3, role: 'main' },
  { exerciseId: 'back-squat', sets: 1, reps: 5, pct: 0.8, base: 'squat', rir: 2, role: 'main' },
  { exerciseId: 'back-squat', sets: 2, reps: 5, pct: 0.76, base: 'squat', rir: 3, role: 'main' },
  { exerciseId: 'chest-supported-row', sets: 3, reps: 10, role: 'accessory', rir: 2 },
  { exerciseId: 'spanish-squat', sets: 2, reps: 0, holdSec: 30, role: 'resilience' },
]
const DAY_B: Item[] = [
  { exerciseId: 'deadlift', sets: 1, reps: 3, pct: 0.86, base: 'deadlift', rir: 2, role: 'main' },
  { exerciseId: 'deadlift', sets: 2, reps: 5, pct: 0.77, base: 'deadlift', rir: 3, role: 'main' },
  {
    exerciseId: 'paused-bench',
    sets: 3,
    reps: 6,
    pct: 0.69,
    base: 'bench',
    rir: 2,
    role: 'secondary',
  },
  {
    exerciseId: 'romanian-deadlift',
    sets: 2,
    reps: 8,
    pct: 0.5,
    base: 'deadlift',
    rir: 3,
    role: 'secondary',
  },
  { exerciseId: 'copenhagen-plank', sets: 2, reps: 0, holdSec: 20, role: 'resilience' },
]
const DAY_C: Item[] = [
  { exerciseId: 'bench-press', sets: 1, reps: 5, pct: 0.8, base: 'bench', rir: 2, role: 'main' },
  { exerciseId: 'bench-press', sets: 2, reps: 5, pct: 0.76, base: 'bench', rir: 3, role: 'main' },
  {
    exerciseId: 'front-squat',
    sets: 3,
    reps: 5,
    pct: 0.6,
    base: 'squat',
    rir: 2,
    role: 'secondary',
  },
  { exerciseId: 'triceps-pushdown', sets: 3, reps: 12, role: 'accessory', rir: 2 },
  { exerciseId: 'cable-external-rotation', sets: 2, reps: 12, role: 'resilience', rir: 3 },
]

const ACCESSORY_LB: Record<string, number> = {
  'chest-supported-row': 50,
  'triceps-pushdown': 60,
  'cable-external-rotation': 15,
}

export async function seedDemoTraining(db: ApexDB, now: number, weeks = 10): Promise<void> {
  if (db.mode !== 'demo')
    throw new RepoError('state', 'Demo training can only be generated in demo mode.')
  const rand = mulberry32(42)
  let t = now
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const ctx = ctxFor(db, 'system', { now: () => t, timeZone: () => tz })
  const start = now - weeks * 7 * DAY
  const e1rm0 = { bench: 240, squat: 315, deadlift: 385 }
  const gain = { bench: 2.2, squat: 3.2, deadlift: 3.2 } // lb per week (made-up)
  // The deadlift goes up at first, then slips a little every week: something for APEX to find.
  const deadliftPeak = weeks - 8
  const deadliftSlip = 1
  t = start
  const plan = await startProgram(ctx, { templateId: PLAN, minutesPerSession: 50 })
  const days = templateById(PLAN)!.days

  for (let w = 0; w < weeks; w++) {
    for (const [n, items] of [DAY_A, DAY_B, DAY_C].entries()) {
      const { key: dayKey, label: title } = days[n]!
      const dayOffset = n * 2
      const dayStart = start + (w * 7 + dayOffset) * DAY + 18 * 3_600_000
      if (dayStart > now - 2 * 3_600_000) continue
      const badDay = w === 6 && dayKey === 'B'
      const e1rm = {
        bench: e1rm0.bench + gain.bench * w + (rand() - 0.5) * 4,
        squat: e1rm0.squat + gain.squat * w + (rand() - 0.5) * 6,
        deadlift:
          e1rm0.deadlift +
          gain.deadlift * Math.min(w, deadliftPeak) -
          deadliftSlip * Math.max(0, w - deadliftPeak) +
          (rand() - 0.5) * 2 -
          (badDay ? 20 : 0),
      }
      const slots: SlotDraft[] = items.map((it) => {
        const ex = getExercise(it.exerciseId)!
        const prescription: PlannedSet[] = defaultPrescription(ex, {
          sets: it.sets,
          reps: it.reps || null,
          role: it.role,
        }) as PlannedSet[]
        return {
          exerciseId: it.exerciseId,
          equipmentId: null,
          role: it.role,
          prescription,
          supersetGroup: null,
        }
      })
      t = dayStart
      const session = await startSession(ctx, { kind: 'generated', title, timeBudgetMin: 50, slots, programId: plan.id, dayKey })
      const bundleSlots = await db.slots.where('sessionId').equals(session.id).sortBy('order')
      t += 5 * 60_000
      for (const [i, it] of items.entries()) {
        const slot = bundleSlots[i]!
        const ex = getExercise(it.exerciseId)!
        for (const [k, planned] of slot.prescription.entries()) {
          const loadLb =
            it.pct && it.base
              ? Math.floor((e1rm[it.base] * it.pct) / 5) * 5
              : (ACCESSORY_LB[it.exerciseId] ?? null)
          const timed = ex.tracking === 'time'
          const repsDone = timed
            ? null
            : Math.max(1, it.reps - (badDay && it.base === 'deadlift' && rand() < 0.5 ? 1 : 0))
          await logSet(ctx, {
            opId: newId(),
            sessionId: session.id,
            slotId: slot.id,
            exerciseId: it.exerciseId,
            equipmentId: null,
            setType: timed ? 'timed' : planned.setType,
            side: planned.side,
            entered:
              loadLb !== null && ex.loadConvention !== 'none' && ex.loadConvention !== 'band'
                ? { value: loadLb, unit: 'lb' }
                : null,
            reps: repsDone,
            durationSec: timed ? (it.holdSec ?? 30) + Math.round((rand() - 0.5) * 6) : null,
            durationMeasured: timed,
            rir: timed
              ? null
              : Math.max(0, (it.rir ?? 2) + (rand() < 0.2 && it.base !== 'deadlift' ? -1 : 0) - (badDay ? 1 : 0)),
            rpe: null,
            standard:
              ex.liftGroup === 'bench'
                ? { pause: 'paused', gear: 'raw' }
                : ex.liftGroup === 'squat'
                  ? { depth: 'competition', gear: 'raw' }
                  : ex.liftGroup === 'deadlift'
                    ? { gear: 'raw', straps: false }
                    : null,
            restAfterSec: planned.restSec,
            planned,
          })
          // After the last set the next exercise is set up instead of resting.
          t += (k < slot.prescription.length - 1 ? planned.restSec + 35 : 35) * 1000
        }
        t += 130_000
      }
      // A confirmed heavy bench single near the end of the block.
      if (w === weeks - 2 && dayKey === 'A') {
        const benchSlot = bundleSlots[0]!
        await logSet(ctx, {
          opId: newId(),
          sessionId: session.id,
          slotId: benchSlot.id,
          exerciseId: 'bench-press',
          equipmentId: null,
          setType: 'top',
          side: 'both',
          entered: { value: Math.floor((e1rm.bench * 0.97) / 5) * 5, unit: 'lb' },
          reps: 1,
          durationSec: null,
          durationMeasured: false,
          rir: 1,
          rpe: null,
          standard: { pause: 'paused', gear: 'raw' },
          verification: 'self-confirmed',
          restAfterSec: null,
        })
      }
      t += 60_000
      await endSession(ctx, session.id, { reason: 'completed' })
    }
  }
}

/** Seed a few technique reports in untouched workouts from the original example block. */
export async function seedDemoBraceObservations(db: ApexDB, now = Date.now()): Promise<void> {
  if (db.mode !== 'demo') return
  const ctx = ctxFor(db, 'system', { now: () => now, timeZone: () => 'UTC' })
  await db.transaction(
    'rw',
    [db.profiles, db.settings, db.sessions, db.sets, db.slots, db.auditEvents],
    async () => {
      if (await db.settings.get(DEMO_BRACE_SEEDED)) return
      const profile = await db.profiles.get(PROFILE_ID)
      const anchor = profile?.onboardingCompletedAt
      if (profile?.source !== 'demo' || anchor == null) return
      const workouts = await db.sessions
        .where('startedAt')
        .between(anchor - 21 * DAY, anchor, true, true)
        .reverse()
        .toArray()
      for (const example of BRACE_EXAMPLES) {
        let count = 0
        for (const workout of workouts) {
          if (count === 2) break
          if (
            workout.title !== example.title ||
            workout.source !== 'demo' ||
            workout.deletedAt !== null ||
            workout.status !== 'completed'
          )
            continue
          const createdBySystem = await db.auditEvents
            .where('[entity+entityId]')
            .equals(['session', workout.id])
            .filter((event) => event.action === 'create' && event.actor === 'system')
            .first()
          if (!createdBySystem) continue
          count += 1
          const sets = await db.sets.where('sessionId').equals(workout.id).sortBy('order')
          const set = sets.findLast(
            (set) =>
              set.exerciseId === example.exerciseId &&
              set.setType === 'working' &&
              set.reps === example.reps,
          )
          if (
            set?.source === 'demo' &&
            set.deletedAt === null &&
            set.rev === 1 &&
            set.braceLoss === undefined
          )
            await updateSet(ctx, set.id, { braceLoss: true }, set.rev)
        }
      }
      await db.settings.put({ key: DEMO_BRACE_SEEDED, value: true, updatedAt: now })
    },
  )
}

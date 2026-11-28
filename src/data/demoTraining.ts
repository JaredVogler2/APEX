/**
 * Synthetic demo training history for the separate demo database. Every record is created through
 * the normal validated repositories with a simulated clock, so demo data exercises the same code
 * paths as real data. Values are fabricated and deterministic (seeded RNG). Never runs in real mode.
 */
import { mulberry32, newId } from '../domain/ids/ids'
import { getExercise } from '../domain/catalog/catalog'
import { defaultPrescription } from '../domain/session/drafts'
import type { ApexDB } from './db'
import { ctxFor } from './repo'
import { endSession, logSet, startSession } from './repositories/sessions'
import type { PlannedSet, SlotDraft } from './records'
import { RepoError } from './errors'

const DAY = 86_400_000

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
  { exerciseId: 'bench-press', sets: 4, reps: 5, pct: 0.78, base: 'bench', rir: 2, role: 'main' },
  { exerciseId: 'back-squat', sets: 3, reps: 5, pct: 0.75, base: 'squat', rir: 2, role: 'main' },
  { exerciseId: 'chest-supported-row', sets: 3, reps: 10, role: 'accessory', rir: 2 },
  { exerciseId: 'spanish-squat', sets: 2, reps: 0, holdSec: 30, role: 'resilience' },
]
const DAY_B: Item[] = [
  { exerciseId: 'deadlift', sets: 3, reps: 3, pct: 0.8, base: 'deadlift', rir: 2, role: 'main' },
  {
    exerciseId: 'paused-bench',
    sets: 3,
    reps: 4,
    pct: 0.7,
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
  { exerciseId: 'bench-press', sets: 1, reps: 2, pct: 0.88, base: 'bench', rir: 1, role: 'main' },
  { exerciseId: 'bench-press', sets: 3, reps: 6, pct: 0.7, base: 'bench', rir: 2, role: 'main' },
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
  const e1rm0 = { bench: 255, squat: 340, deadlift: 420 }
  const gain = { bench: 2.2, squat: 3.2, deadlift: 3.2 } // lb per week (made-up)

  for (let w = 0; w < weeks; w++) {
    for (const [dayOffset, plan, title] of [
      [0, DAY_A, 'Bench + squat'],
      [2, DAY_B, 'Deadlift + paused bench'],
      [4, DAY_C, 'Bench heavy + front squat'],
    ] as const) {
      const dayStart = start + (w * 7 + dayOffset) * DAY + 18 * 3_600_000
      if (dayStart > now - 2 * 3_600_000) continue
      const badDay = w === 6 && dayOffset === 2
      const e1rm = {
        bench: e1rm0.bench + gain.bench * w + (rand() - 0.5) * 4,
        squat: e1rm0.squat + gain.squat * w + (rand() - 0.5) * 6,
        deadlift: e1rm0.deadlift + gain.deadlift * w + (rand() - 0.5) * 6 - (badDay ? 20 : 0),
      }
      const slots: SlotDraft[] = plan.map((it) => {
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
      const session = await startSession(ctx, { kind: 'template', title, timeBudgetMin: 50, slots })
      const bundleSlots = await db.slots.where('sessionId').equals(session.id).sortBy('order')
      t += 6 * 60_000
      for (const [i, it] of plan.entries()) {
        const slot = bundleSlots[i]!
        const ex = getExercise(it.exerciseId)!
        for (const planned of slot.prescription) {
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
              : Math.max(0, (it.rir ?? 2) + (rand() < 0.2 ? -1 : 0) - (badDay ? 1 : 0)),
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
          t += (planned.restSec + 30) * 1000
        }
        t += 90_000
      }
      // A confirmed heavy bench single near the end of the block.
      if (w === weeks - 2 && dayOffset === 4) {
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
      t += 5 * 60_000
      await endSession(ctx, session.id, { reason: 'completed' })
    }
  }
}

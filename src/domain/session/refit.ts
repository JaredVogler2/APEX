/**
 * Fits the rest of a running workout to the minutes that are left, in the same order as a new plan
 * (see planner/fit.ts). It always starts from the workout as planned, so more time brings back what was
 * left out. Sets that are done stay, and so does everything the athlete skipped themselves. Pure.
 */
import { exerciseName, inSentence } from '../catalog/catalog'
import type { CatalogExercise } from '../catalog/types'
import { fitToTime, workSets, type FitSlot } from '../planner/fit'
import { inWords } from '../words'
import { remainingPlanSec, type LoggedSetLike, type PlannedSetLike, type SlotLike } from './state'

export interface RefitSlot extends SlotLike {
  priority?: 1 | 2 | 3 | 4
  /** Tendon work the week still needs. */
  due?: boolean
  /** What the athlete asked for goes last: accepted plan changes, a test, focus work, additions. */
  planEditId?: string
  test?: boolean
  focusId?: string
  chosen?: boolean
  addedMidSession?: boolean
  /** Every planned set, while some or all of them are left out for time. */
  fullPrescription?: readonly PlannedSetLike[]
}

export interface RefitChange {
  slotId: string
  exerciseId: string
  kind: 'out' | 'shorter' | 'back' | 'longer'
  /** Work sets from now on, and work sets with nothing left out. */
  sets: number
  of: number
  prescription: PlannedSetLike[]
  /** Kept with the exercise so more time can bring its sets back. */
  fullPrescription?: PlannedSetLike[]
}

export interface Refit {
  /** What is different from the workout as it stands now. */
  changes: RefitChange[]
  /** Time the rest of the workout then takes. */
  remainingSec: number
  /** False when even the main lift needs longer. */
  fits: boolean
}

export interface RefitInput<T extends RefitSlot> {
  slots: readonly T[]
  sets: readonly LoggedSetLike[]
  /** Time for the rest of the workout; Infinity brings everything back. */
  leftSec: number
  /** The athlete's own pace; 1 = as the time model says. */
  pace?: number
  exerciseOf: (id: string) => CatalogExercise | undefined
}

const PRIORITY = { main: 1, secondary: 2, accessory: 3, resilience: 4 } as const

type Open = FitSlot & SlotLike

export function refitWorkout<T extends RefitSlot>(i: RefitInput<T>): Refit {
  const open = i.slots.filter((s) => s.status !== 'skipped' || s.fullPrescription).sort((a, b) => a.order - b.order)
  const full = open.map((s): Open => ({
    id: s.id, order: s.order, exerciseId: s.exerciseId, role: s.role, status: 'pending',
    prescription: [...(s.fullPrescription ?? s.prescription)],
    priority: s.priority ?? PRIORITY[s.role],
    ...(s.due ? { due: true } : {}),
    ...(s.planEditId || s.test || s.focusId || s.chosen || s.addedMidSession ? { today: true } : {}),
  }))
  const estimate = (slots: readonly Open[]) => ({ total: remainingPlanSec(slots, i.sets, i.exerciseOf, i.pace) })
  const fit = fitToTime<Open, { total: number }>({
    slots: full,
    budgetSec: Math.max(0, i.leftSec),
    estimate,
    nameOf: exerciseName,
    keyOf: (s) => s.id,
    // Whoever has warmed up for an exercise gets at least one set of it.
    doneSets: (s) => {
      const mine = i.sets.filter((x) => x.slotId === s.id)
      return mine.length ? Math.max(1, workSets(mine)) : 0
    },
  })
  const changes = open.flatMap((now, n): RefitChange[] => {
    const all = full[n]!.prescription
    const next = fit.slots.find((s) => s.id === now.id)?.prescription ?? null
    const was = now.status === 'skipped' ? null : now.prescription
    if (next?.length === was?.length) return []
    const kind = !next ? 'out' : !was ? 'back' : next.length < was.length ? 'shorter' : 'longer'
    return [{
      slotId: now.id, exerciseId: now.exerciseId, kind,
      sets: next ? workSets(next) : 0, of: workSets(all),
      prescription: next ?? all,
      ...(next?.length === all.length ? {} : { fullPrescription: all }),
    }]
  })
  return { changes, remainingSec: fit.estimate.total, fits: fit.fits }
}

/** The changes in plain words, at most one sentence for each kind. */
export function refitWords(changes: readonly RefitChange[]): string[] {
  const of = (kind: RefitChange['kind'], word: (c: RefitChange) => string) => changes.filter((c) => c.kind === kind).map(word)
  const name = (c: RefitChange) => inSentence(exerciseName(c.exerciseId))
  const out = of('out', name)
  const fewer = of('shorter', (c) => `${name(c)} (${c.sets} of ${c.of})`)
  const back = [...of('back', (c) => (c.sets < c.of ? `${name(c)} (${c.sets} of ${c.of} sets)` : name(c))), ...of('longer', (c) => `${c.sets} sets of ${name(c)}`)]
  return [
    ...(out.length ? [`Leaves out ${inWords(out)}.`] : []),
    ...(fewer.length ? [`Fewer sets of ${inWords(fewer)}.`] : []),
    ...(back.length ? [`Brings back ${inWords(back)}.`] : []),
  ]
}

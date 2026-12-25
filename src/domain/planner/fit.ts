/**
 * Fits a session to the time available. One order for every screen and the coach, from first to go
 * to last:
 *   1. a second tendon item
 *   2. the third set of accessories (the first sets of an exercise do most of the work)
 *   3. optional accessories, the least needed first
 *   4. tendon work that is already done for the week
 *   5. supporting accessories
 *   6. changes the athlete accepted
 *   7. tendon work still due this week
 *   8. sets of the second lift, then back-off sets of the main lift, then the second lift
 * Rests and warm-ups are never shortened, and the main lift always stays. Pure.
 */
import type { PlannedSetLike } from '../session/state'
import type { TimeBreakdown } from '../timing/timeModel'
import type { PlannedSlot } from './generate'

export interface Trim {
  exerciseId: string
  what: string
  reason: string
}

export interface FitInput {
  slots: readonly PlannedSlot[]
  budgetSec: number
  estimate: (slots: readonly PlannedSlot[]) => TimeBreakdown
  nameOf: (exerciseId: string) => string
  /** How much the week needs this exercise (0 = plenty already). Decides which optional one goes first. */
  need?: (slot: PlannedSlot) => number
}

export interface FitResult {
  slots: PlannedSlot[]
  trimmed: Trim[]
  estimate: TimeBreakdown
  /** False when even the main lift alone does not fit. */
  fits: boolean
}

const isTendon = (s: PlannedSlot) => s.role === 'resilience'
const chosen = (s: PlannedSlot) => !!s.editId || !!s.today
const isWork = (p: PlannedSetLike) => p.setType !== 'warmup'

/** Work sets, counting a left and right pair as one. */
export const workSets = (p: readonly PlannedSetLike[]): number => {
  const work = p.filter(isWork)
  const count = (side: PlannedSetLike['side']) => work.filter((s) => s.side === side).length
  return count('both') + Math.max(count('left'), count('right'))
}

/** Removes the last work set (both sides of a pair); top sets and warm-ups stay. */
export function dropLastSet(p: readonly PlannedSetLike[]): PlannedSetLike[] | null {
  const at = p.findLastIndex((s) => s.setType === 'backoff' || s.setType === 'working' || s.setType === 'timed')
  if (at === -1) return null
  // Sides come in left and right pairs; an extra set for one side goes on its own.
  const count = (side: PlannedSetLike['side']) => p.filter((s) => isWork(s) && s.side === side).length
  const pair = p[at]!.side !== 'both' && count('left') === count('right')
  return [...p.slice(0, pair ? at - 1 : at), ...p.slice(at + 1)]
}

export function fitToTime(i: FitInput): FitResult {
  let slots = [...i.slots]
  let estimate = i.estimate(slots)
  const trimmed: Trim[] = []
  const over = () => estimate.total > i.budgetSec
  const update = (next: PlannedSlot[]) => {
    slots = next
    estimate = i.estimate(slots)
  }

  const drop = (pred: (s: PlannedSlot) => boolean, reason: string) => {
    while (over()) {
      const candidates = slots.filter(pred)
      if (!candidates.length) return
      // Least needed first; among equals, the last one planned.
      const least = Math.min(...candidates.map((s) => i.need?.(s) ?? 0))
      const gone = candidates.findLast((s) => (i.need?.(s) ?? 0) === least)!
      trimmed.push({ exerciseId: gone.exerciseId, what: i.nameOf(gone.exerciseId), reason })
      update(slots.filter((s) => s !== gone))
    }
  }
  const shrink = (pred: (s: PlannedSlot) => boolean, min: number, reason: string) => {
    const before = new Map(slots.map((s) => [s.exerciseId, workSets(s.prescription)]))
    let changed = true
    while (over() && changed) {
      changed = false
      for (const s of slots.filter(pred).reverse()) {
        if (!over()) break
        const current = slots.find((x) => x.exerciseId === s.exerciseId)!
        if (workSets(current.prescription) <= min) continue
        const shorter = dropLastSet(current.prescription)
        if (!shorter) continue
        update(slots.map((x) => (x === current ? { ...x, prescription: shorter } : x)))
        changed = true
      }
    }
    for (const s of slots) {
      const was = before.get(s.exerciseId)!
      const now = workSets(s.prescription)
      if (now < was) trimmed.push({ exerciseId: s.exerciseId, what: `${i.nameOf(s.exerciseId)}: ${now} of ${was} sets`, reason })
    }
  }

  const tendonSpare = (s: PlannedSlot) => isTendon(s) && !chosen(s) && !s.due
  // Suggested tendon work is ordered best first; the second one is the easiest to spare.
  const firstTendon = slots.find((s) => isTendon(s) && s.priority === 4)
  drop((s) => s.priority === 4 && s !== firstTendon && !s.due, 'Time: second tendon item left out')
  shrink((s) => s.role === 'accessory' && !chosen(s), 2, 'Time: fewer accessory sets')
  drop((s) => s.role === 'accessory' && s.priority === 3 && !chosen(s), 'Time: optional accessory left out')
  drop(tendonSpare, 'Time: optional tendon work left out')
  drop((s) => s.role === 'accessory' && !chosen(s), 'Time: accessory left out to protect the main work')
  shrink((s) => chosen(s) && (s.role === 'accessory' || isTendon(s)), 1, 'Time: fewer sets of a change you made')
  drop((s) => chosen(s) && (s.role === 'accessory' || isTendon(s)), 'Time: a change you made didn’t fit today')
  drop(isTendon, 'Time: tendon work moved to your next session')
  shrink((s) => s.role === 'secondary', 2, 'Time: fewer sets of the second lift')
  shrink((s) => s.role === 'main', 2, 'Time: fewer back-off sets')
  drop((s) => s.role === 'secondary', 'Time: secondary lift left out to protect the main lift')
  return { slots, trimmed, estimate, fits: !over() }
}

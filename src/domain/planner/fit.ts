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
 * Taking out something big can leave minutes over. Tendon work that is due and changes the athlete
 * accepted come back if they fit, with fewer sets if need be. Rests and warm-ups are never shortened,
 * and the main lift always stays. Pure.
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
  /** How much the week would miss this exercise (0 = plenty without it). The least missed goes first. */
  need?: (slot: PlannedSlot, all: readonly PlannedSlot[]) => number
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

/** The same work with at most `n` work sets (pairs count as one). */
function withSets(p: readonly PlannedSetLike[], n: number): PlannedSetLike[] {
  let out = [...p]
  while (workSets(out) > n) {
    const shorter = dropLastSet(out)
    if (!shorter) break
    out = shorter
  }
  return out
}

/** One step of the order above: which work, how few sets it may shrink to (0 = it may go), and what to say. */
interface Step {
  pick: (s: PlannedSlot) => boolean
  min: number
  reason: string
}

function steps(slots: readonly PlannedSlot[]): Step[] {
  const support = (s: PlannedSlot) => s.role === 'accessory' && !chosen(s)
  const change = (s: PlannedSlot) => chosen(s) && (s.role === 'accessory' || isTendon(s))
  // Suggested tendon work is ordered best first; the second one is the easiest to spare.
  const firstTendon = slots.find((s) => isTendon(s) && s.priority === 4)?.exerciseId
  return [
    { pick: (s) => s.priority === 4 && s.exerciseId !== firstTendon && !s.due, min: 0, reason: 'Time: second tendon item left out' },
    { pick: support, min: 2, reason: 'Time: fewer accessory sets' },
    { pick: (s) => support(s) && s.priority === 3, min: 0, reason: 'Time: optional accessory left out' },
    { pick: (s) => isTendon(s) && !chosen(s) && !s.due, min: 0, reason: 'Time: optional tendon work left out' },
    { pick: support, min: 0, reason: 'Time: accessory left out to protect the main work' },
    { pick: change, min: 1, reason: 'Time: fewer sets of a change you made' },
    { pick: change, min: 0, reason: 'Time: a change you made didn’t fit today' },
    { pick: isTendon, min: 0, reason: 'Time: tendon work moved to your next session' },
    { pick: (s) => s.role === 'secondary', min: 2, reason: 'Time: fewer sets of the second lift' },
    { pick: (s) => s.role === 'main', min: 2, reason: 'Time: fewer back-off sets' },
    { pick: (s) => s.role === 'secondary', min: 0, reason: 'Time: secondary lift left out to protect the main lift' },
  ]
}

export function fitToTime(i: FitInput): FitResult {
  const order = steps(i.slots)
  const reasons = new Map<string, string>()
  let slots = [...i.slots]
  let estimate = i.estimate(slots)
  const over = () => estimate.total > i.budgetSec
  const update = (next: PlannedSlot[]) => {
    slots = next
    estimate = i.estimate(slots)
  }
  const needOf = (s: PlannedSlot, all: readonly PlannedSlot[]) => i.need?.(s, all) ?? 0

  for (const step of order) {
    while (over()) {
      if (step.min) {
        // Sets go one at a time, from the bottom of the list up.
        const longest = slots.filter((s) => step.pick(s) && workSets(s.prescription) > step.min)
        if (!longest.length) break
        for (const s of longest.reverse()) {
          if (!over()) break
          reasons.set(s.exerciseId, step.reason)
          const shorter = dropLastSet(s.prescription)
          if (shorter) update(slots.map((x) => (x.exerciseId === s.exerciseId ? { ...x, prescription: shorter } : x)))
        }
      } else {
        const candidates = slots.filter(step.pick)
        if (!candidates.length) break
        // Least needed first; among equals, the last one planned.
        const need = new Map(candidates.map((s) => [s, needOf(s, slots)]))
        const least = Math.min(...need.values())
        const gone = candidates.findLast((s) => need.get(s) === least)!
        reasons.set(gone.exerciseId, step.reason)
        update(slots.filter((s) => s !== gone))
      }
    }
  }

  if (!over()) {
    const at = (s: PlannedSlot) => i.slots.findIndex((x) => x.exerciseId === s.exerciseId)
    const missing = i.slots.filter((s) => !slots.some((x) => x.exerciseId === s.exerciseId) && s.role !== 'secondary' && (s.due || chosen(s)))
    for (const s of missing.sort((a, b) => Number(!!b.due) - Number(!!a.due))) {
      for (let n = workSets(s.prescription); n >= 1; n--) {
        const next = [...slots, { ...s, prescription: withSets(s.prescription, n) }].sort((x, y) => at(x) - at(y))
        if (i.estimate(next).total > i.budgetSec) continue
        update(next)
        break
      }
    }
  }

  // One line per exercise, the first to go first.
  const trimmed = [...reasons].flatMap(([id, reason]): Trim[] => {
    const was = i.slots.find((s) => s.exerciseId === id)!
    const is = slots.find((s) => s.exerciseId === id)
    if (!is) return [{ exerciseId: id, what: i.nameOf(id), reason }]
    const [n, of] = [workSets(is.prescription), workSets(was.prescription)]
    if (n === of) return []
    return [{ exerciseId: id, what: `${i.nameOf(id)}: ${n} of ${of} sets`, reason: isTendon(was) ? 'Time: fewer tendon sets' : chosen(was) ? 'Time: fewer sets of a change you made' : reason }]
  })
  return { slots, trimmed, estimate, fits: !over() }
}

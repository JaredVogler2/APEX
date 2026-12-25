/**
 * Fits a session to the time available, before it starts and while it is running. One order for
 * every screen and the coach, from first to go to last:
 *   1. tendon work the week doesn't need
 *   2. the third set of accessories (the first sets of an exercise do most of the work)
 *   3. optional accessories, the least needed first
 *   4. supporting accessories
 *   5. changes the athlete accepted
 *   6. a second set of tendon work that is due, the second lift's third set, the main lift's fourth,
 *      and only then the tendon work itself
 *   7. more back-off sets of the main lift, then the second lift; of two main lifts, the second
 * Taking out something big can leave minutes over. They go back in the same order of importance: the
 * main lift's own sets up to three, tendon work that is due, the main lift's other sets, the second
 * lift's, another set of the tendon work, and changes the athlete accepted, with fewer sets if need
 * be. Rests and warm-ups are never shortened, one main
 * lift always stays, and sets that are already done are never taken away. Pure.
 */
import type { PlannedSetLike } from '../session/state'
import type { Role } from './templates'

export interface Trim {
  exerciseId: string
  what: string
  reason: string
}

/** What trimming needs to know about an exercise, planned or already under way. */
export interface FitSlot {
  exerciseId: string
  role: Role
  priority: 1 | 2 | 3 | 4
  prescription: PlannedSetLike[]
  /** Tendon work this week still needs. */
  due?: boolean
  editId?: string
  today?: boolean
}

export interface FitInput<T extends FitSlot, E extends { total: number }> {
  slots: readonly T[]
  budgetSec: number
  estimate: (slots: readonly T[]) => E
  nameOf: (exerciseId: string) => string
  /** How much the week would miss this exercise (0 = plenty without it). The least missed goes first. */
  need?: (slot: T, all: readonly T[]) => number
  /** Tells exercises apart; needed when one can be in the workout twice. */
  keyOf?: (slot: T) => string
  /** Work sets already done in a running workout. They stay whatever happens. */
  doneSets?: (slot: T) => number
}

export interface FitResult<T extends FitSlot, E extends { total: number }> {
  slots: T[]
  trimmed: Trim[]
  estimate: E
  /** False when even the main lift alone does not fit. */
  fits: boolean
}

/** A main lift isn't left out for a minute or two. */
const SLACK_SEC = 120
/** Sets of the main lift that outrank a week's tendon work. */
const MAIN_FIRST = 3

const isTendon = (s: FitSlot) => s.role === 'resilience'
const chosen = (s: FitSlot) => !!s.editId || !!s.today
const isWork = (p: Pick<PlannedSetLike, 'setType'>) => p.setType !== 'warmup'

/** Work sets, counting a left and right pair as one. */
export const workSets = (p: readonly Pick<PlannedSetLike, 'setType' | 'side'>[]): number => {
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
export function withSets(p: readonly PlannedSetLike[], n: number): PlannedSetLike[] {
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
  pick: (s: FitSlot) => boolean
  min: number
  reason: string
}

const dueTendon = (s: FitSlot) => isTendon(s) && !!s.due
const support = (s: FitSlot) => s.role === 'accessory' && !chosen(s)
const change = (s: FitSlot) => chosen(s) && (s.role === 'accessory' || isTendon(s)) && !dueTendon(s)
const STEPS: readonly Step[] = [
  { pick: (s) => isTendon(s) && !chosen(s) && !s.due, min: 0, reason: 'Time: optional tendon work left out' },
  { pick: support, min: 2, reason: 'Time: fewer accessory sets' },
  { pick: (s) => support(s) && s.priority === 3, min: 0, reason: 'Time: optional accessory left out' },
  { pick: support, min: 0, reason: 'Time: accessory left out to protect the main work' },
  { pick: change, min: 1, reason: 'Time: fewer sets of a change you made' },
  { pick: change, min: 0, reason: 'Time: a change you made didn’t fit today' },
  { pick: dueTendon, min: 1, reason: 'Time: fewer tendon sets' },
  { pick: (s) => s.role === 'secondary', min: 2, reason: 'Time: fewer sets of the second lift' },
  { pick: (s) => s.role === 'main', min: MAIN_FIRST, reason: 'Time: fewer back-off sets' },
  { pick: dueTendon, min: 0, reason: 'Time: tendon work moved to your next workout' },
  { pick: (s) => s.role === 'main', min: 2, reason: 'Time: fewer back-off sets' },
  { pick: (s) => s.role === 'secondary', min: 0, reason: 'Time: secondary lift left out to protect the main lift' },
  { pick: (s) => s.role === 'main', min: 0, reason: 'Time: second lift left out to protect the first' },
]

export function fitToTime<T extends FitSlot, E extends { total: number }>(i: FitInput<T, E>): FitResult<T, E> {
  const keyOf = i.keyOf ?? ((s: T) => s.exerciseId)
  const doneSets = i.doneSets ?? (() => 0)
  const reasons = new Map<string, string>()
  let slots = [...i.slots]
  let estimate = i.estimate(slots)
  const over = () => estimate.total > i.budgetSec
  const mains = () => slots.filter((s) => s.role === 'main').length
  const update = (next: T[]) => {
    slots = next
    estimate = i.estimate(slots)
  }
  const at = (s: T) => i.slots.findIndex((x) => keyOf(x) === keyOf(s))
  const replace = (s: T, prescription: PlannedSetLike[]) => update(slots.map((x) => (keyOf(x) === keyOf(s) ? { ...x, prescription } : x)))

  for (const step of STEPS) {
    while (over()) {
      if (step.min) {
        // Sets go one at a time, from the bottom of the list up.
        const longest = slots.filter((s) => step.pick(s) && workSets(s.prescription) > Math.max(step.min, doneSets(s)))
        let shorter = false
        for (const s of longest.reverse()) {
          if (!over()) break
          const next = dropLastSet(s.prescription)
          if (!next) continue
          shorter = true
          reasons.set(keyOf(s), step.reason)
          replace(s, next)
        }
        if (!shorter) break
      } else {
        // An exercise that is under way ends with the sets already done.
        const candidates = slots.filter((s) => step.pick(s) && (!doneSets(s) || workSets(s.prescription) > doneSets(s)))
        if (!candidates.length || (candidates[0]!.role === 'main' && (mains() < 2 || estimate.total <= i.budgetSec + SLACK_SEC))) break
        // Least needed first; among equals, the last one planned.
        const need = new Map(candidates.map((s) => [s, s.role === 'main' ? 0 : (i.need?.(s, slots) ?? 0)]))
        const least = Math.min(...need.values())
        const gone = candidates.findLast((s) => need.get(s) === least)!
        reasons.set(keyOf(gone), step.reason)
        if (doneSets(gone)) replace(gone, withSets(gone.prescription, doneSets(gone)))
        else update(slots.filter((s) => s !== gone))
      }
    }
  }

  if (!over()) {
    // As many sets as fit, of an exercise that is out or shorter than planned.
    const giveBack = (s: T, most = Infinity) => {
      const now = slots.find((x) => keyOf(x) === keyOf(s))
      for (let n = Math.min(most, workSets(s.prescription)); n > (now ? workSets(now.prescription) : 0); n--) {
        const more = { ...s, prescription: withSets(s.prescription, n) }
        const next = now ? slots.map((x) => (x === now ? more : x)) : [...slots, more].sort((x, y) => at(x) - at(y))
        if (i.estimate(next).total > i.budgetSec) continue
        update(next)
        return
      }
    }
    const main = i.slots.filter((s) => s.role === 'main' && slots.some((x) => keyOf(x) === keyOf(s)))
    const missing = i.slots.filter((s) => s.role !== 'main' && s.role !== 'secondary' && !slots.some((x) => keyOf(x) === keyOf(s)))
    const kept = i.slots.filter((s) => slots.some((x) => keyOf(x) === keyOf(s)))
    for (const s of main) giveBack(s, MAIN_FIRST)
    for (const s of missing.filter((x) => x.due)) giveBack(s)
    for (const s of main) giveBack(s)
    for (const s of kept.filter((x) => x.role === 'secondary')) giveBack(s)
    for (const s of kept.filter(dueTendon)) giveBack(s)
    for (const s of missing.filter((x) => !x.due && chosen(x))) giveBack(s)
  }

  // One line per exercise, the first to go first.
  const trimmed = [...reasons].flatMap(([key, reason]): Trim[] => {
    const was = i.slots.find((s) => keyOf(s) === key)!
    const is = slots.find((s) => keyOf(s) === key)
    const name = i.nameOf(was.exerciseId)
    if (!is) return [{ exerciseId: was.exerciseId, what: name, reason }]
    const [n, of] = [workSets(is.prescription), workSets(was.prescription)]
    if (n === of) return []
    return [{ exerciseId: was.exerciseId, what: `${name}: ${n} of ${of} sets`, reason: isTendon(was) ? 'Time: fewer tendon sets' : chosen(was) ? 'Time: fewer sets of a change you made' : reason }]
  })
  return { slots, trimmed, estimate, fits: estimate.total <= i.budgetSec + (mains() > 1 ? SLACK_SEC : 0) }
}

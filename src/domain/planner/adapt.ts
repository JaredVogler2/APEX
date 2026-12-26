/**
 * In-session adaptation: proposals only, each with a reason. Safety first (pain stops the
 * exercise; nothing else is suggested for it), then load. A miss or a much harder set lowers the
 * remaining sets by about 5%, or by what the set showed when it was far short. A much easier top set
 * allows one small increment on back-offs, never more, never under a hold and never above a limit.
 * A set the athlete made heavier on purpose says nothing about the planned ones. One side's sets
 * never change the other's. Every change needs a tap, and one set asks for it once: sets that were
 * changed for it already stay as they are when it is logged again. Running late is handled in
 * session/refit.ts.
 */
import type { PlannedSetLike } from '../session/state'
import { anotherSet, loggedReserve, missedReps, shownReps, type EffortSet } from '../strength/estimate'
import { farShort, usableLoad } from './progression'

export interface AdaptInput<P extends PlannedSetLike = PlannedSetLike> {
  role: 'main' | 'secondary' | 'accessory' | 'resilience'
  prescription: readonly P[]
  /** `planned` is what the plan asked for when the set was logged; null for an extra set. */
  logged: readonly (Omit<EffortSet, 'planned' | 'rpe'> & { rpe?: number | null; setType: string; painScore: number | null; planned?: PlannedSetLike | null })[]
  incrementKg: number
  safety: 'ok' | 'hold' | 'blocked'
  maxLoadKg?: number | null
}

export type Adjustment<P extends PlannedSetLike = PlannedSetLike> =
  | { kind: 'stop-exercise'; reason: string; consequential: false }
  /** `prescription` is the whole exercise after a yes; `loadKg` the weight of the next set it changes. */
  | { kind: 'reduce-load' | 'increase-load'; reason: string; consequential: true; loadKg: number; prescription: P[] }

const EPS = 1e-6
/** Below this share of the planned weight the athlete chose another one; above it, it is the plates at hand. */
const LIGHTER = 0.95

export function adaptSession<P extends PlannedSetLike>(i: AdaptInput<P>): Adjustment<P>[] {
  if (i.safety === 'blocked' || i.logged.some((s) => (s.painScore ?? 0) >= 4)) {
    return [{ kind: 'stop-exercise', reason: 'Pain or a safety restriction: stop this exercise for today. Don’t push through pain.', consequential: false }]
  }
  const done = i.logged.filter((s) => s.setType !== 'warmup')
  const last = done.at(-1)
  const plan = last?.planned === undefined ? i.prescription.filter((p) => p.setType !== 'warmup')[done.length - 1] : last.planned
  if (!last || !plan || plan.targetReps === null || last.reps === null || i.role === 'resilience') return []
  const set: EffortSet = { ...last, rpe: last.rpe ?? null, planned: plan }
  if (anotherSet(set)) return []

  const { targetReps, targetRir, side } = plan
  const ahead = (p: P, n: number) => n >= i.logged.length && p.setType !== 'warmup' && (p.side === side || p.side === 'both' || side === 'both')
  const change = (kind: 'reduce-load' | 'increase-load', reason: string, to: (p: P) => number | null): Adjustment<P>[] => {
    const prescription = i.prescription.map((p, n) => {
      const kg = ahead(p, n) ? to(p) : null
      return kg === null || kg === p.targetLoadKg ? p : { ...p, targetLoadKg: kg }
    })
    const next = prescription.find((p, n) => p !== i.prescription[n])
    return next ? [{ kind, reason, consequential: true, loadKg: next.targetLoadKg!, prescription }] : []
  }
  /** The weight for a set ahead that goes with what this set was planned at, however it was changed since. */
  const asPlanned = (p: P): number | null => {
    const at = plan.targetLoadKg ?? last.loadKg
    return at && p.targetReps !== null ? (at * (30 + targetReps + (targetRir ?? 2))) / (30 + p.targetReps + (p.targetRir ?? 2)) : null
  }
  /** The sets ahead at this share of their planned weight; at the weight just used where the plan left it open. */
  const lower = (share: number, reason: string) =>
    change('reduce-load', reason, (p) => {
      const from = p.targetLoadKg ?? (p.targetReps === targetReps && last.loadKg ? last.loadKg : null)
      if (from === null || from <= 0) return null
      const planned = asPlanned(p)
      const enough = p.targetLoadKg !== null && planned !== null && from <= usableLoad(planned * share, i.incrementKg, planned) + EPS
      return enough ? null : Math.min(from, usableLoad(from * share, i.incrementKg, from))
    })

  const share = plan.targetLoadKg && last.loadKg ? last.loadKg / plan.targetLoadKg : 1
  const lighter = share < LIGHTER ? share : 1
  const shown = shownReps(set)
  const off = (x: number) => `about ${Math.round(100 * (1 - x))}%`
  if (missedReps(set)) {
    const to = lighter * (farShort(shown, targetReps) ?? 0.95)
    return lower(to, `Missed reps on the last set (${last.reps} of ${targetReps}): take ${off(to)} off the remaining sets.`)
  }
  if (targetRir === null) return []
  const reserve = loggedReserve(set) === null ? null : shown - targetReps
  if (reserve !== null && reserve <= targetRir - 2)
    return lower(lighter * 0.95, `Harder than planned (${reserve} left, ${targetRir} planned): ${off(lighter * 0.95)} lighter for the remaining sets.`)
  if (lighter < 1) {
    // Sets planned at the same weight follow the athlete's choice by themselves; the others don't.
    const to = (lighter * (30 + shown)) / (30 + targetReps + targetRir)
    const others = i.prescription.some((p, n) => ahead(p, n) && p.targetLoadKg !== null && p.targetLoadKg !== plan.targetLoadKg)
    return others && to <= LIGHTER ? lower(to, `You took less weight than planned: ${off(to)} lighter for the remaining sets fits that.`) : []
  }
  if (i.safety === 'ok' && plan.setType === 'top' && reserve !== null && reserve >= targetRir + 2)
    return change('increase-load', `Top set moved easily (${reserve} left, ${targetRir} planned): back-offs can go up by the smallest jump.`, (p) => {
      const to = p.setType === 'backoff' && p.targetLoadKg !== null && p.targetLoadKg <= (asPlanned(p) ?? Infinity) + EPS ? p.targetLoadKg + i.incrementKg : null
      return to !== null && to <= (i.maxLoadKg ?? Infinity) + EPS ? to : null
    })
  return []
}

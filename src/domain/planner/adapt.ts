/**
 * In-session adaptation: proposals only, each with a reason. Safety first (pain stops the
 * exercise; nothing else is suggested for it), then load (a miss or a much harder set lowers the
 * remaining sets ~5%; a much easier top set allows one small increment on back-offs, never more),
 * then time (drop optional work, never shorten rests). Consequential changes need confirmation.
 */
import type { PlannedSetLike } from '../session/state'

export interface AdaptInput {
  role: 'main' | 'secondary' | 'accessory' | 'resilience'
  prescription: readonly PlannedSetLike[]
  logged: readonly { setType: string; reps: number | null; loadKg: number | null; rir: number | null; completed: boolean; painScore: number | null }[]
  remaining: readonly { slotId: string; name: string; optional: boolean; estSec: number }[]
  elapsedSec: number
  budgetSec: number
  /** Estimated time for everything still planned, this exercise included. */
  remainingSec: number
  incrementKg: number
  safety: 'ok' | 'hold' | 'blocked'
}

export type Adjustment =
  | { kind: 'stop-exercise'; reason: string; consequential: false }
  | { kind: 'reduce-load'; pct: number; reason: string; consequential: true }
  | { kind: 'increase-load'; kg: number; reason: string; consequential: true }
  | { kind: 'drop-slot'; slotId: string; reason: string; consequential: true }

export function adaptSession(i: AdaptInput): Adjustment[] {
  const out: Adjustment[] = []
  if (i.safety === 'blocked' || i.logged.some((s) => (s.painScore ?? 0) >= 4)) {
    return [{ kind: 'stop-exercise', reason: 'Pain or a safety restriction: stop this exercise for today. Don’t push through pain.', consequential: false }]
  }
  const planned = i.prescription.filter((p) => p.setType !== 'warmup')
  const done = i.logged.filter((s) => s.setType !== 'warmup')
  const last = done[done.length - 1]
  const lastPlan = planned[done.length - 1]
  const remainingSets = planned.length - done.length
  if (last && lastPlan && remainingSets > 0 && i.role !== 'resilience') {
    const targetReps = lastPlan.targetReps ?? 0
    const targetRir = lastPlan.targetRir
    const missed = !last.completed || (last.reps !== null && last.reps < targetReps)
    if (missed) out.push({ kind: 'reduce-load', pct: 5, reason: `Missed reps on the last set (${last.reps ?? 0} of ${targetReps}): take about 5% off the remaining sets.`, consequential: true })
    else if (targetRir !== null && last.rir !== null && last.rir < targetRir - 1) out.push({ kind: 'reduce-load', pct: 5, reason: `Harder than planned (RIR ${last.rir} vs ${targetRir}): about 5% lighter for the remaining sets.`, consequential: true })
    else if (i.safety === 'ok' && lastPlan.setType === 'top' && targetRir !== null && last.rir !== null && last.rir >= targetRir + 2 && (last.reps ?? 0) >= targetReps) {
      out.push({ kind: 'increase-load', kg: i.incrementKg, reason: `Top set moved easily (RIR ${last.rir} vs ${targetRir}): back-offs can go up by the smallest jump.`, consequential: true })
    }
  }
  const projected = i.elapsedSec + i.remainingSec
  if (projected > i.budgetSec + 300) {
    let over = projected - i.budgetSec
    for (const r of [...i.remaining].reverse()) {
      if (over <= 300) break
      if (!r.optional) continue
      out.push({ kind: 'drop-slot', slotId: r.slotId, reason: `Running about ${Math.round(over / 60)} min over the plan: skip ${r.name} (optional).`, consequential: true })
      over -= r.estSec
    }
  }
  return out
}

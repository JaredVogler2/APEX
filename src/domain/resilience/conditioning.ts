/**
 * Targeted conditioning suggestions that fit in about 5–8 minutes. Prioritizes tissues loaded by
 * today's main lifts and tissues without recent targeted work; skips anything constrained by
 * symptoms or restrictions and never suggests advanced reactive work by default. Suggestions are
 * optional extras, never obligatory volume.
 */
import type { TissueId } from '../body/regions'
import type { CatalogExercise } from '../catalog/types'
import { equipmentAvailable, type Inventory } from '../catalog/graph'
import { estimateItem } from '../timing/timeModel'
import { defaultPrescription } from '../session/drafts'
import type { TissueExposure } from './exposure'
import { checkExercise, type SafetyConstraints } from './safety'
import { targetsTissue } from './targets'

export const LIFT_TISSUES: Record<'bench' | 'squat' | 'deadlift', readonly TissueId[]> = {
  bench: ['distal-triceps', 'pec-tendon', 'rotator-cuff'],
  squat: ['patellar-tendon', 'quadriceps-tendon', 'adductor-tendons'],
  deadlift: ['proximal-hamstring', 'wrist-finger-flexors'],
}

/** Lifts whose tendons an exercise targets. */
export const tendonLiftsOf = (ex: CatalogExercise | undefined): ('bench' | 'squat' | 'deadlift')[] =>
  (['bench', 'squat', 'deadlift'] as const).filter((lift) => LIFT_TISSUES[lift].some((t) => targetsTissue(ex, t)))

export interface ConditioningSuggestion {
  exercise: CatalogExercise
  tissues: TissueId[]
  reason: string
  estSec: number
}

export function suggestConditioning(args: {
  pool: readonly CatalogExercise[]
  exposure: ReadonlyMap<TissueId, TissueExposure>
  constraints: SafetyConstraints
  inventory: Inventory | null
  mainLifts: readonly ('bench' | 'squat' | 'deadlift')[]
  /** 'today' when the main lifts are in today's plan; 'general' for the overall goal lifts. */
  liftContext?: 'today' | 'general'
  maxSec?: number
  maxItems?: number
  /** Tendons the weekly plan already takes care of. */
  covered?: ReadonlySet<TissueId>
}): ConditioningSuggestion[] {
  const maxSec = args.maxSec ?? 8 * 60
  const maxItems = args.maxItems ?? 2
  const score = new Map<TissueId, { s: number; why: string }>()
  const bump = (t: TissueId, s: number, why: string) => {
    const cur = score.get(t)
    if (!cur || s > cur.s) score.set(t, { s, why })
  }
  const today = args.liftContext === 'today'
  for (const lift of args.mainLifts) for (const t of LIFT_TISSUES[lift]) bump(t, 3, today ? `Pairs with today's ${lift}` : `Supports your ${lift}`)
  for (const [t, e] of args.exposure) {
    if (!e.targetedRecent) bump(t, (score.get(t)?.s ?? 0) + 1, 'No targeted work in 2 weeks')
    if (e.status === 'gap') bump(t, 2.5, 'Exposure gap — keep tissues used to load')
  }
  for (const t of args.covered ?? []) score.delete(t)
  for (const [t] of args.constraints.tissueLimits) score.delete(t)
  for (const t of args.constraints.holdTissues) score.delete(t)

  const candidates: { ex: CatalogExercise; tissues: TissueId[]; value: number; reason: string; sec: number }[] = []
  for (const ex of args.pool) {
    if (ex.category !== 'resilience' || !ex.resilience || ex.resilience.advanced || ex.deprecated) continue
    if (args.inventory && args.inventory.kinds.size > 0 && !equipmentAvailable(ex, args.inventory)) continue
    if (checkExercise(ex, args.constraints).mode !== 'ok') continue
    const hits = ex.resilience.focus.filter((t) => score.has(t))
    if (!hits.length) continue
    const value = hits.reduce((v, t) => v + score.get(t)!.s, 0)
    const p = defaultPrescription(ex, { sets: 2, role: 'resilience' })
    const sec = estimateItem({ setupSec: ex.typical.setupSec, secPerRep: ex.typical.secPerRep, sets: p.map((s) => ({ reps: s.targetReps ?? 10, durationSec: s.targetDurationSec, restSec: s.restSec, tempo: s.tempo })) }).total
    candidates.push({ ex, tissues: hits, value, reason: score.get(hits[0]!)!.why, sec })
  }
  candidates.sort((a, b) => b.value - a.value || a.sec - b.sec || a.ex.id.localeCompare(b.ex.id))
  const out: ConditioningSuggestion[] = []
  const covered = new Set<TissueId>()
  let total = 0
  for (const c of candidates) {
    if (out.length >= maxItems) break
    if (c.tissues.every((t) => covered.has(t))) continue
    if (total + c.sec > maxSec) continue
    out.push({ exercise: c.ex, tissues: c.tissues, reason: c.reason, estSec: Math.round(c.sec) })
    c.tissues.forEach((t) => covered.add(t))
    total += c.sec
  }
  return out
}

/**
 * Turns one chosen exercise into planned sets: main and supporting lifts from their scheme,
 * accessories and tendon work from their own rep range or hold time. All targets come from
 * progression.ts, so every weight, rep and second carries its reason.
 */
import type { CatalogExercise } from '../catalog/types'
import { defaultPrescription, defaultRest, expandUnilateral } from '../session/drafts'
import type { PlannedSetLike } from '../session/state'
import { loadForReps } from '../strength/e1rm'
import { warmupRamp } from '../warmup/warmup'
import type { PlannedSlot, PlannerInput } from './generate'
import { holdTarget, topTarget, type LoadChange, type Target } from './progression'
import type { LiftKey, Phase, Scheme, SlotSpec } from './templates'

export interface Work {
  spec: SlotSpec & { priority: 1 | 2 | 3 | 4 }
  ex: CatalogExercise
  scheme: Scheme
  rationale: string[]
  substitutedFor?: string
  hold: boolean
  maxLoadKg: number | null
  backoffDelta: number
  extra: ('heavy-single' | 'technique')[]
  incrementFactor: number
}

/** The competition lift itself uses the lift's estimate and baseline whatever its role today. */
export const COMPETITION: Record<LiftKey, string> = { bench: 'bench-press', squat: 'back-squat', deadlift: 'deadlift' }

/** Review weeks do about 60% of the sets, never fewer than one. */
export const reviewSets = (n: number, phase: Phase) => (phase === 'review' ? Math.max(1, Math.round(n * 0.6)) : n)

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

/** The rep range an accessory progresses through, from its catalog entry. */
export function accessoryRange(ex: CatalogExercise): [number, number] {
  const lo = clamp(ex.typical.repRange[0], 5, 15)
  return [lo, clamp(ex.typical.repRange[1], lo + 2, 20)]
}

const UNLOADED: Partial<Record<CatalogExercise['loadConvention'], 'bodyweight-plus' | 'other'>> = {
  'bodyweight-plus': 'bodyweight-plus',
  none: 'other',
  band: 'other',
  assistance: 'other',
}

export interface SupportOptions {
  sets: number
  role: 'accessory' | 'resilience'
  hold: boolean
  maxLoadKg: number | null
  /** Reps to leave, when different from the usual two. */
  rir?: number
  incrementFactor?: number
}

export interface SupportWork {
  prescription: PlannedSetLike[]
  rationale: string
  change?: LoadChange
  lastLoadKg?: number
}

/** Sets of an accessory or a tendon exercise, progressed from its own log. */
export function supportWork(ex: CatalogExercise, input: PlannerInput, phase: Phase, o: SupportOptions): SupportWork {
  const inc = Math.max(0.5, input.incrementKg(ex.id) * (o.incrementFactor ?? 1))
  const base = defaultPrescription(ex, { sets: o.sets, role: o.role })
  if (ex.tracking === 'time') {
    const shortest = ex.resilience?.holdSec ?? ex.typical.repRange[0]
    const t = holdTarget({
      range: [shortest, Math.max(shortest, ex.typical.repRange[1])],
      last: input.lastHold?.(ex.id) ?? null,
      loadable: ex.loadConvention !== 'none' && ex.loadConvention !== 'band' && ex.loadConvention !== 'assistance',
      incrementKg: inc,
      hold: o.hold,
      easier: phase === 'review' || input.readiness === 'low',
    })
    return {
      prescription: base.map((s) => ({ ...s, targetDurationSec: t.durationSec, targetLoadKg: t.loadKg })),
      rationale: t.reasons.join(' '),
      change: t.change,
    }
  }
  const range = accessoryRange(ex)
  const rir = o.rir ?? 2
  const unloaded = UNLOADED[ex.loadConvention]
  const target = (side?: 'left' | 'right') => {
    const last = input.lastSet(ex.id, range[0], { repsMax: range[1], rir, ...(side ? { side } : {}) })
    return {
      last,
      ...topTarget({
        strategy: 'double-progression',
        scheme: { label: '', straight: { sets: o.sets, reps: range[0], repsMax: range[1], rir } },
        e1rmKg: unloaded ? null : input.exerciseE1rm(ex.id),
        baseline: null,
        last,
        incrementKg: inc,
        hold: o.hold,
        maxLoadKg: o.maxLoadKg,
        readinessLow: input.readiness === 'low',
        phase,
        daysSinceTrained: input.daysSinceTrained?.(ex.id) ?? null,
        repRange: range,
        ...(unloaded ? { unloaded } : {}),
      }),
    }
  }
  const planned = (t: Target, s: PlannedSetLike): PlannedSetLike => ({
    ...s,
    targetReps: t.reps,
    targetRepsMax: t.repsMax,
    targetLoadKg: t.loadKg,
    // Slow tendon work is judged by control and comfort, not by reps left.
    targetRir: o.role === 'resilience' ? null : t.rir,
  })
  if (ex.laterality !== 'unilateral') {
    const t = target()
    return { prescription: base.map((s) => planned(t, s)), rationale: t.reasons.join(' '), change: t.change, ...(t.last ? { lastLoadKg: t.last.loadKg } : {}) }
  }
  // One-sided work follows each side's own log, so a weaker arm or leg is never handed the other
  // side's weight. The weaker side goes first, while the athlete is fresh.
  const left = target('left')
  const right = target('right')
  const differ = Math.abs((left.loadKg ?? 0) - (right.loadKg ?? 0)) > 1e-6
  const weakerFirst = (left.loadKg ?? 0) <= (right.loadKg ?? 0) ? (['left', 'right'] as const) : (['right', 'left'] as const)
  const t = weakerFirst[0] === 'left' ? left : right
  const switchRest = base.find((s) => s.side === 'left')?.restSec ?? 15
  const fullRest = base.find((s) => s.side === 'right')?.restSec ?? defaultRest(ex, o.role)
  const pairs = base.filter((s) => s.side === 'left')
  return {
    prescription: pairs.flatMap((s) =>
      weakerFirst.map((side, i) => planned(side === 'left' ? left : right, { ...s, side, restSec: i === 0 ? switchRest : fullRest })),
    ),
    rationale: `${differ ? 'Each side follows its own log, weaker side first. ' : ''}${t.reasons.join(' ')}`,
    change: t.change,
    ...(t.last ? { lastLoadKg: t.last.loadKg } : {}),
  }
}

export function buildSlot(w: Work, input: PlannerInput, phase: Phase): PlannedSlot {
  const { ex, spec, scheme } = w
  const rationale: string[] = [...w.rationale]
  if (w.substitutedFor) rationale.push(`Instead of ${input.pool.find((e) => e.id === w.substitutedFor)?.name ?? w.substitutedFor}.`)
  const common = {
    exerciseId: ex.id,
    priority: spec.priority,
    optional: spec.priority >= 3,
    ...(spec.lift ? { lift: spec.lift } : {}),
    ...(w.substitutedFor ? { substitutedFor: w.substitutedFor } : {}),
  }

  if (spec.role === 'resilience' || ex.category === 'resilience' || ex.tracking === 'time' || spec.scheme === 'accessory') {
    const role = spec.role === 'resilience' || ex.category === 'resilience' ? 'resilience' : 'accessory'
    const work = supportWork(ex, input, phase, {
      sets: role === 'resilience' ? 2 : reviewSets(scheme.straight?.sets ?? 3, phase),
      role,
      hold: w.hold,
      maxLoadKg: w.maxLoadKg,
      incrementFactor: w.incrementFactor,
    })
    return {
      ...common,
      role: role === 'resilience' ? 'resilience' : spec.role,
      prescription: work.prescription,
      rationale: [...rationale, work.rationale || 'Tendon and stability work.'].join(' '),
      ...(work.change ? { change: work.change } : {}),
      ...(work.lastLoadKg !== undefined ? { lastLoadKg: work.lastLoadKg } : {}),
      ...(role === 'accessory' ? { scheme: spec.scheme } : {}),
    }
  }

  const inc = Math.max(0.5, input.incrementKg(ex.id) * w.incrementFactor)
  const roundDown = (kg: number) => Math.floor(kg / inc + 1e-6) * inc
  const rest = defaultRest(ex, spec.role === 'main' ? 'main' : spec.role === 'secondary' ? 'secondary' : 'accessory')
  const liftState = spec.lift && COMPETITION[spec.lift] === ex.id ? input.lifts[spec.lift] : undefined
  const e1rm = liftState?.e1rmKg ?? input.exerciseE1rm(ex.id)
  const reps = scheme.top?.reps ?? scheme.straight!.reps
  const last = input.lastSet(ex.id, reps, { repsMax: scheme.straight?.repsMax ?? null, rir: scheme.top?.rir ?? scheme.straight!.rir })
  const target = topTarget({
    strategy: input.template.strategy,
    scheme,
    e1rmKg: e1rm,
    baseline: liftState?.baseline ?? null,
    last,
    incrementKg: inc,
    hold: w.hold,
    maxLoadKg: w.maxLoadKg,
    readinessLow: input.readiness === 'low',
    phase,
    daysSinceTrained: input.daysSinceTrained?.(ex.id) ?? null,
  })
  rationale.push(...target.reasons)
  const sets: PlannedSetLike[] = []
  const base = { targetDurationSec: null, tempo: ex.resilience?.tempo ?? null, side: 'both' as const }
  const load = target.loadKg
  // Warm-ups before main work when the load is known.
  if (spec.role === 'main' && load !== null && load > 0) {
    for (const wu of warmupRamp({ working: load, bar: input.barKg(ex.id), round: roundDown, workingReps: reps, heavy: reps <= 3 }))
      sets.push({ ...base, setType: 'warmup', targetReps: wu.reps, targetRepsMax: null, targetLoadKg: wu.load, targetRir: null, restSec: wu.restSec })
  }
  if (scheme.top) {
    sets.push({ ...base, setType: 'top', targetReps: scheme.top.reps, targetRepsMax: null, targetLoadKg: load, targetRir: target.rir, restSec: rest })
    if (w.extra.includes('heavy-single') && e1rm !== null)
      sets.push({ ...base, setType: 'top', targetReps: 1, targetRepsMax: null, targetLoadKg: roundDown(Math.min(loadForReps(e1rm, 1, 2), (load ?? 0) * 1.08)), targetRir: 2, restSec: rest })
    const n = Math.max(1, reviewSets(scheme.backoff!.sets, phase) + w.backoffDelta)
    for (let i = 0; i < n; i++)
      sets.push({ ...base, setType: 'backoff', targetReps: scheme.backoff!.reps, targetRepsMax: null, targetLoadKg: load !== null ? roundDown(load * scheme.backoff!.pct) : null, targetRir: target.rir + 1, restSec: rest })
  } else {
    const st = scheme.straight!
    const n = Math.max(1, reviewSets(st.sets, phase) + (spec.role === 'main' ? w.backoffDelta : 0))
    for (let i = 0; i < n; i++)
      sets.push({ ...base, setType: 'working', targetReps: st.reps, targetRepsMax: target.repsMax, targetLoadKg: load, targetRir: target.rir, restSec: rest })
  }
  if (w.extra.includes('technique') && load !== null)
    for (let i = 0; i < 2; i++)
      sets.push({ ...base, setType: 'working', targetReps: 3, targetRepsMax: null, targetLoadKg: roundDown(load * 0.8), targetRir: 4, restSec: Math.round(rest * 0.6) })
  return {
    ...common,
    role: spec.role,
    prescription: ex.laterality === 'unilateral' ? expandUnilateral(sets) : sets,
    rationale: rationale.join(' '),
    change: target.change,
    ...(last ? { lastLoadKg: last.loadKg } : {}),
    scheme: spec.scheme,
  }
}

/**
 * Turns one chosen exercise into planned sets: main and supporting lifts from their scheme,
 * accessories and tendon work from their own rep range or hold time. All targets come from
 * progression.ts, so every weight, rep and second carries its reason. No set of any kind, warm-ups and
 * extras included, goes above a weight limit.
 */
import type { CatalogExercise } from '../catalog/types'
import { defaultPrescription, defaultRest } from '../session/drafts'
import type { PlannedSetLike } from '../session/state'
import { epley, loadForReps } from '../strength/e1rm'
import { SUPPORT_LIFTS } from '../strength/ratios'
import type { LocalDate } from '../time/time'
import { warmupRamp } from '../warmup/warmup'
import type { PlannedSlot, PlannerInput } from './generate'
import { breakStep, holdTarget, topTarget, type HoldTarget, type LastSet, type LoadChange, type Target } from './progression'
import { SCHEMES, type LiftKey, type Phase, type Scheme, type SlotSpec } from './templates'

export interface Work {
  spec: SlotSpec
  ex: CatalogExercise
  scheme: Scheme
  rationale: string[]
  substitutedFor?: string
  from?: 'plateau'
  hold: boolean
  maxLoadKg: number | null
  /** Sets an accepted change adds or takes away. */
  moreSets: number
  /** A week with about a third fewer sets of this lift. */
  fewerSets?: boolean
  extra: ('heavy-single' | 'technique')[]
  incrementFactor: number
  /** The first work for this lift today, so it gets its own warm-up sets even as the second lift. */
  coldStart?: boolean
  /** A test right after other work for the same lift: two warm-up sets are enough. */
  warm?: boolean
}

/** The competition lift itself uses the lift's estimate and baseline whatever its role today. */
export const COMPETITION: Record<LiftKey, string> = { bench: 'bench-press', squat: 'back-squat', deadlift: 'deadlift' }

/** Lighter weeks do about 60% of the sets, never fewer than one. */
export const reviewSets = (n: number, phase: Phase) => (phase === 'review' ? Math.max(1, Math.round(n * 0.6)) : n)

const fewer = (n: number, w: Pick<Work, 'fewerSets'>) => (w.fewerSets ? Math.max(1, Math.round((n * 2) / 3)) : n)

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

/** Warm-up sets of a second lift: the body is warm by then, the movement is not. */
const SECOND_LIFT_WARMUPS = 3

/** With no known weight, a few sets to find it. They take time too, so the plan counts them. */
const FINDING_SETS = [
  { reps: 8, restSec: 45 },
  { reps: 5, restSec: 60 },
  { reps: 3, restSec: 90 },
] as const

/** The rep range an accessory progresses through, from its catalog entry. */
export function accessoryRange(ex: CatalogExercise): [number, number] {
  const lo = clamp(ex.typical.repRange[0], 5, 15)
  return [lo, clamp(ex.typical.repRange[1], lo + 2, 20)]
}

const EPS = 1e-6

/** Every set within a weight limit: at the heaviest weight there is below it, or at the limit itself. */
function withinLimit(sets: PlannedSetLike[], maxLoadKg: number | null, incrementKg: number): PlannedSetLike[] {
  if (maxLoadKg === null) return sets
  const most = Math.floor(maxLoadKg / incrementKg + EPS) * incrementKg || maxLoadKg
  return sets.map((s) => (s.targetLoadKg !== null && s.targetLoadKg > maxLoadKg + EPS ? { ...s, targetLoadKg: most } : s))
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
  /** One-sided work: one more set on this side. */
  extraSide?: 'left' | 'right'
}

export interface SupportWork {
  prescription: PlannedSetLike[]
  rationale: string
  change?: LoadChange
  lastOn?: LocalDate
}

const lastOn = (last: LastSet | null): { lastOn?: LocalDate } => (last?.localDate ? { lastOn: last.localDate } : {})

/** Sets of an accessory or a tendon exercise, progressed from its own log. */
export function supportWork(ex: CatalogExercise, input: PlannerInput, phase: Phase, o: SupportOptions): SupportWork {
  const inc = Math.max(0.5, input.incrementKg(ex.id) * (o.incrementFactor ?? 1))
  const base = defaultPrescription(ex, { sets: o.sets, role: o.role })
  if (ex.tracking === 'time') {
    const shortest = ex.resilience?.holdSec ?? ex.typical.repRange[0]
    const target = (side?: 'left' | 'right') =>
      holdTarget({
        range: [shortest, Math.max(shortest, ex.typical.repRange[1])],
        last: input.lastHold?.(ex.id, side) ?? null,
        loadable: ex.loadConvention !== 'none' && ex.loadConvention !== 'band' && ex.loadConvention !== 'assistance',
        incrementKg: inc,
        hold: o.hold,
        easier: phase === 'review' || input.readiness === 'low',
        daysSinceTrained: input.daysSinceTrained?.(ex.id, side) ?? null,
      })
    const planned = (t: HoldTarget, s: PlannedSetLike): PlannedSetLike => ({ ...s, targetDurationSec: t.durationSec, targetLoadKg: t.loadKg })
    const work = ex.laterality === 'unilateral' ? eachSide(base, target, planned, (t) => [t.loadKg ?? 0, t.durationSec]) : null
    const t = work?.weaker ?? target()
    const capped = o.maxLoadKg !== null && (t.loadKg ?? 0) > o.maxLoadKg + EPS
    return {
      prescription: withinLimit(withExtraSide(work?.sets ?? base.map((s) => planned(t, s)), o.extraSide), o.maxLoadKg, inc),
      rationale: `${work?.differ ? EACH_SIDE : ''}${t.reasons.join(' ')}${capped ? CAPPED : ''}`,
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
        e1rmKg: unloaded ? null : input.exerciseE1rm(ex.id, side),
        baseline: null,
        last,
        incrementKg: inc,
        hold: o.hold,
        maxLoadKg: o.maxLoadKg,
        readinessLow: input.readiness === 'low',
        phase,
        daysSinceTrained: input.daysSinceTrained?.(ex.id, side) ?? null,
        newest: input.newestWork?.(ex.id, side) ?? null,
        repRange: range,
        steady: o.role === 'resilience',
        // Worth saying only when the other side has a log.
        ...(side && input.newestWork?.(ex.id) ? { side } : {}),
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
    return { prescription: withinLimit(base.map((s) => planned(t, s)), o.maxLoadKg, inc), rationale: t.reasons.join(' '), change: t.change, ...lastOn(t.last) }
  }
  const { sets, weaker: t, differ } = eachSide(base, target, planned, (x) => [x.loadKg ?? 0])
  return {
    prescription: withinLimit(withExtraSide(sets, o.extraSide), o.maxLoadKg, inc),
    rationale: `${differ ? EACH_SIDE : ''}${t.reasons.join(' ')}`,
    change: t.change,
    ...lastOn(t.last),
  }
}

const EACH_SIDE = 'Each side follows its own log, weaker side first. '
const CAPPED = ' Capped by a restriction.'

/**
 * One-sided work follows each side's own log, so a weaker arm or leg is never handed the other side's
 * weight or time. The weaker side goes first, while the athlete is fresh. `size` says how much a target
 * asks for, most telling number first.
 */
function eachSide<T>(base: readonly PlannedSetLike[], target: (side: 'left' | 'right') => T, planned: (t: T, s: PlannedSetLike) => PlannedSetLike, size: (t: T) => number[]) {
  const of = { left: target('left'), right: target('right') }
  const right = size(of.right)
  const diff = size(of.left).map((x, i) => x - right[i]!).find((d) => Math.abs(d) > EPS) ?? 0
  const order = diff <= 0 ? (['left', 'right'] as const) : (['right', 'left'] as const)
  const rest = (side: 'left' | 'right') => base.find((s) => s.side === side)?.restSec ?? 15
  const sets = base
    .filter((s) => s.side === 'left')
    .flatMap((s) => order.map((side, i) => planned(of[side], { ...s, side, restSec: rest(i === 0 ? 'left' : 'right') })))
  return { sets, weaker: of[order[0]], differ: diff !== 0 }
}

/** Adds one more set on the side that needs it, after a full rest. */
function withExtraSide(sets: PlannedSetLike[], side: 'left' | 'right' | undefined): PlannedSetLike[] {
  const last = side && sets.findLast((s) => s.side === side)
  if (!last) return sets
  const rest = Math.max(...sets.map((s) => s.restSec))
  return [...sets, { ...last, restSec: rest }]
}

const LIFT_NAME: Record<LiftKey, string> = { bench: 'bench press', squat: 'back squat', deadlift: 'deadlift' }

/**
 * A test set: warm-ups, then five reps that stop about two short. An untested lift starts at the low
 * end of what is typical for this athlete, so nobody begins too heavy. After weeks without this lift and
 * the one it is compared with, it starts lighter, as any other work does.
 */
export function checkWork(ex: CatalogExercise, input: PlannerInput, sets = 1, warm = false, maxLoadKg: number | null = null): SupportWork {
  const { reps, rir } = SCHEMES.check.straight!
  const inc = Math.max(0.5, input.incrementKg(ex.id))
  const roundDown = (kg: number) => Math.floor(kg / inc + 1e-6) * inc
  const against = SUPPORT_LIFTS.find((s) => s.exerciseId === ex.id)
  const main = against ? (input.lifts[against.against]?.e1rmKg ?? null) : null
  const own = input.exerciseE1rm(ex.id)
  const max = own ?? (against && main !== null ? (main * against.low) / 100 : null)
  const bar = input.barKg(ex.id)
  const days = [ex.id, ...(against ? [COMPETITION[against.against]] : [])].flatMap((id) => input.daysSinceTrained?.(id) ?? [])
  const wanted = max === null ? null : loadForReps(max, reps, rir) * (days.length ? (breakStep(Math.min(...days))?.factor ?? 1) : 1)
  const start = wanted === null ? null : Math.max(bar ?? 0, roundDown(wanted))
  const load = start === null || maxLoadKg === null ? start : Math.min(start, roundDown(maxLoadKg) || maxLoadKg)
  const base = { targetDurationSec: null, tempo: null, side: 'both' as const, targetRepsMax: null }
  const warmups = load === null ? [] : warmupRamp({ working: load, bar, round: roundDown, workingReps: reps, ...(warm ? { maxSets: 2 } : {}) })
  const planned = [
    ...warmups.map((wu): PlannedSetLike => ({ ...base, setType: 'warmup', targetReps: wu.reps, targetLoadKg: wu.load, targetRir: null, restSec: wu.restSec })),
    ...Array.from({ length: Math.max(1, sets) }, (): PlannedSetLike => ({ ...base, setType: 'top', targetReps: reps, targetLoadKg: load, targetRir: rir, restSec: defaultRest(ex, 'accessory') })),
  ]
  return {
    prescription: withinLimit(planned, maxLoadKg, inc),
    rationale: `Test set${against ? `, to compare with your ${LIFT_NAME[against.against]}` : ''}: ${reps} reps with about ${rir} left. Log how many you had left. ${load !== null && load < start! ? CAPPED.trim() : 'If it was easy, add weight and do one more.'}`,
    change: 'new',
  }
}

/** Rest between main-lift sets that leave three or more reps in reserve, and for beginners, within the exercise’s own range. */
const MAIN_REST_SEC = 180

/**
 * Rest after a set of a lift, by how hard it was: the longest for heavy triples, the middle of the
 * lift's range for other hard sets, three minutes for sets that leave three or more in reserve and for
 * the first year of training. Based on trials of 2 against 4–5 minutes (docs/SCIENCE.md), not on the
 * time available: a short workout never gets shorter rests.
 */
export function restAfter(ex: CatalogExercise, role: SlotSpec['role'], set: { reps: number; rir: number }, novice: boolean): number {
  const [low, high] = ex.typical.restSec
  const middle = Math.round((low + high) / 2 / 15) * 15
  if (role !== 'main') return role === 'secondary' && set.rir < 3 ? middle : low
  if (novice || set.rir >= 3) return Math.max(low, Math.min(MAIN_REST_SEC, middle))
  return set.reps <= 3 ? high : middle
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
    ...(spec.editId ? { editId: spec.editId } : {}),
    ...(spec.today ? { today: true } : {}),
    ...(w.from ? { from: w.from } : {}),
  }

  // A number picked for today is used as it is; the weekly number shrinks in lighter weeks.
  const exact = spec.today ? spec.sets : undefined

  if (spec.scheme === 'check') return { ...common, role: 'accessory', scheme: 'check', ...checkWork(ex, input, spec.sets, w.warm, w.maxLoadKg) }

  if (spec.role === 'resilience' || ex.category === 'resilience' || ex.tracking === 'time' || spec.scheme === 'accessory' || ex.laterality === 'unilateral') {
    const role = spec.role === 'resilience' || ex.category === 'resilience' ? 'resilience' : 'accessory'
    const work = supportWork(ex, input, phase, {
      sets: exact ?? (role === 'resilience' ? (spec.sets ?? 2) : reviewSets(spec.sets ?? scheme.straight?.sets ?? 3, phase)),
      role,
      hold: w.hold,
      maxLoadKg: w.maxLoadKg,
      incrementFactor: w.incrementFactor,
      ...(spec.extraSide ? { extraSide: spec.extraSide } : {}),
    })
    return {
      ...common,
      role: role === 'resilience' ? 'resilience' : spec.role,
      prescription: work.prescription,
      rationale: [...rationale, work.rationale || 'Tendon and stability work.'].join(' '),
      ...(work.change ? { change: work.change } : {}),
      ...(work.lastOn ? { lastOn: work.lastOn } : {}),
      ...(role === 'accessory' ? { scheme: spec.scheme } : {}),
    }
  }

  const inc = Math.max(0.5, input.incrementKg(ex.id) * w.incrementFactor)
  const roundDown = (kg: number) => Math.floor(kg / inc + 1e-6) * inc
  const rest = (set: { reps: number; rir: number }) => restAfter(ex, spec.role, set, input.template.level === 'novice')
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
    smallSteps: w.incrementFactor < 1,
    hold: w.hold,
    maxLoadKg: w.maxLoadKg,
    readinessLow: input.readiness === 'low',
    phase,
    daysSinceTrained: input.daysSinceTrained?.(ex.id) ?? null,
    newest: input.newestWork?.(ex.id) ?? null,
  })
  rationale.push(...target.reasons)
  const sets: PlannedSetLike[] = []
  const base = { targetDurationSec: null, tempo: ex.resilience?.tempo ?? null, side: 'both' as const }
  const load = target.loadKg
  // What a trial adds to a lift waits for a normal week, a normal day and a lift that is free to go up.
  const full = phase !== 'review' && input.readiness !== 'low' && !w.hold
  const moreSets = full ? w.moreSets : Math.min(0, w.moreSets)
  // Warm-ups: a full ramp before main work, a short one before a second lift, a search for the weight
  // when there is none yet.
  const warmsUp = spec.role === 'main' || w.coldStart
  if (warmsUp && load === null && !UNLOADED[ex.loadConvention]) {
    const bar = input.barKg(ex.id)
    FINDING_SETS.forEach((f, i) => sets.push({ ...base, setType: 'warmup', targetReps: f.reps, targetRepsMax: null, targetLoadKg: i === 0 ? bar : null, targetRir: null, restSec: f.restSec }))
    rationale.push(`${bar === null ? 'Start light' : 'Start with the empty bar'} and add weight each warm-up set to find it.`)
  }
  if (warmsUp && load !== null && load > 0) {
    const second = spec.role !== 'main'
    for (const wu of warmupRamp({ working: load, bar: input.barKg(ex.id), round: roundDown, workingReps: reps, heavy: reps <= 3 && !second, ...(second ? { maxSets: SECOND_LIFT_WARMUPS } : {}) }))
      sets.push({ ...base, setType: 'warmup', targetReps: wu.reps, targetRepsMax: null, targetLoadKg: wu.load, targetRir: null, restSec: wu.restSec })
  }
  if (scheme.top) {
    sets.push({ ...base, setType: 'top', targetReps: scheme.top.reps, targetRepsMax: null, targetLoadKg: load, targetRir: target.rir, restSec: rest({ reps: scheme.top.reps, rir: target.rir }) })
    const single = e1rm === null || load === null ? 0 : roundDown(Math.min(loadForReps(e1rm, 1, 2), load * 1.08, w.maxLoadKg ?? Infinity))
    if (full && w.extra.includes('heavy-single') && single > (load ?? 0) + EPS)
      sets.push({ ...base, setType: 'top', targetReps: 1, targetRepsMax: null, targetLoadKg: single, targetRir: 2, restSec: rest({ reps: 1, rir: 2 }) })
    // One work set in total means the top set alone.
    const backoffs = spec.sets !== undefined ? spec.sets - 1 : scheme.backoff!.sets
    const n = backoffs === 0 || exact ? backoffs : Math.max(1, fewer(reviewSets(backoffs, phase), w) + moreSets - (input.readiness === 'low' ? 1 : 0))
    // The weight that really leaves one more rep than the top set, so the plan and the bar agree. When
    // the last top set was harder than planned, what it showed counts, not what the plan hoped for.
    const back = { reps: scheme.backoff!.reps, rir: target.rir + 1 }
    const hoped = load === null ? null : epley(load, scheme.top.reps + target.rir)
    const shown = last && last.rir !== null && !last.missed ? epley(last.loadKg, last.reps + last.rir) : null
    const backoffLoad = hoped === null ? null : roundDown(loadForReps(Math.min(hoped, shown ?? hoped), back.reps, back.rir))
    for (let i = 0; i < n; i++)
      sets.push({ ...base, setType: 'backoff', targetReps: back.reps, targetRepsMax: null, targetLoadKg: backoffLoad, targetRir: back.rir, restSec: rest(back) })
  } else {
    const st = scheme.straight!
    const n = exact ?? Math.max(1, fewer(reviewSets(spec.sets ?? st.sets, phase), w) + moreSets - (spec.role === 'main' && input.readiness === 'low' ? 1 : 0))
    for (let i = 0; i < n; i++)
      sets.push({ ...base, setType: 'working', targetReps: st.reps, targetRepsMax: target.repsMax, targetLoadKg: load, targetRir: target.rir, restSec: rest({ reps: st.reps, rir: target.rir }) })
  }
  if (full && w.extra.includes('technique') && load !== null)
    for (let i = 0; i < 2; i++)
      sets.push({ ...base, setType: 'working', targetReps: 3, targetRepsMax: null, targetLoadKg: roundDown(load * 0.8), targetRir: 4, restSec: rest({ reps: 3, rir: 4 }) })
  return {
    ...common,
    role: spec.role,
    prescription: withinLimit(sets, w.maxLoadKg, inc),
    rationale: rationale.join(' '),
    change: target.change,
    ...lastOn(last),
    scheme: spec.scheme,
  }
}

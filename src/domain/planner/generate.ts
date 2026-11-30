/**
 * Deterministic session planner. Order of decisions:
 *   1. Safety: urgent symptoms pause everything; exercises that load a paused area are swapped for
 *      an allowed alternative or skipped; holds and load caps flow into progression.
 *   2. Equipment: unavailable exercises are swapped for the closest available alternative.
 *   3. Accepted plateau changes for the day's lifts (variation, accessory, volume tweaks).
 *   4. Candidates in priority order: main lift, specific supporting work, accessories, then a few
 *      minutes of targeted tendon/stability work — no exercise twice in one session.
 *   5. Time: estimate with the session time model (warm-ups, setup, work, safe rests, buffer) and
 *      trim optional work first; rests are never shortened. If even the main lift doesn't fit,
 *      say so and suggest a shorter safe session instead of compressing it.
 *   6. When time allows, exchange one optional accessory for goal work.
 * Pure: the same inputs always give the same plan (ties broken by priority, then exercise id).
 */
import { REGION_INFO, type BodyRegionId } from '../body/muscleBalance'
import type { TissueId } from '../body/regions'
import { equipmentAvailable, substitutes, type Inventory } from '../catalog/graph'
import type { CatalogExercise } from '../catalog/types'
import { suggestConditioning } from '../resilience/conditioning'
import type { TissueExposure } from '../resilience/exposure'
import { checkExercise, type SafetyConstraints } from '../resilience/safety'
import { defaultPrescription, defaultRest, expandUnilateral } from '../session/drafts'
import type { PlannedSetLike } from '../session/state'
import { loadForReps } from '../strength/e1rm'
import { estimateSession, type TimeBreakdown, type TimedItem, type TimeModelOptions } from '../timing/timeModel'
import { warmupRamp } from '../warmup/warmup'
import { topTarget, type LastSet } from './progression'
import { blockPhase, SCHEMES, type LiftKey, type Phase, type ProgramTemplate, type Role, type Scheme, type SchemeKey, type SlotSpec } from './templates'

export interface PlannerInput {
  template: ProgramTemplate
  dayKey: string
  weekIndex: number
  budgetMin: number
  pool: readonly CatalogExercise[]
  inventory: Inventory | null
  constraints: SafetyConstraints
  exposure: ReadonlyMap<TissueId, TissueExposure>
  lifts: Partial<Record<LiftKey, { e1rmKg: number | null; baseline: { loadKg: number; reps: number } | null }>>
  /** Last comparable top/working set of an exercise at about `reps` reps. */
  lastSet: (exerciseId: string, reps: number) => LastSet | null
  /** Estimated max for any exercise with logged history (accessories, variations). */
  exerciseE1rm: (exerciseId: string) => number | null
  incrementKg: (exerciseId: string) => number
  barKg: (exerciseId: string) => number | null
  interventions: readonly { liftKey: string; kind: string; exerciseId: string | null }[]
  readiness: 'low' | 'normal'
  /** Athlete-selected focus for the current block. */
  goalFocus?: {
    region: BodyRegionId
    exerciseId: string
    focusId?: string
    focusTrial?: number
    setsPerSession?: number
    weeklyDoseReached?: boolean
    check?: { title: string; instructions: string }
  }
  /** Evidence-based optional work, only for days with a linked lift and no selected focus. */
  autoGoalWork?: {
    region: BodyRegionId
    exerciseId: string
    lifts: readonly LiftKey[]
    maintenance?: boolean
    weeklyDoseReached?: boolean
  }
  /** Competition lifts trained hard in the last 48 hours (fatigue across days). */
  recentHeavyLifts?: readonly LiftKey[]
  timeModel?: Partial<TimeModelOptions>
}

export interface PlannedSlot {
  exerciseId: string
  role: Role
  priority: 1 | 2 | 3 | 4
  optional: boolean
  prescription: PlannedSetLike[]
  rationale: string
  lift?: LiftKey
  scheme?: SchemeKey
  substitutedFor?: string
  focusId?: string
  focusTrial?: number
}

type GoalWorkState =
  | { status: 'scheduled' }
  | { status: 'deferred'; reason: string; note: string }

export interface SessionPlan {
  dayKey: string
  title: string
  phase: Phase
  blockWeek: number
  budgetSec: number
  estimate: TimeBreakdown
  slots: PlannedSlot[]
  trimmed: { exerciseId: string; what: string; reason: string }[]
  warnings: string[]
  notes: string[]
  feasible: boolean
  blocked: boolean
  goalWork?: GoalWorkState
}

const exName = (pool: readonly CatalogExercise[], id: string) => pool.find((e) => e.id === id)?.name ?? id

function itemOf(ex: CatalogExercise, sets: readonly PlannedSetLike[]): TimedItem {
  return {
    setupSec: ex.typical.setupSec,
    secPerRep: ex.typical.secPerRep,
    sets: sets.map((s) => ({ reps: s.targetReps ?? ex.typical.repRange[0], durationSec: s.targetDurationSec, restSec: s.restSec, tempo: s.tempo })),
  }
}

interface Work {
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

export function planSession(input: PlannerInput): SessionPlan {
  const { template, pool, constraints } = input
  const day = template.days.find((d) => d.key === input.dayKey) ?? template.days[0]!
  const { phase, blockWeek } = blockPhase(input.weekIndex)
  const budgetSec = Math.round(input.budgetMin * 60)
  const warnings: string[] = []
  const notes: string[] = []
  const trimmed: SessionPlan['trimmed'] = []
  const byId = (id: string) => pool.find((e) => e.id === id)
  const empty = (blocked: boolean): SessionPlan => ({ dayKey: day.key, title: day.label, phase, blockWeek, budgetSec, estimate: estimateSession([], input.timeModel), slots: [], trimmed, warnings, notes, feasible: !blocked, blocked })

  if (constraints.trainingBlocked) {
    warnings.push("Training is paused because urgent symptoms were reported. Get medical help; APEX won't plan sessions until a calm check-in.")
    return empty(true)
  }
  if (phase === 'review') notes.push(`Block week ${blockWeek}: lighter review week — fewer sets and more reps in reserve.`)
  if (input.readiness === 'low') notes.push('Low readiness: loads about 5% lighter, one more rep in reserve and one fewer back-off set.')

  // Specs: the day plus accepted plateau changes.
  const specs: (SlotSpec & { priority: 1 | 2 | 3 | 4 })[] = day.slots.map((s) => ({ ...s }))
  const active = input.interventions
  for (const iv of active) {
    if (iv.kind === 'variation' && iv.exerciseId) {
      // A variation replaces the lift's existing secondary work. Only when the plan has no
      // secondary slot for the lift on any day is it added — once a week, on the first day that
      // trains the lift — so it never stacks extra volume onto every day and crowds out tendon work.
      const sec = specs.find((s) => s.role === 'secondary' && s.lift === iv.liftKey)
      const planHasSecondary = template.days.some((d) => d.slots.some((s) => s.role === 'secondary' && s.lift === iv.liftKey))
      const firstDay = template.days.find((d) => d.slots.some((s) => s.lift === iv.liftKey))
      if (sec) {
        sec.exerciseId = iv.exerciseId
        sec.scheme = 'volume'
        notes.push(`Accepted change: ${exName(pool, iv.exerciseId)} for ${iv.liftKey}.`)
      } else if (!planHasSecondary && firstDay?.key === day.key) {
        specs.push({ exerciseId: iv.exerciseId, role: 'secondary', scheme: 'volume', priority: 2, lift: iv.liftKey as LiftKey })
        notes.push(`Accepted change: ${exName(pool, iv.exerciseId)} for ${iv.liftKey}.`)
      }
    } else if (iv.kind === 'accessory' && iv.exerciseId && specs.some((s) => s.lift === iv.liftKey)) {
      specs.push({ exerciseId: iv.exerciseId, role: 'accessory', scheme: 'accessory', priority: 2 })
      notes.push(`Accepted change: ${exName(pool, iv.exerciseId)} added.`)
    }
  }

  // Resolve exercises with safety and equipment precedence; one of each exercise per session.
  const works: Work[] = []
  const used = new Set<string>()
  const allowed = (e: CatalogExercise) => checkExercise(e, constraints).mode !== 'blocked' && (!input.inventory || input.inventory.kinds.size === 0 || equipmentAvailable(e, input.inventory))
  for (const spec of specs) {
    let ex = byId(spec.exerciseId)
    if (!ex) continue
    let substitutedFor: string | undefined
    const check = checkExercise(ex, constraints)
    const noEquipment = !!input.inventory && input.inventory.kinds.size > 0 && !equipmentAvailable(ex, input.inventory)
    if (check.mode === 'blocked' || noEquipment) {
      const alt = substitutes(ex, pool, { inventory: input.inventory ?? { kinds: new Set() }, blockedTissues: constraints.tissueLimits }, 30).find((o) => allowed(o.exercise) && !used.has(o.exercise.id))
      if (!alt) {
        warnings.push(`${ex.name} skipped: ${check.mode === 'blocked' ? 'it loads an area affected by symptoms or a restriction' : 'the equipment isn’t available'} and no suitable alternative was found.`)
        continue
      }
      warnings.push(`${ex.name} → ${alt.exercise.name}: ${check.mode === 'blocked' ? 'the original loads an area affected by symptoms or a restriction' : 'equipment not available'}.`)
      substitutedFor = ex.id
      ex = alt.exercise
    }
    if (used.has(ex.id)) continue
    used.add(ex.id)
    const c2 = checkExercise(ex, constraints)
    const ivFor = spec.lift ? active.filter((i) => i.liftKey === spec.lift) : []
    const isFirstMainOfLift = spec.role === 'main' && !works.some((w) => w.spec.role === 'main' && w.spec.lift === spec.lift)
    let schemeKey = spec.scheme
    if (spec.role === 'secondary' && spec.lift && input.recentHeavyLifts?.includes(spec.lift) && schemeKey !== 'technique') {
      schemeKey = 'light'
      notes.push(`${ex.name}: kept light — ${spec.lift} was trained hard in the last two days.`)
    }
    if (isFirstMainOfLift && ivFor.some((i) => i.kind === 'rep-range-lower') && (schemeKey === 'medium' || schemeKey === 'volume')) schemeKey = 'heavy'
    works.push({
      spec: { ...spec, exerciseId: ex.id, scheme: schemeKey },
      ex,
      scheme: SCHEMES[schemeKey],
      rationale: [],
      ...(substitutedFor ? { substitutedFor } : {}),
      hold: c2.mode === 'hold' || ivFor.some((i) => i.kind === 'hold-load' || i.kind === 'recovery-focus'),
      maxLoadKg: c2.maxLoadKg,
      backoffDelta: (isFirstMainOfLift && ivFor.some((i) => i.kind === 'add-backoff') ? 1 : 0) - (input.readiness === 'low' ? 1 : 0),
      extra: isFirstMainOfLift ? [...(ivFor.some((i) => i.kind === 'heavy-single') ? (['heavy-single'] as const) : []), ...(ivFor.some((i) => i.kind === 'technique-practice') ? (['technique'] as const) : [])] : [],
      incrementFactor: ivFor.some((i) => i.kind === 'smaller-increments') ? 0.5 : 1,
    })
  }

  // Prescriptions.
  const slots: PlannedSlot[] = works.map((w) => buildSlot(w, input, phase))
  // A shorter focus prescription may use this optional slot even when its usual exercise is
  // too long for today's budget. Remember its prescription before the time pass trims it.
  const originalAccessory = input.goalFocus || input.autoGoalWork
    ? slots.findLast((slot) => slot.role === 'accessory' && slot.optional)
    : undefined

  // A few minutes of targeted tendon/stability work, if it adds something new.
  const lifts = [...new Set(works.flatMap((w) => (w.spec.lift ? [w.spec.lift] : [])))]
  const suggestions = suggestConditioning({ pool, exposure: input.exposure, constraints, inventory: input.inventory, mainLifts: lifts, liftContext: 'today', maxSec: 6 * 60, maxItems: 2 })
  for (const s of suggestions) {
    if (used.has(s.exercise.id)) continue
    used.add(s.exercise.id)
    slots.push({ exerciseId: s.exercise.id, role: 'resilience', priority: 4, optional: true, prescription: defaultPrescription(s.exercise, { sets: 2, role: 'resilience' }) as PlannedSetLike[], rationale: s.reason })
  }

  // Fit the time budget: optional work first, never rests.
  const est = () => estimateSession(slots.map((s) => itemOf(byId(s.exerciseId)!, s.prescription)), input.timeModel)
  let estimate = est()
  const over = () => estimate.total > budgetSec
  const dropWhere = (pred: (s: PlannedSlot) => boolean, reason: string) => {
    for (let i = slots.length - 1; i >= 0 && over(); i--) {
      if (!pred(slots[i]!)) continue
      const [gone] = slots.splice(i, 1)
      trimmed.push({ exerciseId: gone!.exerciseId, what: exName(pool, gone!.exerciseId), reason })
      estimate = est()
    }
  }
  // Tendon work is a first-class goal: keep the best conditioning item longer than optional
  // accessories; drop a second item first.
  const firstConditioning = slots.findIndex((s) => s.priority === 4)
  const keep = firstConditioning === -1 ? null : slots[firstConditioning]!
  dropWhere((s) => s.priority === 4 && s !== keep, 'Time: second tendon item left out')
  dropWhere((s) => s.priority === 3, 'Time: optional accessory left out')
  dropWhere((s) => s.priority === 4, 'Time: optional tendon work left out')
  dropWhere((s) => s.role === 'accessory', 'Time: accessory left out to protect the main work')
  const shrink = (pred: (s: PlannedSlot) => boolean, min: number, what: string) => {
    let changed = true
    while (over() && changed) {
      changed = false
      for (const s of slots) {
        if (!over() || !pred(s)) continue
        const idx = lastReducible(s.prescription)
        const count = s.prescription.filter((p) => p.setType !== 'warmup' && p.setType !== 'top').length
        if (idx === -1 || count <= min) continue
        s.prescription.splice(idx, 1)
        changed = true
        estimate = est()
        if (!trimmed.some((t) => t.exerciseId === s.exerciseId && t.what === what)) trimmed.push({ exerciseId: s.exerciseId, what, reason: `Time: fewer ${s.role === 'main' ? 'back-off' : ''} sets of ${exName(pool, s.exerciseId)}`.replace('  ', ' ') })
      }
    }
  }
  shrink((s) => s.role === 'secondary', 2, 'fewer secondary sets')
  shrink((s) => s.role === 'main', 1, 'fewer main back-off sets')
  dropWhere((s) => s.role === 'secondary', 'Time: secondary lift left out to protect the main lift')
  let feasible = true
  if (over()) {
    feasible = false
    warnings.push(`Even the main lift needs about ${Math.ceil(estimate.total / 60)} minutes with safe warm-ups and rests. Do a shorter main-lift-only session, or plan this day when you have more time — rests are never cut to fit.`)
  }

  const plan = applyGoalFocus(input, { dayKey: day.key, title: day.label, phase, blockWeek, budgetSec, estimate, slots, trimmed, warnings, notes, feasible, blocked: false }, originalAccessory)
  if (plan.feasible && budgetSec - plan.estimate.total > 12 * 60) plan.notes.push('Finishes early — that’s fine; extra filler isn’t added.')
  return plan
}

function applyGoalFocus(input: PlannerInput, plan: SessionPlan, originalAccessory: PlannedSlot | undefined): SessionPlan {
  const automatic = input.goalFocus ? undefined : input.autoGoalWork
  const focus = input.goalFocus ?? automatic
  if (!focus) return plan
  const region = REGION_INFO[focus.region]
  const maintenance = automatic?.maintenance === true
  const assessment = input.goalFocus?.check
  const label = assessment ? 'Weakness check' : automatic ? (maintenance ? 'Focus maintenance' : 'Suggested goal work') : 'Goal focus'
  const exerciseLabel = automatic ? 'the exercise' : 'the selected exercise'
  const defer = (reason: string): SessionPlan => {
    const note = `${label} deferred because ${reason}`
    return {
      ...plan,
      notes: [...plan.notes, note],
      goalWork: { status: 'deferred', reason, note },
    }
  }
  if (input.readiness === 'low') return defer('readiness is low today.')
  if (!plan.feasible) return defer('there is no time for optional work today.')
  if (input.goalFocus?.weeklyDoseReached || automatic?.weeklyDoseReached)
    return defer('the scheduled focus work for this week is complete.')
  if (assessment) {
    const note = `${assessment.title} is logged during your usual training. ${assessment.instructions}`
    return { ...plan, notes: [...plan.notes, note] }
  }
  if (
    automatic && !plan.slots.some((slot) =>
      (slot.role === 'main' || slot.role === 'secondary') && slot.lift && automatic.lifts.includes(slot.lift),
    )
  ) return defer('none of the linked lifts are scheduled today.')

  const existingIdx = plan.slots.findIndex((slot) => slot.exerciseId === focus.exerciseId)
  const existing = plan.slots[existingIdx]
  const alreadyMainWork = existing?.role === 'main' || existing?.role === 'secondary'
  if (automatic && alreadyMainWork) return plan
  const ex = input.pool.find((exercise) => exercise.id === focus.exerciseId)
  if (
    !ex || ex.deprecated || ex.category === 'competition' || ex.category === 'variation'
    || ex.fatigue === 'high' || ex.resilience?.advanced
    || !ex.primary.some((muscle) => region.muscles.includes(muscle))
  ) {
    return defer(`${exerciseLabel} is unavailable as a direct accessory for this area.`)
  }
  const check = checkExercise(ex, input.constraints)
  if (check.mode !== 'ok' || check.maxLoadKg !== null) return defer(`${exerciseLabel} is affected by a safety restriction or symptom hold.`)
  if (input.inventory?.kinds.size && !equipmentAvailable(ex, input.inventory)) {
    return defer(`the equipment for ${exerciseLabel} is unavailable.`)
  }

  if (alreadyMainWork) {
    return defer('the selected exercise is already scheduled as part of the main work.')
  }
  const index = existingIdx >= 0
    ? existingIdx
    : plan.slots.findLastIndex((slot) => slot.role === 'accessory' && slot.optional)
  const sourceSlot = plan.slots[index] ?? originalAccessory
  if (!sourceSlot) return defer('there is no optional accessory slot in today’s plan.')

  // Retain a compatible prescription when the movement is already scheduled. New focus work
  // trades for existing accessory sets and is kept submaximal, using catalog rests and tracking.
  const sets = Math.min(
    plan.phase === 'review' || maintenance ? 1 : input.goalFocus?.setsPerSession ?? 2,
    sourceSlot.prescription.filter((set) => set.side !== 'left').length,
  )
  const prescription = existing && ex.tracking !== 'time'
    ? existing.prescription
    : defaultPrescription(ex, { sets, role: 'accessory' }).map((set) => ({
        ...set,
        targetRir: ex.tracking === 'reps' ? 3 : null,
      }))
  const rationale = automatic
    ? maintenance
      ? `${label} for ${region.label}. Keep the work light until your follow-up.`
      : `${label} for ${region.label}. Your logs suggest this area could support a lift in today’s plan.`
    : `${label} for ${region.label}. Log the same exercise and setup to compare at your review.`
  const replacement: PlannedSlot = existing
    ? { ...existing, prescription, rationale: `${rationale} ${existing.rationale}`.trim() }
    : { exerciseId: ex.id, role: 'accessory', priority: 3, optional: true, prescription, rationale }
  const slots = [...plan.slots]
  if (input.goalFocus?.focusId && input.goalFocus.focusTrial !== undefined) {
    replacement.focusId = input.goalFocus.focusId
    replacement.focusTrial = input.goalFocus.focusTrial
  }
  const firstConditioning = slots.findIndex((slot) => slot.priority === 4)
  if (index >= 0) slots[index] = replacement
  else slots.splice(firstConditioning >= 0 ? firstConditioning : slots.length, 0, replacement)
  const estimate = estimateSession(slots.map((slot) => itemOf(input.pool.find((e) => e.id === slot.exerciseId)!, slot.prescription)), input.timeModel)
  if (estimate.total > plan.budgetSec) return defer(`${exerciseLabel} does not fit today’s time budget.`)

  const replacedName = exName(input.pool, sourceSlot.exerciseId)
  const notes = existing || sourceSlot.exerciseId === ex.id
    ? plan.notes
    : [...plan.notes, automatic
        ? `${ex.name} replaces ${replacedName} as ${maintenance ? 'focus maintenance' : 'optional goal work'}.`
        : `For your goal focus, ${ex.name} replaces ${replacedName}.`]
  const trimmed = index >= 0 ? plan.trimmed : plan.trimmed.filter((item) => item.exerciseId !== sourceSlot.exerciseId)
  return { ...plan, slots, estimate, notes, trimmed, goalWork: { status: 'scheduled' } }
}

function lastReducible(p: readonly PlannedSetLike[]): number {
  for (let i = p.length - 1; i >= 0; i--) if (p[i]!.setType === 'backoff' || p[i]!.setType === 'working') return i
  return -1
}

function buildSlot(w: Work, input: PlannerInput, phase: Phase): PlannedSlot {
  const { ex, spec, scheme } = w
  const inc = Math.max(0.5, input.incrementKg(ex.id) * w.incrementFactor)
  const roundDown = (kg: number) => Math.floor(kg / inc + 1e-9) * inc
  const rest = defaultRest(ex, spec.role === 'main' ? 'main' : spec.role === 'secondary' ? 'secondary' : 'accessory')
  const rationale: string[] = [...w.rationale]
  if (w.substitutedFor) rationale.push(`Instead of ${input.pool.find((e) => e.id === w.substitutedFor)?.name ?? w.substitutedFor}.`)

  if (spec.role === 'resilience' || ex.category === 'resilience') {
    return { exerciseId: ex.id, role: 'resilience', priority: spec.priority, optional: spec.priority >= 3, prescription: defaultPrescription(ex, { sets: 2, role: 'resilience' }) as PlannedSetLike[], rationale: rationale.join(' ') || 'Tendon and stability work.' }
  }

  // The competition lift itself uses the lift's estimate and baseline whatever its role today.
  const COMPETITION: Record<LiftKey, string> = { bench: 'bench-press', squat: 'back-squat', deadlift: 'deadlift' }
  const liftState = spec.lift && COMPETITION[spec.lift] === ex.id ? input.lifts[spec.lift] : undefined
  const e1rm = liftState?.e1rmKg ?? input.exerciseE1rm(ex.id)
  const reps = scheme.top?.reps ?? scheme.straight!.reps
  const target = topTarget({
    strategy: input.template.strategy,
    scheme,
    e1rmKg: e1rm,
    baseline: liftState?.baseline ?? null,
    last: input.lastSet(ex.id, reps),
    incrementKg: inc,
    hold: w.hold,
    maxLoadKg: w.maxLoadKg,
    readinessLow: input.readiness === 'low',
    phase,
  })
  rationale.push(...target.reasons)
  const sets: PlannedSetLike[] = []
  const base = { targetDurationSec: null, tempo: ex.resilience?.tempo ?? null, side: 'both' as const }
  const load = target.loadKg
  // Warm-ups before main work when the load is known.
  if (spec.role === 'main' && load !== null && load > 0) {
    for (const wu of warmupRamp({ working: load, bar: input.barKg(ex.id), round: roundDown, workingReps: reps, heavy: reps <= 3 })) {
      sets.push({ ...base, setType: 'warmup', targetReps: wu.reps, targetRepsMax: null, targetLoadKg: wu.load, targetRir: null, restSec: wu.restSec })
    }
  }
  const lighter = (n: number) => (phase === 'review' ? Math.max(1, Math.round(n * 0.6)) : n)
  if (scheme.top) {
    sets.push({ ...base, setType: 'top', targetReps: scheme.top.reps, targetRepsMax: null, targetLoadKg: load, targetRir: target.rir, restSec: rest })
    if (w.extra.includes('heavy-single') && e1rm !== null) sets.push({ ...base, setType: 'top', targetReps: 1, targetRepsMax: null, targetLoadKg: roundDown(Math.min(loadForReps(e1rm, 1, 2), (load ?? 0) * 1.08)), targetRir: 2, restSec: rest })
    const n = Math.max(1, lighter(scheme.backoff!.sets) + w.backoffDelta)
    for (let i = 0; i < n; i++) sets.push({ ...base, setType: 'backoff', targetReps: scheme.backoff!.reps, targetRepsMax: null, targetLoadKg: load !== null ? roundDown(load * scheme.backoff!.pct) : null, targetRir: target.rir + 1, restSec: rest })
  } else {
    const st = scheme.straight!
    const n = Math.max(1, lighter(st.sets) + (spec.role === 'main' ? w.backoffDelta : 0))
    for (let i = 0; i < n; i++) sets.push({ ...base, setType: 'working', targetReps: st.reps, targetRepsMax: st.repsMax ?? null, targetLoadKg: load, targetRir: target.rir, restSec: rest })
  }
  if (w.extra.includes('technique') && load !== null) {
    for (let i = 0; i < 2; i++) sets.push({ ...base, setType: 'working', targetReps: 3, targetRepsMax: null, targetLoadKg: roundDown(load * 0.8), targetRir: 4, restSec: Math.round(rest * 0.6) })
  }
  const final = ex.laterality === 'unilateral' ? expandUnilateral(sets) : sets
  return {
    exerciseId: ex.id,
    role: spec.role,
    priority: spec.priority,
    optional: spec.priority >= 3,
    prescription: final,
    rationale: rationale.join(' '),
    ...(spec.lift ? { lift: spec.lift } : {}),
    scheme: spec.scheme,
    ...(w.substitutedFor ? { substitutedFor: w.substitutedFor } : {}),
  }
}

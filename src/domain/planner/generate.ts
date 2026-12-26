/**
 * Deterministic session planner. Order of decisions:
 *   1. Safety: urgent symptoms pause everything; exercises that load a paused area are swapped for
 *      an allowed alternative or skipped; holds and load caps flow into progression.
 *   2. Equipment: unavailable exercises are swapped for the closest available alternative.
 *   3. Accepted plateau changes for the day's lifts (variation, accessory, volume tweaks). Changes
 *      to the plan itself are already part of the template (see edits.ts).
 *   4. Candidates in priority order: main lift, specific supporting work, accessories, and the tendon
 *      work the week still needs (see tendon.ts) — no exercise twice in one session.
 *   5. Time: estimate with the session time model (warm-ups, setup, work, safe rests, buffer) and
 *      trim in one fixed order (see fit.ts); rests are never shortened. If even the main lift
 *      doesn't fit, say so and suggest a shorter safe session instead of compressing it.
 *   6. When time allows, exchange one optional accessory for goal work.
 *   7. Add work for muscles the rest of the week leaves short (see balance.ts), then optional tendon
 *      work if there are minutes left.
 *   8. Order: the lifts, tendon work that is due, accessories, then optional tendon work, so running
 *      late never costs what the week needs most.
 * Pure: the same inputs always give the same plan (ties broken by priority, then exercise id).
 */
import { getExercise, inSentence, liftFamily } from '../catalog/catalog'
import { REGION_INFO, type BodyRegionId } from '../body/muscleBalance'
import { REGION_WORD, type TissueId } from '../body/regions'
import { equipmentAvailable, TYPICAL_GYM, type Inventory } from '../catalog/graph'
import type { CatalogExercise } from '../catalog/types'
import { suggestConditioning } from '../resilience/conditioning'
import type { TissueExposure } from '../resilience/exposure'
import type { MuscleSets } from '../load/metrics'
import { checkExercise, soreArea, type SafetyConstraints } from '../resilience/safety'
import type { PlannedSetLike } from '../session/state'
import type { LocalDate } from '../time/time'
import { estimateSession, type TimeBreakdown, type TimedItem, type TimeModelOptions } from '../timing/timeModel'
import { addBalanceWork, chooseExtraWork, MAX_EXERCISES } from './balance'
import { coverRules, coverScore, withPlanned, type RegionTargets } from './coverage'
import { fitToTime, type Trim } from './fit'
import { schemeAfterSwap } from './edits'
import type { LastSetQuery, OneSide } from './history'
import { buildSlot, COMPETITION, supportWork, type Work } from './prescribe'
import type { LastHold, LastSet, LoadChange, NewestWork } from './progression'
import { swapOptions } from './swapOptions'
import { tendonReason, tendonWorkFor, tissuesFor, type TendonPlan } from './tendon'
import { restOfWeek, type WeekContext } from './week'
import { blockPhase, SCHEMES, type LiftKey, type Phase, type ProgramTemplate, type Role, type SchemeKey, type SlotSpec } from './templates'

/** An accepted change for a lift. */
export interface LiftChange {
  liftKey: string
  kind: string
  exerciseId: string | null
  /** The only plan day it is for; every day with the lift when left out. */
  dayKey?: string
}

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
  /** Last comparable top/working set of an exercise at about `reps` reps (see history.ts). */
  lastSet: (exerciseId: string, reps: number, query?: LastSetQuery) => LastSet | null
  /** Last timed hold or carry of an exercise. */
  lastHold?: (exerciseId: string, side?: OneSide) => LastHold | null
  /** Days since the exercise (or its competition lift) was last trained. */
  daysSinceTrained?: (exerciseId: string, side?: OneSide) => number | null
  /** What the newest workout with an exercise showed and the heaviest recent weight. */
  newestWork?: (exerciseId: string, side?: OneSide) => NewestWork | null
  /** Estimated max for any exercise with logged history (accessories, variations), of one side if asked. */
  exerciseE1rm: (exerciseId: string, side?: OneSide) => number | null
  incrementKg: (exerciseId: string) => number
  barKg: (exerciseId: string) => number | null
  interventions: readonly LiftChange[]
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
  /** Exercises the athlete doesn't want suggested, and ones they like. */
  avoid?: ReadonlySet<string>
  prefer?: ReadonlySet<string>
  /** Left out of today's workout: not planned, replaced or suggested. */
  skip?: ReadonlySet<string>
  /**
   * A normal week of this plan and what was done lately (see week.ts). With it, optional work goes to
   * the muscles that need it; without it, the plan is used as written.
   */
  week?: WeekContext
  /** Exercises of each plan day the last two times it was trained. Extra work keeps its place there. */
  lastTimes?: ReadonlyMap<string, ReadonlySet<string>>
  /** The week's targeted tendon work and what was done of it (see tendon.ts). */
  tendon?: TendonPlan
  /** Weekly sets for muscles the athlete has a goal for. */
  moreFor?: Partial<RegionTargets>
  /** Extra work for those muscles only: the athlete turned evening out the week off. */
  goalsOnly?: boolean
  /** Muscles the athlete doesn't want extra work for. */
  leaveAsIs?: ReadonlySet<BodyRegionId>
  /** Competition lifts trained hard in the last 48 hours (fatigue across days). */
  recentHeavyLifts?: readonly LiftKey[]
  /** Days each lift has waited since it was last trained, or since the log began. Absent in a normal week. */
  waited?: Partial<Record<LiftKey, number>>
  timeModel?: Partial<TimeModelOptions>
}

export interface PlannedSlot {
  exerciseId: string
  role: Role
  priority: 1 | 2 | 3 | 4
  optional: boolean
  prescription: PlannedSetLike[]
  rationale: string
  /** Main target compared with last time, for a glanceable "up / same / down". */
  change?: LoadChange
  /** The day of the workout its weight comes from, when there is one. */
  lastOn?: LocalDate
  lift?: LiftKey
  scheme?: SchemeKey
  substitutedFor?: string
  focusId?: string
  focusTrial?: number
  /** The saved plan change behind this exercise, or a change made just for today. */
  editId?: string
  today?: boolean
  /** Tendon work this week still needs. */
  due?: boolean
  /** Added to the written plan: by an accepted plateau change, as a suggestion for today, to even out the week, or as the week's tendon work. */
  from?: 'plateau' | 'suggested' | 'balance' | 'tendon'
  /** The muscle group, or the lift whose tendons, it was added for. */
  region?: BodyRegionId
  tendonFor?: LiftKey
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
  /** The athlete's own pace the estimate counts with; 1 = the time model alone. */
  pace: number
  slots: PlannedSlot[]
  trimmed: Trim[]
  warnings: string[]
  notes: string[]
  feasible: boolean
  blocked: boolean
  goalWork?: GoalWorkState
}

/** The plan day that could take on some sets of a lift: the one furthest from the days that train it. */
export function extraLiftDay(template: ProgramTemplate, lift: LiftKey): string | null {
  const n = template.days.length
  const has = template.days.flatMap((d, i) => (d.slots.some((s) => s.lift === lift) ? [i] : []))
  const away = (i: number) => Math.min(...has.map((h) => Math.min(Math.abs(i - h), n - Math.abs(i - h))))
  if (!has.length) return null
  return template.days.reduce<{ key: string; away: number } | null>((best, d, i) => (away(i) > (best?.away ?? 0) ? { key: d.key, away: away(i) } : best), null)?.key ?? null
}

/** Heaviest first. */
const HEAVY_FIRST: readonly SchemeKey[] = ['heavy', 'medium', 'range', 'light', 'volume', 'technique']

/**
 * The slot a new variation of a lift takes over: another variation first, then any second exercise
 * for it, then the lightest of several days with the lift itself.
 */
function variationPlace(template: ProgramTemplate, lift: string): { dayKey: string; exerciseId: string } | null {
  const slots = template.days.flatMap((d) => d.slots.flatMap((s) => (s.lift === lift ? [{ dayKey: d.key, ...s }] : [])))
  const seconds = slots.filter((s) => s.role === 'secondary')
  const mains = slots.filter((s) => s.role === 'main')
  const lightest = mains.length > 1 ? mains.reduce((a, s) => (HEAVY_FIRST.indexOf(s.scheme) >= HEAVY_FIRST.indexOf(a.scheme) ? s : a)) : null
  return seconds.find((s) => getExercise(s.exerciseId)?.category === 'variation' && liftFamily(s.exerciseId) === lift) ?? seconds[0] ?? lightest
}

/** Up to two days that train a lift, as far apart as they go. */
function twoDaysOf(template: ProgramTemplate, lift: string): string[] {
  const days = template.days.filter((d) => d.slots.some((s) => s.lift === lift)).map((d) => d.key)
  return days.length > 2 ? [days[0]!, days[Math.ceil(days.length / 2)]!] : days
}

const exName = (pool: readonly CatalogExercise[], id: string) => pool.find((e) => e.id === id)?.name ?? id

/** The lifts, a test set, tendon work the week still needs, accessories, then optional tendon work. */
function inOrder(slots: readonly PlannedSlot[]): PlannedSlot[] {
  const place = (s: PlannedSlot) => (s.role === 'main' || s.role === 'secondary' ? 0 : s.scheme === 'check' ? 1 : s.role !== 'resilience' ? 3 : s.due ? 2 : 4)
  return [...slots].sort((a, b) => place(a) - place(b))
}

function itemOf(ex: CatalogExercise, sets: readonly PlannedSetLike[]): TimedItem {
  return {
    setupSec: ex.typical.setupSec,
    secPerRep: ex.typical.secPerRep,
    sets: sets.map((s) => ({ reps: s.targetReps ?? ex.typical.repRange[0], durationSec: s.targetDurationSec, restSec: s.restSec, tempo: s.tempo })),
  }
}

/** A lift that waited this long goes first when there is time for only one. */
const WAITED_DAYS = 7

/** The lift that didn't fit although it has waited longest, and longer than the ones that did. */
function leftWaiting(input: PlannerInput, plan: SessionPlan): { lift: LiftKey; days: number } | null {
  const specs = input.template.days.find((d) => d.key === plan.dayKey)?.slots ?? []
  const lifts = [...new Set(specs.flatMap((s) => (s.lift && (s.role === 'main' || s.role === 'secondary') ? [s.lift] : [])))]
  const stays = lifts.filter((l) => plan.slots.some((s) => s.lift === l))
  const days = (l: LiftKey) => input.waited?.[l] ?? 0
  const next = lifts.filter((l) => !stays.includes(l) && days(l) >= WAITED_DAYS && stays.every((x) => days(l) > days(x))).sort((a, b) => days(b) - days(a))[0]
  return next ? { lift: next, days: days(next) } : null
}

/** The same day with another of its lifts in first place. */
const leadWith = (template: ProgramTemplate, dayKey: string, lift: LiftKey): ProgramTemplate => ({
  ...template,
  days: template.days.map((d) => {
    const lead = d.slots.find((s) => s.lift === lift && (s.role === 'main' || s.role === 'secondary'))
    if (d.key !== dayKey || !lead) return d
    const others = d.slots.filter((s) => s !== lead).map((s): SlotSpec => (s.role === 'main' ? { ...s, role: 'secondary', priority: 2 } : s))
    return { ...d, slots: [{ ...lead, role: 'main', priority: 1 }, ...others] }
  }),
})

/**
 * Plans one session. When there is time for only one of the day's lifts, the one that has waited
 * longest gets it. `others` is only for working out a normal week: with what the other days hold, the
 * day chooses the extra work it should always have.
 */
export function planSession(input: PlannerInput, others?: MuscleSets): SessionPlan {
  const plan = planDay(input, others)
  const next = plan.feasible && !others ? leftWaiting(input, plan) : null
  if (!next) return plan
  const again = planDay({ ...input, template: leadWith(input.template, plan.dayKey, next.lift) })
  const lead = again.slots.find((s) => s.lift === next.lift)
  return again.feasible && lead ? { ...again, notes: [`${exName(input.pool, lead.exerciseId)} goes first today: there isn’t time for every lift, and it has waited ${next.days} days.`, ...again.notes] } : plan
}

function planDay(input: PlannerInput, others?: MuscleSets): SessionPlan {
  const { template, pool, constraints } = input
  const day = template.days.find((d) => d.key === input.dayKey) ?? template.days[0]!
  const { phase: scheduled, blockWeek } = blockPhase(input.weekIndex)
  const askedLighter = input.interventions.some((i) => i.kind === 'deload')
  const phase: Phase = askedLighter ? 'review' : scheduled
  const budgetSec = Math.round(input.budgetMin * 60)
  const warnings: string[] = []
  const notes: string[] = []
  const trimmed: Trim[] = []
  const byId = (id: string) => pool.find((e) => e.id === id)
  const pace = input.timeModel?.pace ?? 1
  const empty = (blocked: boolean): SessionPlan => ({ dayKey: day.key, title: day.label, phase, blockWeek, budgetSec, pace, estimate: estimateSession([], input.timeModel), slots: [], trimmed, warnings, notes, feasible: !blocked, blocked })

  if (constraints.trainingBlocked) {
    warnings.push("Training is paused because urgent symptoms were reported. Get medical help; APEX won't plan workouts until a calm check-in.")
    return empty(true)
  }
  if (phase === 'review') notes.push(`${askedLighter ? 'Lighter week, as you asked' : 'Lighter week, the last of four'}: fewer sets and more reps in reserve.`)
  if (input.readiness === 'low') notes.push('Low readiness: loads about 5% lighter, one more rep in reserve and one fewer back-off set.')

  // Specs: the day plus accepted plateau changes.
  const specs: (SlotSpec & { from?: 'plateau' })[] = day.slots.map((s) => ({ ...s }))
  const active = input.interventions
  for (const iv of active) {
    if (iv.kind === 'redistribute-frequency' && extraLiftDay(template, iv.liftKey as LiftKey) === day.key) {
      const lift = iv.liftKey as LiftKey
      specs.splice(specs.findLastIndex((s) => s.role === 'main' || s.role === 'secondary') + 1, 0, { exerciseId: COMPETITION[lift], role: 'secondary', scheme: 'light', sets: 2, priority: 2, lift, from: 'plateau' })
      notes.push(`Accepted change: some of your ${lift} sets are done here, so they are fresher.`)
    }
    if (iv.kind === 'variation' && iv.exerciseId) {
      // One session a week: it takes over the lift's own second exercise, sets and all. Only when no
      // day has one is it added, on the first day that trains the lift, so it never crowds out the rest.
      const place = variationPlace(template, iv.liftKey)
      const firstDay = template.days.find((d) => d.slots.some((s) => s.lift === iv.liftKey))
      const sec = place?.dayKey === day.key ? specs.find((s) => s.exerciseId === place.exerciseId) : undefined
      if (sec) {
        sec.exerciseId = iv.exerciseId
        sec.from = 'plateau'
        notes.push(`Accepted change: ${exName(pool, iv.exerciseId)} for ${iv.liftKey}.`)
      } else if (!place && firstDay?.key === day.key) {
        specs.push({ exerciseId: iv.exerciseId, role: 'secondary', scheme: 'volume', priority: 2, lift: iv.liftKey as LiftKey, from: 'plateau' })
        notes.push(`Accepted change: ${exName(pool, iv.exerciseId)} for ${iv.liftKey}.`)
      }
    } else if (iv.kind === 'accessory' && iv.exerciseId && twoDaysOf(template, iv.liftKey).includes(day.key)) {
      specs.push({ exerciseId: iv.exerciseId, role: 'accessory', scheme: 'accessory', priority: 2, from: 'plateau' })
      notes.push(`Accepted change: ${exName(pool, iv.exerciseId)} added.`)
    }
  }

  // Resolve exercises with safety, equipment and preference precedence; one of each per session.
  const works: Work[] = []
  const used = new Set<string>()
  // The day's first work for a lift: its main slot, or its second slot in a plan where it has no other.
  const led = new Set<LiftKey>()
  // In another plan, where that day has no such lift, a change for one day is for every day with it.
  const forDay = (i: LiftChange) => !i.dayKey || i.dayKey === day.key || !template.days.some((d) => d.key === i.dayKey && d.slots.some((s) => s.lift === i.liftKey))
  const hasMain = (lift: LiftKey) => template.days.some((d) => d.slots.some((s) => s.role === 'main' && s.lift === lift))
  const wanted = pool.filter((e) => !input.avoid?.has(e.id) && !input.skip?.has(e.id))
  const inventory = input.inventory?.kinds.size ? input.inventory : TYPICAL_GYM
  for (const spec of specs) {
    let ex = byId(spec.exerciseId)
    if (!ex || input.skip?.has(ex.id)) continue
    let substitutedFor: string | undefined
    const check = checkExercise(ex, constraints)
    const noEquipment = !!input.inventory && input.inventory.kinds.size > 0 && !equipmentAvailable(ex, input.inventory)
    const unwanted = !!input.avoid?.has(ex.id) && !spec.editId && !spec.today
    // A test of another exercise says nothing, and neither does one of a sore area.
    if (spec.scheme === 'check' && (check.mode !== 'ok' || noEquipment)) {
      const sore = check.mode === 'ok' ? null : soreArea(ex, constraints)
      warnings.push(`${ex.name}: the test set waits ${check.mode === 'ok' ? 'until you have the equipment' : sore ? `after your check-in: it loads your ${REGION_WORD[sore]}` : 'because of symptoms or a restriction'}.`)
      continue
    }
    if (check.mode === 'blocked' || noEquipment || unwanted) {
      const sore = check.mode === 'blocked' ? soreArea(ex, constraints) : null
      const alt = swapOptions(ex, wanted, { inventory, constraints, exclude: used, prefer: input.prefer }, 1)[0]?.exercise
      if (!alt) {
        warnings.push(
          check.mode === 'blocked'
            ? `${ex.name} is left out ${sore ? `after your check-in: it loads your ${REGION_WORD[sore]}` : 'because of a restriction'}, and nothing else fits.`
            : `${ex.name} skipped: ${noEquipment ? 'the equipment isn’t available' : 'you asked not to see it'} and no suitable alternative was found.`,
        )
        continue
      }
      if (check.mode === 'blocked' || noEquipment)
        warnings.push(`${ex.name} → ${alt.name}: ${check.mode !== 'blocked' ? 'equipment not available' : sore ? `easier on your ${REGION_WORD[sore]} after your check-in` : 'because of a restriction'}.`)
      else notes.push(`${alt.name} takes the place of ${inSentence(ex.name)}, which you asked not to see.`)
      substitutedFor = ex.id
      ex = alt
    }
    if (used.has(ex.id)) continue
    used.add(ex.id)
    const c2 = checkExercise(ex, constraints)
    const ivFor = spec.lift ? active.filter((i) => i.liftKey === spec.lift || i.liftKey === 'all') : []
    const leads = !!spec.lift && !led.has(spec.lift) && spec.from !== 'plateau' && (spec.role === 'main' || (spec.role === 'secondary' && !hasMain(spec.lift)))
    if (leads) led.add(spec.lift!)
    let schemeKey = substitutedFor ? schemeAfterSwap(ex, spec) : spec.scheme
    if (spec.role === 'secondary' && spec.lift && input.recentHeavyLifts?.includes(spec.lift) && schemeKey !== 'technique') {
      schemeKey = 'light'
      notes.push(`${ex.name}: kept light, because your ${spec.lift} was trained hard in the last two days.`)
    }
    if (leads && ivFor.some((i) => i.kind === 'rep-range-lower') && (schemeKey === 'medium' || schemeKey === 'volume')) schemeKey = 'heavy'
    works.push({
      spec: { ...spec, exerciseId: ex.id, scheme: schemeKey },
      ex,
      scheme: SCHEMES[schemeKey],
      rationale: [],
      ...(substitutedFor ? { substitutedFor } : {}),
      ...(spec.from ? { from: spec.from } : {}),
      hold: c2.mode === 'hold' || ivFor.some((i) => i.kind === 'hold-load' || i.kind === 'recovery-focus'),
      maxLoadKg: c2.maxLoadKg,
      moreSets:
        (leads && ivFor.some((i) => i.kind === 'add-backoff' && forDay(i)) ? 1 : 0) -
        (leads && ivFor.some((i) => i.kind === 'redistribute-frequency') && extraLiftDay(template, spec.lift!) !== null ? 1 : 0),
      ...(ivFor.some((i) => i.kind === 'reduce-volume') ? { fewerSets: true } : {}),
      extra: leads ? [...(ivFor.some((i) => i.kind === 'heavy-single') ? (['heavy-single'] as const) : []), ...(ivFor.some((i) => i.kind === 'technique-practice') ? (['technique'] as const) : [])] : [],
      incrementFactor: ivFor.some((i) => i.kind === 'smaller-increments') ? 0.5 : 1,
      ...(spec.role === 'secondary' && spec.lift && !works.some((w) => w.spec.lift === spec.lift) ? { coldStart: true } : {}),
      ...(spec.scheme === 'check' && works.some((w) => w.spec.lift && w.spec.lift === liftFamily(ex.id)) ? { warm: true } : {}),
    })
  }

  // A lighter week frees minutes. They stay free: it holds nothing a normal week has no room for.
  const normal = phase === 'review' ? new Set(planDay({ ...input, weekIndex: 0, interventions: active.filter((i) => i.kind !== 'deload') }, others).slots.map((s) => s.exerciseId)) : null
  const tooMuch = (s: Pick<PlannedSlot, 'exerciseId' | 'optional' | 'today' | 'editId' | 'from'>) => !!normal && s.optional && !s.today && !s.editId && s.from !== 'plateau' && !normal.has(s.exerciseId)

  // Prescriptions.
  const built = works.map((w) => buildSlot(w, input, phase))
  const slots: PlannedSlot[] = built.filter((s) => !tooMuch(s))
  trimmed.push(...built.filter(tooMuch).map((s) => ({ exerciseId: s.exerciseId, what: exName(pool, s.exerciseId), reason: 'Lighter week: optional accessory left out' })))
  // A shorter focus prescription may use this optional slot even when its usual exercise is
  // too long for today's budget. Remember its prescription before the time pass trims it.
  const originalAccessory = input.goalFocus || input.autoGoalWork ? slots.findLast(givesWay) : undefined

  // The tendon work this week still needs.
  for (const d of input.tendon ? tendonWorkFor(input.tendon, day.key) : []) {
    const reason = tendonReason(d, (key) => template.days.find((x) => x.key === key)?.label ?? 'your last workout')
    // Other targeted work for the same lift, picked for today, does the job too.
    const planned = slots.find((s) => s.exerciseId === d.item.exerciseId) ?? slots.find((s) => tissuesFor(byId(s.exerciseId), d.item.lift).length)
    if (planned) {
      if (planned.role === 'resilience') Object.assign(planned, { due: true, optional: false, rationale: `${reason} ${planned.rationale}` })
      continue
    }
    const ex = wanted.find((e) => e.id === d.item.exerciseId)
    const check = ex && checkExercise(ex, constraints)
    if (!ex || used.has(ex.id) || check?.mode === 'blocked') continue
    used.add(ex.id)
    const work = supportWork(ex, input, phase, { sets: 2, role: 'resilience', hold: check?.mode === 'hold', maxLoadKg: check?.maxLoadKg ?? null })
    slots.push({ exerciseId: ex.id, role: 'resilience', priority: 4, optional: false, due: true, from: 'tendon', tendonFor: d.item.lift, ...work, rationale: `${reason} ${work.rationale}`.trim() })
  }

  const estimate = (xs: readonly PlannedSlot[]) => estimateSession(xs.map((s) => itemOf(byId(s.exerciseId)!, s.prescription)), input.timeModel)
  const around = input.week && restOfWeek(input.week, day.key)
  const rest = others ?? around?.muscles
  const rules = rest && coverRules(withPlanned(rest, slots, byId), { raise: input.moreFor })
  const fit = fitToTime<PlannedSlot, TimeBreakdown>({
    slots: inOrder(slots),
    budgetSec,
    estimate,
    nameOf: (id) => exName(pool, id),
    ...(rest && rules
      ? { need: (s, all) => Math.round(100 * (coverScore(withPlanned(rest, all, byId), rules) - coverScore(withPlanned(rest, all.filter((x) => x !== s), byId), rules))) }
      : {}),
  })
  trimmed.push(...fit.trimmed)
  if (!fit.fits)
    warnings.push(`The shortest safe version of this day takes about ${Math.ceil(fit.estimate.total / 60)} minutes. Warm-ups and rests are never cut to fit. If you run out of time, stop early: what you logged counts.`)

  const goals = applyGoalFocus(input, { dayKey: day.key, title: day.label, phase, blockWeek, budgetSec, pace, estimate: fit.estimate, slots: fit.slots, trimmed, warnings, notes, feasible: fit.fits, blocked: false }, originalAccessory)
  const filled = others
    ? chooseExtraWork(input, goals, estimate, others)
    : around
      ? addBalanceWork(input, goals, estimate, input.week!.days.get(day.key)?.extra ?? [], around)
      : goals
  // With minutes to spare: something for tendons the week leaves out.
  const complete = [...filled.slots]
  if (filled.feasible) {
    const lifts = [...new Set(works.flatMap((w) => (w.spec.lift ? [w.spec.lift] : [])))]
    const extras = suggestConditioning({ pool: wanted.filter((e) => !complete.some((s) => s.exerciseId === e.id)), exposure: input.exposure, constraints, inventory: input.inventory, mainLifts: lifts, liftContext: 'today', maxSec: 6 * 60, covered: new Set(input.tendon?.items.flatMap((i) => i.tissues)) })
    for (const s of extras) {
      const check = checkExercise(s.exercise, constraints)
      const work = supportWork(s.exercise, input, phase, { sets: 2, role: 'resilience', hold: check.mode === 'hold', maxLoadKg: check.maxLoadKg })
      const slot: PlannedSlot = { exerciseId: s.exercise.id, role: 'resilience', priority: 4, optional: true, from: 'suggested', ...work, rationale: `${s.reason}. ${work.rationale}`.trim() }
      if (!tooMuch(slot) && complete.length < MAX_EXERCISES && complete.filter((x) => x.role === 'resilience').length < 2 && estimate([...complete, slot]).total <= budgetSec) complete.push(slot)
    }
  }
  const ordered = inOrder(complete)
  const plan = { ...filled, slots: ordered, estimate: estimate(ordered) }
  if (plan.feasible && budgetSec - plan.estimate.total > 12 * 60) plan.notes.push('Finishes early — that’s fine; extra filler isn’t added.')
  return plan
}

/** Optional work of the plan itself. What the athlete picked or agreed to stays. */
const givesWay = (s: PlannedSlot) => s.role === 'accessory' && s.optional && !s.today && !s.editId && s.from !== 'plateau'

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
  if (input.skip?.has(focus.exerciseId)) return defer('you left it out today.')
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
    : plan.slots.findLastIndex(givesWay)
  // With nothing of the plan's own to trade for, the work is added if there is room.
  const sourceSlot = plan.slots[index] ?? originalAccessory
  if (!sourceSlot && plan.slots.length >= MAX_EXERCISES) return defer('today’s workout is full.')

  // Retain a compatible prescription when the movement is already scheduled. New focus work
  // trades for existing accessory sets and is kept submaximal, using catalog rests and tracking.
  const sets = Math.min(
    plan.phase === 'review' || maintenance ? 1 : input.goalFocus?.setsPerSession ?? 2,
    sourceSlot?.prescription.filter((set) => set.side !== 'left').length ?? Infinity,
  )
  const work = supportWork(ex, input, plan.phase, { sets, role: 'accessory', hold: false, maxLoadKg: null, rir: 3 })
  const prescription = existing && ex.tracking !== 'time' ? existing.prescription : work.prescription
  const rationale = automatic
    ? maintenance
      ? `${label} for ${region.label}. Keep the work light until your follow-up.`
      : `${label} for ${region.label}. Your logs suggest this area could support a lift in today’s plan.`
    : `${label} for ${region.label}. Log the same exercise and setup to compare at your review.`
  const replacement: PlannedSlot = existing
    ? { ...existing, prescription, rationale: `${rationale} ${existing.rationale}`.trim() }
    : { exerciseId: ex.id, role: 'accessory', priority: 3, optional: true, from: 'suggested', ...work, rationale: `${rationale} ${work.rationale}`.trim() }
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

  const purpose = automatic ? (maintenance ? 'focus maintenance' : 'optional goal work') : 'your goal focus'
  const replaced = sourceSlot && inSentence(exName(input.pool, sourceSlot.exerciseId))
  const notes = existing || sourceSlot?.exerciseId === ex.id
    ? plan.notes
    : [...plan.notes, !replaced ? `${ex.name} is added as ${purpose}.` : automatic ? `${ex.name} replaces ${replaced} as ${purpose}.` : `For ${purpose}, ${inSentence(ex.name)} replaces ${replaced}.`]
  const trimmed = index >= 0 ? plan.trimmed : plan.trimmed.filter((item) => item.exerciseId !== sourceSlot?.exerciseId)
  return { ...plan, slots, estimate, notes, trimmed, goalWork: { status: 'scheduled' } }
}

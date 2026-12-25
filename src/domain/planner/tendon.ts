/**
 * Targeted tendon work as a weekly target instead of a leftover. Every lift in the plan gets one
 * tendon exercise a week, the same one on the same day, so its holds and weights can progress. What a
 * workout leaves out is due again in the next one.
 *
 * Heavy lifts load tendons as well (see exposure.ts). "Once a week for each lift" on top of that is a
 * product default, not a sourced dose. Pure.
 */
import type { TissueId } from '../body/regions'
import { equipmentAvailable, TYPICAL_GYM } from '../catalog/graph'
import type { CatalogExercise, EvidenceLevel, ExposureLevel } from '../catalog/types'
import { LIFT_TISSUES } from '../resilience/conditioning'
import { checkExercise } from '../resilience/safety'
import { targetsTissue } from '../resilience/targets'
import { defaultPrescription } from '../session/drafts'
import { dayNumber, type LocalDate } from '../time/time'
import { estimateItem } from '../timing/timeModel'
import type { PlannerInput } from './generate'
import { WEEK_DAYS, type LiftKey, type ProgramTemplate } from './templates'

export const TENDON_LIFTS: readonly LiftKey[] = ['bench', 'squat', 'deadlift']
/** Without targeted work for this long, any workout will do. */
const LONG_DAYS = 10
/** More than this in one workout takes the time of the lifts themselves. */
export const MOST_A_DAY = 2
/** Tendons get this many days between two targeted workouts. */
const REST_DAYS = 2

export interface TendonItem {
  lift: LiftKey
  exerciseId: string
  /** The plan day it belongs to. */
  dayKey: string
  /** The tendons of this lift it trains. */
  tissues: readonly TissueId[]
  /** Already an exercise of the weekly plan. */
  inPlan?: boolean
}

export interface TendonLog {
  /** Days since targeted work for each lift's tendons. Absent = none on record. */
  daysSince: Partial<Record<LiftKey, number>>
  /** Plan days trained in the last six days. */
  trained: ReadonlySet<string>
  /** Days since the first workout on record. */
  firstWorkout: number
}

/** What the athlete asked for. */
export interface TendonWishes {
  /** Lifts without targeted tendon work. */
  declined?: ReadonlySet<LiftKey>
  /** Lifts with a tendon goal: two days a week instead of one. */
  more?: ReadonlySet<LiftKey>
}

export interface TendonPlan {
  items: readonly TendonItem[]
  /** Lifts without targeted work, and why. */
  without: readonly { lift: LiftKey; why: 'paused' | 'declined' | 'no-exercise' }[]
  wishes?: TendonWishes
  /** What was really done. Absent in a normal week. */
  log?: TendonLog
}

/** One "no" for the tendon work of a lift, whoever suggested it. */
export const tendonKey = (lift: LiftKey) => `tendon-work:${lift}`

/** The tendons a targeted exercise trains for a lift. */
export const tissuesFor = (ex: CatalogExercise | undefined, lift: LiftKey): TissueId[] => LIFT_TISSUES[lift].filter((t) => targetsTissue(ex, t))

/** Days that train a lift, its main day first. */
export function liftDays(template: ProgramTemplate, lift: LiftKey): string[] {
  const rank = (role: string) => (role === 'main' ? 0 : 1)
  return template.days
    .flatMap((d) => {
      const slots = d.slots.filter((s) => s.lift === lift && (s.role === 'main' || s.role === 'secondary'))
      return slots.length ? [{ key: d.key, rank: Math.min(...slots.map((s) => rank(s.role))) }] : []
    })
    .sort((a, b) => a.rank - b.rank)
    .map((d) => d.key)
}

/** Tendon work that is already an exercise of the plan, however it got there. */
export const plannedTendonWork = (template: ProgramTemplate, lift: LiftKey, exerciseOf: (id: string) => CatalogExercise | undefined): TendonItem[] =>
  template.days.flatMap((d) =>
    d.slots.flatMap((s) => {
      const tissues = tissuesFor(exerciseOf(s.exerciseId), lift)
      return tissues.length ? [{ lift, exerciseId: s.exerciseId, dayKey: d.key, tissues, inPlan: true }] : []
    }),
  )

const LEVEL: Record<ExposureLevel, number> = { high: 1, moderate: 0.6, low: 0.2 }
const EVIDENCE: Record<EvidenceLevel, number> = { strong: 1, moderate: 1, limited: 0.85, practice: 0.7 }

/**
 * Tendon exercises for a lift, best first: a high load on its tendons, the first one named above all,
 * for little time and fatigue. A favourite of the athlete goes first when it comes close. The log has
 * no say, so the choice stays the same from week to week.
 */
export function tendonExercises(lift: LiftKey, input: Pick<PlannerInput, 'pool' | 'inventory' | 'constraints' | 'template' | 'avoid' | 'prefer'>, exclude: ReadonlySet<string>): CatalogExercise[] {
  const inventory = input.inventory?.kinds.size ? input.inventory : TYPICAL_GYM
  const { constraints } = input
  const wanted = LIFT_TISSUES[lift].filter((t) => !constraints.tissueLimits.has(t) && !constraints.holdTissues.has(t))
  const value = (ex: CatalogExercise) => {
    const load = ex.tissues.reduce((t, x) => t + (wanted.includes(x.id) && targetsTissue(ex, x.id) ? LEVEL[x.level] * (x.id === LIFT_TISSUES[lift][0] ? 1.3 : 1) : 0), 0)
    const sets = defaultPrescription(ex, { sets: 2, role: 'resilience' })
    const minutes = estimateItem({ setupSec: ex.typical.setupSec, secPerRep: ex.typical.secPerRep, sets: sets.map((s) => ({ reps: s.targetReps, durationSec: s.targetDurationSec, restSec: s.restSec, tempo: s.tempo })) }).total / 60
    return (
      load * EVIDENCE[ex.resilience!.evidence] -
      minutes / 8 -
      (ex.fatigue === 'low' ? 0 : 0.2) -
      (ex.skill === 'low' ? 0 : input.template.level === 'novice' ? 0.4 : 0.1) +
      (input.prefer?.has(ex.id) ? 0.5 : 0)
    )
  }
  return input.pool
    .filter(
      (ex) =>
        !exclude.has(ex.id) &&
        !ex.deprecated &&
        !!ex.resilience &&
        !ex.resilience.advanced &&
        tissuesFor(ex, lift).some((t) => wanted.includes(t)) &&
        !input.avoid?.has(ex.id) &&
        equipmentAvailable(ex, inventory) &&
        checkExercise(ex, constraints).mode === 'ok',
    )
    .sort((a, b) => value(b) - value(a) || a.id.localeCompare(b.id))
}

export interface TendonSet {
  exerciseId: string
  setType: string
  completed: boolean
  localDate: LocalDate
}

/** When each lift's tendons last got targeted work. `trained` are the plan days of the last six days. */
export function tendonLog(sets: readonly TendonSet[], o: { asOf: LocalDate; trained: ReadonlySet<string>; exerciseOf: (id: string) => CatalogExercise | undefined }): TendonLog {
  const today = dayNumber(o.asOf)
  const daysSince: Partial<Record<LiftKey, number>> = {}
  let firstWorkout = 0
  for (const s of sets) {
    const ago = today - dayNumber(s.localDate)
    if (ago < 0 || !s.completed || s.setType === 'warmup') continue
    firstWorkout = Math.max(firstWorkout, ago)
    const ex = o.exerciseOf(s.exerciseId)
    for (const lift of TENDON_LIFTS) if (tissuesFor(ex, lift).length) daysSince[lift] = Math.min(daysSince[lift] ?? Infinity, ago)
  }
  return { daysSince, trained: o.trained, firstWorkout }
}

export interface TendonDue {
  item: TendonItem
  why: 'its-day' | 'carried-over' | 'long-ago'
  /** Days since the last targeted work for this lift, when there is any. */
  since: number | null
}

/**
 * Tendon work for one plan day: its own, plus what an earlier workout left out. Its own day comes
 * first, so it stays there from week to week. Nothing within two days of the last targeted work.
 */
export function tendonWorkFor(plan: TendonPlan, dayKey: string): TendonDue[] {
  const { log } = plan
  const found = TENDON_LIFTS.flatMap((lift): TendonDue[] => {
    const items = plan.items.filter((i) => i.lift === lift)
    const since = log?.daysSince[lift] ?? null
    if (!items.length || (since !== null && since <= REST_DAYS)) return []
    const own = items.find((i) => i.dayKey === dayKey)
    if (own) return [{ item: own, why: 'its-day', since }]
    if (!log) return []
    const missed = (since ?? Infinity) > WEEK_DAYS ? items.find((i) => log.trained.has(i.dayKey)) : undefined
    if (missed) return [{ item: missed, why: 'carried-over', since }]
    return (since ?? log.firstWorkout) >= LONG_DAYS ? [{ item: items[0]!, why: 'long-ago', since }] : []
  })
  // The day's own work first, then the lift that has waited longest. An exercise of the plan itself is
  // there anyway and doesn't count.
  const order = (d: TendonDue) => (d.item.dayKey === dayKey ? 0 : 1)
  const sorted = found.sort((a, b) => order(a) - order(b) || (b.since ?? Infinity) - (a.since ?? Infinity) || 0)
  let added = 0
  return sorted.filter((d) => (d.item.inPlan && d.item.dayKey === dayKey) || ++added <= MOST_A_DAY)
}

const LIFT_WORD: Record<LiftKey, string> = { bench: 'bench press', squat: 'squat', deadlift: 'deadlift' }

/** Why it is in today's workout, in one sentence. */
export function tendonReason(d: TendonDue, dayLabel: (key: string) => string): string {
  const lift = LIFT_WORD[d.item.lift]
  switch (d.why) {
    case 'carried-over':
      return `Weekly tendon work for your ${lift}, carried over from ${dayLabel(d.item.dayKey)}.`
    case 'long-ago':
      return d.since === null ? `Tendon work for your ${lift}: none on record so far.` : `Tendon work for your ${lift}: the last was ${d.since} days ago.`
    case 'its-day':
      return `Weekly tendon work for your ${lift}.`
  }
}

/** What the week holds: planned sessions, or anything with exercises in it. */
type Held = readonly { slots: readonly { exerciseId: string }[] }[]

const holds = (week: Held, item: TendonItem) => week.some((d) => d.slots.some((s) => s.exerciseId === item.exerciseId))

/** Lifts whose tendon work a normal week of the plan has no room for. */
export const tendonWithoutRoom = (plan: TendonPlan | undefined, week: Held): LiftKey[] =>
  TENDON_LIFTS.filter((lift) => {
    const items = plan?.items.filter((i) => i.lift === lift) ?? []
    return items.length > 0 && !items.some((i) => holds(week, i))
  })

export interface TendonStatus {
  lift: LiftKey
  /** done: in the last week. next: in the next workout. planned: on its own day. The rest get none, and why. */
  state: 'done' | 'next' | 'planned' | 'no-room' | 'paused' | 'declined' | 'no-exercise'
  item: TendonItem | null
  /** Days since the last targeted work for this lift, when there is any. */
  since: number | null
}

/** Where the tendon work of each lift in the plan stands. `next` is the next workout, `week` a normal week. */
export function tendonStatus(plan: TendonPlan, next: Held[number], week: Held): TendonStatus[] {
  const crowded = tendonWithoutRoom(plan, week)
  return TENDON_LIFTS.flatMap((lift): TendonStatus[] => {
    const since = plan.log?.daysSince[lift] ?? null
    const done = since !== null && since <= WEEK_DAYS
    const out = plan.without.find((w) => w.lift === lift)
    const items = plan.items.filter((i) => i.lift === lift)
    const upNext = items.find((i) => holds([next], i))
    const item = upNext ?? items[0] ?? null
    if (!item) return out ? [{ lift, state: done ? 'done' : out.why, item, since }] : []
    return [{ lift, state: done ? 'done' : upNext ? 'next' : crowded.includes(lift) ? 'no-room' : 'planned', item, since }]
  })
}

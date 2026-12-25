/**
 * Plan changes: the one way a weekly plan is edited. A change adds, swaps, takes out or re-sizes one
 * exercise, on one plan day or on every day it fits. Applying the changes turns a template into the
 * athlete's own version of it, so the planner, the week view, the muscle map and the coach all read
 * the same plan. Pure and deterministic; changes apply in the order they were made.
 */
import { liftFamily, offeredExercise } from '../catalog/catalog'
import type { CatalogExercise, MuscleId } from '../catalog/types'
import { SCHEMES, slotSets, type DaySpec, type ProgramTemplate, type SlotSpec } from './templates'

export const EDIT_KINDS = ['add', 'swap', 'remove', 'sets'] as const
export type EditKind = (typeof EDIT_KINDS)[number]

/** Why the change exists; decides how it is reviewed. */
export const EDIT_PURPOSES = ['preference', 'muscle', 'tendon', 'weakness', 'side', 'plateau', 'goal', 'comfort'] as const
export type EditPurpose = (typeof EDIT_PURPOSES)[number]

/** Who suggested it. The athlete accepts every change, whoever suggested it. */
export const EDIT_SOURCES = ['athlete', 'balance', 'sides', 'limiter', 'goal', 'coach'] as const
export type EditSource = (typeof EDIT_SOURCES)[number]

export interface PlanEdit {
  /** Set on saved changes. A change made just for today has none. */
  id?: string
  kind: EditKind
  exerciseId: string
  /** swap: the replacement. */
  withExerciseId?: string | null
  /** One plan day, or null for every day the change fits. */
  dayKey?: string | null
  /** The plan `dayKey` belongs to: the same key means another day in another plan. */
  templateId?: string | null
  /** Work sets per session, or per side. `side` adds one more set for that side. */
  sets?: number | null
  /** add: how many days a week. */
  timesPerWeek?: number | null
  side?: 'left' | 'right' | null
  /** add, for today only: one test set to compare this lift with the others. */
  check?: boolean | null
  /** add, for today only: the extra work of the plan's own that it stands in for. */
  insteadOf?: string | null
}

export interface EditEffect {
  edit: PlanEdit
  /** Plan days the change altered. Empty when it has no effect on this plan. */
  days: string[]
  note: string | null
}

const LOWER: ReadonlySet<MuscleId> = new Set(['quads', 'hamstrings', 'glute-max', 'glute-med', 'adductors', 'gastrocnemius', 'soleus'] as MuscleId[])

type Half = 'upper' | 'lower' | 'both'

const exerciseHalf = (ex: CatalogExercise): Half =>
  ex.primary.every((m) => LOWER.has(m)) ? 'lower' : ex.primary.some((m) => LOWER.has(m)) ? 'both' : 'upper'

function dayHalf(d: DaySpec): Half {
  const lifts = new Set(d.slots.flatMap((s) => (s.lift && (s.role === 'main' || s.role === 'secondary') ? [s.lift] : [])))
  const upper = lifts.has('bench')
  const lower = lifts.has('squat') || lifts.has('deadlift')
  return upper === lower ? 'both' : upper ? 'upper' : 'lower'
}

/**
 * Which days get an exercise that should appear `times` a week: as far apart as possible (weeks
 * repeat, so the last day is next to the first), then with days that train the same half of the
 * body, then on the shortest days.
 */
export function spreadDays(days: readonly DaySpec[], ex: CatalogExercise, times: number): string[] {
  const has = days.map((d) => d.slots.some((s) => s.exerciseId === ex.id))
  const need = Math.min(days.length, times) - has.filter(Boolean).length
  if (need <= 0) return []
  const free = days.flatMap((_, i) => (has[i] ? [] : [i]))
  const half = exerciseHalf(ex)
  const fits = (i: number) => half === 'both' || dayHalf(days[i]!) === 'both' || dayHalf(days[i]!) === half
  const score = (pick: readonly number[]): number[] => {
    const all = [...pick, ...has.flatMap((h, i) => (h ? [i] : []))].sort((a, b) => a - b)
    const gap = all.length < 2 ? days.length : Math.min(...all.map((x, i) => (i ? x - all[i - 1]! : x + days.length - all.at(-1)!)))
    return [gap, pick.filter(fits).length, -pick.reduce((t, i) => t + days[i]!.slots.length, 0)]
  }
  let best: { pick: number[]; score: number[] } | null = null
  const visit = (from: number, pick: number[]) => {
    if (pick.length === need) {
      const s = score(pick)
      const diff = best ? (s.map((x, i) => x - best!.score[i]!).find((x) => x !== 0) ?? 0) : 1
      if (diff > 0) best = { pick: [...pick], score: s }
      return
    }
    for (let i = from; i < free.length; i++) visit(i + 1, [...pick, free[i]!])
  }
  visit(0, [])
  return (best as { pick: number[] } | null)?.pick.map((i) => days[i]!.key) ?? []
}

/** How an added exercise is trained: a second look at a competition lift stays easy. */
function addedSlot(ex: CatalogExercise): Pick<SlotSpec, 'role' | 'scheme' | 'lift'> {
  const lift = liftFamily(ex.id)
  if (ex.category === 'competition' && lift) return { role: 'secondary', scheme: 'light', lift }
  if (ex.category === 'variation' && lift) return { role: 'secondary', scheme: 'range', lift }
  return { role: ex.category === 'resilience' ? 'resilience' : 'accessory', scheme: 'accessory' }
}

/**
 * How a replacement is trained. An exercise with its own rep range keeps it, whatever slot it moves
 * into: a dumbbell press or a cable fly never inherits the heavy triples of the lift it replaces.
 */
export function schemeAfterSwap(ex: CatalogExercise, was: Pick<SlotSpec, 'scheme'>): SlotSpec['scheme'] {
  if (ex.category === 'competition' || ex.category === 'variation') return was.scheme === 'accessory' ? 'range' : was.scheme
  const scheme = SCHEMES[was.scheme]
  const reps = scheme.top?.reps ?? scheme.straight!.reps
  return ex.category === 'accessory' || ex.category === 'resilience' || ex.typical.repRange[0] > Math.max(5, reps) ? 'accessory' : was.scheme
}

export function applyEdits(
  template: ProgramTemplate,
  edits: readonly PlanEdit[],
  exerciseOf: (id: string) => CatalogExercise | undefined,
): { template: ProgramTemplate; effects: EditEffect[] } {
  if (!edits.length) return { template, effects: [] }
  const days = template.days.map((d) => ({ ...d, slots: d.slots.map((s) => ({ ...s })) }))
  const effects = edits.map((edit): EditEffect => {
    const mark: Pick<SlotSpec, 'editId' | 'today'> = edit.id ? { editId: edit.id } : { today: true }
    const oneDay = edit.dayKey && (!edit.templateId || edit.templateId === template.id) ? edit.dayKey : null
    const scope = oneDay ? days.filter((d) => d.key === oneDay) : days
    const touched: string[] = []
    let note: string | null = null
    const ex = exerciseOf(edit.exerciseId)

    if (edit.kind === 'add') {
      if (!ex) return { edit, days: [], note: 'That exercise is no longer in the library.' }
      // Days that already have it count toward the target and are protected from trimming.
      const keys = oneDay ? [oneDay] : [...days.filter((d) => d.slots.some((s) => s.exerciseId === ex.id)).map((d) => d.key), ...spreadDays(days, ex, edit.timesPerWeek ?? 2)]
      for (const d of days.filter((x) => keys.includes(x.key))) {
        const existing = d.slots.find((s) => s.exerciseId === ex.id)
        if (existing) {
          existing.priority = Math.min(existing.priority, 2) as SlotSpec['priority']
          // Adding never takes a set away.
          if (edit.sets) existing.sets = Math.max(edit.sets, slotSets(existing))
          if (edit.side) existing.extraSide = edit.side
          Object.assign(existing, mark)
        } else {
          const how = edit.check ? ({ role: 'accessory', scheme: 'check' } as const) : addedSlot(ex)
          const slot: SlotSpec = { exerciseId: ex.id, ...how, priority: 2, ...(edit.sets ? { sets: edit.sets } : {}), ...(edit.side ? { extraSide: edit.side } : {}), ...mark }
          // Tendon work closes the session, a test comes right after the lifts, and everything else
          // goes before the optional work.
          const before = edit.check ? (s: SlotSpec) => s.role === 'main' || s.role === 'secondary' : (s: SlotSpec) => s.priority <= 2 && s.role !== 'resilience'
          const at = slot.role === 'resilience' ? d.slots.length : d.slots.findLastIndex(before) + 1
          d.slots.splice(at, 0, slot)
        }
        touched.push(d.key)
      }
      return { edit, days: touched, note: touched.length ? null : 'That day isn’t in your current plan.' }
    }

    for (const d of scope) {
      const i = d.slots.findIndex((s) => s.exerciseId === edit.exerciseId)
      const slot = d.slots[i]
      if (!slot) continue
      if (edit.kind === 'swap') {
        const next = edit.withExerciseId ? exerciseOf(edit.withExerciseId) : undefined
        if (!next) return { edit, days: [], note: 'The replacement is no longer in the library.' }
        if (d.slots.some((s) => s.exerciseId === next.id)) {
          note = `${next.name} is already on ${d.label}, so nothing changed there.`
          continue
        }
        const { sets: _sets, extraSide: _side, ...rest } = slot
        d.slots[i] = { ...rest, exerciseId: next.id, scheme: schemeAfterSwap(next, slot), role: next.category === 'resilience' ? 'resilience' : slot.role === 'resilience' ? 'accessory' : slot.role, ...mark }
      } else if (edit.kind === 'remove') {
        if (d.slots.length === 1) {
          note = `It is the only exercise on ${d.label}, so it stays.`
          continue
        }
        d.slots.splice(i, 1)
      } else if (edit.side) {
        slot.extraSide = edit.side
        if (edit.sets) slot.sets = edit.sets
        slot.priority = Math.min(slot.priority, 2) as SlotSpec['priority']
        Object.assign(slot, mark)
      } else if (edit.sets) {
        slot.sets = edit.sets
        Object.assign(slot, mark)
      }
      touched.push(d.key)
    }
    return { edit, days: touched, note: touched.length ? note : (note ?? 'Not in your current plan, so it changes nothing right now.') }
  })
  return { template: { ...template, days }, effects }
}

export interface MergedEdit {
  /** Changes the new one makes redundant. */
  end: string[]
  create: PlanEdit | null
  /** The earlier change that continues in `create`: its purpose, reasons and start date still apply. */
  continues?: string
}

/** The week as far as a change is concerned: by day, the exercises, and the sets where it is about sets. */
function weekFor(base: ProgramTemplate, edits: readonly PlanEdit[], { kind, exerciseId }: PlanEdit) {
  const { days } = applyEdits(base, edits, offeredExercise).template
  const own = kind === 'add' || kind === 'sets'
  return {
    others: days.map((d) => d.slots.map((s) => s.exerciseId).filter((id) => !own || id !== exerciseId).sort().join()),
    sets: days.map((d) => d.slots.filter((s) => own && s.exerciseId === exerciseId).map((s) => `${slotSets(s)}${s.extraSide ?? ''}`).join()),
  }
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Whether a change would leave the week as it is. */
export const changesNothing = (base: ProgramTemplate, active: readonly PlanEdit[], next: PlanEdit): boolean =>
  same(weekFor(base, [...active, next], next), weekFor(base, active, next))

/** Whether another list of changes trains what `next` on top of `active` asks for. */
function asAsked(base: ProgramTemplate, active: readonly PlanEdit[], next: PlanEdit, list: readonly PlanEdit[]): boolean {
  const asked = weekFor(base, [...active, next], next)
  const got = weekFor(base, list, next)
  if (next.kind !== 'add') return same(asked, got)
  // An addition says how often and how many sets, not on which days. Days that had it keep it.
  const had = weekFor(base, active, next)
  return same(asked.others, got.others) && same(asked.sets.toSorted(), got.sets.toSorted()) && had.sets.every((s, i) => !s || !!got.sets[i])
}

/**
 * Keeps the list of changes short and readable: a new change replaces the one it overrides. Taking
 * out an exercise you added simply ends that addition, and swapping back restores the plan. Where
 * the shorter list would train anything other than what was asked for, the new change goes on top.
 */
export function mergeEdit<T extends PlanEdit & { id: string }>(
  base: ProgramTemplate,
  active: readonly T[],
  next: PlanEdit,
): MergedEdit {
  const sameScope = (e: PlanEdit) => (e.dayKey ?? null) === (next.dayKey ?? null)
  if (next.kind === 'add' && !next.sets && !next.timesPerWeek) {
    // Added back without a word on how often: as it was.
    const removed = active.findLast((e) => e.kind === 'remove' && e.exerciseId === next.exerciseId && sameScope(e))
    if (removed && base.days.some((d) => (!next.dayKey || d.key === next.dayKey) && d.slots.some((s) => s.exerciseId === next.exerciseId))) return { end: [removed.id], create: null }
  }
  const short = shorten(base, active, next)
  const list = [...active.filter((e) => !short.end.includes(e.id)), ...(short.create ? [short.create] : [])]
  return asAsked(base, active, next, list) ? short : { end: [], create: next }
}

function shorten<T extends PlanEdit & { id: string }>(base: ProgramTemplate, active: readonly T[], next: PlanEdit): MergedEdit {
  const sameScope = (e: PlanEdit) => (e.dayKey ?? null) === (next.dayKey ?? null)
  const inBase = (id: string) => base.days.some((d) => (!next.dayKey || d.key === next.dayKey) && d.slots.some((s) => s.exerciseId === id))
  const latest = (pred: (e: T) => boolean) => active.findLast(pred)
  const additions = active.filter((e) => e.kind === 'add' && e.exerciseId === next.exerciseId && (sameScope(e) || !next.dayKey))
  const added = additions.at(-1)
  const swappedIn = latest((e) => e.kind === 'swap' && e.withExerciseId === next.exerciseId && sameScope(e))
  const resized = active.filter((e) => e.kind === 'sets' && e.exerciseId === next.exerciseId && (sameScope(e) || !next.dayKey) && (e.side ?? null) === (next.side ?? null))
  const ids = (xs: readonly (T | undefined)[]) => xs.flatMap((x) => (x ? [x.id] : []))

  switch (next.kind) {
    case 'add': {
      const removed = latest((e) => e.kind === 'remove' && e.exerciseId === next.exerciseId && sameScope(e))
      return { end: ids([removed, added]), create: next }
    }
    case 'sets':
      if (added && !next.side) return { end: ids([added, ...resized]), create: { ...fields(added), sets: next.sets ?? null }, continues: added.id }
      return { end: ids(resized), create: next }
    case 'remove':
      if (added) return { end: ids([...additions, ...resized]), create: inBase(next.exerciseId) ? next : added.insteadOf ? { ...next, exerciseId: added.insteadOf } : null }
      if (swappedIn) return { end: ids([swappedIn, ...resized]), create: { ...next, exerciseId: swappedIn.exerciseId } }
      return { end: ids(resized), create: next }
    case 'swap':
      // Another exercise in place of a test is no test any more.
      if (added) return { end: ids([added, ...resized]), create: { ...fields(added), exerciseId: next.withExerciseId!, ...(added.check ? { check: null, sets: null } : {}) }, continues: added.id }
      if (swappedIn)
        return { end: ids([swappedIn, ...resized]), create: swappedIn.exerciseId === next.withExerciseId ? null : { ...next, exerciseId: swappedIn.exerciseId } }
      return { end: ids(resized), create: next }
  }
}

const fields = (e: PlanEdit): PlanEdit => ({
  kind: e.kind,
  exerciseId: e.exerciseId,
  withExerciseId: e.withExerciseId ?? null,
  dayKey: e.dayKey ?? null,
  templateId: e.templateId ?? null,
  sets: e.sets ?? null,
  timesPerWeek: e.timesPerWeek ?? null,
  side: e.side ?? null,
  ...(e.check ? { check: true } : {}),
  ...(e.insteadOf ? { insteadOf: e.insteadOf } : {}),
})

const TIMES = ['', 'once', 'twice', 'three times', 'four times', 'five times', 'six times']
export const timesAWeek = (n: number) => `${TIMES[n] ?? `${n} times`} a week`

/** One line that says what a change does: "Rear delt fly instead of Face pull". */
export function describeEdit(e: PlanEdit, nameOf: (id: string) => string, dayLabel?: string | null): string {
  const name = nameOf(e.exerciseId)
  const on = dayLabel ? ` on ${dayLabel}` : ''
  switch (e.kind) {
    case 'add':
      if (e.check) return `${name}: one test set`
      return `${name}${dayLabel ? on : ` ${timesAWeek(e.timesPerWeek ?? 2)}`}${e.sets ? `, ${e.sets} ${e.sets === 1 ? 'set' : 'sets'}` : ''}${e.side ? ` and one more on the ${e.side}` : ''}`
    case 'swap':
      return `${nameOf(e.withExerciseId ?? '')} instead of ${name}${on}`
    case 'remove':
      return `No ${name}${on}`
    case 'sets':
      if (e.side) return e.sets ? `${name}: ${e.sets} ${e.sets === 1 ? 'set' : 'sets'} and one more on the ${e.side}${on}` : `${name}: one extra ${e.side} set${on}`
      return `${name}: ${e.sets} ${e.sets === 1 ? 'set' : 'sets'}${on}`
  }
}

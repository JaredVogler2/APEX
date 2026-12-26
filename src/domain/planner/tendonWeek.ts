/**
 * Gives each lift's tendon work its place in the week: one exercise, on a day that trains the lift
 * and has the minutes for it, where it costs the lifts the fewest sets. Decided from a normal week of
 * the plan, so it stays put and progresses. What happens in the gym only decides whether it is due
 * (see tendon.ts). Pure.
 */
import { workSets } from './fit'
import { planSession, type PlannerInput } from './generate'
import { liftDays, MOST_A_DAY, plannedTendonWork, tendonExercises, TENDON_LIFTS, tissuesFor, type TendonItem, type TendonPlan, type TendonWishes } from './tendon'
import type { LiftKey, ProgramTemplate } from './templates'
import { ordinary } from './week'

/** Whether tendon work placed for one version of the plan is still right for another. */
function stillRight(t: TendonPlan, template: ProgramTemplate, exerciseOf: (id: string) => PlannerInput['pool'][number] | undefined): boolean {
  const same = (a: TendonItem, b: TendonItem) => a.exerciseId === b.exerciseId && a.dayKey === b.dayKey
  return TENDON_LIFTS.every((lift) => {
    const days = liftDays(template, lift)
    const items = t.items.filter((i) => i.lift === lift)
    if (!days.length) return !items.length
    const planned = plannedTendonWork(template, lift, exerciseOf)
    const had = items.filter((i) => i.inPlan)
    const placed = items.filter((i) => !i.inPlan)
    return (
      planned.length === had.length &&
      planned.every((p) => had.some((h) => same(h, p))) &&
      placed.every((i) => template.days.some((d) => d.key === i.dayKey && !d.slots.some((s) => s.exerciseId === i.exerciseId))) &&
      (planned.length > 0 || placed.length < 1 || days.includes(placed[0]!.dayKey)) &&
      (items.length > 0 || t.without.some((w) => w.lift === lift))
    )
  })
}

/** The same plan with its tendon work placed afresh, for other minutes or other wishes. */
export const placeTendonWork = (input: PlannerInput, usualMin: number, wishes: TendonWishes | undefined = input.tendon?.wishes): PlannerInput => ({
  ...input,
  tendon: { ...planTendonWork(input, usualMin, wishes), ...(input.tendon?.log ? { log: input.tendon.log } : {}) },
})

/** The same plan with its tendon work placed; what is still right stays where it is. */
export const withTendonWork = (input: PlannerInput, usualMin: number): PlannerInput =>
  !input.tendon || stillRight(input.tendon, input.template, (id) => input.pool.find((e) => e.id === id)) ? input : placeTendonWork(input, usualMin)

type Exercise = PlannerInput['pool'][number]
interface Wanted {
  lift: LiftKey
  ex: Exercise
  /** Days that train the lift, its main day first. */
  days: string[]
  first: boolean
  second: boolean
}

export function planTendonWork(input: PlannerInput, usualMin: number, wishes: TendonWishes = {}): Omit<TendonPlan, 'log'> {
  const exerciseOf = (id: string) => input.pool.find((e) => e.id === id)
  const { template, constraints } = input
  const keys = template.days.map((d) => d.key)
  const written: TendonItem[] = []
  const without: TendonPlan['without'][number][] = []
  const open: Omit<Wanted, 'ex'>[] = []
  for (const lift of TENDON_LIFTS) {
    const days = liftDays(template, lift)
    if (!days.length) continue
    const planned = plannedTendonWork(template, lift, exerciseOf)
    written.push(...planned)
    const first = !planned.length
    const second = !!wishes.more?.has(lift) && planned.length < 2 && keys.length > 1
    if (first || second) open.push({ lift, days, first, second })
  }
  const used = new Set(template.days.flatMap((d) => d.slots.map((s) => s.exerciseId)))
  const wanted: Wanted[] = []
  // Lifts with the fewest days choose first.
  for (const o of open.sort((a, b) => a.days.length - b.days.length)) {
    if (wishes.declined?.has(o.lift)) {
      without.push({ lift: o.lift, why: 'declined' })
      continue
    }
    const ex = tendonExercises(o.lift, input, used)[0]
    if (!ex) {
      const paused = constraints.trainingBlocked || tendonExercises(o.lift, { ...input, constraints: { ...constraints, tissueLimits: new Map(), holdTissues: new Set(), blockedExerciseIds: new Set(), blockedPatterns: new Set() } }, used).length > 0
      without.push({ lift: o.lift, why: paused ? 'paused' : 'no-exercise' })
      continue
    }
    used.add(ex.id)
    wanted.push({ ...o, ex })
  }

  /** Sets of each exercise on a normal day with this tendon work, and of its lifts together. */
  const day = (dayKey: string, items: readonly TendonItem[]) => {
    const { slots } = planSession({ ...ordinary(input, dayKey, usualMin), tendon: { items, without: [] } })
    return {
      sets: (id: string) => workSets(slots.find((s) => s.exerciseId === id)?.prescription ?? []),
      lifts: slots.reduce((n, s) => n + (s.role === 'main' || s.role === 'secondary' ? workSets(s.prescription) : 0), 0),
    }
  }
  /** The best of these days for one more item: where it costs the lifts least, and most of its sets survive. */
  const place = (w: Wanted, days: readonly string[], items: readonly TendonItem[]) =>
    days
      .filter((dayKey) => !items.some((i) => i.lift === w.lift && i.dayKey === dayKey))
      .map((dayKey, rank) => {
        const item: TendonItem = { lift: w.lift, exerciseId: w.ex.id, dayKey, tissues: tissuesFor(w.ex, w.lift) }
        const { sets, lifts } = day(dayKey, [...items, item])
        // An exercise of the plan itself takes no extra place, but the day has its tendon work already.
        const there = items.filter((i) => i.dayKey === dayKey)
        const added = there.filter((i) => !i.inPlan)
        const room = added.length < MOST_A_DAY && added.every((o) => sets(o.exerciseId) > 0)
        const got = room ? sets(w.ex.id) : 0
        return { item, sets: got, cost: got ? day(dayKey, items).lifts - lifts : 0, busy: there.length, rank }
      })
      .sort((a, b) => Number(b.sets > 0) - Number(a.sets > 0) || a.cost - b.cost || b.sets - a.sets || a.busy - b.busy || a.rank - b.rank)[0]
  const arrange = (steps: readonly { w: Wanted; again: boolean }[]) =>
    steps.reduce<TendonItem[]>((items, { w, again }) => {
      // A second day may be one that doesn't train the lift, but it has to fit.
      const best = place(w, again ? [...w.days, ...keys.filter((k) => !w.days.includes(k))] : w.days, items)
      return best && (!again || best.sets > 0) ? [...items, best.item] : items
    }, written)
  const [firsts, seconds] = [wanted.filter((w) => w.first).map((w) => ({ w, again: false })), wanted.filter((w) => w.second).map((w) => ({ w, again: true }))]
  let items = arrange([...firsts, ...seconds])
  if (seconds.length) {
    // Every lift keeps its one day. Where a lift can move to make a goal's second day possible, it does.
    const days = (all: readonly TendonItem[]) => {
      const held = all.filter((i) => day(i.dayKey, all).sets(i.exerciseId) > 0)
      return [new Set(held.map((i) => i.lift)).size, held.length] as const
    }
    const early = (s: (typeof firsts)[number]) => s.w.second || s.w.days.length < 2
    const other = arrange([...firsts.filter(early), ...seconds, ...firsts.filter((s) => !early(s))])
    const [[lifts, all], [otherLifts, otherAll]] = [days(items), days(other)]
    if (otherLifts > lifts || (otherLifts === lifts && otherAll > all)) items = other
  }
  return { items, without, wishes }
}

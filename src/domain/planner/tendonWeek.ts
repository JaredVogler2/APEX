/**
 * Gives each lift's tendon work its place in the week: one exercise, on a day that trains the lift
 * and has the minutes for it. Decided from a normal week of the plan, so it stays put and progresses.
 * What happens in the gym only decides whether it is due (see tendon.ts). Pure.
 */
import { workSets } from './fit'
import { planSession, type PlannerInput } from './generate'
import { liftDays, plannedTendonWork, tendonExercises, TENDON_LIFTS, tissuesFor, type TendonItem, type TendonPlan, type TendonWishes } from './tendon'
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
      (placed.length < 1 || days.includes(placed[0]!.dayKey)) &&
      (items.length > 0 || t.without.some((w) => w.lift === lift))
    )
  })
}

/** The same plan with its tendon work placed; what is still right stays where it is. */
export const withTendonWork = (input: PlannerInput, usualMin: number): PlannerInput =>
  !input.tendon || stillRight(input.tendon, input.template, (id) => input.pool.find((e) => e.id === id))
    ? input
    : { ...input, tendon: { ...planTendonWork(input, usualMin, input.tendon.wishes), ...(input.tendon.log ? { log: input.tendon.log } : {}) } }

export function planTendonWork(input: PlannerInput, usualMin: number, wishes: TendonWishes = {}): Omit<TendonPlan, 'log'> {
  const exerciseOf = (id: string) => input.pool.find((e) => e.id === id)
  const { template, constraints } = input
  const items: TendonItem[] = []
  const without: TendonPlan['without'][number][] = []
  const open: { lift: LiftKey; days: string[]; times: number }[] = []
  for (const lift of TENDON_LIFTS) {
    const days = liftDays(template, lift)
    if (!days.length) continue
    const planned = plannedTendonWork(template, lift, exerciseOf)
    items.push(...planned)
    const times = Math.min(wishes.more?.has(lift) ? 2 : 1, template.days.length)
    if (planned.length < times) open.push({ lift, days, times: times - planned.length })
  }
  const used = new Set(template.days.flatMap((d) => d.slots.map((s) => s.exerciseId)))
  /** Sets that survive on a normal day; the day's other tendon work counts too. */
  const fits = (item: TendonItem) => {
    const plan = planSession({ ...ordinary(input, item.dayKey, usualMin), tendon: { items: [...items, item], without: [] } })
    const slot = plan.slots.find((s) => s.exerciseId === item.exerciseId)
    return slot ? workSets(slot.prescription) : 0
  }
  // Lifts with the fewest days choose first.
  for (const { lift, days, times } of open.sort((a, b) => a.days.length - b.days.length)) {
    if (wishes.declined?.has(lift)) {
      without.push({ lift, why: 'declined' })
      continue
    }
    const ex = tendonExercises(lift, input, used)[0]
    if (!ex) {
      const paused = constraints.trainingBlocked || tendonExercises(lift, { ...input, constraints: { ...constraints, tissueLimits: new Map(), holdTissues: new Set(), blockedExerciseIds: new Set(), blockedPatterns: new Set() } }, used).length > 0
      without.push({ lift, why: paused ? 'paused' : 'no-exercise' })
      continue
    }
    used.add(ex.id)
    // Two days a week may include one that doesn't train the lift.
    const others = template.days.map((d) => d.key).filter((k) => !days.includes(k))
    const candidates = times > 1 ? [...days, ...others] : days
    for (let n = 0; n < times; n++) {
      const best = candidates
        .filter((dayKey) => !items.some((i) => i.lift === lift && i.dayKey === dayKey))
        .map((dayKey, rank) => {
          const item: TendonItem = { lift, exerciseId: ex.id, dayKey, tissues: tissuesFor(ex, lift) }
          return { item, sets: fits(item), busy: items.filter((i) => i.dayKey === dayKey).length, rank }
        })
        .sort((a, b) => b.sets - a.sets || a.busy - b.busy || a.rank - b.rank)[0]
      if (best) items.push(best.item)
    }
  }
  return { items, without, wishes }
}

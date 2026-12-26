/**
 * What an athlete can do with goals. Each action is one write and returns its Undo. A goal starts to
 * steer the plan as soon as it is saved; the sheet shows what that changes before.
 */
import { RepoError } from '../data/errors'
import type { Goal, StrengthGoalRecord } from '../data/records'
import type { RepoCtx } from '../data/repo'
import { deleteGoal, listGoals, restoreGoal, saveGoal, setGoalStatus, type GoalInput } from '../data/repositories/profile'
import { isStrengthGoal } from '../data/schema'
import type { GoalContent } from '../domain/goals/types'
import { goalTitle } from '../domain/goals/words'
import type { LocalDate } from '../domain/time/time'
import { enteredToKg, type MassUnit } from '../domain/units/mass'
import type { Undo } from './planActions'

/** Which singles count toward a strength goal. */
export type GoalRules = Pick<StrengthGoalRecord, 'window' | 'minVerification' | 'includeBaselines'>
export const USUAL_RULES: GoalRules = { window: { kind: 'rolling-days', days: 365 }, minVerification: 'self-confirmed', includeBaselines: false }

export interface GoalDraft {
  /** Set when an existing goal is edited. */
  id?: string
  content: GoalContent
  targetDate: LocalDate | null
  rules: GoalRules
}

/** An empty goal to start from. */
export const newGoal = (unit: MassUnit): GoalDraft => ({ content: { kind: 'lift', lift: 'bench', entered: { value: 0, unit } }, targetDate: null, rules: USUAL_RULES })

export function draftOf(g: Goal): GoalDraft {
  const common = { id: g.id, targetDate: g.targetDate }
  if (!isStrengthGoal(g)) return { ...common, content: g, rules: USUAL_RULES }
  return {
    ...common,
    content: g.kind === 'total' ? { kind: 'total', entered: g.entered } : { kind: 'lift', lift: g.lifts[0] ?? 'bench', entered: g.entered },
    rules: { window: g.window, minVerification: g.minVerification, includeBaselines: g.includeBaselines },
  }
}

function record({ id, content: c, targetDate, rules }: GoalDraft): GoalInput {
  const common = { ...(id ? { id } : {}), title: goalTitle(c), status: 'active' as const, deletedAt: null }
  switch (c.kind) {
    case 'total':
    case 'lift':
      return {
        ...common,
        ...rules,
        kind: c.kind,
        lifts: c.kind === 'total' ? ['squat', 'bench', 'deadlift'] : [c.lift],
        targetKg: enteredToKg(c.entered),
        entered: c.entered,
        rule: 'actual-single',
        independent: c.kind === 'lift',
        priority: c.kind === 'total' ? 0 : 1,
        targetDate,
      }
    case 'muscle':
      return { ...common, kind: 'muscle', region: c.region, setsPerWeek: c.setsPerWeek, priority: 2, targetDate: null }
    case 'tendon':
      return { ...common, kind: 'tendon', lift: c.lift, daysPerWeek: c.daysPerWeek, priority: 2, targetDate: null }
    case 'consistency':
      return { ...common, kind: 'consistency', daysPerWeek: c.daysPerWeek, priority: 3, targetDate: null }
  }
}

/** A second weekly goal for the same muscle or the same tendons would only argue with the first. */
export const sameHabit = (a: GoalContent | Goal, b: Goal): boolean =>
  (a.kind === 'muscle' && b.kind === 'muscle' && a.region === b.region) || (a.kind === 'tendon' && b.kind === 'tendon' && a.lift === b.lift) || (a.kind === 'consistency' && b.kind === 'consistency')

const input = ({ createdAt: _c, updatedAt: _u, rev: _r, source: _s, ...rest }: Goal) => rest as GoalInput

/** Saves a goal. A weekly goal replaces one for the same thing. */
export async function saveGoalDraft(ctx: RepoCtx, draft: GoalDraft): Promise<{ goal: Goal; undo: Undo }> {
  if ('entered' in draft.content && !(draft.content.entered.value > 0)) throw new RepoError('validation', 'Enter a target weight.')
  const goals = await listGoals(ctx.db)
  const before = goals.find((g) => (draft.id ? g.id === draft.id : g.status === 'active' && sameHabit(draft.content, g)))
  const goal = await saveGoal(ctx, record({ ...draft, ...(before ? { id: before.id } : {}) }))
  return { goal, undo: before ? async () => void (await saveGoal(ctx, input(before))) : () => deleteGoal(ctx, goal.id) }
}

export async function removeGoal(ctx: RepoCtx, id: string): Promise<Undo> {
  await deleteGoal(ctx, id)
  return () => restoreGoal(ctx, id)
}

/** A reached goal leaves the plan and moves to the list of reached ones. */
export async function finishGoal(ctx: RepoCtx, id: string): Promise<Undo> {
  await setGoalStatus(ctx, id, 'achieved')
  return () => setGoalStatus(ctx, id, 'active')
}

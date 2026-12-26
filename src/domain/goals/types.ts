/** Goals as the domain sees them: a weight to lift, or a weekly habit. Mirrors the stored records. */
import type { BodyRegionId } from '../body/muscleBalance'
import type { GoalLike, LiftGroup } from '../strength/goals'
import type { LocalDate } from '../time/time'
import type { EnteredMass } from '../units/mass'

interface GoalBase {
  id: string
  title: string
  createdAt: number
  targetDate: LocalDate | null
}

export type StrengthGoal = GoalBase & GoalLike

/** What the athlete wants from a normal week. */
export type Habit =
  | { kind: 'muscle'; region: BodyRegionId; setsPerWeek: number }
  | { kind: 'tendon'; lift: LiftGroup; daysPerWeek: number }
  | { kind: 'consistency'; daysPerWeek: number }

export type HabitGoal = GoalBase & Habit
/** What a goal asks for, before it has rules, a date or a record. */
export type GoalContent = { kind: 'total'; entered: EnteredMass } | { kind: 'lift'; lift: LiftGroup; entered: EnteredMass } | Habit
export type AnyGoal = StrengthGoal | HabitGoal

export const isHabit = <T extends { kind: string }>(g: T): g is T & Habit => g.kind === 'muscle' || g.kind === 'tendon' || g.kind === 'consistency'

/** What the habit asks for each week. */
export const wantedPerWeek = (h: Habit): number => (h.kind === 'muscle' ? h.setsPerWeek : h.daysPerWeek)

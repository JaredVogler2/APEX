/** The recent training the planner works from. The screens and the coach load it the same way. */
import { pacedWorkouts } from '../domain/timing/pace'
import { addDays, type LocalDate } from '../domain/time/time'
import type { ApexDB } from './db'
import type { SessionRecord, SetLog, Slot } from './records'

/** How far back the planner's sets go. */
export const RECENT_DAYS = 84

export interface RecentWork {
  sets: SetLog[]
  sessions: SessionRecord[]
  /** Exercises of the last workouts, for how long workouts really take. */
  slots: Slot[]
  /** Exercises of the current training focus, however long ago. */
  focusSlots?: Slot[]
}

export async function loadRecentWork(db: ApexDB, asOf: LocalDate, focusId?: string): Promise<RecentWork> {
  const since = addDays(asOf, -RECENT_DAYS)
  const [sets, all, focusSlots] = await Promise.all([
    db.sets.where('localDate').aboveOrEqual(since).toArray(),
    db.sessions.where('localDate').aboveOrEqual(since).toArray(),
    focusId ? db.slots.where('focusId').equals(focusId).toArray() : [],
  ])
  const sessions = all.filter((s) => s.deletedAt === null)
  const slots = await db.slots.where('sessionId').anyOf(pacedWorkouts(sessions, asOf).map((s) => s.id)).toArray()
  return { sets: sets.filter((s) => s.deletedAt === null), sessions, slots: slots.filter((s) => s.deletedAt === null), focusSlots }
}

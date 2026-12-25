/** What the weekly review reads from the log. The screens and the coach load it the same way. */
import { reviewedWeek, type ReviewedWeek } from '../domain/review/week'
import { addDays, weekStart, type LocalDate } from '../domain/time/time'
import type { ApexDB } from './db'
import type { SessionRecord, SetLog } from './records'

export interface WeekLog {
  week: ReviewedWeek
  /** Finished workouts of the week. */
  sessions: SessionRecord[]
  sets: SetLog[]
  /** Every earlier set of the same exercises, for what was new. */
  earlier: SetLog[]
}

export async function loadWeekLog(db: ApexDB, asOf: LocalDate, perWeek: number | null): Promise<WeekLog> {
  const recent = await db.sessions.where('localDate').between(addDays(weekStart(asOf), -7), asOf, true, true).toArray()
  const finished = recent.filter((s) => s.deletedAt === null && s.status === 'completed')
  const week = reviewedWeek(asOf, finished, perWeek)
  const sessions = finished.filter((s) => s.localDate >= week.start && s.localDate <= week.end)
  const live = (sets: SetLog[]) => sets.filter((s) => s.deletedAt === null)
  const sets = live(await db.sets.where('sessionId').anyOf(sessions.map((s) => s.id)).toArray())
  const earlier = live(await db.sets.where('exerciseId').anyOf([...new Set(sets.map((s) => s.exerciseId))]).toArray()).filter((s) => s.localDate < week.start)
  return { week, sessions, sets, earlier }
}

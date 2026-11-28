/**
 * Weekly schedule and review for a program. The plan continues from the last completed day (a
 * missed day is never stacked onto another), weekly sessions never exceed the template's days, and
 * planned vs actual time is reported from session timestamps.
 */
import { addDays, dayNumber, weekStart, type LocalDate } from '../time/time'
import { blockPhase, type DaySpec, type Phase, type ProgramTemplate } from './templates'

export interface ProgramLike {
  id: string
  startedOn: LocalDate
}

export interface ProgramSessionLike {
  id: string
  programId: string | null
  title: string
  localDate: LocalDate
  status: 'in-progress' | 'completed' | 'abandoned'
  startedAt: number
  endedAt: number | null
  pauses: readonly { start: number; end: number | null }[]
  planEstimateSec: number | null
  deletedAt: number | null
}

export interface WeekReview {
  weekIndex: number
  phase: Phase
  blockWeek: number
  weekStart: LocalDate
  target: number
  done: number
  nextDay: DaySpec
  days: { key: string; label: string; status: 'done' | 'next' | 'later' }[]
  adherence: { weekStart: LocalDate; done: number; target: number }[]
  sessions: { id: string; title: string; localDate: LocalDate; plannedMin: number | null; actualMin: number | null }[]
  message: string
}

const dayOf = (t: ProgramTemplate, title: string) => t.days.find((d) => d.label === title) ?? null

export function weekReview(template: ProgramTemplate, program: ProgramLike, sessions: readonly ProgramSessionLike[], asOf: LocalDate): WeekReview {
  const mine = sessions
    .filter((s) => s.deletedAt === null && s.programId === program.id && s.status === 'completed')
    .sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id))
  const weekIndex = Math.max(0, Math.floor((dayNumber(asOf) - dayNumber(program.startedOn)) / 7))
  const { phase, blockWeek } = blockPhase(weekIndex)
  const ws = weekStart(asOf)
  const thisWeek = mine.filter((s) => dayNumber(s.localDate) >= dayNumber(ws))
  // Continue from the last completed day; never skip ahead because a day was missed.
  const last = mine[mine.length - 1]
  const lastIdx = last ? template.days.findIndex((d) => d.key === dayOf(template, last.title)?.key) : -1
  const nextIdx = lastIdx === -1 ? 0 : (lastIdx + 1) % template.days.length
  const nextDay = template.days[nextIdx]!
  const doneKeys = new Set(thisWeek.map((s) => dayOf(template, s.title)?.key).filter((k): k is string => !!k))
  const days = template.days.map((d) => ({ key: d.key, label: d.label, status: (doneKeys.has(d.key) ? 'done' : d.key === nextDay.key ? 'next' : 'later') as 'done' | 'next' | 'later' }))
  const target = template.daysPerWeek
  const done = Math.min(target, thisWeek.length)

  const adherence: WeekReview['adherence'] = []
  for (let k = 4; k >= 1; k--) {
    const start = addDays(ws, -7 * k)
    if (dayNumber(start) + 6 < dayNumber(program.startedOn)) continue
    const n = mine.filter((s) => dayNumber(s.localDate) >= dayNumber(start) && dayNumber(s.localDate) < dayNumber(start) + 7).length
    adherence.push({ weekStart: start, done: Math.min(target, n), target })
  }
  const recent = mine.slice(-8).map((s) => {
    const end = s.endedAt ?? s.startedAt
    const paused = s.pauses.reduce((t, p) => t + Math.max(0, (p.end ?? end) - p.start), 0)
    return { id: s.id, title: s.title, localDate: s.localDate, plannedMin: s.planEstimateSec !== null ? Math.round(s.planEstimateSec / 60) : null, actualMin: s.endedAt !== null ? Math.round((end - s.startedAt - paused) / 60_000) : null }
  })
  const message =
    done >= target
      ? `Week complete: ${done} of ${target} sessions. Next week starts with ${nextDay.label}.`
      : `${done} of ${target} sessions this week. Next: ${nextDay.label}. Missed days aren’t doubled up — the plan simply continues.`
  return { weekIndex, phase, blockWeek, weekStart: ws, target, done, nextDay, days, adherence, sessions: recent.reverse(), message }
}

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

/** The lighter fourth weeks of every plan so far. A new plan starts its own count. */
export function lighterWeeks(programs: readonly ProgramLike[], asOf: LocalDate): { from: LocalDate; to: LocalDate }[] {
  const inOrder = [...programs].sort((a, b) => a.startedOn.localeCompare(b.startedOn))
  return inOrder.flatMap((p, i) => {
    const next = inOrder[i + 1]?.startedOn
    const end = next && next < asOf ? addDays(next, -1) : asOf
    const out: { from: LocalDate; to: LocalDate }[] = []
    for (let week = 3; addDays(p.startedOn, week * 7) <= end; week += 4) out.push({ from: addDays(p.startedOn, week * 7), to: addDays(p.startedOn, week * 7 + 6) })
    return next ? out.map((w) => ({ ...w, to: w.to < next ? w.to : addDays(next, -1) })) : out
  })
}

export interface ProgramSessionLike {
  id: string
  programId: string | null
  title: string
  /** Day of the plan this workout came from; workouts from before this was stored have only a title. */
  dayKey?: string | null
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

/**
 * The plan day of each session, oldest first. Older sessions stored only a title, and two days
 * could share one; the day that comes next in the sequence wins.
 */
function planDays(t: ProgramTemplate, sessions: readonly ProgramSessionLike[]): { session: ProgramSessionLike; index: number }[] {
  let prev = -1
  return sessions.flatMap((session) => {
    let index = session.dayKey ? t.days.findIndex((d) => d.key === session.dayKey) : -1
    if (index === -1) {
      const matches = t.days.flatMap((d, i) => (d.label === session.title || d.legacyLabels?.includes(session.title) ? [i] : []))
      index = matches.find((i) => i > prev) ?? matches[0] ?? -1
    }
    if (index === -1) return []
    prev = index
    return [{ session, index }]
  })
}

const completedInOrder = (sessions: readonly ProgramSessionLike[]) =>
  sessions
    .filter((s) => s.deletedAt === null && s.status === 'completed')
    .sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id))

/** The day after the last one completed. Never skips ahead because a day was missed. */
export function nextPlanDay(template: ProgramTemplate, sessions: readonly ProgramSessionLike[]): DaySpec {
  const last = planDays(template, completedInOrder(sessions)).at(-1)
  return template.days[last ? (last.index + 1) % template.days.length : 0]!
}

export function weekReview(template: ProgramTemplate, program: ProgramLike, sessions: readonly ProgramSessionLike[], asOf: LocalDate): WeekReview {
  const mine = completedInOrder(sessions.filter((s) => s.programId === program.id))
  const weekIndex = Math.max(0, Math.floor((dayNumber(asOf) - dayNumber(program.startedOn)) / 7))
  const { phase, blockWeek } = blockPhase(weekIndex)
  const ws = weekStart(asOf)
  const thisWeek = mine.filter((s) => dayNumber(s.localDate) >= dayNumber(ws))
  const nextDay = nextPlanDay(template, mine)
  const weekIds = new Set(thisWeek.map((s) => s.id))
  const doneKeys = new Set(planDays(template, mine).filter((x) => weekIds.has(x.session.id)).map((x) => template.days[x.index]!.key))
  const days = template.days.map((d) => ({ key: d.key, label: d.label, status: (doneKeys.has(d.key) ? 'done' : d.key === nextDay.key ? 'next' : 'later') as 'done' | 'next' | 'later' }))
  const target = template.daysPerWeek
  const done = Math.min(target, thisWeek.length)

  const adherence: WeekReview['adherence'] = []
  for (let k = 4; k >= 1; k--) {
    const start = addDays(ws, -7 * k)
    // A week the plan started halfway through was never a full week of it.
    if (start < program.startedOn) continue
    const n = mine.filter((s) => dayNumber(s.localDate) >= dayNumber(start) && dayNumber(s.localDate) < dayNumber(start) + 7).length
    adherence.push({ weekStart: start, done: Math.min(target, n), target })
  }
  const recent = mine.slice(-8).map((s) => {
    const end = s.endedAt ?? s.startedAt
    const paused = s.pauses.reduce((t, p) => t + Math.max(0, (p.end ?? end) - p.start), 0)
    return { id: s.id, title: s.title, localDate: s.localDate, plannedMin: s.planEstimateSec !== null ? Math.round(s.planEstimateSec / 60) : null, actualMin: s.endedAt !== null ? Math.round((end - s.startedAt - paused) / 60_000) : null }
  })
  const daysLeft = 7 - (dayNumber(asOf) - dayNumber(ws)) - (thisWeek.some((s) => s.localDate === asOf) ? 1 : 0)
  // Up to three workouts a week have a day of rest in between.
  const missed = target - done > (target <= 3 ? Math.ceil(daysLeft / 2) : daysLeft)
  const message =
    done >= target
      ? `Week complete: ${done} of ${target} workouts. Next week starts with ${nextDay.label}.`
      : `${done} of ${target} workouts this week. Next: ${nextDay.label}.${missed ? ' Missed days aren’t doubled up: the plan simply continues.' : ''}`
  return { weekIndex, phase, blockWeek, weekStart: ws, target, done, nextDay, days, adherence, sessions: recent.reverse(), message }
}

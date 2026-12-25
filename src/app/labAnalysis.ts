/**
 * Builds the live analysis of one experiment from local records. Pure; shared by the Strength lab
 * screen and the coach's experiments tool so both always show the same numbers.
 */
import type { Experiment, Program, Symptom } from '../data/records'
import type { Dashboard } from '../domain/analytics/dashboard'
import { REGION_TISSUES } from '../domain/body/regions'
import { getExercise } from '../domain/catalog/catalog'
import { analyzeExperiment, type Analysis, type LiftKey } from '../domain/lab/experiment'
import { classifySymptom } from '../domain/resilience/safety'
import { dayNumber, type LocalDate } from '../domain/time/time'

export const LIFT_EXERCISE: Record<LiftKey, string> = {
  bench: 'bench-press',
  squat: 'back-squat',
  deadlift: 'deadlift',
}

/** `share` leaves out what else changed at the same time, where that is body weight (profile), or sleep and pain (recovery). */
export function analysisFor(
  exp: Experiment,
  src: {
    dashboard: Dashboard
    symptoms: readonly Symptom[]
    programs: readonly Program[]
    formatKg?: (kg: number) => string
  },
  share: Record<'recovery' | 'profile', boolean> = { recovery: true, profile: true },
): Analysis | null {
  const lift = src.dashboard.lifts.find((l) => l.lift === exp.liftKey)
  if (!lift) return null
  const end = exp.endedOn ?? src.dashboard.asOf
  const tissues = new Set(getExercise(LIFT_EXERCISE[exp.liftKey])?.tissues.map((t) => t.id) ?? [])
  return analyzeExperiment({
    comparableKeys: lift.keys,
    points: lift.points.map((p) => ({
      sessionId: p.sessionId,
      localDate: p.localDate,
      e1rm: p.estimate,
      key: p.key,
    })),
    baseline: { start: exp.baselineStart, end: exp.baselineEnd },
    follow: {
      start: exp.startedOn,
      end: dayNumber(end) < dayNumber(exp.startedOn) ? exp.startedOn : end,
    },
    pauses: exp.pauses,
    bodyweight: share.profile ? src.dashboard.body.points.map((b) => ({ localDate: b.localDate, kg: b.kg })) : [],
    programChanges: src.programs
      .filter((p) => dayNumber(p.startedOn) > dayNumber(exp.startedOn))
      .map((p) => p.startedOn),
    symptoms: (share.recovery ? src.symptoms : [])
      .filter((s) => s.deletedAt === null && REGION_TISSUES[s.region].some((t) => tissues.has(t)))
      .map((s) => ({ localDate: s.localDate, level: classifySymptom(s) }))
      .filter(
        (s): s is { localDate: LocalDate; level: 'caution' | 'stop' | 'urgent' } =>
          s.level === 'caution' || s.level === 'stop' || s.level === 'urgent',
      ),
    reported: share.recovery ? exp.reported : { ...exp.reported, sleep: false },
    formatKg: src.formatKg,
  })
}

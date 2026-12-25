import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../app/db-context'
import { useDashboard } from '../../app/useDashboard'
import { usePlateauOnPlan } from '../../app/usePlateau'
import { useTodayPlan } from '../../app/useToday'
import { useResilience } from '../../app/useResilience'
import { listExperiments } from '../../data/repositories/experiments'
import { listPrograms } from '../../data/repositories/programs'
import type { Experiment } from '../../data/records'
import { allExercises, getExercise } from '../../domain/catalog/catalog'
import { supportersOf } from '../../domain/catalog/graph'
import { experimentBlocked, type Analysis, type LiftKey } from '../../domain/lab/experiment'
import { transferAssociations, type TransferReport } from '../../domain/lab/transfer'
import { defaultTemplate, levelOf, templateById } from '../../domain/planner/templates'
import { checkExercise } from '../../domain/resilience/safety'
import { addDays, dayNumber, type LocalDate } from '../../domain/time/time'
import { analysisFor, LIFT_EXERCISE } from '../../app/labAnalysis'
import { formatMass, type MassUnit } from '../../domain/units/mass'

export const LIFTS: readonly LiftKey[] = ['bench', 'squat', 'deadlift']

export interface ExperimentView {
  exp: Experiment
  /** Live analysis while running (finished experiments show their stored result). */
  analysis: Analysis | null
  due: boolean
  /** Share of the planned follow-up already observed (0–1, paused days excluded). */
  progress: number
}

function pausedDays(exp: Experiment, end: LocalDate): number {
  return exp.pauses.reduce(
    (n, p) => n + Math.max(0, dayNumber(p.end ?? end) - dayNumber(p.start) + 1),
    0,
  )
}

export function useLab() {
  const { db } = useDb()
  const profile = useProfile()
  const unit: MassUnit = profile?.unitSystem ?? 'lb'
  const dash = useDashboard()
  const res = useResilience()
  const plateau = usePlateauOnPlan(useTodayPlan().state)
  const experiments = useLiveQuery(() => listExperiments(db), [db])
  const programs = useLiveQuery(() => listPrograms(db), [db])
  const active = programs?.find((p) => p.status === 'active' && p.deletedAt === null) ?? null
  /** The weekly plan's template (the planner's default when no plan was chosen). */
  const planTemplate = profile
    ? (active && templateById(active.templateId)) ||
      defaultTemplate(levelOf(profile.experience), profile.trainingDaysPerWeek)
    : null
  const asOf = dash?.asOf ?? null
  const supportIds = useMemo(() => {
    const out: Record<LiftKey, string[]> = { bench: [], squat: [], deadlift: [] }
    const pool = allExercises()
    for (const l of LIFTS)
      out[l] = [...new Set(supportersOf(LIFT_EXERCISE[l], pool).map((e) => e.from))]
        .filter((id) => getExercise(id))
        .slice(0, 8)
    return out
  }, [])
  const supportSets = useLiveQuery(async () => {
    if (!asOf) return null
    const ids = [...new Set(LIFTS.flatMap((l) => supportIds[l]))]
    const since = addDays(asOf, -140)
    return (await db.sets.where('exerciseId').anyOf(ids).toArray()).filter(
      (s) => s.deletedAt === null && s.completed && s.setType !== 'warmup' && s.localDate >= since,
    )
  }, [db, asOf, supportIds])

  const formatKg = (kg: number) => formatMass(kg, unit, { decimals: 1 })

  const views: ExperimentView[] | undefined = useMemo(() => {
    if (!experiments || !dash || !res || !programs) return undefined
    return experiments.map((exp) => {
      const running = exp.status === 'active' || exp.status === 'paused'
      const end = exp.endedOn ?? dash.asOf
      const analysis = running
        ? analysisFor(exp, { dashboard: dash, symptoms: res.symptoms, programs, formatKg })
        : null
      const planned = Math.max(
        1,
        dayNumber(exp.reviewOn) - dayNumber(exp.startedOn) - pausedDays(exp, exp.reviewOn),
      )
      const elapsed = Math.max(0, dayNumber(end) - dayNumber(exp.startedOn) - pausedDays(exp, end))
      return {
        exp,
        analysis,
        due: exp.status === 'active' && dayNumber(dash.asOf) >= dayNumber(exp.reviewOn),
        progress: Math.min(1, elapsed / planned),
      }
    })
    // formatKg depends only on unit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [experiments, dash, res, programs, unit])

  /** Why an experiment cannot start on a lift now (safety), or null. */
  const blocked = (lift: LiftKey): string | null => {
    if (!res) return null
    const ex = getExercise(LIFT_EXERCISE[lift])
    if (!ex) return null
    const c = checkExercise(ex, res.constraints)
    return experimentBlocked(lift, {
      paused: c.mode === 'blocked',
      holdLoads: c.mode === 'hold',
      reason: c.reasons[0] ?? null,
    })
  }

  /** Comparable sessions in the 6 weeks before today (the baseline a new experiment would use). */
  const baselineCount = (lift: LiftKey): number => {
    if (!dash) return 0
    const l = dash.lifts.find((x) => x.lift === lift)
    const from = dayNumber(dash.asOf) - 42
    return (
      l?.points.filter(
        (p) =>
          p.estimate !== null &&
          dayNumber(p.localDate) >= from &&
          dayNumber(p.localDate) < dayNumber(dash.asOf),
      ).length ?? 0
    )
  }

  const transfer = (lift: LiftKey): TransferReport | null => {
    if (!dash || !supportSets) return null
    const l = dash.lifts.find((x) => x.lift === lift)
    if (!l) return null
    return transferAssociations({
      main: l.points.map((p) => ({ localDate: p.localDate, e1rm: p.estimate })),
      candidates: supportIds[lift].map((id) => ({
        exerciseId: id,
        name: getExercise(id)?.name ?? id,
        sets: supportSets
          .filter((s) => s.exerciseId === id)
          .map((s) => ({ localDate: s.localDate })),
      })),
      asOf: dash.asOf,
    })
  }

  return {
    views,
    dash,
    res,
    plateau,
    unit,
    formatKg,
    blocked,
    baselineCount,
    transfer,
    supportIds,
    planTemplate,
  }
}

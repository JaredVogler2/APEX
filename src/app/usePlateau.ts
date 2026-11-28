import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDashboard } from './useDashboard'
import type { Dashboard } from '../domain/analytics/dashboard'
import type { MassUnit } from '../domain/units/mass'
import { useResilience, type ResilienceState } from './useResilience'
import { deloadWindows, listInterventions } from '../data/repositories/interventions'
import type { Intervention } from '../data/records'
import { REGION_TISSUES } from '../domain/body/regions'
import { getExercise } from '../domain/catalog/catalog'
import { muscleBalance } from '../domain/body/muscleBalance'
import { plateauReport, type PlateauReport } from '../domain/plateau/report'
import type { InterventionKind } from '../domain/plateau/interventions'
import { areaStatusLabel, summarizeAreas, type AreaGroupId } from '../domain/resilience/groups'
import { checkExercise } from '../domain/resilience/safety'
import { dayNumber } from '../domain/time/time'
import { fromKg } from '../domain/units/mass'
import { useDb, useProfile } from './db-context'

const LIFT_EXERCISE = { bench: 'bench-press', squat: 'back-squat', deadlift: 'deadlift' } as const
const LIFT_AREAS: Record<keyof typeof LIFT_EXERCISE, AreaGroupId[]> = {
  bench: ['shoulder', 'elbow'],
  squat: ['knee', 'hip', 'groin'],
  deadlift: ['hip', 'back', 'wrist'],
}

export interface PlateauState {
  asOf: string
  reports: PlateauReport[]
  interventions: Intervention[]
}

/** Lift-level plateau reports from analytics, resilience safety and the athlete's past decisions. */
export function usePlateau(): PlateauState | null {
  const { db } = useDb()
  const dash = useDashboard()
  const res = useResilience()
  const interventions = useLiveQuery(() => listInterventions(db), [db])
  const unit = useProfile()?.unitSystem ?? 'lb'
  return useMemo(
    () => (dash && res && interventions ? plateauState(dash, res, interventions, unit) : null),
    [dash, res, interventions, unit],
  )
}

/** Pure: plateau reports per lift from analytics, resilience and past decisions. */
export function plateauState(
  dash: Dashboard,
  res: ResilienceState,
  interventions: Intervention[],
  unit: MassUnit,
): PlateauState {
  const formatKg = (kg: number) => `${Math.round(fromKg(kg, unit) * 10) / 10} ${unit}`
  const balance = muscleBalance({
    weeks: dash.weeks,
    asOf: dash.asOf,
    sticking: dash.sticking,
    lifts: dash.lifts.map((l) => ({
      lift: l.lift,
      latestE1rm: l.latestE1rm,
      bestE1rm84d: l.bestE1rm84d,
      targetKg: l.targetKg,
      targetBasis: l.targetBasis,
    })),
  })
  const areas = summarizeAreas(res.exposure, res.constraints)
  const deloads = deloadWindows(interventions)
  const bm =
    dash.body.change28Kg !== null && dash.body.currentKg
      ? (dash.body.change28Kg / dash.body.currentKg / 4) * 100
      : null
  const end = dayNumber(dash.asOf)
  const reports = dash.lifts.map((l) => {
    const ex = getExercise(LIFT_EXERCISE[l.lift])!
    const tissues = new Set(ex.tissues.map((t) => t.id))
    const symptoms = res.constraints.regions
      .filter(
        (r) =>
          (r.level === 'caution' || r.level === 'stop' || r.level === 'urgent') &&
          REGION_TISSUES[r.region].some((t) => tissues.has(t)),
      )
      .map((r) => ({ localDate: dash.asOf, level: r.level as 'caution' | 'stop' | 'urgent' }))
    const check = checkExercise(ex, res.constraints)
    const mine = interventions.filter((i) => i.liftKey === l.lift && i.kind !== 'deload')
    const rejected = mine
      .filter((i) => i.status === 'rejected' && end - dayNumber(i.startedOn) <= 60)
      .map((i) => i.kind as InterventionKind)
    const active = mine.filter((i) => i.status === 'active').map((i) => i.kind as InterventionKind)
    const weekly = dash.weeks.map((w) => ({ start: w.start, sets: w.hardSetsByLift[l.lift] }))
    return plateauReport(l.points, {
      lift: l.lift,
      asOf: dash.asOf,
      weeklyHardSets: weekly,
      bodyMassChangePctPerWeek: bm,
      sticking: dash.sticking[l.lift],
      regions: balance.status === 'ok' ? balance.regions : undefined,
      tendonFlags: areas
        .filter((a) => LIFT_AREAS[l.lift].includes(a.group.id))
        .filter(
          (a) =>
            a.status.kind === 'symptom' || a.status.status === 'spike' || a.status.status === 'gap',
        )
        .map((a) => `${a.group.label} — ${areaStatusLabel(a.status).text.toLowerCase()}`),
      context: {
        weeklyHardSets: weekly,
        keyChanges: l.keyChange ? [l.keyChange] : [],
        deloads,
        symptoms,
        formatKg,
      },
      safety: check.mode,
      rejected,
      active,
    })
  })
  return { asOf: dash.asOf, reports, interventions }
}

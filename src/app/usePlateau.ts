import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDashboard } from './useDashboard'
import type { Dashboard } from '../domain/analytics/dashboard'
import type { MassUnit } from '../domain/units/mass'
import { useResilience, type ResilienceState } from './useResilience'
import { deloadWindows, isTrial, listInterventions } from '../data/repositories/interventions'
import { listPrefs } from '../data/repositories/exercises'
import { listExperiments } from '../data/repositories/experiments'
import { activeEdits, listPlanEdits } from '../data/repositories/planEdits'
import { activeProgram, listPrograms } from '../data/repositories/programs'
import { readFeelings, type Feelings } from '../data/repositories/readiness'
import type { ExercisePref, Experiment, Intervention, PlanEditRecord, Profile, Program } from '../data/records'
import { REGION_TISSUES } from '../domain/body/regions'
import { getExercise, liftFamily } from '../domain/catalog/catalog'
import type { Inventory } from '../domain/catalog/graph'
import { muscleBalance } from '../domain/body/muscleBalance'
import { applyEdits } from '../domain/planner/edits'
import { canTrain } from '../domain/planner/fixes'
import { extraLiftDay } from '../domain/planner/generate'
import { defaultTemplate, levelOf, templateById } from '../domain/planner/templates'
import { lighterWeeks } from '../domain/planner/weekly'
import { FOR_LEVEL, type DateRange } from '../domain/plateau/engine'
import { fitReport, needyLifts } from '../domain/plateau/onPlan'
import { plateauReport, type PlateauReport } from '../domain/plateau/report'
import { reviewTrial, type TrialReview } from '../domain/plateau/trialReview'
import type { InterventionKind } from '../domain/plateau/interventions'
import { areaStatusLabel, summarizeAreas, type AreaGroupId } from '../domain/resilience/groups'
import { checkExercise } from '../domain/resilience/safety'
import { dayNumber, weekStart } from '../domain/time/time'
import { formatEstimate, fromKg } from '../domain/units/mass'
import { useDb, useProfile } from './db-context'
import { useEquipment } from './useCatalog'
import type { PlannerState } from './usePlanner'

const LIFT_EXERCISE = { bench: 'bench-press', squat: 'back-squat', deadlift: 'deadlift' } as const
const LIFT_AREAS: Record<keyof typeof LIFT_EXERCISE, AreaGroupId[]> = {
  bench: ['shoulder', 'elbow'],
  squat: ['knee', 'hip', 'groin'],
  deadlift: ['hip', 'back', 'wrist'],
}

/** What didn't help, or was stopped, isn't offered again for this long. */
const FAILED_DAYS = 84

export interface PlateauState {
  asOf: string
  reports: PlateauReport[]
  interventions: Intervention[]
  /** Changes that a running experiment in the Strength lab made, and reviews. */
  inLab: ReadonlySet<string>
  /** Lighter weeks so far, the plan's own and those asked for. */
  lighterWeeks: DateRange[]
  /** How fast body weight changes, in percent a week. */
  weightPctPerWeek: number | null
}

/** Lift-level plateau reports from analytics, resilience safety and the athlete's past decisions. */
export function usePlateau(): PlateauState | null {
  const { db } = useDb()
  const dash = useDashboard()
  const res = useResilience()
  const interventions = useLiveQuery(() => listInterventions(db), [db])
  const programs = useLiveQuery(() => listPrograms(db), [db])
  const planEdits = useLiveQuery(() => listPlanEdits(db), [db])
  const prefs = useLiveQuery(() => listPrefs(db), [db])
  const experiments = useLiveQuery(() => listExperiments(db), [db])
  const asOf = dash?.asOf ?? null
  const feelings = useLiveQuery(async () => (asOf ? readFeelings(db, asOf) : undefined), [db, asOf])
  const { inventory } = useEquipment()
  const profile = useProfile()
  return useMemo(
    () => (dash && res && interventions && programs && planEdits && prefs && experiments ? plateauState(dash, res, interventions, profile?.unitSystem ?? 'lb', { programs, profile, planEdits, prefs, experiments, inventory, feelings }) : null),
    [dash, res, interventions, programs, planEdits, prefs, experiments, inventory, feelings, profile],
  )
}

export interface TrialToReview {
  trial: Intervention
  review: TrialReview
}

/** Trials whose review date has come, with what the log says about each. Pure. */
export function trialsToReview(plateau: Pick<PlateauState, 'reports' | 'interventions' | 'inLab'>, dash: Pick<Dashboard, 'asOf' | 'lifts' | 'weeks'>, unit: MassUnit): TrialToReview[] {
  const effortSince = (from: string) => {
    const whole = dash.weeks.filter((w) => w.start >= from)
    const weeks = whole.length ? whole : dash.weeks.filter((w) => w.start >= weekStart(from))
    const sets = weeks.reduce((n, w) => n + w.workSets, 0)
    return { sets, rated: sets - weeks.reduce((n, w) => n + w.effortUnknown, 0) }
  }
  return plateau.interventions
    .filter((i) => isTrial(i) && i.reviewOn !== null && i.reviewOn <= dash.asOf && !plateau.inLab.has(i.id))
    .map((trial) => ({ trial, review: reviewTrial(trial, { asOf: dash.asOf, reports: plateau.reports, lifts: dash.lifts, effortSince, formatMax: (kg) => formatEstimate(kg, unit) }) }))
}

const labChanges = (experiments: readonly Pick<Experiment, 'status' | 'interventionId'>[]): ReadonlySet<string> =>
  new Set(experiments.flatMap((e) => ((e.status === 'active' || e.status === 'paused') && e.interventionId ? [e.interventionId] : [])))

/** Only the options that a normal week of the plan has room for. Pure. */
export const plateauOnPlan = (state: PlateauState, planner: Pick<PlannerState, 'planContext'>): PlateauState => ({
  ...state,
  reports: state.reports.map((r) => fitReport(r, planner.planContext(), needyLifts(state.reports))),
})

/** For screens that offer a change. */
export function usePlateauOnPlan(planner: PlannerState | null): PlateauState | null {
  const state = usePlateau()
  return useMemo(() => state && planner && plateauOnPlan(state, planner), [state, planner])
}

/** The plan a lift was trained under, and what the athlete can and wants to train. */
export interface TrainingPlanLike {
  programs: readonly Program[]
  profile: Pick<Profile, 'experience' | 'trainingDaysPerWeek'> | null | undefined
  planEdits?: readonly PlanEditRecord[]
  prefs?: readonly ExercisePref[]
  experiments?: readonly Pick<Experiment, 'status' | 'interventionId'>[]
  inventory?: Inventory
  feelings?: Feelings
}

/** Pure: plateau reports per lift from analytics, resilience and past decisions. */
export function plateauState(
  dash: Dashboard,
  res: ResilienceState,
  interventions: Intervention[],
  unit: MassUnit,
  { programs, profile, planEdits = [], prefs = [], experiments = [], inventory, feelings }: TrainingPlanLike,
): PlateauState {
  const level = levelOf(profile?.experience ?? 'unknown')
  const program = activeProgram(programs)
  const base = (program && templateById(program.templateId)) || defaultTemplate(level, profile?.trainingDaysPerWeek ?? null)
  const edits = activeEdits(planEdits)
  const { template } = applyEdits(base, edits, getExercise)
  const planned = new Set([...template.days.flatMap((d) => d.slots.map((s) => s.exerciseId)), ...interventions.flatMap((i) => (i.status === 'active' && i.exerciseId ? [i.exerciseId] : []))])
  const avoid = new Set(prefs.filter((p) => p.hidden).map((p) => p.id))
  const usable = (id: string) => !planned.has(id) && canTrain(getExercise(id), { avoid, inventory: inventory ?? null, constraints: res.constraints })
  const lighter = lighterWeeks(programs, dash.asOf)
  const formatKg = (kg: number) => `${Math.round(fromKg(kg, unit) * 10) / 10} ${unit}`
  const balance = muscleBalance({
    weeks: dash.weeks,
    asOf: dash.asOf,
    sticking: dash.sticking,
    lifts: dash.lifts.map((l) => ({
      lift: l.lift,
      currentKg: l.now?.kg ?? null,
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
  const report = (l: Dashboard['lifts'][number], others?: PlateauReport[]) => {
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
    const failed = mine
      .filter((i) => (i.status === 'abandoned' || (i.status === 'completed' && (i.outcome === 'no-change' || i.outcome === 'worse'))) && end - dayNumber(i.reviewOn ?? i.startedOn) <= FAILED_DAYS)
      .map((i) => i.kind as InterventionKind)
    const weeks = dash.weeks.map((w) => ({ start: w.start, hard: w.hardSetsByLift[l.lift], ...w.liftWork[l.lift] }))
    return plateauReport(l.points, {
      lift: l.lift,
      asOf: dash.asOf,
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
        weeks,
        keyChanges: l.keyChange ? [l.keyChange] : [],
        deloads,
        lighterWeeks: lighter,
        symptoms,
        formatKg,
        formatMax: (kg) => formatEstimate(kg, unit),
        trendPerWeekKg: l.trend.slopePerWeek,
      },
      safety: check.mode,
      rejected,
      active,
      failed,
      rules: { usable, canSpread: extraLiftDay(template, l.lift) !== null, novice: level === 'novice' },
      feelings,
      others: others?.filter((r) => r.lift !== l.lift).map((r) => ({ lift: r.lift, status: r.analysis.status })),
      changedOn: [program?.startedOn, ...edits.filter((e) => liftFamily(e.exerciseId) === l.lift || (e.withExerciseId && liftFamily(e.withExerciseId) === l.lift)).map((e) => e.startedOn), ...mine.filter((i) => i.status !== 'rejected').map((i) => i.startedOn)].reduce<string | null>((a, d) => (d && (!a || d > a) ? d : a), null),
      config: level === 'unknown' ? undefined : FOR_LEVEL[level],
    })
  }
  // Each lift is judged on its own first; how the others do is evidence for or against a cause.
  const alone = dash.lifts.map((l) => report(l))
  return { asOf: dash.asOf, reports: dash.lifts.map((l) => report(l, alone)), interventions, inLab: labChanges(experiments), lighterWeeks: [...lighter, ...deloads], weightPctPerWeek: bm }
}

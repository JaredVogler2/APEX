/**
 * Where every goal stands: a weight against its date, or a weekly habit against its weeks. Every screen
 * and the coach read this one answer. A strength goal is only ever reached by confirmed singles; the
 * estimated max says how far it is, and the forecast when it is likely. Pure.
 */
import type { Dashboard, LiftSummary } from '../analytics/dashboard'
import { REGION_INFO, regionSets, type BodyRegionId } from '../body/muscleBalance'
import { dotsCoefficient, type DotsCategory } from '../body/dots'
import type { CatalogExercise } from '../catalog/types'
import type { WeekMetrics } from '../load/metrics'
import { workSets } from '../planner/fit'
import type { PlannerInput } from '../planner/generate'
import type { PlannedWeek } from '../planner/week'
import { estimateNow } from '../strength/estimate'
import type { GoalStatus, LiftGroup } from '../strength/goals'
import { TREND_DEFAULTS } from '../strength/series'
import { LEVEL_OF, typicalYear, type Experience, type TypicalYear } from '../strength/typicalGains'
import { addDays, dayNumber, localDateOf, weekStart, type LocalDate } from '../time/time'
import { outlook, ownTrend, paceOf, type Outlook, type OwnTrend, type Pace } from './outlook'
import { tendonDays } from './plan'
import { isHabit, wantedPerWeek, type AnyGoal, type HabitGoal, type StrengthGoal } from './types'

export type StrengthState =
  /** Confirmed singles are there. */
  | 'reached'
  /** The estimate is there; a confirmed single is missing. */
  | 'ready'
  | 'on-pace'
  | 'close'
  | 'behind'
  /** No date set. */
  | 'open'
  /** Even odds are more than three years away. */
  | 'far'
  | 'date-passed'
  /** A lift has no estimated max yet. */
  | 'no-estimate'

/** One exercise of a normal week that works towards a goal. */
export interface PlanWork {
  dayKey: string
  day: string
  exerciseId: string
  sets: number
}

export interface StrengthView {
  goal: StrengthGoal
  habit: false
  state: StrengthState
  status: GoalStatus
  /** The lift's estimated max, or the lifts' added up. */
  nowKg: number | null
  /** Lifts without one. */
  missing: LiftGroup[]
  /** Rests on sets typed in before the first workout, or on workouts from more than eight weeks ago. */
  rough: boolean
  /** Change since the goal was set, once two weeks have passed. */
  since: { kg: number; on: LocalDate } | null
  outlook: Outlook | null
  trend: OwnTrend | null
  typical: TypicalYear
  pace: Pace | null
  /** Its lifts that have gone without a new best for too long. */
  stalled: LiftGroup[]
  inPlan: PlanWork[]
}

export type HabitState =
  /** Reached in most of the last weeks. */
  | 'on-target'
  /** No full week since it was set. */
  | 'new'
  | 'short'
  /** A normal week of the plan doesn't hold it. */
  | 'no-room'

export interface HabitView {
  goal: HabitGoal
  habit: true
  state: HabitState
  wanted: number
  thisWeek: number
  /** Full weeks since the goal was set, oldest first, at most eight. */
  weeks: { start: LocalDate; value: number; hit: boolean }[]
  /** The Monday from which weeks are judged: the day it was set, or the one after. */
  firstWeek: LocalDate
  /** The last eight full weeks and this one, as far as the log goes back; `since` marks the goal's own weeks. */
  history: { start: LocalDate; value: number; since: boolean }[]
  /** Average of the last four of them. */
  average: number | null
  /** Average of the four weeks before the goal. */
  before: number | null
  /** What a normal week of the plan holds. Null without a plan. */
  planned: number | null
  inPlan: PlanWork[]
}

export type GoalView = StrengthView | HabitView

export interface BoardInput {
  goals: readonly AnyGoal[]
  dash: Pick<Dashboard, 'asOf' | 'goals' | 'lifts' | 'weeks'>
  tz: string
  /** Strength level in Dots points (see strengthLevel). */
  level: number
  /** Lifts the plateau check calls stalled or falling. */
  stalled: readonly LiftGroup[]
  plan: { input: Pick<PlannerInput, 'tendon' | 'pool'>; week: PlannedWeek } | null
}

/** Dots points from the estimated maxes, or from how the athlete describes their experience. */
export function strengthLevel(o: { lifts: readonly { now: { kg: number } | null }[]; bodyKg: number | null; category: DotsCategory | null; experience: Experience }): number {
  const known = o.lifts.length === 3 && o.lifts.every((l) => l.now)
  if (!known || !o.bodyKg || !o.category) return LEVEL_OF[o.experience]
  return o.lifts.reduce((t, l) => t + l.now!.kg, 0) * dotsCoefficient(o.bodyKg, o.category)
}

/** A change is worth telling once this many days have passed. */
const SINCE_DAYS = 14

/** What the lifts were worth when the goal was set; before the first workout, what the first ones showed. */
function startOf(goal: StrengthGoal, lifts: readonly LiftSummary[], setOn: LocalDate): { kg: number; on: LocalDate } | null {
  let [kg, on] = [0, setOn]
  for (const l of lifts) {
    const points = l.points.filter((p) => p.estimate !== null)
    const p = estimateNow(points, setOn) ?? points.find((x) => dayNumber(x.localDate) > dayNumber(setOn))
    if (!p) return null
    kg += p.estimate!
    if (dayNumber(p.localDate) > dayNumber(on)) on = p.localDate
  }
  return goal.lifts.length ? { kg, on } : null
}

const liftsOf = (lifts: readonly LiftGroup[], dash: Pick<Dashboard, 'lifts'>) => lifts.flatMap((l) => dash.lifts.find((x) => x.lift === l) ?? [])

/** Share of the workouts behind a trend without logged reps left. */
export function unratedShare(points: readonly Pick<LiftSummary['points'][number], 'localDate' | 'estimate' | 'avgRir'>[], asOf: LocalDate): number {
  const age = (p: { localDate: LocalDate }) => dayNumber(asOf) - dayNumber(p.localDate)
  const used = points.filter((p) => p.estimate !== null && age(p) >= 0 && age(p) <= TREND_DEFAULTS.windowDays)
  return used.filter((p) => p.avgRir === null).length / Math.max(1, used.length)
}

/** Where a goal weight stands and what the next months should bring, also before it is saved. */
export function forecastGoal(goal: Pick<StrengthGoal, 'kind' | 'lifts' | 'targetKg'>, c: Pick<BoardInput, 'level'> & { dash: Pick<Dashboard, 'asOf' | 'lifts'> }): Pick<StrengthView, 'nowKg' | 'missing' | 'rough' | 'typical' | 'trend' | 'outlook'> {
  const { asOf } = c.dash
  const lifts = liftsOf(goal.lifts, c.dash)
  const missing = lifts.filter((l) => !l.now).map((l) => l.lift)
  const nowKg = missing.length || !lifts.length ? null : lifts.reduce((t, l) => t + l.now!.kg, 0)
  const rough = lifts.some((l) => l.now && (l.now.from === 'entered' || !l.now.recent))
  const typical = typicalYear(c.level, goal.kind === 'lift' ? goal.lifts[0]! : 'total')
  const trend = ownTrend(lifts.map((l) => ({ trend: l.trend, unrated: unratedShare(l.points, asOf) })))
  return { nowKg, missing, rough, typical, trend, outlook: nowKg !== null && nowKg > 0 ? outlook({ nowKg, targetKg: goal.targetKg, trend, typical, rough }) : null }
}

function strengthView(goal: StrengthGoal, c: BoardInput): StrengthView | null {
  const status = c.dash.goals.find((g) => g.goalId === goal.id)
  if (!status || !goal.lifts.length) return null
  const { asOf } = c.dash
  const setOn = localDateOf(goal.createdAt, c.tz)
  const forecast = forecastGoal(goal, c)
  const { nowKg, outlook: ahead } = forecast
  const pace = ahead && nowKg! < goal.targetKg ? paceOf(ahead, asOf, { on: goal.targetDate, since: setOn }) : null
  const start = nowKg === null ? null : startOf(goal, liftsOf(goal.lifts, c.dash), setOn)
  const state = ((): StrengthState => {
    if (status.achieved) return 'reached'
    if (nowKg === null) return 'no-estimate'
    if (nowKg >= goal.targetKg) return 'ready'
    if (goal.targetDate && dayNumber(goal.targetDate) <= dayNumber(asOf)) return 'date-passed'
    return pace?.date?.state ?? (pace?.expectedOn ? 'open' : 'far')
  })()
  return {
    goal,
    habit: false,
    state,
    status,
    ...forecast,
    since: start && dayNumber(asOf) - dayNumber(start.on) >= SINCE_DAYS ? { kg: nowKg! - start.kg, on: start.on } : null,
    pace,
    stalled: goal.lifts.filter((l) => c.stalled.includes(l)),
    inPlan: planWork(c, (s) => (s.role === 'main' || s.role === 'secondary') && !!s.lift && goal.lifts.includes(s.lift)),
  }
}

type PlannedSlotOf = PlannedWeek['days'][number]['slots'][number]
const planWork = (c: Pick<BoardInput, 'plan'>, pick: (s: PlannedSlotOf, dayKey: string) => boolean): PlanWork[] =>
  (c.plan?.week.days ?? []).flatMap((d) => d.slots.filter((s) => pick(s, d.dayKey)).map((s) => ({ dayKey: d.dayKey, day: d.title, exerciseId: s.exerciseId, sets: workSets(s.prescription) })))

/** Whether an exercise trains a muscle group directly. */
export const trainsRegion = (ex: Pick<CatalogExercise, 'primary'> | undefined, region: BodyRegionId): boolean => !!ex?.primary.some((m) => REGION_INFO[region].muscles.includes(m))

const WEEKS_SHOWN = 8
const WEEKS_JUDGED = 4
const average = (xs: readonly number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null)

function habitView(goal: HabitGoal, c: BoardInput): HabitView {
  const { dash } = c
  const wanted = wantedPerWeek(goal)
  const valueOf = (w: WeekMetrics | undefined): number =>
    !w ? 0 : goal.kind === 'muscle' ? regionSets(w.muscleSets, goal.region) : goal.kind === 'tendon' ? w.tendonDays[goal.lift] : w.sessions
  // Half a set or a helper's share short still counts as a week on target; a missing day doesn't.
  const enough = (n: number) => n >= (goal.kind === 'muscle' ? wanted * 0.9 : wanted)
  const at = (start: LocalDate) => valueOf(dash.weeks.find((w) => w.start === start))
  const monday = weekStart(dash.asOf)
  const setOn = localDateOf(goal.createdAt, c.tz)
  const firstWeek = weekStart(setOn) === setOn ? setOn : addDays(weekStart(setOn), 7)
  const past = Array.from({ length: WEEKS_SHOWN }, (_, i) => addDays(monday, -7 * (WEEKS_SHOWN - i)))
  const weeks = past.filter((s) => dayNumber(s) >= dayNumber(firstWeek)).map((start) => ({ start, value: at(start), hit: enough(at(start)) }))
  const judged = weeks.slice(-WEEKS_JUDGED)
  const first = dash.weeks[0]?.start
  const history = [...past, monday].filter((s) => first && dayNumber(s) >= dayNumber(first)).map((start) => ({ start, value: at(start), since: dayNumber(start) >= dayNumber(weekStart(setOn)) }))
  const setWeek = weekStart(setOn)
  const earlier = first ? Array.from({ length: WEEKS_JUDGED }, (_, i) => addDays(setWeek, -7 * (i + 1))).filter((s) => dayNumber(s) >= dayNumber(first)) : []
  const planned = !c.plan ? null : goal.kind === 'muscle' ? c.plan.week.sets(goal.region) : goal.kind === 'tendon' ? tendonDays(c.plan.week, c.plan.input, goal.lift) : c.plan.week.days.length
  const hits = judged.filter((w) => w.hit).length
  const state: HabitState = judged.length && hits >= Math.ceil(judged.length * 0.75) ? 'on-target' : planned !== null && !enough(planned) ? 'no-room' : judged.length ? 'short' : 'new'
  const items = goal.kind === 'tendon' ? (c.plan?.input.tendon?.items ?? []).filter((i) => i.lift === goal.lift) : []
  return {
    goal,
    habit: true,
    state,
    wanted,
    thisWeek: at(monday),
    firstWeek,
    weeks,
    history,
    average: average(judged.map((w) => w.value)),
    before: average(earlier.map(at)),
    planned,
    inPlan:
      goal.kind === 'muscle'
        ? planWork(c, (s) => trainsRegion(c.plan!.input.pool.find((e) => e.id === s.exerciseId), goal.region))
        : goal.kind === 'tendon'
          ? planWork(c, (s, day) => items.some((i) => i.dayKey === day && i.exerciseId === s.exerciseId))
          : [],
  }
}

/** Every active goal, in the athlete's order. */
export const goalBoard = (c: BoardInput): GoalView[] => c.goals.flatMap((g): GoalView[] => (isHabit(g) ? [habitView(g, c)] : [strengthView(g, c) ?? []].flat()))


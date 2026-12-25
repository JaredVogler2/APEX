/**
 * Every change to the athlete's training in one list: plan changes, plateau changes, focuses,
 * experiments and lighter weeks. Each says what changed, why, who suggested it, since when, and when
 * it gets looked at again. Read-only: every change is still managed where it was made.
 */
import { regionWeeklySets, type BodyRegionId } from '../body/muscleBalance'
import type { MuscleId } from '../catalog/types'
import { addDays, dayNumber, isoWeekKey, weekStart, type LocalDate } from '../time/time'
import { reviewEdit, type EditReview, type PlanPrediction } from './editReview'
import type { EditEffect, EditPurpose, EditSource, PlanEdit } from './edits'

export type ChangeKind = 'plan' | 'plateau' | 'focus' | 'experiment' | 'lighter-week'

export interface PlanChange {
  id: string
  kind: ChangeKind
  title: string
  why: string
  /** Who suggested it. */
  by: string
  since: LocalDate
  reviewOn: LocalDate | null
  /** The review date has come. */
  due: boolean
  paused: boolean
  /** Why it has no effect right now, if it has none. */
  note: string | null
  exerciseId: string | null
  /** It had its review and stays in the plan. */
  kept: boolean
}

export const SOURCE_LABEL: Record<EditSource, string> = {
  athlete: 'You',
  balance: 'Muscle balance',
  sides: 'Left and right',
  limiter: 'What’s holding you back',
  goal: 'Your goals',
  coach: 'Coach',
}

export interface EditLike extends PlanEdit {
  id: string
  status: string
  title: string
  reason: string
  origin: EditSource
  purpose: EditPurpose
  startedOn: LocalDate
  reviewOn: LocalDate | null
  reviews: readonly { action: string }[]
}

interface Dated {
  id: string
  title: string
  status: string
  startedOn: LocalDate
  reviewOn: LocalDate | null
}

export interface ChangeSources {
  asOf: LocalDate
  edits: readonly EditLike[]
  effects: readonly EditEffect[]
  interventions: readonly (Dated & { kind: string; test: string | null; exerciseId: string | null; outcome: string | null })[]
  focuses: readonly (Dated & { exerciseId: string })[]
  experiments: readonly (Dated & { hypothesis: string; interventionId: string | null })[]
}

export function planChanges(s: ChangeSources): PlanChange[] {
  const due = (reviewOn: LocalDate | null) => reviewOn !== null && reviewOn <= s.asOf
  const row = (x: Dated, rest: Pick<PlanChange, 'kind' | 'why' | 'by'> & Partial<PlanChange>): PlanChange => ({
    id: x.id,
    title: x.title,
    since: x.startedOn,
    reviewOn: x.reviewOn,
    due: due(x.reviewOn),
    paused: x.status === 'paused',
    note: null,
    exerciseId: null,
    kept: false,
    ...rest,
  })
  const experiments = s.experiments.filter((e) => e.status === 'active' || e.status === 'paused')
  const inLab = new Set(experiments.map((e) => e.interventionId))
  const note = (id: string) => {
    const e = s.effects.find((x) => x.edit.id === id)
    return e && !e.days.length ? e.note : null
  }
  return [
    ...s.edits
      .filter((e) => e.status === 'active')
      .map((e) => row(e, { kind: 'plan', why: e.reason, by: SOURCE_LABEL[e.origin], note: note(e.id), exerciseId: e.withExerciseId ?? e.exerciseId, kept: e.reviews.length > 0 && e.reviewOn === null })),
    ...s.interventions
      .filter((i) => i.status === 'active' && !inLab.has(i.id) && !(i.kind === 'deload' && due(i.reviewOn)))
      .map((i) =>
        i.kind === 'deload'
          ? row(i, { kind: 'lighter-week', why: 'Fewer sets at lighter loads for a week.', by: 'You' })
          : row(i, { kind: 'plateau', why: i.outcome === null ? (i.test ?? '') : 'Kept after its review.', by: 'Plateau check', exerciseId: i.exerciseId, kept: i.outcome !== null }),
      ),
    ...s.focuses.filter((f) => f.status !== 'closed').map((f) => row(f, { kind: 'focus', why: '', by: 'Your goals', exerciseId: f.exerciseId })),
    ...experiments.map((e) => row(e, { kind: 'experiment', why: e.hypothesis, by: 'Strength lab' })),
  ].sort((a, b) => Number(b.due) - Number(a.due) || dayNumber(b.since) - dayNumber(a.since) || a.id.localeCompare(b.id))
}

/** The full training weeks since a change began, at most the last four. */
export function weeksSince(since: LocalDate, asOf: LocalDate): string[] {
  const first = weekStart(since) === since ? since : addDays(weekStart(since), 7)
  const out: string[] = []
  for (let k = 4; k >= 1; k--) {
    const start = addDays(weekStart(asOf), -7 * k)
    if (dayNumber(start) >= dayNumber(first)) out.push(isoWeekKey(start))
  }
  return out
}

/** A lighter week ends by itself, and fewer sets last one week of the change's review period. */
export function inEffect(i: { kind: string; startedOn: LocalDate; reviewOn: LocalDate | null }, asOf: LocalDate): boolean {
  if (i.kind === 'deload') return asOf < (i.reviewOn ?? addDays(i.startedOn, 7))
  if (i.kind === 'reduce-volume') return dayNumber(asOf) - dayNumber(i.startedOn) < 7
  return true
}

export interface MeasureSources {
  asOf: LocalDate
  weeks: readonly { week: string; muscleSets: Partial<Record<MuscleId, number>> }[]
  /** Current estimated max of an exercise. */
  estimateKg: (exerciseId: string) => number | null
  /** Targeted tendon sessions a week for a tissue over the given weeks. */
  tendonSessions: (tissue: string, weeks: readonly string[]) => number | null
  /** Current gap between sides, in percent. */
  sideGap: (exerciseId: string) => number | null
}

/** Where a change's own yardstick stands today; null when it can't be measured yet. */
export function measureChange(p: PlanPrediction, since: LocalDate, s: MeasureSources): number | null {
  const weeks = weeksSince(since, s.asOf)
  switch (p.metric) {
    case 'region-sets':
      return weeks.length ? Math.round(regionWeeklySets(s.weeks, weeks, p.target as BodyRegionId) * 10) / 10 : null
    case 'tendon-sessions':
      return weeks.length ? s.tendonSessions(p.target, weeks) : null
    case 'e1rm':
      return s.estimateKg(p.target)
    case 'side-gap':
      return s.sideGap(p.target)
  }
}

export interface ReviewSources {
  asOf: LocalDate
  effects: readonly EditEffect[]
  /** Completed workouts' sets from `from` on. */
  sets: readonly { sessionId: string; exerciseId: string; setType: string; completed: boolean; localDate: LocalDate }[]
  from: LocalDate
  measure: MeasureSources
  formatKg: (kg: number) => string
}

export interface ChangeReview<E> {
  edit: E
  review: EditReview
  measured: number | null
  sessionsDone: number
}

/** What a change did so far: how often it was done and how far its yardstick moved. */
export function reviewOf<E extends EditLike & { prediction: PlanPrediction | null }>(edit: E, s: ReviewSources): ChangeReview<E> {
  const exerciseId = edit.withExerciseId ?? edit.exerciseId
  // A change older than the sets at hand is judged on the weeks they cover.
  const startedOn = dayNumber(edit.startedOn) > dayNumber(s.from) ? edit.startedOn : s.from
  const sessionsDone = new Set(
    s.sets.flatMap((x) => (x.exerciseId === exerciseId && x.completed && x.setType !== 'warmup' && x.localDate >= startedOn ? [x.sessionId] : [])),
  ).size
  const measured = edit.prediction ? measureChange(edit.prediction, edit.startedOn, s.measure) : null
  return {
    edit,
    measured,
    sessionsDone,
    review: reviewEdit({
      purpose: edit.purpose,
      startedOn,
      asOf: s.asOf,
      sessionsDone,
      timesPerWeek: Math.max(1, s.effects.find((x) => x.edit.id === edit.id)?.days.length ?? 1),
      prediction: edit.prediction,
      measured,
      extensions: edit.reviews.filter((r) => r.action === 'extend').length,
      formatKg: s.formatKg,
    }),
  }
}

/** Active changes whose review date has come. */
export const dueReviews = <E extends Parameters<typeof reviewOf>[0]>(edits: readonly E[], s: ReviewSources): ChangeReview<E>[] =>
  edits.filter((e) => e.status === 'active' && e.reviewOn !== null && e.reviewOn <= s.asOf).map((e) => reviewOf(e, s))

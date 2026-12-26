/**
 * Changes whose review date has come, in one shape. A plan change is judged by what it should move, a
 * change for a stalled lift by the lift. The log gives the verdict, the athlete decides, and every
 * decision can be undone.
 */
import { useMemo } from 'react'
import type { PlanEditRecord } from '../data/records'
import type { RepoCtx } from '../data/repo'
import { reviewIntervention, undoDecision } from '../data/repositories/interventions'
import { reviewPlanEdit, undoEditReview } from '../data/repositories/planEdits'
import type { Dashboard } from '../domain/analytics/dashboard'
import { SOURCE_LABEL, type ChangeReview } from '../domain/planner/changes'
import type { EditReview } from '../domain/planner/editReview'
import type { ReviewAction, TrialOutcome } from '../domain/plateau/trialReview'
import type { LocalDate } from '../domain/time/time'
import type { MassUnit } from '../domain/units/mass'
import { useProfile } from './db-context'
import type { Undo } from './planActions'
import { useDashboard } from './useDashboard'
import type { PlannerState } from './usePlanner'
import { trialsToReview, usePlateau, type PlateauState, type TrialToReview } from './usePlateau'

type Tone = 'good' | 'info' | 'warn' | 'neutral'

export interface DueReview {
  id: string
  title: string
  by: string
  since: LocalDate
  /** The day it was due. */
  dueOn: LocalDate
  exerciseId: string | null
  verdict: { label: string; tone: Tone }
  headline: string
  detail: string
  /** What the athlete can do now, with what they read once it is saved. */
  choices: { action: ReviewAction; label: string; done: string }[]
  /** What APEX would do. */
  suggested: ReviewAction
  decide: (ctx: RepoCtx, action: ReviewAction) => Promise<Undo>
}

export const EDIT_VERDICT: Record<EditReview['verdict'], DueReview['verdict']> = {
  met: { label: 'Worked', tone: 'good' },
  partly: { label: 'On the way', tone: 'info' },
  'not-yet': { label: 'No change yet', tone: 'warn' },
  'not-done': { label: 'Not done enough', tone: 'neutral' },
  unclear: { label: 'Too early', tone: 'neutral' },
}
export const TRIAL_VERDICT: Record<TrialOutcome, DueReview['verdict']> = {
  improved: { label: 'Improved', tone: 'good' },
  'no-change': { label: 'No change yet', tone: 'warn' },
  worse: { label: 'Went down', tone: 'warn' },
  inconclusive: { label: 'Too early', tone: 'neutral' },
}

const choices = (actions: readonly ReviewAction[], days: number, over = false): DueReview['choices'] =>
  actions.map((action) =>
    action === 'keep'
      ? { action, label: 'Keep it', done: 'Kept as part of your plan.' }
      : action === 'extend'
        ? { action, label: `${days / 7} more weeks`, done: `Another look in ${days / 7} weeks.` }
        : over
          ? { action, label: 'Done', done: 'Noted.' }
          : { action, label: 'Stop it', done: 'Stopped. Your plan is as it was.' },
  )

export const reviewOfEdit = (due: ChangeReview<PlanEditRecord>): DueReview => ({
  id: due.edit.id,
  title: due.edit.title,
  by: SOURCE_LABEL[due.edit.origin],
  since: due.edit.startedOn,
  dueOn: due.edit.reviewOn ?? due.edit.startedOn,
  exerciseId: due.edit.withExerciseId ?? due.edit.exerciseId,
  verdict: EDIT_VERDICT[due.review.verdict],
  headline: due.review.headline,
  detail: due.review.detail,
  choices: choices(['keep', 'extend', 'stop'], 28),
  suggested: due.review.suggested,
  decide: async (ctx, action) => {
    const decision = await reviewPlanEdit(ctx, due.edit.id, { verdict: due.review.verdict, measured: due.measured, sessionsDone: due.sessionsDone, action })
    return () => undoEditReview(ctx, decision)
  },
})

export const reviewOfTrial = ({ trial, review }: TrialToReview): DueReview => ({
  id: trial.id,
  title: trial.title,
  by: 'Plateau check',
  since: trial.startedOn,
  dueOn: trial.reviewOn ?? trial.startedOn,
  exerciseId: trial.exerciseId,
  verdict: TRIAL_VERDICT[review.outcome],
  headline: review.headline,
  detail: review.detail,
  choices: choices(review.actions, review.extendDays, review.over),
  suggested: review.suggested,
  decide: async (ctx, action) => {
    const decision = await reviewIntervention(ctx, trial.id, { outcome: review.outcome, action, extendDays: review.extendDays })
    return () => undoDecision(ctx, decision)
  },
})

/** Pure: every review that is due, the one that waited longest first. */
export const changeReviews = (planner: Pick<PlannerState, 'dueReviews'>, plateau: PlateauState, dash: Dashboard, unit: MassUnit): DueReview[] =>
  [...planner.dueReviews.map(reviewOfEdit), ...trialsToReview(plateau, dash, unit).map(reviewOfTrial)].sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.id.localeCompare(b.id))

export function useChangeReviews(planner: PlannerState | null): DueReview[] | null {
  const plateau = usePlateau()
  const dash = useDashboard()
  const unit = useProfile()?.unitSystem
  return useMemo(() => (planner && plateau && dash && unit ? changeReviews(planner, plateau, dash, unit) : null), [planner, plateau, dash, unit])
}

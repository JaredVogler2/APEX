import { getExercise } from '../../domain/catalog/catalog'
import { addDays, dayNumber, localDateOf, type LocalDate } from '../../domain/time/time'
import type { ApexDB } from '../db'
import { RepoError } from '../errors'
import type { TrainingFocus, TrainingFocusReview } from '../records'
import { baseMeta, tx, updateRecord, validate, writeAudit, type RepoCtx } from '../repo'
import { TrainingFocusSchema } from '../schema'

type FocusTrial = TrainingFocus['previousTrials'][number]

export type TrainingFocusDraft = Pick<TrainingFocus, 'title' | 'region' | 'exerciseId'> &
  Partial<
    Pick<
      TrainingFocus,
      | 'lifts'
      | 'reviewNote'
      | 'confidence'
      | 'goalIds'
      | 'goalTitles'
      | 'paths'
      | 'evidence'
      | 'baseline'
      | 'dose'
      | 'reviewOn'
    >
  >

export type TrainingFocusReviewDraft = Omit<
  TrainingFocusReview,
  'trialNumber' | 'reviewedOn' | 'action' | 'verdict' | 'followupCheckedOn'
> & {
  action: Exclude<TrainingFocusReview['action'], 'stop' | 'adjust'>
  verdict: Exclude<TrainingFocusReview['verdict'], 'stopped'>
}

const today = (ctx: RepoCtx): LocalDate => localDateOf(ctx.clock.now(), ctx.clock.timeZone())
const entity = 'training-focus'

export function listTrainingFocuses(db: ApexDB): Promise<TrainingFocus[]> {
  return db.trainingFocuses.orderBy('startedOn').reverse().toArray()
}

/** Returns the open case, including when the athlete has paused its prescription. */
export function getActiveTrainingFocus(db: ApexDB): Promise<TrainingFocus | undefined> {
  return db.trainingFocuses.where('status').anyOf(['active', 'paused']).first()
}

function trial(
  draft: TrainingFocusDraft,
  startedOn: LocalDate,
  trialNumber: number,
): Omit<FocusTrial, 'endedOn'> {
  if (!getExercise(draft.exerciseId))
    throw new RepoError('reference', 'The focus exercise is unavailable in the catalog.')
  return {
    title: draft.title,
    region: draft.region,
    exerciseId: draft.exerciseId,
    lifts: draft.lifts,
    reviewNote: draft.reviewNote,
    confidence: draft.confidence,
    goalIds: draft.goalIds ?? [],
    goalTitles: draft.goalTitles ?? [],
    evidence: draft.evidence ?? [],
    paths: draft.paths ?? [],
    baseline: draft.baseline ?? [],
    dose: draft.dose ?? { setsPerSession: 2, sessionsPerWeek: 2 },
    trialNumber,
    startedOn,
    reviewOn: draft.reviewOn ?? addDays(startedOn, 28),
    pauses: [],
  }
}

export function startTrainingFocus(
  ctx: RepoCtx,
  draft: TrainingFocusDraft,
): Promise<TrainingFocus> {
  return tx(ctx, [ctx.db.trainingFocuses], async () => {
    if (await getActiveTrainingFocus(ctx.db))
      throw new RepoError('state', 'A training focus is open. Close it before starting another.')
    const focus = validate(
      TrainingFocusSchema,
      {
        ...baseMeta(ctx),
        ...trial(draft, today(ctx), 1),
        status: 'active',
        endedOn: null,
        previousTrials: [],
        reviews: [],
      },
      'training focus',
    )
    await ctx.db.trainingFocuses.add(focus)
    await writeAudit(ctx, {
      entity,
      entityId: focus.id,
      action: 'create',
      summary: `Started training focus: ${focus.title}`,
    })
    return focus
  })
}

function updateFocus(
  ctx: RepoCtx,
  id: string,
  expectedRev: number,
  summary: string,
  patch: (current: TrainingFocus) => Partial<TrainingFocus>,
): Promise<TrainingFocus> {
  return updateRecord(
    ctx,
    ctx.db.trainingFocuses,
    TrainingFocusSchema,
    id,
    (current) => {
      if (current.status === 'closed')
        throw new RepoError('state', 'This focus has already been closed.')
      return patch(current)
    },
    { entity, expectedRev, summary },
  )
}

function closePauses(pauses: TrainingFocus['pauses'], day: LocalDate): TrainingFocus['pauses'] {
  return pauses.map((p) => (p.endedOn === null ? { ...p, endedOn: day } : p))
}

export function pauseTrainingFocus(ctx: RepoCtx, id: string, rev: number): Promise<TrainingFocus> {
  const day = today(ctx)
  return updateFocus(ctx, id, rev, 'Training focus paused', (current) => {
    if (current.status !== 'active')
      throw new RepoError('state', 'Only an active focus can be paused.')
    return { status: 'paused', pauses: [...current.pauses, { startedOn: day, endedOn: null }] }
  })
}

export function resumeTrainingFocus(ctx: RepoCtx, id: string, rev: number): Promise<TrainingFocus> {
  const day = today(ctx)
  return updateFocus(ctx, id, rev, 'Training focus resumed', (current) => {
    if (current.status !== 'paused')
      throw new RepoError('state', 'Only a paused focus can be resumed.')
    const pause = current.pauses.at(-1)
    const delay = pause ? Math.max(0, dayNumber(day) - dayNumber(pause.startedOn)) : 0
    return {
      status: 'active',
      pauses: closePauses(current.pauses, day),
      reviewOn: addDays(current.reviewOn, delay),
    }
  })
}

export function reviewTrainingFocus(
  ctx: RepoCtx,
  id: string,
  rev: number,
  draft: TrainingFocusReviewDraft,
): Promise<TrainingFocus> {
  const day = today(ctx)
  return updateFocus(ctx, id, rev, `Training focus review: ${draft.action}`, (current) => {
    if (draft.action === 'maintenance' && draft.verdict !== 'resolved')
      throw new RepoError('state', 'A maintenance decision needs a resolved review.')
    const continuing = draft.action === 'continue' || draft.action === 'extend'
    const followup = continuing || draft.action === 'maintenance'
    const reviewOn = followup
      ? (draft.nextReviewOn ?? addDays(day, draft.action === 'extend' ? 7 : 28))
      : undefined
    if (reviewOn && reviewOn <= day)
      throw new RepoError('validation', 'Choose a future review date.')
    const nextReview: TrainingFocusReview = {
      ...draft,
      nextReviewOn: reviewOn,
      trialNumber: current.trialNumber,
      reviewedOn: day,
    }
    return {
      reviews: [...current.reviews, nextReview],
      ...(continuing && reviewOn
        ? { reviewOn }
        : { status: 'closed', endedOn: day, pauses: closePauses(current.pauses, day) }),
    }
  })
}

export function stopTrainingFocus(ctx: RepoCtx, id: string, rev: number): Promise<TrainingFocus> {
  const day = today(ctx)
  return updateFocus(ctx, id, rev, 'Training focus stopped', (current) => ({
    status: 'closed',
    endedOn: day,
    pauses: closePauses(current.pauses, day),
    reviews: [
      ...current.reviews,
      {
        trialNumber: current.trialNumber,
        reviewedOn: day,
        action: 'stop',
        verdict: 'stopped',
        summary: 'Stopped by the athlete.',
      },
    ],
  }))
}

export function acknowledgeTrainingFocusFollowup(
  ctx: RepoCtx,
  id: string,
  rev: number,
): Promise<TrainingFocus> {
  const day = today(ctx)
  return updateRecord(
    ctx,
    ctx.db.trainingFocuses,
    TrainingFocusSchema,
    id,
    (current) => {
      const last = current.reviews.at(-1)
      if (
        current.status !== 'closed' ||
        last?.action !== 'maintenance' ||
        !last.nextReviewOn ||
        last.followupCheckedOn ||
        last.nextReviewOn > day
      ) {
        throw new RepoError('state', 'There is no maintenance check due for this focus.')
      }
      return { reviews: [...current.reviews.slice(0, -1), { ...last, followupCheckedOn: day }] }
    },
    { entity, expectedRev: rev, summary: 'Training focus maintenance checked' },
  )
}

export function adjustTrainingFocus(
  ctx: RepoCtx,
  id: string,
  rev: number,
  draft: TrainingFocusDraft,
): Promise<TrainingFocus> {
  const day = today(ctx)
  return updateFocus(ctx, id, rev, 'Training focus changed to a new trial', (current) => {
    const {
      title,
      region,
      exerciseId,
      lifts,
      reviewNote,
      confidence,
      goalIds,
      goalTitles,
      evidence,
      paths,
      baseline,
      dose,
      trialNumber,
      startedOn,
      reviewOn,
      pauses,
    } = current
    const previous: FocusTrial = {
      title,
      region,
      exerciseId,
      lifts,
      reviewNote,
      confidence,
      goalIds,
      goalTitles,
      evidence,
      paths,
      baseline,
      dose,
      trialNumber,
      startedOn,
      reviewOn,
      pauses: closePauses(pauses, day),
      endedOn: day,
    }
    return {
      ...trial(draft, day, trialNumber + 1),
      status: 'active',
      endedOn: null,
      previousTrials: [...current.previousTrials, previous],
      reviews: [
        ...current.reviews,
        {
          trialNumber,
          reviewedOn: day,
          action: 'adjust',
          verdict: 'reassess',
          summary: 'The athlete approved an adjusted trial.',
        },
      ],
    }
  })
}

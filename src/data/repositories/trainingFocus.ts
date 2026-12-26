import { offeredExercise } from '../../domain/catalog/catalog'
import { evaluateSafety } from '../../domain/resilience/safety'
import {
  investigationRestricted,
  reviewInvestigationCheck,
  type InvestigationCheckReview,
} from '../../domain/strength/focusReview'
import { addDays, dayNumber, localDateOf, type LocalDate } from '../../domain/time/time'
import type { ApexDB } from '../db'
import { RepoError } from '../errors'
import type { TrainingFocus, TrainingFocusReview } from '../records'
import { baseMeta, tx, updateRecord, validate, writeAudit, type RepoCtx } from '../repo'
import { TrainingFocusSchema } from '../schema'
import { SETTINGS } from '../settings'
import { getSetting } from './settings'
import { listRestrictions, listSymptoms } from './symptoms'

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
      | 'investigation'
      | 'dose'
      | 'reviewOn'
    >
  >

export type TrainingFocusReviewDraft = Omit<
  TrainingFocusReview,
  'trialNumber' | 'reviewedOn' | 'action' | 'verdict' | 'followupCheckedOn' | 'investigationOutcome'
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
  startedAt: number,
): Omit<FocusTrial, 'endedOn'> {
  if (!offeredExercise(draft.exerciseId))
    throw new RepoError('reference', 'The focus exercise is unavailable in the catalog.')
  const investigation = draft.investigation
  const baseline = draft.baseline ?? []
  if (investigation?.stage === 'check') {
    const requiredIds = new Set(investigation.measurementIds)
    const decision = investigation.decision
    if (
      !requiredIds.size ||
      requiredIds.size !== investigation.measurementIds.length ||
      [...requiredIds].some((id) => !baseline.some((metric) => metric.id === id)) ||
      (decision && !requiredIds.has(decision.measurementId)) ||
      (decision?.comparison &&
        (!requiredIds.has(decision.comparison.measurementId) ||
          decision.comparison.measurementId === decision.measurementId))
    )
      throw new RepoError(
        'validation',
        'This check needs its agreed measurements before it can start.',
      )
  }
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
    baseline,
    investigation: investigation ? { ...investigation, startedAt } : undefined,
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
  const { db } = ctx
  const tables = draft.investigation
    ? [db.trainingFocuses, db.symptoms, db.restrictions]
    : [db.trainingFocuses]
  return tx(ctx, tables, async () => {
    if (await getActiveTrainingFocus(ctx.db))
      throw new RepoError('state', 'A training focus is open. Close it before starting another.')
    const day = today(ctx)
    if (draft.investigation) {
      const [symptoms, restrictions] = await Promise.all([listSymptoms(db), listRestrictions(db)])
      if (
        investigationRestricted(
          { ...draft, baseline: draft.baseline ?? [] },
          evaluateSafety(symptoms, restrictions, day),
        )
      )
        throw new RepoError('state', 'A current restriction affects this investigation.')
    }
    const focus = validate(
      TrainingFocusSchema,
      {
        ...baseMeta(ctx),
        ...trial(draft, day, 1, ctx.clock.now()),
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
    if (current.investigation?.stage === 'check')
      throw new RepoError('state', 'Review the check before starting or closing a training trial.')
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

function replaceTrial(
  current: TrainingFocus,
  draft: TrainingFocusDraft,
  day: LocalDate,
  startedAt: number,
  review: TrainingFocusReview,
): Partial<TrainingFocus> {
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
    investigation,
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
    investigation,
    dose,
    trialNumber,
    startedOn,
    reviewOn,
    pauses: closePauses(pauses, day),
    endedOn: day,
  }
  return {
    ...trial(draft, day, trialNumber + 1, startedAt),
    status: 'active',
    endedOn: null,
    previousTrials: [...current.previousTrials, previous],
    reviews: [...current.reviews, review],
  }
}

export function adjustTrainingFocus(
  ctx: RepoCtx,
  id: string,
  rev: number,
  draft: TrainingFocusDraft,
): Promise<TrainingFocus> {
  const day = today(ctx)
  return updateFocus(ctx, id, rev, 'Training focus changed to a new trial', (current) => {
    if (current.investigation?.stage === 'check')
      throw new RepoError('state', 'Review the current check before changing the trial.')
    return replaceTrial(current, draft, day, ctx.clock.now(), {
      trialNumber: current.trialNumber,
      reviewedOn: day,
      action: 'adjust',
      verdict: 'reassess',
      summary: 'The athlete approved an adjusted trial.',
    })
  })
}

async function updateVerifiedCheck(
  ctx: RepoCtx,
  id: string,
  rev: number,
  expected: InvestigationCheckReview,
  draft?: TrainingFocusDraft,
): Promise<TrainingFocus> {
  const { db } = ctx
  const day = today(ctx)
  return tx(
    ctx,
    [db.trainingFocuses, db.sets, db.sessions, db.symptoms, db.restrictions, db.settings],
    async () => {
      const current = await db.trainingFocuses.get(id)
      const investigation = current?.investigation
      if (!current || current.status !== 'active' || investigation?.stage !== 'check')
        throw new RepoError('state', 'An active investigation check is needed.')
      if (current.rev !== rev)
        throw new RepoError(
          'conflict',
          'This check changed. Review the latest evidence and try again.',
        )
      // A session may begin the day before its measured set. Compare the same session window as
      // the review screen while the check itself filters sets by the exact acceptance timestamp.
      const sessionStart = addDays(current.startedOn, -28)
      const [sets, sessions, symptoms, restrictions, method, maxReps] = await Promise.all([
        db.sets.where('localDate').between(current.startedOn, day, true, true).toArray(),
        db.sessions.where('localDate').between(sessionStart, day, true, true).toArray(),
        listSymptoms(db),
        listRestrictions(db),
        getSetting(db, SETTINGS.e1rmMethod),
        getSetting(db, SETTINGS.e1rmMaxReps),
      ])
      const constraints = evaluateSafety(symptoms, restrictions, day)
      const restricted = investigationRestricted(current, constraints)
      const actual = reviewInvestigationCheck({
        focus: current,
        sets,
        sessions,
        asOf: day,
        restricted,
        method,
        maxReps,
      })
      if (!actual || actual.outcome === 'more-data' || actual.outcome === 'restricted')
        throw new RepoError('state', actual?.summary ?? 'This check needs more evidence.')
      if (
        actual.outcome !== expected.outcome ||
        JSON.stringify(actual.measurements) !== JSON.stringify(expected.measurements)
      )
        throw new RepoError(
          'conflict',
          'The check evidence changed. Review the latest result before saving it.',
        )

      const next = draft?.investigation
      if (draft && (!next || next.candidateId !== investigation.candidateId))
        throw new RepoError('state', 'The follow-up needs to address the same training hypothesis.')
      if (
        draft &&
        investigationRestricted({ ...draft, baseline: draft.baseline ?? [] }, constraints)
      )
        throw new RepoError('state', 'A current restriction affects the follow-up trial.')
      if (
        next?.stage === 'training' &&
        (actual.outcome !== 'supports' ||
          next.checkId !== investigation.checkId ||
          (investigation.training && draft?.exerciseId !== investigation.training.exerciseId))
      )
        throw new RepoError(
          'state',
          'The check must support this training trial before it can start.',
        )
      if (
        next?.stage === 'check' &&
        [current, ...current.previousTrials].some(
          (entry) => entry.investigation?.checkId === next.checkId,
        )
      )
        throw new RepoError('state', 'This follow-up must answer a new question.')

      const review: TrainingFocusReview = {
        trialNumber: current.trialNumber,
        reviewedOn: day,
        action: draft ? 'adjust' : 'close',
        verdict: 'reassess',
        summary: actual.summary,
        measurements: actual.measurements,
        investigationOutcome: actual.outcome,
      }
      return updateFocus(
        ctx,
        id,
        rev,
        draft ? 'Investigation follow-up started' : 'Investigation check recorded',
        () =>
          draft
            ? replaceTrial(current, draft, day, ctx.clock.now(), review)
            : {
                status: 'closed',
                endedOn: day,
                pauses: closePauses(current.pauses, day),
                reviews: [...current.reviews, review],
              },
      )
    },
  )
}

/** Save the athlete's check result and advance to its chosen follow-up in the same transaction. */
export function advanceTrainingFocus(
  ctx: RepoCtx,
  id: string,
  rev: number,
  draft: TrainingFocusDraft,
  checkResult: InvestigationCheckReview,
): Promise<TrainingFocus> {
  return updateVerifiedCheck(ctx, id, rev, checkResult, draft)
}

/** Close this case with its current check evidence so the athlete can reassess. */
export function recordInvestigationCheck(
  ctx: RepoCtx,
  id: string,
  rev: number,
  checkResult: InvestigationCheckReview,
): Promise<TrainingFocus> {
  return updateVerifiedCheck(ctx, id, rev, checkResult)
}

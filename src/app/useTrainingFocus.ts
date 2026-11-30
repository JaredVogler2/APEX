import { useLiveQuery } from 'dexie-react-hooks'
import { useDb } from './db-context'
import type { ApexDB } from '../data/db'
import type { TrainingFocus } from '../data/records'
import { getSetting } from '../data/repositories/settings'
import { listRestrictions, listSymptoms } from '../data/repositories/symptoms'
import { getActiveTrainingFocus, listTrainingFocuses } from '../data/repositories/trainingFocus'
import { SETTINGS } from '../data/settings'
import { getExercise } from '../domain/catalog/catalog'
import { checkExercise, evaluateSafety } from '../domain/resilience/safety'
import { investigationRestricted } from '../domain/strength/focusReview'
import { addDays, type LocalDate } from '../domain/time/time'

export function useTrainingFocuses() {
  const { db } = useDb()
  return useLiveQuery(() => listTrainingFocuses(db), [db])
}

export function useActiveTrainingFocus() {
  const { db } = useDb()
  return useLiveQuery(() => getActiveTrainingFocus(db), [db])
}

export function maintenanceFollowupDue(focus: TrainingFocus, asOf: LocalDate) {
  const review = focus.reviews.at(-1)
  return (
    focus.status === 'closed' &&
    review?.action === 'maintenance' &&
    Boolean(review.nextReviewOn && review.nextReviewOn <= asOf && !review.followupCheckedOn)
  )
}

export function useTrainingFocusPrompt(asOf: LocalDate) {
  const { db } = useDb()
  return useLiveQuery(async () => {
    const active = await getActiveTrainingFocus(db)
    return (
      active ??
      (await db.trainingFocuses
        .orderBy('updatedAt')
        .reverse()
        .filter((focus) => maintenanceFollowupDue(focus, asOf))
        .first())
    )
  }, [db, asOf])
}

export async function loadFocusSamples(db: ApexDB, start: LocalDate, end: LocalDate) {
  const [sets, sessions, method, maxReps] = await Promise.all([
    db.sets.where('localDate').between(start, end, true, true).toArray(),
    db.sessions.where('localDate').between(start, end, true, true).toArray(),
    getSetting(db, SETTINGS.e1rmMethod),
    getSetting(db, SETTINGS.e1rmMaxReps),
  ])
  return { sets, sessions, method, maxReps }
}

export async function loadFocusReviewSamples(
  db: ApexDB,
  focus: TrainingFocus,
  asOf: LocalDate,
  review = true,
) {
  const { startedOn } = focus
  if (startedOn > asOf) return null
  const samples = await loadFocusSamples(db, review ? addDays(startedOn, -28) : startedOn, asOf)
  const trialSessions = samples.sessions.filter(
    (session) => session.localDate >= startedOn && session.deletedAt === null,
  )
  const slots = trialSessions.length
    ? await db.slots
        .where('sessionId')
        .anyOf(trialSessions.map((session) => session.id))
        .toArray()
    : []
  if (!review) return { ...samples, slots }

  const [symptoms, restrictions, programs, bodyweight, changes] = await Promise.all([
    listSymptoms(db),
    listRestrictions(db),
    db.programs.where('startedOn').between(startedOn, asOf, true, true).toArray(),
    db.bodyMetrics.where('localDate').between(addDays(startedOn, -28), asOf, true, true).toArray(),
    db.interventions.where('startedOn').between(startedOn, asOf, true, true).toArray(),
  ])
  const constraints = evaluateSafety(symptoms, restrictions, asOf)
  const exerciseIds = new Set([
    focus.exerciseId,
    ...focus.baseline.map((metric) => metric.exerciseId),
  ])
  const restricted =
    focus.investigation?.stage === 'check'
      ? investigationRestricted(focus, constraints)
      : [...exerciseIds].some((id) => {
          const exercise = getExercise(id)
          return exercise && checkExercise(exercise, constraints).mode !== 'ok'
        })
  return {
    ...samples,
    slots,
    restricted,
    programChanges: [
      ...programs
        .filter((program) => program.deletedAt === null)
        .map((program) => program.startedOn),
      ...changes
        .filter(
          (change) =>
            change.deletedAt === null &&
            change.status !== 'rejected' &&
            (change.liftKey === 'all' || focus.lifts?.includes(change.liftKey)),
        )
        .map((change) => change.startedOn),
    ],
    bodyweight: bodyweight
      .filter((item) => item.deletedAt === null)
      .map((item) => ({ localDate: item.localDate, kg: item.valueKg })),
  }
}

export function useFocusSamples(
  focus: TrainingFocus | null | undefined,
  asOf: LocalDate,
  review: boolean,
) {
  const { db } = useDb()
  return useLiveQuery(
    () => (focus ? loadFocusReviewSamples(db, focus, asOf, review) : Promise.resolve(null)),
    [db, focus, asOf, review],
  )
}

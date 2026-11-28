import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb } from './db-context'
import { useNow } from './useNow'
import { listRestrictions, listSymptoms } from '../data/repositories/symptoms'
import { getExercise } from '../domain/catalog/catalog'
import { localDateOf, systemClock, addDays, type LocalDate } from '../domain/time/time'
import { tissueExposure, type TissueExposure } from '../domain/resilience/exposure'
import { evaluateSafety, type SafetyConstraints } from '../domain/resilience/safety'
import { pendingCheckins, type CheckinPrompt } from '../domain/resilience/checkins'
import type { TissueId } from '../domain/body/regions'
import type { Restriction, SessionRecord, SetLog, Symptom } from '../data/records'

export interface ResilienceState {
  asOf: string
  exposure: Map<TissueId, TissueExposure>
  constraints: SafetyConstraints
  prompts: CheckinPrompt[]
  symptoms: Symptom[]
  restrictions: Restriction[]
}

/** Live resilience view: exposure (8 weeks), safety constraints and check-in prompts. */
export function useResilience(): ResilienceState | undefined {
  const { db } = useDb()
  const now = useNow(60_000)
  const asOf = localDateOf(now, systemClock.timeZone())
  const data = useLiveQuery(async () => {
    const since = addDays(asOf, -70)
    const [sets, sessions, symptoms, restrictions] = await Promise.all([
      db.sets.where('localDate').aboveOrEqual(since).toArray(),
      db.sessions.where('localDate').aboveOrEqual(addDays(asOf, -7)).toArray(),
      listSymptoms(db),
      listRestrictions(db),
    ])
    return { sets: sets.filter((s) => s.deletedAt === null), sessions, symptoms, restrictions }
  }, [db, asOf])
  return useMemo(() => (data ? resilienceState(data, asOf) : undefined), [data, asOf])
}

/** Pure: exposure, safety constraints and check-in prompts from recent local records. */
export function resilienceState(
  data: {
    sets: SetLog[]
    sessions: SessionRecord[]
    symptoms: Symptom[]
    restrictions: Restriction[]
  },
  asOf: LocalDate,
): ResilienceState {
  const exposure = tissueExposure(
    data.sets.map((s) => ({
      id: s.id,
      exerciseId: s.exerciseId,
      setType: s.setType,
      side: s.side,
      reps: s.reps,
      durationSec: s.durationSec,
      durationMeasured: s.durationMeasured,
      tempo: s.tempo,
      completed: s.completed,
      localDate: s.localDate,
    })),
    getExercise,
    asOf,
  )
  const constraints = evaluateSafety(data.symptoms, data.restrictions, asOf)
  const prompts = pendingCheckins({
    sessions: data.sessions,
    sets: data.sets,
    symptoms: data.symptoms,
    regions: constraints.regions,
    asOf,
  })
  return {
    asOf,
    exposure,
    constraints,
    prompts,
    symptoms: data.symptoms,
    restrictions: data.restrictions,
  }
}

import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { listExperiments } from '../data/repositories/experiments'
import { listInterventions } from '../data/repositories/interventions'
import { listPlanEdits } from '../data/repositories/planEdits'
import { listTrainingFocuses } from '../data/repositories/trainingFocus'
import { planChanges, type PlanChange } from '../domain/planner/changes'
import type { EditEffect } from '../domain/planner/edits'
import { localDateOf, systemClock } from '../domain/time/time'
import { useDb } from './db-context'
import { useNow } from './useNow'

const NONE: readonly EditEffect[] = []

/** Everything that currently changes the athlete's training, reviews that are due first. */
export function usePlanChanges(effects: readonly EditEffect[] = NONE): PlanChange[] | undefined {
  const { db } = useDb()
  const asOf = localDateOf(useNow(60_000), systemClock.timeZone())
  const data = useLiveQuery(async () => {
    const [edits, interventions, focuses, experiments] = await Promise.all([listPlanEdits(db), listInterventions(db), listTrainingFocuses(db), listExperiments(db)])
    return { edits, interventions, focuses, experiments }
  }, [db])
  return useMemo(() => data && planChanges({ asOf, effects, ...data }), [data, asOf, effects])
}

import type { CatalogExercise } from '../../domain/catalog/types'
import { checkExercise, type SafetyConstraints } from '../../domain/resilience/safety'
import { Button } from '../../ui/Button'
import { Banner } from '../../ui/primitives'

const NOTICE: Record<NonNullable<ReturnType<typeof checkExercise>['cause']>, { title: string; body: string }> = {
  urgent: { title: 'Training paused', body: 'You reported urgent warning signs. Stop training and get medical help.' },
  restriction: { title: 'Restricted exercise', body: 'A restriction you entered says to avoid this. Swap it or skip it today.' },
  paused: { title: 'This exercise loads a paused area', body: "Based on your check-ins, skip or swap it today. Don't push through pain." },
  caution: { title: 'High load on an area you flagged', body: 'Swap to a lower-load option today, or skip it. Loads for this area are on hold.' },
}

export function SafetyNotice({ ex, constraints, onSwap }: { ex: CatalogExercise; constraints: SafetyConstraints; onSwap: () => void }) {
  const check = checkExercise(ex, constraints)
  if (check.mode === 'ok' && check.maxLoadKg === null) return null
  if (check.mode === 'blocked' && check.cause) {
    const n = NOTICE[check.cause]
    return (
      <div className="mt-3">
        <Banner
          tone={check.cause === 'caution' ? 'warn' : 'bad'}
          role="alert"
          title={n.title}
          action={check.cause === 'urgent' ? undefined : <Button size="sm" variant="secondary" className="min-h-11" icon="arrowLeftRight" onClick={onSwap}>Swap exercise</Button>}
        >
          {n.body}
        </Banner>
      </div>
    )
  }
  return (
    <div className="mt-3">
      <Banner tone="warn" title={check.mode === 'hold' ? 'Hold loads today' : 'Load limit applies'}>
        {check.mode === 'hold' ? "Don't increase the weight for this exercise until check-ins show the area settling." : 'A restriction caps the load for this exercise.'}
      </Banner>
    </div>
  )
}

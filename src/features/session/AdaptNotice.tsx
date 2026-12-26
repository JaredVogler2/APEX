import { useState } from 'react'
import type { Adjustment } from '../../domain/planner/adapt'
import { formatMass, type MassUnit } from '../../domain/units/mass'
import { Button } from '../../ui/Button'
import { Banner } from '../../ui/primitives'

/**
 * In-session suggestion card. Every change is a proposal with its reason; nothing applies until
 * the athlete taps. Safety (stop) is shown first and alone.
 */
export function AdaptNotice<A extends Adjustment>({ adjustments, unit, onApply }: { adjustments: readonly A[]; unit: MassUnit; onApply: (a: A) => Promise<void> }) {
  const [dismissed, setDismissed] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const a = adjustments.find((x) => !dismissed.includes(x.kind))
  if (!a) return null
  const label = a.kind === 'stop-exercise' ? 'Stop exercise' : `Use ${formatMass(a.loadKg, unit)}`
  return (
    <div className="mt-3" data-testid="adapt-notice">
      <Banner
        tone={a.kind === 'stop-exercise' ? 'bad' : 'info'}
        role={a.kind === 'stop-exercise' ? 'alert' : 'status'}
        title={a.kind === 'stop-exercise' ? 'Stop this exercise' : 'Suggested adjustment'}
        action={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" className="min-h-11" variant={a.kind === 'stop-exercise' ? 'primary' : 'secondary'} loading={busy} onClick={async () => {
              setBusy(true)
              try {
                await onApply(a)
                setDismissed((d) => [...d, a.kind])
              } finally {
                setBusy(false)
              }
            }}>{label}</Button>
            <Button size="sm" className="min-h-11" variant="ghost" onClick={() => setDismissed((d) => [...d, a.kind])}>{a.kind === 'stop-exercise' ? 'Not now' : 'Keep plan'}</Button>
          </div>
        }
      >
        {a.reason}
      </Banner>
    </div>
  )
}

import { useState } from 'react'
import type { Adjustment } from '../../domain/planner/adapt'
import { Button } from '../../ui/Button'
import { Banner } from '../../ui/primitives'

/**
 * In-session suggestion card. Every change is a proposal with its reason; nothing applies until
 * the athlete taps. Safety (stop) is shown first and alone.
 */
export function AdaptNotice({ adjustments, onApply }: { adjustments: readonly Adjustment[]; onApply: (a: Adjustment) => Promise<void> }) {
  const [dismissed, setDismissed] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const shown = adjustments.filter((a) => !dismissed.includes(a.kind + ('slotId' in a ? a.slotId : '')))
  if (!shown.length) return null
  const a = shown[0]!
  const key = a.kind + ('slotId' in a ? a.slotId : '')
  const label = a.kind === 'stop-exercise' ? 'Stop exercise' : a.kind === 'reduce-load' ? `Apply −${a.pct}%` : a.kind === 'increase-load' ? 'Apply small increase' : 'Skip it'
  return (
    <div className="mt-3" data-testid="adapt-notice">
      <Banner
        tone={a.kind === 'stop-exercise' ? 'bad' : 'info'}
        role={a.kind === 'stop-exercise' ? 'alert' : 'status'}
        title={a.kind === 'stop-exercise' ? 'Stop this exercise' : 'Suggested adjustment'}
        action={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={a.kind === 'stop-exercise' ? 'primary' : 'secondary'} loading={busy} onClick={async () => {
              setBusy(true)
              try {
                await onApply(a)
                setDismissed((d) => [...d, key])
              } finally {
                setBusy(false)
              }
            }}>{label}</Button>
            <Button size="sm" variant="ghost" onClick={() => setDismissed((d) => [...d, key])}>{a.kind === 'stop-exercise' ? 'Not now' : 'Keep plan'}</Button>
          </div>
        }
      >
        {a.reason}
      </Banner>
    </div>
  )
}

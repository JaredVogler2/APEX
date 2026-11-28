import { navigate, type Route } from '../../app/router'
import type { EvidenceRecord } from '../../coach/evidence'
import { formatLocalDate } from '../../domain/time/time'
import { Button } from '../../ui/Button'
import { Sheet } from '../../ui/Sheet'

const KIND_LABEL: Record<string, string> = {
  set: 'Logged set',
  session: 'Workout',
  estimate: 'Estimate',
  goal: 'Goal',
  plateau: 'Plateau check',
  week: 'Week',
  symptom: 'Check-in',
  area: 'Tendon area',
  program: 'Plan',
  plan: 'Planner',
  muscle: 'Muscle workload',
  exercise: 'Exercise',
  equipment: 'Equipment',
  comparison: 'Comparison',
  memory: 'Memory',
}

export function routeFor(r: EvidenceRecord): Route | null {
  const l = r.link
  if (!l) return null
  switch (l.route) {
    case 'lift':
      return l.id ? { name: 'lift', key: l.id } : null
    case 'session-review':
      return l.id ? { name: 'session-review', id: l.id } : null
    case 'exercise':
      return l.id ? { name: 'exercise', id: l.id } : null
    case 'plateau':
      return { name: 'plateau' }
    case 'resilience':
      return { name: 'resilience' }
    case 'plan':
      return { name: 'plan' }
    case 'progress':
      return { name: 'progress' }
    case 'lab':
      return { name: 'lab' }
  }
}

/** Shows the local records behind a point. Every record is a real entry on this device. */
export function EvidenceSheet({
  records,
  onClose,
}: {
  records: EvidenceRecord[] | null
  onClose: () => void
}) {
  return (
    <Sheet open={records !== null} onClose={onClose} title="Evidence">
      <p className="mb-3 text-[14px] text-text-2">From your logs on this device.</p>
      <ul className="space-y-2" data-testid="evidence-list">
        {(records ?? []).map((r) => {
          const to = routeFor(r)
          return (
            <li key={r.id} className="rounded-2xl bg-surface-2 p-3">
              <p className="text-[12px] font-semibold uppercase tracking-wide text-text-3">
                {KIND_LABEL[r.kind] ?? r.kind}
                {r.date ? ` · ${formatLocalDate(r.date, { withYear: true })}` : ''}
              </p>
              <p className="mt-0.5 text-[15px] font-medium">{r.label}</p>
              {r.detail ? <p className="mt-0.5 text-[13px] text-text-2">{r.detail}</p> : null}
              {to ? (
                <Button
                  size="sm"
                  variant="quiet"
                  className="-ml-2 mt-1"
                  iconRight="chevronRight"
                  onClick={() => {
                    onClose()
                    navigate(to)
                  }}
                >
                  Open
                </Button>
              ) : null}
            </li>
          )
        })}
      </ul>
      <div className="mt-4">
        <Button block onClick={onClose}>
          Done
        </Button>
      </div>
    </Sheet>
  )
}

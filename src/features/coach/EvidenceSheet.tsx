import { navigate, type Route } from '../../app/router'
import type { EvidenceRecord } from '../../coach/evidence'
import { formatLocalDate } from '../../domain/time/time'
import { Button } from '../../ui/Button'
import { Badge } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'

const KIND_LABEL: Record<string, string> = {
  set: 'Logged set',
  session: 'Workout',
  estimate: 'Estimate',
  goal: 'Goal',
  plateau: 'Plateau check',
  limiter: 'Finding',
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
  focus: 'Training focus',
  investigation: 'Strength investigation',
  fueling: 'Fueling plan',
  experiment: 'Experiment',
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
    case 'goal':
      return l.id ? { name: 'goal', id: l.id } : { name: 'goals' }
    case 'investigation':
      return { name: 'weak-links' }
    case 'lab':
      return { name: 'lab' }
    case 'body':
      return { name: 'body' }
    case 'weekly-review':
      return { name: 'weekly-review' }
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
      <p className="mb-3 text-[14px] text-text-2">
        Training records and calculations behind this point.
      </p>
      <ul className="space-y-2" data-testid="evidence-list">
        {(records ?? []).map((r) => {
          const to = routeFor(r)
          return (
            <li key={r.id} className="rounded-2xl border border-line bg-surface-2/60 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge tone="info">{KIND_LABEL[r.kind] ?? r.kind}</Badge>
                {r.date ? (
                  <time dateTime={r.date} className="text-[13px] text-text-2">
                    {formatLocalDate(r.date, { withYear: true })}
                  </time>
                ) : null}
              </div>
              <p className="mt-2 text-[16px] font-semibold">{r.label}</p>
              {r.detail ? <p className="mt-0.5 text-[13px] text-text-2">{r.detail}</p> : null}
              {to ? (
                <Button
                  size="sm"
                  variant="quiet"
                  className="-ml-3 mt-1 min-h-11!"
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

import { useMemo } from 'react'
import { Link } from '../../app/router'
import { useResilience } from '../../app/useResilience'
import { areaStatusLabel, summarizeAreas } from '../../domain/resilience/groups'
import { Icon } from '../../ui/Icon'
import { cx } from '../../ui/cx'

const SHOW = ['shoulder', 'elbow', 'knee', 'achilles'] as const
const SHORT: Record<(typeof SHOW)[number], string> = { shoulder: 'Shoulder', elbow: 'Elbow', knee: 'Knee', achilles: 'Achilles' }
const DOT = { good: 'bg-good', info: 'bg-accent-bright', warn: 'bg-warn', bad: 'bg-bad', neutral: 'bg-text-3' }

export function HomeResilienceCard() {
  const res = useResilience()
  const areas = useMemo(() => (res ? summarizeAreas(res.exposure, res.constraints) : []), [res])
  if (!res) return null
  const loaded = areas.some((a) => a.status.kind === 'symptom' || a.status.status !== 'no-data')
  const alert = res.constraints.messages.find((m) => m.level === 'urgent' || m.level === 'stop' || m.level === 'caution')
  return (
    <Link to={{ name: 'resilience' }} className="card block p-4" aria-label="Resilience: tendon and connective tissue conditioning">
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-ink"><Icon name="heartPulse" size={22} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[18px] font-bold leading-tight">Resilience</span>
          <span className="block text-[13px] text-text-2">Tendon & connective-tissue loading</span>
        </span>
        <Icon name="chevronRight" size={18} className="text-text-3" />
      </div>
      {alert ? (
        <p className={cx('mt-3 rounded-xl px-3 py-2 text-[13px] font-semibold', alert.level === 'caution' ? 'bg-warn-soft text-warn' : 'bg-bad-soft text-bad')}>{alert.title}</p>
      ) : res.prompts.length ? (
        <p className="mt-3 rounded-xl bg-accent-soft px-3 py-2 text-[13px] font-semibold text-accent-ink">Check-in due: {res.prompts.length} area{res.prompts.length === 1 ? '' : 's'}</p>
      ) : null}
      {loaded ? null : <p className="mt-3 text-[13px] text-text-2">After your first workout, this shows how much each joint area has done.</p>}
      <ul className={cx('mt-3 grid grid-cols-2 gap-x-3 gap-y-2 min-[430px]:grid-cols-4', !loaded && 'hidden')}>
        {SHOW.map((id) => {
          const a = areas.find((x) => x.group.id === id)
          const lbl = a ? areaStatusLabel(a.status) : { text: 'No data', tone: 'neutral' as const }
          return (
            <li key={id} className="min-w-0">
              <span className="flex items-center gap-1 text-[13px] font-semibold"><span className={cx('size-2 shrink-0 rounded-full', DOT[lbl.tone])} aria-hidden />{SHORT[id]}</span>
              <span className="block pl-3 text-[12px] leading-tight text-text-2">{lbl.text}</span>
            </li>
          )
        })}
      </ul>
    </Link>
  )
}

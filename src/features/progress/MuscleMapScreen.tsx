import { Link } from '../../app/router'
import { Icon } from '../../ui/Icon'
import { PageHeader } from '../../ui/primitives'
import { BodyMapPanel } from '../body/BodyMapPanel'

export function MuscleMapScreen() {
  return (
    <div className="mx-auto max-w-5xl px-4 pb-10">
      <PageHeader
        title="Muscle map"
        actions={
          <Link
            to={{ name: 'progress' }}
            className="inline-flex min-h-11 items-center gap-1 text-[14px] font-semibold text-accent-ink"
          >
            <Icon name="chevronLeft" size={18} />
            Overview
          </Link>
        }
      />
      <BodyMapPanel defaultMode="balance" modes={['heat', 'balance']} />
      <Link to={{ name: 'strength-balance' }} className="card mt-4 flex min-h-14 items-center gap-3 p-3.5">
        <Icon name="scale" size={21} className="shrink-0 text-accent-ink" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Strength balance</span>
          <span className="block text-[13px] text-text-2">Compare your lifts with each other, and left with right.</span>
        </span>
        <Icon name="chevronRight" size={18} className="shrink-0 text-text-3" />
      </Link>
    </div>
  )
}

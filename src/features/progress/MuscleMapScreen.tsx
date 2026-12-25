import { Link } from '../../app/router'
import { Icon } from '../../ui/Icon'
import { PageHeader } from '../../ui/primitives'
import { BodyMapPanel } from '../body/BodyMapPanel'
import { SidesCard } from './SidesCard'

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
      <SidesCard />
    </div>
  )
}

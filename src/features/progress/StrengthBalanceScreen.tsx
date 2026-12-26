import { back } from '../../app/router'
import { PageHeader } from '../../ui/primitives'
import { BackButton } from '../settings/SettingsPage'
import { LiftBalance } from './LiftBalance'
import { SidesCard } from './SidesCard'

/** Weak spots that no trend shows: lift against lift, and left against right. */
export function StrengthBalanceScreen() {
  return (
    <div className="mx-auto max-w-5xl px-4 pb-10">
      <PageHeader
        title="Strength balance"
        subtitle="How your lifts compare with each other, and your left with your right."
        back={<BackButton label="Progress" onClick={() => back({ name: 'progress' })} />}
      />
      <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-6">
        <div><LiftBalance /></div>
        <div><SidesCard /></div>
      </div>
    </div>
  )
}

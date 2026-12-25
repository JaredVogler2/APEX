import { useProfile } from '../../app/db-context'
import { back } from '../../app/router'
import { useDashboard } from '../../app/useDashboard'
import { PageHeader, Skeleton } from '../../ui/primitives'
import { BackButton } from '../settings/SettingsPage'
import { GoalTrainingPriorities } from './GoalTrainingPriorities'

/** The evidence behind a weak link, a check to settle it, and a four-week focus with a before and after. */
export function WeakLinksScreen() {
  const profile = useProfile()
  const dash = useDashboard()
  return (
    <div className="mx-auto max-w-3xl px-4 pb-10">
      <PageHeader
        title="Weak links"
        subtitle="What may hold a lift back, how sure that is, and one focus at a time to work on it."
        back={<BackButton label="Progress" onClick={() => back({ name: 'progress' })} />}
      />
      {dash ? <GoalTrainingPriorities dash={dash} unit={profile?.unitSystem ?? 'lb'} openInvestigation /> : <Skeleton className="mt-3 h-64" />}
    </div>
  )
}

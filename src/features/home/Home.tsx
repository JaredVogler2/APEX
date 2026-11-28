import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile, useSetting } from '../../app/db-context'
import { useNow } from '../../app/useNow'
import { Link, navigate } from '../../app/router'
import { listGoals } from '../../data/repositories/profile'
import { SETTINGS } from '../../data/settings'
import { formatLocalDate, localDateOf, systemClock } from '../../domain/time/time'
import { formatMass } from '../../domain/units/mass'
import { Button } from '../../ui/Button'
import { Banner, Card, PageHeader, SectionTitle } from '../../ui/primitives'

export function Home() {
  const { db } = useDb()
  const profile = useProfile()
  const goals = useLiveQuery(() => listGoals(db), [db])
  const [lastExportAt] = useSetting(SETTINGS.lastExportAt)
  const now = useNow(60_000)
  const today = localDateOf(now, systemClock.timeZone())
  const unit = profile?.unitSystem ?? 'lb'
  const exportOverdue = !lastExportAt || now - lastExportAt > 14 * 86_400_000
  return (
    <div className="mx-auto max-w-xl px-4 pb-10">
      <PageHeader title="Today" subtitle={formatLocalDate(today, { withYear: true })} />
      <Card className="mt-2">
        <p className="text-[13px] font-semibold uppercase tracking-wide text-text-2">
          Next session
        </p>
        <p className="mt-1 text-[22px] font-bold">
          {profile?.sessionMinutes ?? 50} minutes, all-inclusive
        </p>
        <p className="mt-1 text-[15px] text-text-2">
          Warm-up, setup, rest and transitions are part of the plan.
        </p>
        <div className="mt-4">
          <Button
            variant="primary"
            size="xl"
            block
            icon="play"
            onClick={() => navigate({ name: 'train' })}
          >
            Start training
          </Button>
        </div>
      </Card>
      <SectionTitle>Goals</SectionTitle>
      <div className="space-y-3">
        {(goals ?? []).map((g) => (
          <Card key={g.id}>
            <div className="flex items-baseline justify-between">
              <p className="font-semibold">{g.title}</p>
              <p className="num text-[15px] text-text-2">
                {formatMass(g.targetKg, unit, { entered: g.entered })}
              </p>
            </div>
            <p className="mt-1 text-[14px] text-text-2">
              No verified singles logged yet. Heavy singles you confirm will count here.
            </p>
          </Card>
        ))}
        {goals && goals.length === 0 ? (
          <Card>
            <p className="text-[15px] text-text-2">
              No goals set.{' '}
              <Link
                to={{ name: 'settings-section', section: 'goals' }}
                className="font-semibold text-accent-ink underline"
              >
                Add a goal
              </Link>{' '}
              or just train.
            </p>
          </Card>
        ) : null}
      </div>
      {exportOverdue ? (
        <div className="mt-6">
          <Banner
            tone="warn"
            title={lastExportAt ? 'Back up your training' : 'Make your first backup'}
            action={
              <Button
                size="sm"
                variant="secondary"
                onClick={() => navigate({ name: 'settings-section', section: 'data' })}
              >
                Back up now
              </Button>
            }
          >
            Your data lives only in this browser. An encrypted backup protects it if the browser
            clears storage.
          </Banner>
        </div>
      ) : null}
    </div>
  )
}

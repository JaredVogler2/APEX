import { useProfile } from '../../app/db-context'
import { navigate } from '../../app/router'
import { useDashboard } from '../../app/useDashboard'
import { deterministicInsights, type Insight } from '../../domain/coach/insights'
import { Button } from '../../ui/Button'
import { Icon, type IconName } from '../../ui/Icon'
import { Card, PageHeader, SectionTitle, Skeleton } from '../../ui/primitives'
import { AiStatusCard } from './AiStatusCard'

const KIND_ICON: Record<Insight['kind'], IconName> = {
  start: 'play',
  goal: 'target',
  trend: 'trendingUp',
  data: 'database',
  consistency: 'calendarDays',
  body: 'scale',
  plan: 'route',
}

export function CoachScreen() {
  const profile = useProfile()
  const dash = useDashboard()
  const insights = dash
    ? deterministicInsights(dash, {
        unit: profile?.unitSystem ?? 'lb',
        daysPerWeek: profile?.trainingDaysPerWeek ?? null,
      })
    : null
  return (
    <div className="mx-auto max-w-3xl px-4 pb-10">
      <PageHeader
        title="Coach"
        subtitle="Insights computed on this device from your logs — no AI or network needed."
      />
      <SectionTitle>Insights</SectionTitle>
      {!insights ? (
        <div className="space-y-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : (
        <div className="space-y-3">
          {insights.map((i) => (
            <Card key={i.id}>
              <div className="flex gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-ink">
                  <Icon name={KIND_ICON[i.kind]} size={20} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{i.title}</p>
                  <p className="mt-0.5 text-[14px] text-text-2">{i.body}</p>
                  {i.evidence.length ? (
                    <p className="mt-1 text-[12px] text-text-3">
                      Based on {i.evidence.length} logged record{i.evidence.length === 1 ? '' : 's'}
                    </p>
                  ) : null}
                  {i.action ? (
                    <div className="mt-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          const a = i.action!
                          if (a.route === 'lift')
                            navigate({ name: 'lift', key: a.liftKey ?? 'bench' })
                          else if (a.route === 'goals')
                            navigate({ name: 'settings-section', section: 'goals' })
                          else if (a.route === 'train') navigate({ name: 'train' })
                          else if (a.route === 'body') navigate({ name: 'body' })
                          else navigate({ name: 'progress' })
                        }}
                      >
                        {i.action.label}
                      </Button>
                    </div>
                  ) : null}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      <SectionTitle>AI</SectionTitle>
      <AiStatusCard />
    </div>
  )
}

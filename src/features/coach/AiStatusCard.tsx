import { connectionLabel, modelSummary } from '../../ai/readiness'
import { useAiReadiness } from '../../app/useAi'
import { navigate } from '../../app/router'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Badge, Card } from '../../ui/primitives'

/** Shows whether the optional AI connection is set up. Never sends anything. */
export function AiStatusCard() {
  const { config, status } = useAiReadiness()
  if (!config || !status) return null
  const open = () => navigate({ name: 'settings-section', section: 'ai' })
  return (
    <Card className="flex items-start gap-3" data-testid="ai-status-card">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-surface-2 text-text-2">
        <Icon name="bot" size={20} />
      </span>
      <div className="min-w-0 flex-1">
        {config.enabled ? (
          <>
            <p className="flex flex-wrap items-center gap-2 font-semibold">
              AI connection <Badge tone={status.ready ? 'good' : 'warn'}>{status.label}</Badge>
            </p>
            <p className="mt-0.5 text-[14px] text-text-2">
              {connectionLabel(config)} · {modelSummary(config)}. Only the data you allowed is sent,
              only when you ask.
            </p>
          </>
        ) : (
          <>
            <p className="font-semibold">Optional AI coach</p>
            <p className="mt-0.5 text-[14px] text-text-2">
              Off. Connect your own gateway, key or local model if you want AI suggestions —
              everything on this page works without it.
            </p>
          </>
        )}
        <div className="mt-2">
          <Button size="sm" variant="secondary" onClick={open}>
            {config.enabled ? 'AI settings' : 'Set up'}
          </Button>
        </div>
      </div>
    </Card>
  )
}

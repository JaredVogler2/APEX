import { connectionLabel } from '../../../ai/readiness'
import { useAiReadiness, useMonthUsage } from '../../../app/useAi'
import { Badge, Card, Skeleton, Toggle } from '../../../ui/primitives'
import { SettingsPage } from '../SettingsPage'
import { AiBudget } from './AiBudget'
import { AiConnection } from './AiConnection'
import { AiCredential } from './AiCredential'
import { AiModel, AiTest } from './AiModel'
import { AiSafety } from './AiSafety'
import { AiSharing } from './AiSharing'
import { useAiSave } from './shared'

export function SettingsAi() {
  const { config, vault, status } = useAiReadiness()
  const usage = useMonthUsage()
  const save = useAiSave()
  if (!config)
    return (
      <SettingsPage title="AI coach">
        <Skeleton className="h-32" />
      </SettingsPage>
    )
  return (
    <SettingsPage title="AI coach" subtitle="Optional. Everything else in APEX works without it.">
      <Card className="space-y-2">
        <Toggle
          checked={config.enabled}
          onChange={(v) => void save({ enabled: v })}
          label="Use an AI coach"
          description="Off by default. When on, APEX sends only what you allow, only when you ask, straight to the connection you choose."
        />
        {config.enabled && status ? (
          <div className="flex flex-wrap items-center gap-2 text-[14px]" data-testid="ai-status">
            <Badge tone={status.ready ? 'good' : 'warn'}>{status.label}</Badge>
            <span className="text-text-2">
              {connectionLabel(config)} · {config.model}
            </span>
          </div>
        ) : null}
      </Card>
      {config.enabled ? (
        <>
          <AiConnection config={config} />
          <AiCredential config={config} state={vault} />
          <AiModel config={config} />
          <AiTest config={config} status={status} />
          <AiSharing config={config} origin={status?.origin ?? null} />
          <AiBudget config={config} usage={usage} />
        </>
      ) : null}
      <AiSafety />
    </SettingsPage>
  )
}

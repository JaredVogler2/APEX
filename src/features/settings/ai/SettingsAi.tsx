import type { ReactNode } from 'react'
import { connectionLabel, modelSummary } from '../../../ai/readiness'
import { useAiReadiness, useMonthUsage } from '../../../app/useAi'
import { Badge, Card, Skeleton, Toggle } from '../../../ui/primitives'
import { SettingsPage } from '../SettingsPage'
import { AiBudget } from './AiBudget'
import { AI_SECTION_IDS, AiChecklist } from './AiChecklist'
import { AiConnection } from './AiConnection'
import { AiCredential } from './AiCredential'
import { AiModel, AiTest } from './AiModel'
import { AiSafety } from './AiSafety'
import { AiSharing } from './AiSharing'
import { useAiSave } from './shared'

/** A scroll/focus target for the setup checklist. */
function Section({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div id={id} tabIndex={-1} className="scroll-mt-4 outline-none">
      {children}
    </div>
  )
}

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
              {connectionLabel(config)} · {modelSummary(config)}
            </span>
          </div>
        ) : null}
      </Card>
      {config.enabled ? (
        <>
          {status ? (
            <div className="mt-3">
              <AiChecklist config={config} status={status} />
            </div>
          ) : null}
          <Section id={AI_SECTION_IDS.connection}>
            <AiConnection config={config} />
          </Section>
          <Section id={AI_SECTION_IDS.credential}>
            <AiCredential config={config} state={vault} />
          </Section>
          <Section id={AI_SECTION_IDS.model}>
            <AiModel config={config} />
          </Section>
          <Section id={AI_SECTION_IDS.test}>
            <AiTest config={config} status={status} />
          </Section>
          <Section id={AI_SECTION_IDS.sharing}>
            <AiSharing config={config} origin={status?.origin ?? null} />
          </Section>
          <Section id={AI_SECTION_IDS.budget}>
            <AiBudget config={config} usage={usage} />
          </Section>
        </>
      ) : null}
      <AiSafety />
    </SettingsPage>
  )
}

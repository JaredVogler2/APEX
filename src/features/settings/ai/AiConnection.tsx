import { useEffect, useId, useState } from 'react'
import { ANTHROPIC_API_ORIGIN, checkEndpoint, deploymentAllowlist } from '../../../ai/origins'
import { DEFAULT_ANTHROPIC_MODEL } from '../../../ai/routing'
import { AnthropicWorkspaceIdSchema, type AiConfig } from '../../../ai/store'
import { Button } from '../../../ui/Button'
import { Icon, type IconName } from '../../../ui/Icon'
import { Banner, Card, Field, SectionTitle, TextInput } from '../../../ui/primitives'
import { Sheet } from '../../../ui/Sheet'
import { cx } from '../../../ui/cx'
import { endpointCtx, useAiSave } from './shared'

type Kind = 'gateway' | 'local' | 'openai-gateway' | 'direct'

const KINDS: { kind: Kind; icon: IconName; title: string; body: string }[] = [
  {
    kind: 'gateway',
    icon: 'server',
    title: 'Your gateway (recommended)',
    body: 'A small server you run keeps the Anthropic key. APEX gets a separate token you can revoke.',
  },
  {
    kind: 'local',
    icon: 'monitor',
    title: 'Model on this computer',
    body: 'An OpenAI-compatible local server such as Ollama or LM Studio. Nothing leaves this computer.',
  },
  {
    kind: 'openai-gateway',
    icon: 'globe',
    title: 'OpenAI-compatible gateway',
    body: 'Your gateway in front of another provider. Provider keys stay on the gateway.',
  },
  {
    kind: 'direct',
    icon: 'shieldExclamationPoint',
    title: 'Direct to Anthropic (advanced)',
    body: 'This browser calls Anthropic with your API key. You must accept the risks first.',
  },
]

export function kindOf(c: AiConfig): Kind {
  if (c.mode === 'direct') return 'direct'
  if (c.mode === 'loopback') return 'local'
  return c.provider === 'anthropic' ? 'gateway' : 'openai-gateway'
}

function patchFor(kind: Kind, c: AiConfig): Partial<AiConfig> {
  const toAnthropic = {
    provider: 'anthropic' as const,
    model: c.provider === 'anthropic' ? c.model : DEFAULT_ANTHROPIC_MODEL,
  }
  const toCompat = {
    provider: 'openai-compatible' as const,
    model: c.provider === 'openai-compatible' ? c.model : 'llama3.1',
  }
  switch (kind) {
    case 'gateway':
      return { ...toAnthropic, mode: 'gateway', endpoint: c.mode === 'gateway' ? c.endpoint : '' }
    case 'direct':
      return { ...toAnthropic, mode: 'direct', endpoint: '' }
    case 'local':
      return { ...toCompat, mode: 'loopback', endpoint: c.mode === 'loopback' ? c.endpoint : '' }
    case 'openai-gateway':
      return { ...toCompat, mode: 'gateway', endpoint: c.mode === 'gateway' ? c.endpoint : '' }
  }
}

export function AiConnection({ config }: { config: AiConfig }) {
  const save = useAiSave()
  const [askDirect, setAskDirect] = useState(false)
  const current = kindOf(config)
  const titleId = useId()

  const choose = (kind: Kind) => {
    if (kind === current) return
    if (kind === 'direct' && !config.directAcknowledgedAt) {
      setAskDirect(true)
      return
    }
    void save(patchFor(kind, config))
  }

  return (
    <>
      <SectionTitle id={titleId}>Connection</SectionTitle>
      <div role="radiogroup" aria-labelledby={titleId} className="space-y-2">
        {KINDS.map((k) => {
          const active = k.kind === current
          return (
            <button
              key={k.kind}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => choose(k.kind)}
              className={cx(
                'flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left transition-colors',
                active ? 'border-info bg-info-soft' : 'border-line bg-surface hover:bg-surface-2',
              )}
            >
              <span className={cx('mt-0.5 shrink-0', active ? 'text-info' : 'text-text-2')}>
                <Icon name={k.icon} size={22} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">{k.title}</span>
                <span className="block text-[13px] text-text-2">{k.body}</span>
              </span>
              {active ? (
                <Icon name="circleCheck" size={20} className="mt-0.5 shrink-0 text-info" />
              ) : null}
            </button>
          )
        })}
      </div>
      {config.mode === 'direct' ? (
        <DirectDetails config={config} />
      ) : (
        <EndpointField config={config} />
      )}
      <DirectRiskSheet
        open={askDirect}
        onCancel={() => setAskDirect(false)}
        onAccept={async () => {
          setAskDirect(false)
          await save({ ...patchFor('direct', config), directAcknowledgedAt: Date.now() })
        }}
      />
    </>
  )
}

function EndpointField({ config }: { config: AiConfig }) {
  const save = useAiSave()
  const [text, setText] = useState(config.endpoint)
  useEffect(() => setText(config.endpoint), [config.endpoint, config.mode])
  const local = config.mode === 'loopback'
  const check = text.trim()
    ? checkEndpoint(text, config.mode, config.provider, endpointCtx())
    : null
  const saved = checkEndpoint(config.endpoint, config.mode, config.provider, endpointCtx())
  const allow = deploymentAllowlist().filter(
    (o) =>
      (local ? o.startsWith('http://') : o.startsWith('https://')) && o !== ANTHROPIC_API_ORIGIN,
  )
  const dirty = text.trim() !== config.endpoint
  const id = useId()
  return (
    <Card className="mt-3 space-y-3">
      <Field
        label={local ? 'Local server address' : 'Gateway address'}
        htmlFor={id}
        error={check && !check.ok ? check.message : undefined}
        hint={
          local
            ? 'Include the API path, e.g. http://localhost:11434/v1 for Ollama.'
            : config.provider === 'anthropic'
              ? 'Your gateway’s base URL. APEX appends /v1/messages.'
              : 'Include the API path, e.g. https://ai.example.com/v1.'
        }
      >
        <TextInput
          id={id}
          type="url"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={local ? 'http://localhost:11434/v1' : 'https://ai.example.com/apex'}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
      {check && !check.ok && check.fix ? (
        <Banner tone="warn" title="Needs a redeploy to allow it">
          {check.fix}
        </Banner>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          size="sm"
          disabled={!dirty || !check?.ok}
          onClick={() => void save({ endpoint: text.trim().replace(/\/+$/, '') })}
        >
          Save address
        </Button>
        {saved.ok ? (
          <span className="text-[13px] text-text-2">
            Requests go from this device straight to{' '}
            <strong className="text-text">{saved.origin}</strong>.
          </span>
        ) : null}
      </div>
      <p className="text-[13px] text-text-2">
        {allow.length
          ? `This deployment allows: ${allow.join(', ')}.`
          : local
            ? 'This deployment allows no local addresses yet. Self-hosters add one to loopbackConnectSrc in deploy/csp.json and redeploy.'
            : 'This deployment allows no gateway addresses yet. Whoever deploys APEX adds yours to connectSrc in deploy/csp.json and redeploys.'}
      </p>
    </Card>
  )
}

function DirectDetails({ config }: { config: AiConfig }) {
  const save = useAiSave()
  const check = checkEndpoint('', 'direct', 'anthropic', endpointCtx())
  return (
    <Card className="mt-3 space-y-2">
      <p className="text-[15px]">
        Requests go from this browser straight to <strong>{ANTHROPIC_API_ORIGIN}</strong> — never
        through the APEX website.
      </p>
      {!check.ok ? <Banner tone="warn">{check.message}</Banner> : null}
      <p className="text-[13px] text-text-2">
        Use a dedicated key in a separate workspace with a low spend limit. Revoke it any time at
        console.anthropic.com → Settings → API keys; it stops working immediately.
      </p>
      <details className="border-t border-line" open={Boolean(config.anthropicWorkspaceId)}>
        <summary className="min-h-11 cursor-pointer py-2.5 text-[14px] font-semibold">
          Workspace settings (optional)
        </summary>
        <WorkspaceField
          key={config.anthropicWorkspaceId}
          savedWorkspace={config.anthropicWorkspaceId}
        />
      </details>
      {config.directAcknowledgedAt ? (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => void save({ directAcknowledgedAt: null, ...patchFor('gateway', config) })}
        >
          Withdraw acknowledgement and switch to a gateway
        </Button>
      ) : null}
    </Card>
  )
}

function WorkspaceField({ savedWorkspace }: { savedWorkspace: string | null }) {
  const save = useAiSave()
  const id = useId()
  const [text, setText] = useState(savedWorkspace ?? '')
  const workspace = text.trim() || null
  const invalid = workspace !== null && !AnthropicWorkspaceIdSchema.safeParse(workspace).success
  const canSave = !invalid && workspace !== savedWorkspace

  return (
    <form
      className="space-y-2 pb-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (canSave) void save({ anthropicWorkspaceId: workspace, lastTest: null })
      }}
    >
      <Field
        label="Anthropic workspace ID (optional)"
        htmlFor={id}
        hint="For a key created without a workspace, use the ID of the workspace you want to use."
        error={invalid ? 'Enter a workspace ID that starts with “wrkspc_”.' : undefined}
      >
        <TextInput
          id={id}
          aria-invalid={invalid || undefined}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={!canSave}>
          Save workspace
        </Button>
        <a
          href="https://platform.claude.com/settings/workspaces"
          rel="noreferrer"
          target="_blank"
          className="min-h-11 content-center text-[13px] font-medium text-accent underline"
        >
          Find your workspace ID
        </a>
      </div>
    </form>
  )
}

const RISKS = [
  'Anything that can run script in this page — a malicious browser extension, a cross-site scripting bug, or a compromised APEX deployment — can read and use the key while it is unlocked.',
  'Anthropic’s own SDK blocks browser use by default because it can expose your key; this mode turns that safeguard off. A gateway avoids the problem.',
  'Saving the key encrypted protects the stored copy, not the running app.',
  'Anyone using this browser profile while the key is unlocked can spend on it.',
]

function DirectRiskSheet({
  open,
  onCancel,
  onAccept,
}: {
  open: boolean
  onCancel: () => void
  onAccept: () => void
}) {
  const [ok, setOk] = useState(false)
  useEffect(() => {
    if (!open) setOk(false)
  }, [open])
  return (
    <Sheet open={open} onClose={onCancel} title="Direct connection risks">
      <div className="space-y-3 text-[15px]">
        <p className="text-text-2">
          Your API key would be sent from this browser to{' '}
          <strong className="text-text">{ANTHROPIC_API_ORIGIN}</strong>, using Anthropic’s
          documented browser-access option.
        </p>
        <ul className="list-disc space-y-1.5 pl-5 text-text-2">
          {RISKS.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        <p className="text-text-2">
          Use a dedicated key with a low spend limit, and revoke it at console.anthropic.com →
          Settings → API keys if anything looks wrong.
        </p>
        <label className="flex min-h-12 items-center gap-3 rounded-2xl bg-surface-2 px-3">
          <input
            type="checkbox"
            className="size-5"
            checked={ok}
            onChange={(e) => setOk(e.target.checked)}
          />
          <span className="font-semibold">I understand and accept these risks</span>
        </label>
        <div className="flex flex-col gap-2 pt-1">
          <Button variant="primary" size="lg" disabled={!ok} onClick={onAccept}>
            Use direct connection
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
    </Sheet>
  )
}

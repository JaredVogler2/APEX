/**
 * The AI request pipeline. Order matters and every gate runs before anything leaves the device:
 * enabled → endpoint allowed by this deployment → (direct mode) risks acknowledged → data-category
 * consent → credential unlocked for that origin → price known → budget (worst case) → send.
 * Requests are only ever started by an explicit user action; identical in-flight requests are
 * shared, and every call can be cancelled. Usage (tokens, estimated cost — never content) is
 * recorded locally.
 */
import type { z } from 'zod'
import {
  checkBudget,
  costUsd,
  estimateTokens,
  priceFor,
  worstCaseUsd,
  type ModelPrice,
} from './budget'
import { capabilitiesFor } from './capabilities'
import { assertEgressAllowed, DATA_HANDLING_INSTRUCTION, type ContextFragment } from './consent'
import { carriesData, estimateRequestTokens, fragmentsOf } from './messages'
import { AiError, asAiError } from './errors'
import { appOrigin, checkEndpoint, deploymentAllowlist } from './origins'
import { modelForTier, route } from './routing'
import { loadAiConfig, monthUsage, recordUsage, type AiConfig, type UsageEntry } from './store'
import type {
  AdapterResult,
  AiMessage,
  AiUsage,
  ConnectionMode,
  Depth,
  Effort,
  ModelOption,
  ProviderAdapter,
  ProviderKind,
  Tier,
  ToolSpec,
} from './types'
import { vault, type CredentialVault } from './vault'

export interface AdapterConfig {
  provider: ProviderKind
  mode: ConnectionMode
  baseUrl: string
  origin: string
  secret: () => string | null
  fallbacks: boolean
  workspaceId?: string | null
}

export interface AiDeps {
  loadConfig: () => Promise<AiConfig>
  vault: CredentialVault
  createAdapter: (c: AdapterConfig) => Promise<ProviderAdapter>
  record: (e: Omit<UsageEntry, 'id' | 'month'>) => Promise<unknown>
  monthSpend: (now: number) => Promise<number>
  now: () => number
  allowlist: () => readonly string[]
  appOrigin: () => string | null
}

export async function createAdapterFor(c: AdapterConfig): Promise<ProviderAdapter> {
  if (c.provider === 'anthropic') {
    if (c.mode === 'loopback')
      throw new AiError('origin', { detail: 'Anthropic has no local mode.' })
    const { createAnthropicAdapter } = await import('./adapters/anthropic')
    return createAnthropicAdapter({
      mode: c.mode,
      baseUrl: c.baseUrl,
      origin: c.origin,
      secret: () => c.secret() ?? '',
      fallbacks: c.fallbacks,
      workspaceId: c.workspaceId,
    })
  }
  if (c.mode === 'direct')
    throw new AiError('origin', {
      detail: 'Direct browser connections are only offered for Anthropic.',
    })
  const { createOpenAiCompatibleAdapter } = await import('./adapters/openaiCompatible')
  return createOpenAiCompatibleAdapter({
    mode: c.mode,
    baseUrl: c.baseUrl,
    origin: c.origin,
    secret: c.secret,
  })
}

export function defaultDeps(): AiDeps {
  return {
    loadConfig: () => loadAiConfig(),
    vault: vault(),
    createAdapter: createAdapterFor,
    record: (e) => recordUsage(e),
    monthSpend: async (now) => (await monthUsage(now)).usd,
    now: () => Date.now(),
    allowlist: deploymentAllowlist,
    appOrigin,
  }
}

/** Spend since this app session started, plus worst-case reservations for calls in flight. */
const session = { usd: 0, reservedUsd: 0 }
export function sessionSpend(): { usd: number; reservedUsd: number } {
  return { ...session }
}
/** Test helper. */
export function resetSessionSpend(): void {
  session.usd = 0
  session.reservedUsd = 0
}

const inflight = new Map<string, Promise<AiRunResult<unknown>>>()

export interface RunRequest<T> {
  /** Short label stored in the usage log, e.g. "coach", "connection-test". Never content. */
  purpose: string
  tier: Tier
  /** Task instructions (system prompt). The data-handling rule is appended automatically. */
  instructions: string
  /** Simple form: the athlete's question, with optional history and tagged data fragments. */
  question?: string
  history?: AiMessage[]
  /** Athlete data, each fragment tagged with its consent category. */
  fragments?: ContextFragment[]
  /**
   * Full conversation (tool loops). Used instead of question/history/fragments. Every `data` and
   * `tool-result` part is consent-checked at egress like any other fragment.
   */
  messages?: AiMessage[]
  /** Native tools for this call (ignored by adapters without native tool use). */
  tools?: ToolSpec[]
  schema?: z.ZodType<T>
  /** Calls a bounded tool loop still plans to make (all must fit the budget). */
  plannedCalls?: number
  maxOutputTokens?: number
  effort?: Effort
  signal?: AbortSignal
  onText?: (delta: string) => void
}

export interface AiRunResult<T> extends AdapterResult<T> {
  costUsd: number | null
  worstCaseUsd: number
  latencyMs: number
  depth: Depth
}

interface Target {
  origin: string
  baseUrl: string
}

export function resolveTarget(
  config: AiConfig,
  deps: Pick<AiDeps, 'allowlist' | 'appOrigin'>,
): Target {
  const check = checkEndpoint(config.endpoint, config.mode, config.provider, {
    allowlist: deps.allowlist(),
    appOrigin: deps.appOrigin(),
  })
  if (!check.ok) throw new AiError('origin', { detail: check.message, hint: check.fix })
  return { origin: check.origin, baseUrl: check.baseUrl }
}

function adapterConfig(config: AiConfig, target: Target, v: CredentialVault): AdapterConfig {
  return {
    provider: config.provider,
    mode: config.mode,
    baseUrl: target.baseUrl,
    origin: target.origin,
    // Local servers may run without a token; everything else requires the unlocked credential.
    secret: () =>
      config.mode === 'loopback' && v.getState().state === 'empty' ? null : v.reveal(target.origin),
    fallbacks: config.provider === 'anthropic' && config.fallbacks,
    workspaceId: config.mode === 'direct' ? config.anthropicWorkspaceId : null,
  }
}

export async function runAi<T>(
  req: RunRequest<T>,
  deps: AiDeps = defaultDeps(),
): Promise<AiRunResult<T>> {
  const config = await deps.loadConfig()
  if (!config.enabled) throw new AiError('disabled')
  const target = resolveTarget(config, deps)
  if (config.mode === 'direct' && !config.directAcknowledgedAt)
    throw new AiError('not-configured', {
      detail: 'Acknowledge the direct-connection risks first.',
    })
  const fragments = req.fragments ?? []
  const messages: AiMessage[] = req.messages ?? [
    ...(req.history ?? []),
    {
      role: 'user',
      content: fragments.length
        ? [
            ...fragments.map((fragment) => ({ type: 'data' as const, fragment })),
            { type: 'text' as const, text: req.question ?? '' },
          ]
        : (req.question ?? ''),
    },
  ]
  // Consent at egress: every piece of athlete data in the conversation, including tool results.
  assertEgressAllowed(fragmentsOf(messages), config.consent)
  await deps.vault.init()
  deps.vault.setAutoLockMinutes(config.autoLockMinutes)
  const ac = adapterConfig(config, target, deps.vault)
  ac.secret() // locked / missing / bound to another origin → fails here, before any network work

  const r = route(req.tier, config.depth, config.limits.maxOutputTokens)
  const maxOutputTokens = Math.min(
    req.maxOutputTokens ?? r.maxOutputTokens,
    config.limits.maxOutputTokens,
  )
  // The data-handling rule is added whenever any message carries athlete data.
  const system = carriesData(messages)
    ? `${req.instructions}\n\n${DATA_HANDLING_INSTRUCTION}`
    : req.instructions
  const tools = capabilitiesFor(config.provider).toolCalls ? req.tools : undefined

  const model = modelForTier(config, req.tier)
  const price = priceFor(model, config.customPrice, config.mode)
  if (!price) throw new AiError('pricing-unknown')
  const inputTokens = estimateRequestTokens(system, messages, tools)
  const perCall = worstCaseUsd(price, inputTokens, maxOutputTokens)
  const verdict = checkBudget(
    config.limits,
    {
      sessionUsd: session.usd,
      monthUsd: await deps.monthSpend(deps.now()),
      reservedUsd: session.reservedUsd,
    },
    perCall,
    req.plannedCalls ?? 1,
  )
  if (!verdict.ok) throw new AiError('budget', { detail: verdict.message })

  const effort = req.effort ?? r.effort
  const key = JSON.stringify([
    config.provider,
    config.mode,
    target.baseUrl,
    ac.workspaceId,
    model,
    req.purpose,
    system,
    messages,
    maxOutputTokens,
    effort,
    Boolean(req.schema),
    tools?.map((t) => t.name) ?? [],
  ])
  const existing = inflight.get(key)
  if (existing) return existing as Promise<AiRunResult<T>>

  session.reservedUsd += perCall
  const started = deps.now()
  let sent = false
  let streamedChars = 0
  const record = async (e: Omit<UsageEntry, 'id' | 'month'>) => {
    try {
      await deps.record(e)
    } catch {
      /* the usage log is best-effort; never mask the request outcome */
    }
  }

  const run = (async (): Promise<AiRunResult<T>> => {
    try {
      if (req.signal?.aborted) throw new AiError('aborted')
      const adapter = await deps.createAdapter(ac)
      sent = true
      const res = await adapter.send<T>({
        model,
        system,
        messages,
        maxOutputTokens,
        effort: adapter.capabilities.effort ? effort : undefined,
        schema: req.schema,
        tools: adapter.capabilities.toolCalls ? tools : undefined,
        signal: req.signal,
        onText: (d) => {
          streamedChars += d.length
          req.onText?.(d)
        },
      })
      const servedPrice: ModelPrice = priceFor(res.model, config.customPrice, config.mode) ?? price
      const usage = res.usage
      const cost = usage
        ? costUsd(servedPrice, usage)
        : worstCaseUsd(servedPrice, inputTokens, estimateTokens('x'.repeat(res.text.length)))
      await record({
        at: started,
        purpose: req.purpose,
        provider: config.provider,
        model: res.model,
        inputTokens: usage?.inputTokens ?? inputTokens,
        outputTokens: usage?.outputTokens ?? estimateTokens(res.text),
        cacheReadTokens: usage?.cacheReadTokens ?? 0,
        cacheWriteTokens: usage?.cacheWriteTokens ?? 0,
        costUsd: cost,
        estimated: !usage,
        status: 'ok',
        errorKind: null,
      })
      session.usd += cost
      return {
        ...res,
        costUsd: cost,
        worstCaseUsd: perCall,
        latencyMs: deps.now() - started,
        depth: r.depth,
      }
    } catch (e) {
      const err = asAiError(e)
      // A request that fails or is stopped can cost money too. Where the reply broke off, nobody says how much was
      // written, reasoning included, so it counts at its highest possible cost.
      const { billed } = err
      const underWay = billed || streamedChars > 0 || (sent && (err.kind === 'aborted' || err.kind === 'timeout'))
      const usage: AiUsage = billed?.complete
        ? billed.usage
        : { inputTokens: underWay ? inputTokens : 0, cacheReadTokens: 0, cacheWriteTokens: 0, ...billed?.usage, outputTokens: underWay ? maxOutputTokens : 0 }
      const cost = costUsd((billed && priceFor(billed.model, config.customPrice, config.mode)) ?? price, usage)
      await record({
        at: started,
        purpose: req.purpose,
        provider: config.provider,
        model: billed?.model ?? model,
        ...usage,
        costUsd: cost,
        estimated: !billed?.complete,
        status: err.kind === 'aborted' ? 'aborted' : 'error',
        errorKind: err.kind,
      })
      session.usd += cost
      throw err
    } finally {
      session.reservedUsd = Math.max(0, session.reservedUsd - perCall)
      inflight.delete(key)
    }
  })()
  inflight.set(key, run as Promise<AiRunResult<unknown>>)
  return run
}

/** A minimal, explicit request: no athlete data, a few output tokens. */
export function testConnection(
  signal?: AbortSignal,
  deps: AiDeps = defaultDeps(),
): Promise<AiRunResult<null>> {
  return runAi<null>(
    {
      purpose: 'connection-test',
      tier: 'live',
      instructions: 'This is a connectivity check from the APEX training app.',
      question: 'Reply with the single word OK.',
      maxOutputTokens: 64,
      effort: 'low',
      signal,
    },
    deps,
  )
}

/** Lists models through the provider's own models endpoint (free; sends no athlete data). */
export async function listModels(
  signal?: AbortSignal,
  deps: AiDeps = defaultDeps(),
): Promise<ModelOption[]> {
  const config = await deps.loadConfig()
  const target = resolveTarget(config, deps)
  if (config.mode === 'direct' && !config.directAcknowledgedAt)
    throw new AiError('not-configured', {
      detail: 'Acknowledge the direct-connection risks first.',
    })
  await deps.vault.init()
  const ac = adapterConfig(config, target, deps.vault)
  ac.secret()
  const adapter = await deps.createAdapter(ac)
  return adapter.listModels(signal)
}

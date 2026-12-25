import { useId, useRef, useState } from 'react'
import { formatUsd, KNOWN_PRICES, priceFor, PRICING_AS_OF } from '../../../ai/budget'
import { listModels, testConnection } from '../../../ai/client'
import { asAiError, type AiError } from '../../../ai/errors'
import { MODEL_ID_RE } from '../../../ai/origins'
import { ANTHROPIC_MODELS, type Readiness } from '../../../ai/readiness'
import { DEFAULT_ANTHROPIC_MODEL, DEPTH_INFO, RECOMMENDED_TIER_MODELS, TIER_INFO, modelForTier } from '../../../ai/routing'
import { saveAiConfig, type AiConfig } from '../../../ai/store'
import type { Depth, ModelOption } from '../../../ai/types'
import { parseNumber } from '../../../domain/units/number'
import { Button } from '../../../ui/Button'
import {
  Banner,
  Card,
  Chip,
  Field,
  SectionTitle,
  Segmented,
  Select,
  TextInput,
  Toggle,
} from '../../../ui/primitives'
import { cx } from '../../../ui/cx'
import { AiErrorBanner, useAiSave } from './shared'

export function AiModel({ config }: { config: AiConfig }) {
  const save = useAiSave()
  const [models, setModels] = useState<ModelOption[] | null>(null)
  const [listError, setListError] = useState<AiError | null>(null)
  const [listing, setListing] = useState(false)
  const anthropic = config.provider === 'anthropic'
  const known = ANTHROPIC_MODELS.some((m) => m.id === config.model)
  const [custom, setCustom] = useState(anthropic && known ? '' : config.model)
  const customId = useId()
  const customValid = MODEL_ID_RE.test(custom.trim())
  const needsPrice = !priceFor(config.model, null, config.mode)

  return (
    <>
      <SectionTitle>Model</SectionTitle>
      <Card className="space-y-4">
        {anthropic ? (
          <div role="radiogroup" aria-label="Model" className="space-y-1.5">
            {ANTHROPIC_MODELS.map((m) => {
              const active = m.id === config.model
              const p = KNOWN_PRICES[m.id]
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => void save({ model: m.id })}
                  className={cx(
                    'flex min-h-12 w-full items-center gap-3 rounded-2xl border px-3 py-2 text-left',
                    active ? 'border-info bg-info-soft' : 'border-line hover:bg-surface-2',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold">{m.name}</span>
                    <span className="block text-[13px] text-text-2">{m.note}</span>
                  </span>
                  {p ? (
                    <span className="num shrink-0 text-right text-[12px] text-text-2">
                      ${p.input} / ${p.output}
                      <br />
                      per M tokens
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        ) : null}
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (customValid) void save({ model: custom.trim() })
          }}
        >
          <Field
            label={anthropic ? 'Other model ID' : 'Model ID'}
            htmlFor={customId}
            error={
              custom && !customValid ? 'Use the model’s ID exactly, e.g. llama3.1:8b.' : undefined
            }
            hint={
              anthropic
                ? 'For a model not listed. Check it with “Check available models”.'
                : `Current: ${config.model}`
            }
          >
            <TextInput
              id={customId}
              value={custom}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              onChange={(e) => setCustom(e.target.value)}
            />
          </Field>
          <Button type="submit" size="sm" disabled={!customValid || custom.trim() === config.model}>
            Use this model
          </Button>
        </form>
        <div className="space-y-2">
          <Button
            size="sm"
            icon="list"
            loading={listing}
            onClick={async () => {
              setListing(true)
              setListError(null)
              try {
                setModels(await listModels())
              } catch (e) {
                setListError(asAiError(e))
              } finally {
                setListing(false)
              }
            }}
          >
            Check available models
          </Button>
          <p className="text-[13px] text-text-2">
            Asks the provider which models your credential can use. Free; sends no training data.
          </p>
          {listError ? <AiErrorBanner error={listError} /> : null}
          {models ? (
            models.length ? (
              <div className="flex flex-wrap gap-2" aria-label="Available models">
                {models.slice(0, 30).map((m) => (
                  <Chip
                    key={m.id}
                    selected={m.id === config.model}
                    onClick={() => void save({ model: m.id })}
                  >
                    {m.id}
                  </Chip>
                ))}
              </div>
            ) : (
              <p className="text-[13px] text-text-2">No models were listed.</p>
            )
          ) : null}
        </div>
        {needsPrice ? <PriceFields config={config} /> : null}
      </Card>

      {anthropic ? <TierModels config={config} /> : null}

      <SectionTitle>Speed and depth</SectionTitle>
      <Card className="space-y-3">
        <Segmented
          label="Speed and depth"
          value={config.depth}
          onChange={(v: Depth) => void save({ depth: v })}
          options={(['fast', 'balanced', 'deep'] as const).map((d) => ({
            value: d,
            label: DEPTH_INFO[d].label,
          }))}
        />
        <p className="text-[13px] text-text-2">
          {DEPTH_INFO[config.depth].description} Quick in-gym questions always use the fastest
          setting; APEX never escalates past your choice or switches model on its own.
        </p>
        {anthropic ? (
          <Toggle
            checked={config.fallbacks}
            onChange={(v) => void save({ fallbacks: v })}
            label="Retry declined requests on a fallback model"
            description="If the model declines a request, Anthropic re-runs it on another Claude model in the same call, billed at that model’s rates."
          />
        ) : null}
      </Card>
    </>
  )
}

const TIERS = ['live', 'analyst', 'strategist'] as const

/** Optional model overrides per request tier. */
function TierModels({ config }: { config: AiConfig }) {
  const save = useAiSave()
  const ids = useId()
  const custom = TIERS.some((t) => config.tierModels[t] !== null)
  const costSaving =
    !config.fallbacks && TIERS.every((t) => modelForTier(config, t) === RECOMMENDED_TIER_MODELS[t])
  const mainName = ANTHROPIC_MODELS.find((m) => m.id === config.model)?.name ?? config.model
  return (
    <details className="mt-3 rounded-[22px] border border-line bg-surface" open={!costSaving && custom}>
      <summary className="flex min-h-12 cursor-pointer items-center gap-2 px-4 text-[15px] font-semibold">
        <span className="flex-1">Model per question type</span>
        <span className="text-[13px] font-normal text-text-2">{costSaving ? 'Cost-saving' : custom ? 'Custom' : 'Main model'}</span>
      </summary>
      <div className="space-y-3 px-4 pb-4">
        <p className="text-[13px] text-text-2">
          Set a model for each kind of question. Types left unset use your main model ({mainName}).
        </p>
        {TIERS.map((t) => {
          const value = config.tierModels[t] ?? ''
          const p = value ? KNOWN_PRICES[value] : null
          return (
            <Field
              key={t}
              label={TIER_INFO[t].label}
              htmlFor={`${ids}-${t}`}
              hint={`${TIER_INFO[t].description}${p ? ` · $${p.input} / $${p.output} per M tokens` : ''}`}
            >
              <Select
                id={`${ids}-${t}`}
                value={value}
                onChange={(e) =>
                  void save({ tierModels: { ...config.tierModels, [t]: e.target.value || null } })
                }
              >
                <option value="">Main model ({mainName})</option>
                {ANTHROPIC_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </Field>
          )
        })}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            disabled={costSaving}
            onClick={() =>
              void save({
                model: DEFAULT_ANTHROPIC_MODEL,
                tierModels: { live: RECOMMENDED_TIER_MODELS.live, analyst: null, strategist: null },
                fallbacks: false,
              })
            }
          >
            Use cost-saving models
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!custom}
            onClick={() =>
              void save({ tierModels: { live: null, analyst: null, strategist: null } })
            }
          >
            Main model for all
          </Button>
        </div>
        <p className="text-[12px] text-text-3">
          Haiku 5.5 answers quick questions. Sonnet 5.5 handles reviews, projections and plans.
          This preset turns off provider model retries. Prices as of {PRICING_AS_OF}.
        </p>
      </div>
    </details>
  )
}

function PriceFields({ config }: { config: AiConfig }) {
  const [input, setInput] = useState(String(config.customPrice?.input ?? ''))
  const [output, setOutput] = useState(String(config.customPrice?.output ?? ''))
  const a = useId()
  const b = useId()
  const price = (s: string) => {
    const n = parseNumber(s)
    return n !== null && n >= 0 && n <= 1000 ? n : null
  }
  const [perInput, perOutput] = [price(input), price(output)]
  return (
    <div className="space-y-2 rounded-2xl bg-surface-2 p-3">
      <p className="text-[14px] font-semibold">Model prices (USD per million tokens)</p>
      <p className="text-[13px] text-text-2">
        APEX doesn’t know this model’s price. Enter it so your spending limits can be enforced.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Input" htmlFor={a}>
          <TextInput
            id={a}
            inputMode="decimal"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </Field>
        <Field label="Output" htmlFor={b}>
          <TextInput
            id={b}
            inputMode="decimal"
            value={output}
            onChange={(e) => setOutput(e.target.value)}
          />
        </Field>
      </div>
      <Button
        size="sm"
        disabled={perInput === null || perOutput === null}
        onClick={() => {
          if (perInput !== null && perOutput !== null)
            void saveAiConfig({ customPrice: { input: perInput, output: perOutput } })
        }}
      >
        Save prices
      </Button>
    </div>
  )
}

export function AiTest({ config, status }: { config: AiConfig; status: Readiness | null }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<AiError | null>(null)
  const ctrl = useRef<AbortController | null>(null)
  const ready = status?.ready === true
  const last = config.lastTest
  return (
    <>
      <SectionTitle>Test the connection</SectionTitle>
      <Card className="space-y-3">
        <p className="text-[14px] text-text-2">
          Sends one tiny request — “Reply with the single word OK.” — with no training data and at
          most 64 output tokens
          {priceFor(config.model, config.customPrice, config.mode) ? ' (well under $0.01)' : ''}.
          Nothing is sent until you tap.
        </p>
        {!ready && status ? (
          <Banner tone="info">Not ready: {status.label.toLowerCase()}.</Banner>
        ) : null}
        <div className="flex gap-2">
          <Button
            variant="primary"
            icon="send"
            loading={busy}
            disabled={!ready}
            onClick={async () => {
              setBusy(true)
              setError(null)
              ctrl.current = new AbortController()
              try {
                const r = await testConnection(ctrl.current.signal)
                await saveAiConfig({
                  lastTest: {
                    at: Date.now(),
                    ok: true,
                    model: r.model.slice(0, 130),
                    origin: status?.ready ? status.origin : '',
                    message: `Connected · ${r.model} · ${(r.latencyMs / 1000).toFixed(1)} s · ${r.usage ? `${r.usage.inputTokens + r.usage.cacheReadTokens} in / ${r.usage.outputTokens} out tokens` : 'usage not reported'} · ${r.costUsd !== null ? formatUsd(r.costUsd) : 'cost unknown'}`,
                  },
                })
              } catch (e) {
                const err = asAiError(e)
                setError(err)
                await saveAiConfig({
                  lastTest: {
                    at: Date.now(),
                    ok: false,
                    model: config.model,
                    origin: status?.origin ?? '',
                    message: err.title,
                  },
                })
              } finally {
                setBusy(false)
                ctrl.current = null
              }
            }}
          >
            Test connection
          </Button>
          {busy ? (
            <Button variant="ghost" onClick={() => ctrl.current?.abort()}>
              Stop
            </Button>
          ) : null}
        </div>
        {error ? <AiErrorBanner error={error} /> : null}
        {!error && last ? (
          <p
            className={cx('text-[14px] font-medium', last.ok ? 'text-good' : 'text-bad')}
            data-testid="ai-test-result"
          >
            {last.ok ? last.message : `Last test failed: ${last.message}`}
          </p>
        ) : null}
        <p className="text-[12px] text-text-3">
          Prices are list prices as of {PRICING_AS_OF}; your provider’s bill is authoritative.
        </p>
      </Card>
    </>
  )
}

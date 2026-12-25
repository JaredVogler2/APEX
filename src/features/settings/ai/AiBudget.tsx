import { useId, useState } from 'react'
import { formatUsd } from '../../../ai/budget'
import { sessionSpend } from '../../../ai/client'
import { clearUsage, type AiConfig } from '../../../ai/store'
import type { useMonthUsage } from '../../../app/useAi'
import { parseNumber } from '../../../domain/units/number'
import { Button } from '../../../ui/Button'
import { Card, Field, SectionTitle, Segmented, Stat, TextInput } from '../../../ui/primitives'
import { ConfirmSheet } from '../../../ui/Sheet'
import { useAiSave } from './shared'

type Limits = AiConfig['limits']
const FIELDS: {
  key: 'perCallUsd' | 'perSessionUsd' | 'perMonthUsd'
  label: string
  max: number
}[] = [
  { key: 'perCallUsd', label: 'Per request', max: 100 },
  { key: 'perSessionUsd', label: 'Per session', max: 1000 },
  { key: 'perMonthUsd', label: 'Per month', max: 10000 },
]

function LimitField({
  label,
  value,
  max,
  onSave,
}: {
  label: string
  value: number
  max: number
  onSave: (v: number) => void
}) {
  const [text, setText] = useState(value.toFixed(2))
  const id = useId()
  const n = parseNumber(text)
  const ok = n !== null && n >= 0.01 && n <= max
  return (
    <Field
      label={`${label} (USD)`}
      htmlFor={id}
      error={ok ? undefined : `Between $0.01 and $${max}.`}
    >
      <TextInput
        id={id}
        inputMode="decimal"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (ok && Math.abs(n - value) > 1e-9) onSave(Math.round(n * 100) / 100)
          else if (!ok) setText(value.toFixed(2))
        }}
      />
    </Field>
  )
}

export function AiBudget({
  config,
  usage,
}: {
  config: AiConfig
  usage: ReturnType<typeof useMonthUsage>
}) {
  const save = useAiSave()
  const [confirm, setConfirm] = useState(false)
  const setLimit = (patch: Partial<Limits>) => void save({ limits: { ...config.limits, ...patch } })
  const session = sessionSpend()
  return (
    <>
      <SectionTitle>Spending limits</SectionTitle>
      <Card className="space-y-4">
        <div className="grid grid-cols-2 gap-3" data-testid="ai-usage">
          <Stat
            label="This month"
            value={usage ? formatUsd(usage.usd) : '—'}
            sub={usage ? `${usage.calls} request${usage.calls === 1 ? '' : 's'}` : undefined}
          />
          <Stat
            label="This session"
            value={formatUsd(session.usd)}
            sub={`limit ${formatUsd(config.limits.perSessionUsd)}`}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {FIELDS.map((f) => (
            <LimitField
              key={f.key}
              label={f.label}
              max={f.max}
              value={config.limits[f.key]}
              onSave={(v) => setLimit({ [f.key]: v })}
            />
          ))}
        </div>
        <div>
          <p className="mb-1.5 text-[14px] font-semibold">Longest reply (output tokens)</p>
          <Segmented
            size="sm"
            label="Longest reply"
            value={String(config.limits.maxOutputTokens)}
            onChange={(v) => setLimit({ maxOutputTokens: Number(v) })}
            options={['2000', '4000', '8000', '16000', '32000'].map((v) => ({
              value: v,
              label: `${Number(v) / 1000}k`,
            }))}
          />
        </div>
        <p className="text-[13px] text-text-2">
          Every request is checked against these limits before it is sent, assuming the longest
          possible reply. A reply that is stopped or breaks off counts at its highest possible cost,
          because nobody says what it really was. This is a local safeguard, not a billing cap — set
          a spend limit in your provider console too.
        </p>
        <Button
          size="sm"
          variant="ghost"
          icon="trash"
          onClick={() => setConfirm(true)}
          disabled={!usage?.calls}
        >
          Clear usage log
        </Button>
      </Card>
      <ConfirmSheet
        open={confirm}
        title="Clear the usage log?"
        confirmLabel="Clear"
        body="Removes the token and cost history on this device. The monthly total restarts from zero, so your monthly limit would no longer count past requests."
        onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          await clearUsage()
          setConfirm(false)
        }}
      />
    </>
  )
}

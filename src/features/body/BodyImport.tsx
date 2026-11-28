import { useRef, useState } from 'react'
import { useDb } from '../../app/db-context'
import { RepoError } from '../../data/errors'
import { importBodyMass } from '../../data/repositories/body'
import type { BodyMetric } from '../../data/records'
import {
  kgOf,
  parseWeightCsv,
  planImport,
  scanAppleHealth,
  type ParseResult,
  type WeighIn,
} from '../../domain/body/importWeights'
import { formatLocalDate, localDateOf, systemClock } from '../../domain/time/time'
import { formatMass, type MassUnit } from '../../domain/units/mass'
import { Button } from '../../ui/Button'
import { Banner } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'

const CSV_LIMIT = 5 * 1024 * 1024

/** Reads an Apple Health export as a stream so large files never load into memory at once. */
async function scanHealthFile(
  file: File,
  opts: { tz: string; today: string },
): Promise<ParseResult> {
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader()
  const out: ParseResult = { format: 'apple-health', rows: [], skipped: [] }
  let carry = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    const text = carry + value
    const cut = text.lastIndexOf('>') + 1
    const r = scanAppleHealth(text.slice(0, cut), opts)
    out.rows.push(...r.rows)
    out.skipped.push(...r.skipped)
    carry = text.slice(cut).slice(-20_000)
  }
  return out
}

/**
 * Body-weight import from a file the athlete picks (CSV or Apple Health export.xml). The file is
 * read on this device; a preview shows what will be added and what is skipped, and nothing is
 * written until the athlete confirms.
 */
export function BodyImport({
  existing,
  unit,
}: {
  existing: readonly BodyMetric[]
  unit: MassUnit
}) {
  const { ctx } = useDb()
  const toast = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [preview, setPreview] = useState<{
    result: ParseResult
    fresh: WeighIn[]
    duplicates: number
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onFile = async (file: File) => {
    setError(null)
    setReading(true)
    try {
      const tz = systemClock.timeZone()
      const today = localDateOf(Date.now(), tz)
      const head = await file.slice(0, 512).text()
      const isXml = /\.xml$/i.test(file.name) || head.trimStart().startsWith('<')
      if (!isXml && file.size > CSV_LIMIT)
        throw new Error('That CSV is larger than 5 MB — split it into smaller files.')
      const result = isXml
        ? await scanHealthFile(file, { tz, today })
        : parseWeightCsv(await file.text(), { defaultUnit: unit, today })
      const plan = planImport(
        existing.map((e) => ({ localDate: e.localDate, kg: e.valueKg })),
        result.rows,
      )
      setPreview({ result, ...plan })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read that file.')
    } finally {
      setReading(false)
      if (input.current) input.current.value = ''
    }
  }

  const confirm = async () => {
    if (!preview) return
    setBusy(true)
    try {
      const n = await importBodyMass(ctx(), preview.fresh, preview.result.format)
      toast({ message: `Imported ${n} weigh-in${n === 1 ? '' : 's'}.`, tone: 'good' })
      setPreview(null)
    } catch (e) {
      toast({
        message: e instanceof RepoError ? e.userMessage : 'Import failed; nothing was added.',
        tone: 'bad',
      })
    } finally {
      setBusy(false)
    }
  }

  const fresh = preview?.fresh ?? []
  const reasons = new Map<string, number>()
  for (const s of preview?.result.skipped ?? []) {
    const key = s.reason.replace(/\d{4}-\d{2}-\d{2}|[\d./]+/g, '…')
    reasons.set(key, (reasons.get(key) ?? 0) + 1)
  }

  return (
    <div className="space-y-2">
      <input
        ref={input}
        type="file"
        accept=".csv,.txt,.xml,text/csv,text/xml,application/xml"
        className="sr-only"
        aria-label="Choose a CSV or Apple Health export file"
        data-testid="body-import-file"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void onFile(f)
        }}
      />
      <Button
        size="sm"
        variant="secondary"
        icon="fileUp"
        loading={reading}
        onClick={() => input.current?.click()}
      >
        Import from a file
      </Button>
      <p className="text-[12px] text-text-3">
        CSV (date, weight, optional unit) or Apple Health’s export.xml. Read on this device only.
      </p>
      {error ? <Banner tone="bad">{error}</Banner> : null}
      <Sheet open={preview !== null} onClose={() => setPreview(null)} title="Import weigh-ins">
        {preview ? (
          <div className="space-y-3 text-[15px]" data-testid="body-import-preview">
            <p>
              <strong>{fresh.length}</strong> new weigh-in{fresh.length === 1 ? '' : 's'}
              {fresh.length
                ? ` from ${formatLocalDate(fresh[0]!.localDate, { withYear: true })} to ${formatLocalDate(fresh[fresh.length - 1]!.localDate, { withYear: true })}`
                : ''}
              .
            </p>
            {preview.duplicates ? (
              <p className="text-text-2">
                {preview.duplicates} already logged (same day and weight) — skipped.
              </p>
            ) : null}
            {reasons.size ? (
              <div className="rounded-2xl bg-surface-2 p-3 text-[14px]">
                <p className="font-semibold">Skipped rows</p>
                <ul className="mt-1 list-disc pl-5 text-text-2">
                  {[...reasons].slice(0, 6).map(([r, n]) => (
                    <li key={r}>
                      {n} × {r}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {fresh.length ? (
              <ul className="num space-y-0.5 text-[14px] text-text-2">
                {fresh.slice(-5).map((w) => (
                  <li key={`${w.at}-${w.value}`}>
                    {formatLocalDate(w.localDate, { withYear: true })} · {formatMass(kgOf(w), unit)}{' '}
                    {unit}
                  </li>
                ))}
                {fresh.length > 5 ? <li>…and {fresh.length - 5} more</li> : null}
              </ul>
            ) : null}
            <div className="grid gap-2">
              <Button
                variant="primary"
                size="lg"
                disabled={!fresh.length}
                loading={busy}
                onClick={() => void confirm()}
              >
                {fresh.length ? `Import ${fresh.length}` : 'Nothing new to import'}
              </Button>
              <Button variant="ghost" onClick={() => setPreview(null)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
      </Sheet>
    </div>
  )
}

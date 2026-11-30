import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../app/db-context'
import { back } from '../../app/router'
import { RepoError } from '../../data/errors'
import {
  addBodyMass,
  deleteBodyMass,
  listBodyMass,
  restoreBodyMass,
} from '../../data/repositories/body'
import type { BodyMetric } from '../../data/records'
import { bodyTrend } from '../../domain/body/trend'
import { dayNumber, formatLocalDate, fromDayNumber } from '../../domain/time/time'
import { formatMass, fromKg, type MassUnit } from '../../domain/units/mass'
import { Button, IconButton } from '../../ui/Button'
import { LineChart } from '../../ui/charts'
import { Card, Chip, EmptyState, SectionTitle, Segmented } from '../../ui/primitives'
import { Stepper } from '../../ui/Stepper'
import { useToast } from '../../ui/Toast'
import { BackButton } from '../settings/SettingsPage'
import { CompositionPanel } from '../body/CompositionPanel'
import { FfmiCalculator } from '../body/FfmiCalculator'
import { BodyImport } from '../body/BodyImport'
import { FuelingPanel } from '../body/FuelingPanel'
import { useFlag } from '../../app/useFlag'

type BodyTab = 'weight' | 'composition' | 'ffmi' | 'fueling'
const TABS: readonly BodyTab[] = ['weight', 'composition', 'ffmi', 'fueling']

export function BodyScreen() {
  const profile = useProfile()
  const { db } = useDb()
  const unit: MassUnit = profile?.unitSystem ?? 'lb'
  const [tab, setTab] = useState<BodyTab>(() => {
    const q = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('tab')
    return (TABS as readonly string[]).includes(q ?? '') ? (q as BodyTab) : 'weight'
  })
  const lastWeight = useLiveQuery(async () => (await listBodyMass(db)).at(-1) ?? null, [db])
  const lastComp = useLiveQuery(async () => (await db.bodyComps.orderBy('measuredAt').toArray()).filter((c) => c.deletedAt === null).at(-1) ?? null, [db])

  function openTab(next: BodyTab) {
    setTab(next)
    try {
      const url = new URL(window.location.href)
      if (next === 'weight') url.searchParams.delete('tab')
      else url.searchParams.set('tab', next)
      window.history.replaceState(window.history.state, '', url)
    } catch {
      /* non-essential */
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 pb-12">
      <header className="safe-top pt-4">
        <BackButton label="Progress" onClick={() => back({ name: 'progress' })} />
        <h1 className="text-[28px] font-bold leading-tight">Body</h1>
        <p className="text-[14px] text-text-2">Weight, body composition, and fueling goals. Everything stays on this device.</p>
      </header>
      <div className="mt-4">
        <Segmented
          label="Body section"
          value={tab}
          onChange={openTab}
          options={[
            { value: 'weight', label: 'Weight' },
            { value: 'composition', label: 'Composition' },
            { value: 'ffmi', label: 'Calculator' },
            { value: 'fueling', label: 'Fueling' },
          ]}
        />
      </div>
      <div className="mt-4">
        {tab === 'weight' ? <WeightPanel /> : null}
        {tab === 'composition' && profile ? <CompositionPanel profile={profile} unit={unit} onOpenCalculator={() => openTab('ffmi')} /> : null}
        {tab === 'ffmi' && profile && lastWeight !== undefined && lastComp !== undefined ? (
          <FfmiCalculator unit={unit} heightCm={profile.heightCm} latestWeightKg={lastWeight?.valueKg ?? null} latestBodyFat={lastComp?.bodyFatPct ?? null} sex={profile.dotsCategory} />
        ) : null}
        {tab === 'fueling' ? <FuelingPanel onOpenWeight={() => openTab('weight')} /> : null}
      </div>
    </div>
  )
}

function WeightPanel() {
  const { db, ctx } = useDb()
  const profile = useProfile()
  const toast = useToast()
  const unit: MassUnit = profile?.unitSystem ?? 'lb'
  const entries = useLiveQuery(() => listBodyMass(db), [db])
  const last = entries?.[entries.length - 1]
  const [value, setValue] = useState<number | null>(null)
  const [context, setContext] = useState<BodyMetric['context']>('morning')
  const [importOn] = useFlag('bodyImport')
  const shown = value ?? (last ? Math.round(fromKg(last.valueKg, unit) * 10) / 10 : null)
  const trend = bodyTrend(
    (entries ?? []).map((e) => ({
      id: e.id,
      at: e.measuredAt,
      localDate: e.localDate,
      kg: e.valueKg,
    })),
  )

  async function save() {
    if (shown === null || shown <= 0)
      return toast({ message: 'Enter your body weight.', tone: 'warn' })
    try {
      await addBodyMass(ctx(), { entered: { value: shown, unit }, context })
      setValue(null)
      toast({ message: 'Body weight saved.', tone: 'good' })
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not save.', tone: 'bad' })
    }
  }

  return (
    <div>
      <p className="text-[14px] text-text-2">
        The trend smooths daily water and food swings; it moves slowly on purpose.
      </p>
      <Card className="mt-3 space-y-3">
        <Stepper
          value={shown}
          onChange={setValue}
          step={unit === 'kg' ? 0.1 : 0.2}
          min={20}
          max={900}
          label="Body weight"
          unit={unit}
          decimals={1}
          testId="body-stepper"
        />
        <div
          className="flex flex-wrap justify-center gap-2"
          role="group"
          aria-label="When measured"
        >
          {(['morning', 'evening', 'post-workout', 'other'] as const).map((c) => (
            <Chip key={c} selected={context === c} onClick={() => setContext(c)}>
              {c === 'post-workout' ? 'After training' : c[0]!.toUpperCase() + c.slice(1)}
            </Chip>
          ))}
        </div>
        <Button variant="primary" size="lg" block onClick={() => void save()}>
          Save weigh-in
        </Button>
        {importOn && entries ? <BodyImport existing={entries} unit={unit} /> : null}
      </Card>

      <Card className="mt-4">
        {trend.points.length ? (
          <LineChart
            ariaLabel={`Body weight: ${trend.points.length} weigh-ins${trend.enoughData && trend.currentKg !== null ? `, current trend ${formatMass(trend.currentKg, unit)}` : ''}`}
            series={[
              {
                id: 'raw',
                label: 'Weigh-ins',
                points: trend.points.map((p) => ({
                  x: dayNumber(p.localDate),
                  y: fromKg(p.kg, unit),
                })),
                style: 'dots',
                tone: 'muted',
              },
              ...(trend.enoughData
                ? [
                    {
                      id: 'trend',
                      label: 'Trend',
                      points: trend.points.map((p) => ({
                        x: dayNumber(p.localDate),
                        y: fromKg(p.trendKg, unit),
                      })),
                      style: 'line' as const,
                      tone: 'accent' as const,
                      area: true,
                    },
                  ]
                : []),
            ]}
            yFormat={(v) => v.toFixed(0)}
            xFormat={(v) => formatLocalDate(fromDayNumber(v))}
            table={{
              columns: ['Date', `Weigh-in (${unit})`, `Trend (${unit})`],
              rows: trend.points.map((p) => [
                formatLocalDate(p.localDate, { withYear: true }),
                fromKg(p.kg, unit).toFixed(1),
                trend.enoughData ? fromKg(p.trendKg, unit).toFixed(1) : '—',
              ]),
            }}
          />
        ) : (
          <EmptyState icon="scale" title="No weigh-ins yet">
            Log a few mornings to see a trend. It's optional and used for strength-to-bodyweight
            ratios.
          </EmptyState>
        )}
        {trend.enoughData ? (
          <p className="num mt-2 text-[13px] text-text-2">
            Trend {formatMass(trend.currentKg, unit)}
            {trend.change7Kg !== null
              ? ` · 7 days ${trend.change7Kg >= 0 ? '+' : '−'}${formatMass(Math.abs(trend.change7Kg), unit)}`
              : ''}
            {trend.change28Kg !== null
              ? ` · 28 days ${trend.change28Kg >= 0 ? '+' : '−'}${formatMass(Math.abs(trend.change28Kg), unit)}`
              : ''}
          </p>
        ) : null}
      </Card>

      {entries && entries.length ? (
        <>
          <SectionTitle>Entries</SectionTitle>
          <ul className="card divide-y divide-[var(--line)] p-0">
            {[...entries]
              .reverse()
              .slice(0, 60)
              .map((e) => (
                <li key={e.id} className="flex items-center gap-3 px-4 py-2">
                  <span className="min-w-0 flex-1 text-[14px] text-text-2">
                    {formatLocalDate(e.localDate, { withYear: true })}
                    {e.context ? ` · ${e.context}` : ''}
                  </span>
                  <span className="num font-semibold">
                    {formatMass(e.valueKg, unit, { entered: e.entered })}
                  </span>
                  <IconButton
                    icon="trash"
                    size="sm"
                    label={`Delete weigh-in from ${formatLocalDate(e.localDate)}`}
                    onClick={async () => {
                      await deleteBodyMass(ctx(), e.id)
                      toast({
                        message: 'Weigh-in deleted.',
                        action: { label: 'Undo', run: () => restoreBodyMass(ctx(), e.id) },
                      })
                    }}
                  />
                </li>
              ))}
          </ul>
        </>
      ) : null}
    </div>
  )
}

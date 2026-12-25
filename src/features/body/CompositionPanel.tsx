import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb } from '../../app/db-context'
import { RepoError } from '../../data/errors'
import { deleteBodyComp, listBodyComps, listBodyMass, restoreBodyComp } from '../../data/repositories/body'
import { updateProfile } from '../../data/repositories/profile'
import type { Profile } from '../../data/records'
import { compositionSeries, ffmiContext, formatHeight, type CompositionPoint } from '../../domain/body/composition'
import { dayNumber, formatLocalDate, fromDayNumber } from '../../domain/time/time'
import { formatMass, fromKg, type MassUnit } from '../../domain/units/mass'
import { Button, IconButton } from '../../ui/Button'
import { LineChart, type ChartSeries } from '../../ui/LineChart'
import { Banner, Card, EmptyState, SectionTitle, Segmented } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { CompositionSheet } from './CompositionSheet'
import { FfmiGauge } from './FfmiGauge'
import { HeightField } from './HeightField'
import { METHOD_LABEL } from './FfmiCalculator'

const pts = (series: CompositionPoint[], pick: (p: CompositionPoint) => number | null, map: (v: number) => number = (v) => v) =>
  series.flatMap((p) => {
    const v = pick(p)
    return v === null ? [] : [{ x: dayNumber(p.localDate), y: map(v) }]
  })

/** Body-composition tracker: FFMI, body fat, lean/fat/muscle mass over time. */
export function CompositionPanel({ profile, unit, onOpenCalculator }: { profile: Profile; unit: MassUnit; onOpenCalculator: () => void }) {
  const { db, ctx } = useDb()
  const toast = useToast()
  const comps = useLiveQuery(() => listBodyComps(db), [db])
  const weighIns = useLiveQuery(() => listBodyMass(db), [db])
  const [logging, setLogging] = useState(false)
  const [height, setHeight] = useState<number | null>(null)
  const [fatView, setFatView] = useState<'pct' | 'mass'>('pct')
  const [muscleView, setMuscleView] = useState<'lean' | 'muscle'>('lean')
  const sex = profile.dotsCategory
  const system = unit === 'lb' ? 'imperial' : 'metric'

  const series = useMemo(
    () =>
      comps && weighIns
        ? compositionSeries(
            comps.map((c) => ({ id: c.id, localDate: c.localDate, measuredAt: c.measuredAt, bodyFatPct: c.bodyFatPct, weightKg: c.weightKg, muscleMassKg: c.muscleMassKg, method: c.method })),
            weighIns.map((w) => ({ localDate: w.localDate, measuredAt: w.measuredAt, kg: w.valueKg })),
            profile.heightCm,
          )
        : null,
    [comps, weighIns, profile.heightCm],
  )
  if (!series) return null
  const latest = series[series.length - 1] ?? null
  const first = series[0] ?? null
  const change = (pick: (p: CompositionPoint) => number | null) => {
    if (!latest || !first || latest === first) return null
    const a = pick(first)
    const b = pick(latest)
    return a !== null && b !== null ? b - a : null
  }
  const signed = (v: number, fmt: (x: number) => string) => `${v >= 0 ? '+' : '−'}${fmt(Math.abs(v))}`
  const massFmt = (kg: number) => formatMass(kg, unit)
  const lastMethod = comps?.[comps.length - 1]?.method ?? 'bia-scale'
  const ffmiSeries: ChartSeries[] = [
    { id: 'norm', label: 'Normalized FFMI', points: pts(series, (p) => p.normalizedFfmi), style: 'dashed', tone: 'accent', area: true },
    { id: 'raw', label: 'FFMI', points: pts(series, (p) => p.ffmi), style: 'dashed', tone: 'muted' },
  ]
  const muscle = pts(series, (p) => p.muscleMassKg, (v) => fromKg(v, unit))
  const lean = pts(series, (p) => p.leanKg, (v) => fromKg(v, unit))
  const fatMass = pts(series, (p) => p.fatKg, (v) => fromKg(v, unit))
  const showMuscle = muscleView === 'muscle' && muscle.length > 0

  return (
    <div className="space-y-4">
      {profile.heightCm === null ? (
        <Banner tone="info" title="Add your height to see FFMI">
          <div className="mt-2 space-y-2">
            <HeightField valueCm={height} system={system} onChange={setHeight} label="Your height" />
            <Button size="sm" variant="secondary" disabled={height === null} onClick={async () => {
              try {
                await updateProfile(ctx(), { heightCm: Math.round(height! * 10) / 10 })
                toast({ message: 'Height saved.', tone: 'good' })
              } catch (e) {
                toast({ message: e instanceof RepoError ? e.userMessage : 'Could not save.', tone: 'bad' })
              }
            }}>Save height</Button>
          </div>
        </Banner>
      ) : null}

      {latest ? (
        <Card className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-text-2">Normalized FFMI</p>
              <p className="num text-[40px] font-bold leading-none" data-testid="ffmi-latest">{latest.normalizedFfmi !== null ? latest.normalizedFfmi.toFixed(1) : '—'}</p>
              <p className="mt-1 text-[12px] text-text-3">
                {formatLocalDate(latest.localDate, { withYear: true })} · {METHOD_LABEL[latest.method as keyof typeof METHOD_LABEL] ?? latest.method}
                {profile.heightCm !== null ? ` · ${formatHeight(profile.heightCm, system)}` : ''}
              </p>
            </div>
            <Button size="sm" variant="primary" icon="plus" onClick={() => setLogging(true)}>Log</Button>
          </div>
          {latest.normalizedFfmi !== null ? <FfmiGauge value={latest.normalizedFfmi} sex={sex} /> : null}
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { k: 'Body fat', v: `${latest.bodyFatPct.toFixed(1)}%`, d: change((p) => p.bodyFatPct), f: (x: number) => `${x.toFixed(1)} pts` },
              { k: 'Lean mass', v: latest.leanKg !== null ? massFmt(latest.leanKg) : '—', d: change((p) => p.leanKg), f: massFmt },
              { k: 'Fat mass', v: latest.fatKg !== null ? massFmt(latest.fatKg) : '—', d: change((p) => p.fatKg), f: massFmt },
              { k: 'Muscle (scan)', v: latest.muscleMassKg !== null ? massFmt(latest.muscleMassKg) : '—', d: change((p) => p.muscleMassKg), f: massFmt },
            ].map((s) => (
              <div key={s.k} className="rounded-xl bg-surface-2/70 px-3 py-2">
                <dt className="text-[12px] font-semibold text-text-2">{s.k}</dt>
                <dd className="num text-[18px] font-bold">{s.v}</dd>
                {s.d !== null ? <dd className="num text-[12px] text-text-3">{signed(s.d, s.f)} since {formatLocalDate(first!.localDate)}</dd> : null}
              </div>
            ))}
          </dl>
          {latest.normalizedFfmi !== null ? <p className="text-[13px] text-text-2">{ffmiContext(latest.normalizedFfmi, sex)}</p> : null}
          {latest.weightSource === null ? <p className="text-[13px] text-text-2">No weight within 3 days of this reading — log a weigh-in or add weight to the entry to see lean mass and FFMI.</p> : null}
        </Card>
      ) : (
        <Card>
          <EmptyState icon="scale" title="No body-composition entries yet" action={<div className="flex flex-wrap justify-center gap-2"><Button variant="primary" icon="plus" onClick={() => setLogging(true)}>Log measurement</Button><Button variant="secondary" onClick={onOpenCalculator}>FFMI calculator</Button></div>}>
            Log body fat from a scan, smart scale, calipers or a tape-measure estimate to track FFMI, lean mass and fat mass.
          </EmptyState>
        </Card>
      )}

      {series.length ? (
        <>
          <SectionTitle>FFMI trend</SectionTitle>
          <Card>
            {ffmiSeries[0]!.points.length ? (
              <LineChart
                ariaLabel={`Normalized FFMI over ${ffmiSeries[0]!.points.length} entries, latest ${latest?.normalizedFfmi?.toFixed(1) ?? 'not available'}`}
                series={ffmiSeries}
                {...(sex ? { target: { y: sex === 'female' ? 15.4 : 18.9, label: `${sex === 'female' ? "Women's" : "Men's"} median` } } : {})}
                yFormat={(v) => v.toFixed(1)}
                xFormat={(v) => formatLocalDate(fromDayNumber(v))}
                table={{
                  columns: ['Date', 'Normalized FFMI', 'FFMI', 'Weight source'],
                  rows: series.map((p) => [formatLocalDate(p.localDate, { withYear: true }), p.normalizedFfmi?.toFixed(1) ?? '—', p.ffmi?.toFixed(1) ?? '—', p.weightSource === 'entry' ? 'entry' : p.weightSource === 'weigh-in' ? 'nearest weigh-in' : 'none']),
                }}
              />
            ) : (
              <p className="text-[14px] text-text-2">FFMI needs your height and a weight near each reading.</p>
            )}
          </Card>

          <SectionTitle>Fat</SectionTitle>
          <Card className="space-y-3">
            <Segmented label="Fat chart" size="sm" value={fatView} onChange={setFatView} options={[{ value: 'pct', label: 'Body fat %' }, { value: 'mass', label: `Fat mass (${unit})` }]} />
            {fatView === 'pct' ? (
              <LineChart
                ariaLabel={`Body fat over ${series.length} entries, latest ${latest!.bodyFatPct.toFixed(1)} percent`}
                series={[{ id: 'bf', label: 'Body fat % (logged)', points: pts(series, (p) => p.bodyFatPct), style: 'line', tone: 'info', area: true }]}
                yFormat={(v) => `${v.toFixed(1)}%`}
                xFormat={(v) => formatLocalDate(fromDayNumber(v))}
                table={{
                  columns: ['Date', 'Body fat %', 'Method'],
                  rows: series.map((p) => [formatLocalDate(p.localDate, { withYear: true }), p.bodyFatPct.toFixed(1), METHOD_LABEL[p.method as keyof typeof METHOD_LABEL] ?? p.method]),
                }}
              />
            ) : fatMass.length ? (
              <LineChart
                ariaLabel={`Fat mass over ${fatMass.length} entries in ${unit}`}
                series={[{ id: 'fat', label: 'Fat mass (derived)', points: fatMass, style: 'dashed', tone: 'warn', area: true }]}
                yFormat={(v) => v.toFixed(1)}
                xFormat={(v) => formatLocalDate(fromDayNumber(v))}
                table={{
                  columns: ['Date', `Fat mass (${unit})`, 'Weight from'],
                  rows: series.map((p) => [formatLocalDate(p.localDate, { withYear: true }), p.fatKg !== null ? fromKg(p.fatKg, unit).toFixed(1) : '—', p.weightSource ?? 'none']),
                }}
              />
            ) : (
              <p className="text-[14px] text-text-2">Fat mass needs a weight near each reading.</p>
            )}
          </Card>

          <SectionTitle>Muscle</SectionTitle>
          <Card className="space-y-3">
            <Segmented
              label="Muscle chart"
              size="sm"
              value={muscleView}
              onChange={setMuscleView}
              options={[{ value: 'lean', label: 'Lean mass' }, { value: 'muscle', label: muscle.length ? 'Skeletal muscle' : 'Skeletal muscle (none)' }]}
            />
            {showMuscle ? (
              <LineChart
                ariaLabel={`Skeletal muscle mass over ${muscle.length} scans in ${unit}`}
                series={[{ id: 'muscle', label: 'Skeletal muscle (logged from scan)', points: muscle, style: 'line', tone: 'good', area: true }]}
                yFormat={(v) => v.toFixed(1)}
                xFormat={(v) => formatLocalDate(fromDayNumber(v))}
                table={{
                  columns: ['Date', `Skeletal muscle (${unit})`],
                  rows: series.filter((p) => p.muscleMassKg !== null).map((p) => [formatLocalDate(p.localDate, { withYear: true }), fromKg(p.muscleMassKg!, unit).toFixed(1)]),
                }}
              />
            ) : muscleView === 'muscle' ? (
              <p className="text-[14px] text-text-2">No skeletal muscle readings yet. Add one from a scan or a scale that reports it when you log a measurement.</p>
            ) : lean.length ? (
              <LineChart
                ariaLabel={`Lean mass over ${lean.length} entries in ${unit}`}
                series={[{ id: 'lean', label: 'Lean (fat-free) mass (derived)', points: lean, style: 'dashed', tone: 'accent', area: true }]}
                yFormat={(v) => v.toFixed(1)}
                xFormat={(v) => formatLocalDate(fromDayNumber(v))}
                table={{
                  columns: ['Date', `Lean mass (${unit})`, 'Weight from'],
                  rows: series.map((p) => [formatLocalDate(p.localDate, { withYear: true }), p.leanKg !== null ? fromKg(p.leanKg, unit).toFixed(1) : '—', p.weightSource ?? 'none']),
                }}
              />
            ) : (
              <p className="text-[14px] text-text-2">Lean mass needs a weight near each reading.</p>
            )}
            <p className="text-[12px] text-text-3">Dashed lines are derived from body-fat estimates; solid lines are values you logged. Lean mass includes water, bone and organs, so it is larger than skeletal muscle mass.</p>
          </Card>

          <SectionTitle>Entries</SectionTitle>
          <ul className="card divide-y divide-[var(--line)] p-0">
            {[...series].reverse().slice(0, 60).map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-4 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-semibold">{p.bodyFatPct.toFixed(1)}% · {METHOD_LABEL[p.method as keyof typeof METHOD_LABEL] ?? p.method}</span>
                  <span className="num block text-[12px] text-text-2">
                    {formatLocalDate(p.localDate, { withYear: true })}
                    {p.weightKg !== null ? ` · ${formatMass(p.weightKg, unit)}${p.weightSource === 'weigh-in' ? ' (weigh-in)' : ''}` : ''}
                    {p.normalizedFfmi !== null ? ` · FFMI ${p.normalizedFfmi.toFixed(1)}` : ''}
                  </span>
                </span>
                <IconButton icon="trash" size="sm" label={`Delete body-composition entry from ${formatLocalDate(p.localDate)}`} onClick={async () => {
                  await deleteBodyComp(ctx(), p.id)
                  toast({ message: 'Entry deleted.', action: { label: 'Undo', run: () => restoreBodyComp(ctx(), p.id) } })
                }} />
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <CompositionSheet open={logging} onClose={() => setLogging(false)} unit={unit} defaultMethod={lastMethod} />
    </div>
  )
}

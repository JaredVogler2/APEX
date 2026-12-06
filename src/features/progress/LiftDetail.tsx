import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile, useSetting } from '../../app/db-context'
import { back, Link, navigate } from '../../app/router'
import { useDashboard } from '../../app/useDashboard'
import { SETTINGS } from '../../data/settings'
import { estimate1rm } from '../../domain/strength/e1rm'
import { dayNumber, formatLocalDate, fromDayNumber } from '../../domain/time/time'
import { fromKg, type MassUnit } from '../../domain/units/mass'
import { LineChart } from '../../ui/charts'
import { Badge, Card, EmptyState, SectionTitle, Segmented } from '../../ui/primitives'
import { BackButton } from '../settings/SettingsPage'
import { screenIntents } from '../../coach/intents'
import { AskApex } from '../coach/AskApex'
import { usePlateau } from '../../app/usePlateau'
import { STATUS_LABEL } from '../../domain/plateau/engine'

const NAME = { bench: 'Bench press', squat: 'Squat', deadlift: 'Deadlift' } as const
type Range = '8w' | '6m' | '1y' | 'all'
const RANGE_DAYS: Record<Range, number> = { '8w': 56, '6m': 183, '1y': 365, all: 100_000 }
const fmt = (kg: number | null | undefined, unit: MassUnit, d = 0) =>
  kg == null ? '—' : fromKg(kg, unit).toLocaleString('en-US', { maximumFractionDigits: d })

export function LiftDetail({ liftKey }: { liftKey: string }) {
  const { db } = useDb()
  const profile = useProfile()
  const dash = useDashboard()
  const plateau = usePlateau()
  const [method] = useSetting(SETTINGS.e1rmMethod)
  const [maxReps] = useSetting(SETTINGS.e1rmMaxReps)
  const unit: MassUnit = profile?.unitSystem ?? 'lb'
  const [range, setRange] = useState<Range>('6m')
  const lift = dash?.lifts.find((l) => l.lift === liftKey)
  // Use the exact evidence behind this lift so deleted or abandoned sessions cannot supply a PR.
  const evidenceIds = useMemo(() => lift?.points.flatMap((point) => point.setIds) ?? [], [lift])
  const sets = useLiveQuery(() => db.sets.bulkGet(evidenceIds), [db, evidenceIds])
  const prByReps = useMemo(() => {
    const best = new Map<number, { kg: number; date: string; sessionId: string }>()
    for (const set of sets ?? []) {
      if (!set || set.deletedAt !== null || set.loadKg === null || set.reps === null || set.reps > 12) continue
      const current = best.get(set.reps)
      if (!current || set.loadKg > current.kg)
        best.set(set.reps, { kg: set.loadKg, date: set.localDate, sessionId: set.sessionId })
    }
    return [...best.entries()].sort((a, b) => a[0] - b[0])
  }, [sets])

  if (!dash) return <p className="mx-auto max-w-3xl p-4 text-text-2" role="status">Loading lift history…</p>
  if (!lift) {
    return (
      <div className="mx-auto max-w-xl px-4 pt-6">
        <BackButton label="Progress" onClick={() => back({ name: 'progress' })} />
        <EmptyState icon="search" title="Unknown lift" />
      </div>
    )
  }
  const end = dayNumber(dash.asOf)
  const pts = lift.points.filter((p) => end - dayNumber(p.localDate) <= RANGE_DAYS[range])
  const est = pts
    .filter((p) => p.e1rm !== null)
    .map((p) => ({ x: dayNumber(p.localDate), y: fromKg(p.e1rm!, unit) }))
  const rir = pts
    .filter((p) => p.rirE1rm !== null)
    .map((p) => ({ x: dayNumber(p.localDate), y: fromKg(p.rirE1rm!, unit) }))
  const singles = pts
    .filter((p) => p.bestSingle !== null)
    .map((p) => ({ x: dayNumber(p.localDate), y: fromKg(p.bestSingle!, unit) }))
  const t = lift.trend
  const f = lift.forecast

  return (
    <div className="mx-auto max-w-3xl px-4 pb-12">
      <header className="safe-top pt-4">
        <BackButton label="Progress" onClick={() => back({ name: 'progress' })} />
        <div className="flex items-start justify-between gap-3">
          <h1 className="min-w-0 text-[28px] font-bold leading-tight">{NAME[lift.lift]}</h1>
          <AskApex intents={screenIntents('lift', { lift: lift.lift })} className="shrink-0" />
        </div>
        <p className="text-[14px] text-text-2">
          Comparable sets on your saved standard only
          {lift.lift === 'deadlift' && lift.keys.length > 1 ? ' (conventional and sumo)' : ''}.
        </p>
      </header>

      {(() => {
        const rep = plateau?.reports.find((r) => r.lift === lift.lift)
        if (!rep) return null
        return (
          <button type="button" onClick={() => navigate({ name: 'plateau' })} className="card mt-4 flex w-full items-center gap-3 p-3 text-left" data-testid="lift-plateau-status">
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-[14px] font-semibold">Plateau check <Badge tone={rep.analysis.status === 'progressing' ? 'good' : rep.analysis.status === 'regression' ? 'bad' : rep.analysis.status === 'plateau' ? 'warn' : rep.analysis.status === 'insufficient' ? 'neutral' : 'info'}>{STATUS_LABEL[rep.analysis.status]}</Badge></span>
              <span className="block text-[13px] text-text-2">{rep.analysis.headline}</span>
            </span>
            <span className="shrink-0 text-text-3" aria-hidden>›</span>
          </button>
        )
      })()}

      <div className="mt-4">
        <Segmented
          label="Date range"
          value={range}
          onChange={setRange}
          size="sm"
          options={[
            { value: '8w', label: '8 wk' },
            { value: '6m', label: '6 mo' },
            { value: '1y', label: '1 yr' },
            { value: 'all', label: 'All' },
          ]}
        />
      </div>

      <Card className="mt-3">
        {est.length || rir.length || singles.length ? (
          <LineChart
            ariaLabel={`${NAME[lift.lift]}: estimated max ${est.length ? `from ${Math.round(est[0]!.y)} to ${Math.round(est[est.length - 1]!.y)} ${unit}` : 'not available'}; ${singles.length} sessions with actual singles`}
            series={[
              {
                id: 'est',
                label: 'Estimated max (from sets)',
                points: est,
                style: 'dashed',
                tone: 'accent',
                area: true,
              },
              ...(rir.length
                ? [
                    {
                      id: 'rir',
                      label: 'RIR-adjusted estimate',
                      points: rir,
                      style: 'dashed' as const,
                      tone: 'muted' as const,
                    },
                  ]
                : []),
              ...(singles.length
                ? [
                    {
                      id: 'single',
                      label: 'Actual singles',
                      points: singles,
                      style: 'dots' as const,
                      tone: 'good' as const,
                    },
                  ]
                : []),
            ]}
            target={
              lift.targetKg
                ? {
                    y: fromKg(lift.targetKg, unit),
                    label: `${lift.targetBasis === 'goal' ? 'Goal' : 'Target'} ${fmt(lift.targetKg, unit)}`,
                  }
                : undefined
            }
            yFormat={(v) => String(Math.round(v))}
            xFormat={(v) => formatLocalDate(fromDayNumber(v))}
            table={{
              columns: [
                'Date',
                `Est. max (${unit})`,
                `Best single (${unit})`,
                ...(rir.length ? [`RIR-adjusted (${unit})`] : []),
                'Work sets',
                'Avg RIR',
              ],
              rows: pts.map((p) => [
                formatLocalDate(p.localDate, { withYear: true }),
                p.e1rm !== null ? fmt(p.e1rm, unit, 1) : '—',
                p.bestSingle !== null ? fmt(p.bestSingle, unit) : '—',
                ...(rir.length ? [fmt(p.rirE1rm, unit, 1)] : []),
                p.workSets,
                p.avgRir !== null ? p.avgRir.toFixed(1) : '—',
              ]),
            }}
          />
        ) : (
          <EmptyState icon="chartLine" title="No comparable sets in this range">
            Log working sets of this lift on your saved standard to build the chart.
          </EmptyState>
        )}
        <p className="mt-2 text-[12px] text-text-3">
          Estimates use {method === 'mean' ? 'the mean of Epley and Brzycki' : method === 'brzycki' ? 'Brzycki' : 'Epley'} for
          sets of 2–{maxReps} reps. Singles show the weight lifted.
        </p>
      </Card>

      <SectionTitle>Trend</SectionTitle>
      <Card className="space-y-2 text-[15px]">
        {t.status === 'ok' && t.slopePerWeek !== null ? (
          <>
            <p>
              <span className="num font-semibold">
                {t.slopePerWeek >= 0 ? '+' : '−'}
                {fmt(Math.abs(t.slopePerWeek), unit, 1)} {unit}/week
              </span>{' '}
              <span className="text-text-2">
                estimated-max trend over {t.n} sessions ({Math.round(t.spanDays / 7)} weeks, robust
                Theil–Sen)
              </span>
            </p>
            {t.lowPerWeek !== null && t.highPerWeek !== null ? (
              <p className="num text-[13px] text-text-2">
                Plausible range {fmt(t.lowPerWeek, unit, 1)} to {fmt(t.highPerWeek, unit, 1)} {unit}
                /week
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-text-2">{t.reason ?? 'Not enough comparable data yet.'}</p>
        )}
        {f ? (
          <div className="rounded-xl bg-surface-2 p-3 text-[14px]">
            <p className="font-semibold">
              Toward {fmt(lift.targetKg, unit)} {unit}
            </p>
            <p className="text-text-2">
              {f.status === 'range'
                ? `About ${Math.max(1, Math.round(f.weeksLow!))}${f.weeksHigh ? `–${Math.round(f.weeksHigh)}` : '+'} weeks at the recent pace. `
                : ''}
              {f.note}
            </p>
          </div>
        ) : null}
      </Card>

      <SectionTitle>Best sets by reps</SectionTitle>
      <Card>
        {prByReps.length ? (
          <table className="w-full text-[14px]">
            <caption className="sr-only">Heaviest completed set at each rep count</caption>
            <thead>
              <tr className="text-left text-[12px] text-text-2">
                <th scope="col" className="pb-1 font-semibold">
                  Reps
                </th>
                <th scope="col" className="pb-1 text-right font-semibold">
                  Heaviest ({unit})
                </th>
                <th scope="col" className="pb-1 text-right font-semibold">
                  Est. max
                </th>
                <th scope="col" className="pb-1 text-right font-semibold">
                  Date
                </th>
              </tr>
            </thead>
            <tbody>
              {prByReps.map(([reps, b]) => (
                <tr key={reps} className="border-t border-line">
                  <td className="num py-1.5">{reps}</td>
                  <td className="num py-1.5 text-right font-semibold">{fmt(b.kg, unit)}</td>
                  <td className="num py-1.5 text-right text-text-2">
                    {reps === 1 ? 'actual' : fmt(estimate1rm(b.kg, reps, method, maxReps), unit)}
                  </td>
                  <td className="text-right">
                    <Link to={{ name: 'session-review', id: b.sessionId }}
                      className="inline-flex min-h-11 items-center font-semibold text-accent-ink underline"
                      aria-label={`View ${reps}-rep record workout on ${formatLocalDate(b.date, { withYear: true })}`}>
                      {formatLocalDate(b.date)}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-[14px] text-text-2">No completed working sets yet.</p>
        )}
      </Card>

      <SectionTitle>Recent sessions</SectionTitle>
      <ul className="card divide-y divide-[var(--line)] p-0">
        {[...lift.points]
          .reverse()
          .slice(0, 8)
          .map((p) => (
            <li key={`${p.sessionId}-${p.key}`}>
              <button
                type="button"
                onClick={() => navigate({ name: 'session-review', id: p.sessionId })}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-surface-2"
              >
                <span className="text-[14px] text-text-2">
                  {formatLocalDate(p.localDate, { withYear: true })}
                </span>
                <span className="num text-[14px]">
                  top {fmt(p.topLoad, unit)} · {p.workSets} sets
                  {p.e1rm !== null ? ` · est. ${fmt(p.e1rm, unit)}` : ''}
                </span>
                {p.bestSingle !== null ? <Badge tone="good">single</Badge> : null}
              </button>
            </li>
          ))}
        {lift.points.length === 0 ? (
          <li className="px-4 py-3 text-[14px] text-text-2">No sessions yet.</li>
        ) : null}
      </ul>
    </div>
  )
}

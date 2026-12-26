import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../app/db-context'
import { back, Link, navigate } from '../../app/router'
import { useDashboard } from '../../app/useDashboard'
import { useGoals } from '../../app/useGoals'
import { effortEstimate } from '../../domain/strength/estimate'
import { dayNumber, formatLocalDate, fromDayNumber } from '../../domain/time/time'
import { formatTrend, fromKg, type MassUnit } from '../../domain/units/mass'
import { LineChart } from '../../ui/LineChart'
import { Badge, Card, EmptyState, SectionTitle, Segmented } from '../../ui/primitives'
import { BackButton } from '../settings/SettingsPage'
import { screenIntents } from '../../coach/intents'
import { AskApex } from '../coach/AskApex'
import { GoalRow } from '../goals/GoalRow'
import { usePlateau } from '../../app/usePlateau'
import { STATUS_LABEL } from '../../domain/plateau/engine'

const NAME = { bench: 'Bench press', squat: 'Squat', deadlift: 'Deadlift' } as const
type Range = '8w' | '6m' | '1y' | 'all'
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1)
const RANGE_DAYS: Record<Range, number> = { '8w': 56, '6m': 183, '1y': 365, all: 100_000 }
const fmt = (kg: number | null | undefined, unit: MassUnit, d = 0) =>
  kg == null ? '—' : fromKg(kg, unit).toLocaleString('en-US', { maximumFractionDigits: d })

export function LiftDetail({ liftKey }: { liftKey: string }) {
  const { db } = useDb()
  const profile = useProfile()
  const dash = useDashboard()
  const plateau = usePlateau()
  const goals = useGoals(null)
  const unit: MassUnit = profile?.unitSystem ?? 'lb'
  const [range, setRange] = useState<Range>('6m')
  const lift = dash?.lifts.find((l) => l.lift === liftKey)
  // Use the exact evidence behind this lift so deleted or abandoned sessions cannot supply a PR.
  const evidenceIds = useMemo(() => lift?.points.flatMap((point) => point.setIds) ?? [], [lift])
  const sets = useLiveQuery(() => db.sets.bulkGet(evidenceIds), [db, evidenceIds])
  const prByReps = useMemo(() => {
    const best = new Map<number, { kg: number; estimate: number | null; date: string; sessionId: string }>()
    for (const set of sets ?? []) {
      if (!set || set.deletedAt !== null || set.loadKg === null || set.reps === null || set.reps > 12) continue
      const current = best.get(set.reps)
      if (!current || set.loadKg > current.kg)
        best.set(set.reps, { kg: set.loadKg, estimate: effortEstimate(set), date: set.localDate, sessionId: set.sessionId })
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
    .filter((p) => p.estimate !== null)
    .map((p) => ({ x: dayNumber(p.localDate), y: fromKg(p.estimate!, unit) }))
  const repsOnly = pts
    .filter((p) => p.repsOnly !== null)
    .map((p) => ({ x: dayNumber(p.localDate), y: fromKg(p.repsOnly!, unit) }))
  const singles = pts
    .filter((p) => p.bestSingle !== null)
    .map((p) => ({ x: dayNumber(p.localDate), y: fromKg(p.bestSingle!, unit) }))
  const t = lift.trend
  const mine = goals?.views.filter((v) => !v.habit && v.goal.lifts.includes(lift.lift)) ?? []

  return (
    <div className="mx-auto max-w-3xl px-4 pb-12">
      <header className="safe-top">
        <BackButton label="Progress" onClick={() => back({ name: 'progress' })} />
        <div className="flex items-start justify-between gap-3">
          <h1 className="min-w-0 text-[28px] font-bold leading-tight">{NAME[lift.lift]}</h1>
          <AskApex intents={screenIntents('lift', { lift: lift.lift })} className="shrink-0" />
        </div>
        <p className="text-[14px] text-text-2">
          Counts only sets that meet your saved lift standard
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
        {est.length || singles.length ? (
          <LineChart
            ariaLabel={`${NAME[lift.lift]}: estimated max ${est.length ? `from ${Math.round(est[0]!.y)} to ${Math.round(est[est.length - 1]!.y)} ${unit}` : 'not available'}; ${singles.length} workouts with actual singles`}
            series={[
              {
                id: 'est',
                label: 'Estimated max',
                points: est,
                style: 'dashed',
                tone: 'accent',
                area: true,
              },
              ...(repsOnly.length
                ? [
                    {
                      id: 'reps',
                      label: 'Without the reps left',
                      points: repsOnly,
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
                `Without the reps left (${unit})`,
                'Work sets',
                'Avg RIR',
              ],
              rows: pts.map((p) => [
                formatLocalDate(p.localDate, { withYear: true }),
                p.estimate !== null ? fmt(p.estimate, unit, 1) : '—',
                p.bestSingle !== null ? fmt(p.bestSingle, unit) : '—',
                p.repsOnly !== null ? fmt(p.repsOnly, unit, 1) : '—',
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
          The estimated max counts the reps you did and the reps you had left. Where you didn’t log those, it uses the
          planned number.
        </p>
      </Card>

      <SectionTitle>Trend</SectionTitle>
      <Card className="space-y-2 text-[15px]">
        {t.status === 'ok' && t.slopePerWeek !== null ? (
          <>
            <p>
              <span className="num font-semibold">
                {cap(formatTrend(t.slopePerWeek, unit))}
              </span>{' '}
              <span className="text-text-2">
                in your estimated max, over {t.n} workouts in {Math.round(t.spanDays / 7)} weeks. One good or
                bad day hardly moves it.
              </span>
            </p>
            {t.lowPerWeek !== null && t.highPerWeek !== null ? (
              <p className="num text-[13px] text-text-2">
                Could be anywhere from {fmt(t.lowPerWeek, unit, 1)} to {fmt(t.highPerWeek, unit, 1)} {unit} a
                week.
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-text-2">{t.reason ?? 'Not enough comparable data yet.'}</p>
        )}
      </Card>

      {mine.length ? (
        <>
          <SectionTitle>{mine.length > 1 ? 'Goals it counts toward' : 'Goal it counts toward'}</SectionTitle>
          <ul className="card divide-y divide-[var(--line)] p-0" aria-label="Goals for this lift">
            {mine.map((v) => (
              <li key={v.goal.id}><GoalRow view={v} unit={unit} asOf={dash.asOf} /></li>
            ))}
          </ul>
        </>
      ) : null}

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
                    {reps === 1 ? 'actual' : fmt(b.estimate, unit)}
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

      <SectionTitle>Recent workouts</SectionTitle>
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
                  {p.estimate !== null ? ` · est. ${fmt(p.estimate, unit)}` : ''}
                </span>
                {p.bestSingle !== null ? <Badge tone="good">single</Badge> : null}
              </button>
            </li>
          ))}
        {lift.points.length === 0 ? (
          <li className="px-4 py-3 text-[14px] text-text-2">No workouts yet.</li>
        ) : null}
      </ul>
    </div>
  )
}

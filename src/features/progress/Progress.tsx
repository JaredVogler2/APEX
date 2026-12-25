import { useProfile, useSetting } from '../../app/db-context'
import { Link, useRoute } from '../../app/router'
import { useDashboard } from '../../app/useDashboard'
import type { Dashboard } from '../../domain/analytics/dashboard'
import { MUSCLE_LABEL } from '../../domain/catalog/labels'
import type { MuscleId } from '../../domain/catalog/types'
import { formatLocalDate } from '../../domain/time/time'
import { fromKg, type MassUnit } from '../../domain/units/mass'
import { BodyHeatMap } from '../body/BodyHeatMap'
import { SETTINGS } from '../../data/settings'
import { BODY_REGIONS, REGION_INFO } from '../../domain/body/muscleBalance'
import { recentTrainingWeeks } from '../../domain/load/metrics'
import { BarChart, Sparkline } from '../../ui/charts'
import { Icon } from '../../ui/Icon'
import { usePlateau } from '../../app/usePlateau'
import { useActiveTrainingFocus } from '../../app/useTrainingFocus'
import { STATUS_LABEL, type PlateauStatus } from '../../domain/plateau/engine'
import { Badge, Card, EmptyState, PageHeader, SectionTitle, Skeleton } from '../../ui/primitives'
import { screenIntents } from '../../coach/intents'
import { useFlag } from '../../app/useFlag'
import { AskApex } from '../coach/AskApex'
import { GoalTrainingPriorities } from './GoalTrainingPriorities'
import { AskWeaknessCoach } from './WeaknessInvestigation'

const LIFT_NAME = { bench: 'Bench press', squat: 'Squat', deadlift: 'Deadlift' } as const
const fmt = (kg: number | null | undefined, unit: MassUnit, d = 0) =>
  kg == null ? '—' : fromKg(kg, unit).toLocaleString('en-US', { maximumFractionDigits: d })

export function Progress() {
  const profile = useProfile()
  const dash = useDashboard()
  const plateau = usePlateau()
  const focus = useActiveTrainingFocus()
  const [lab] = useFlag('lab')
  const unit: MassUnit = profile?.unitSystem ?? 'lb'
  const route = useRoute()
  const openInvestigation = route.name === 'progress' && route.investigation === true
  return (
    <div className="mx-auto max-w-5xl px-4 pb-10">
      <PageHeader
        title="Progress"
        subtitle="Your training history, strength goals and weekly workload."
        actions={
          <AskApex
            intents={screenIntents('progress', {
              hasFocus: !!focus,
              stalled: plateau?.reports
                .filter((r) => r.analysis.status === 'plateau' || r.analysis.status === 'regression')
                .map((r) => r.lift),
            })}
          />
        }
      />
      {dash && (dash.totalSessions > 0 || dash.weeks.length > 0) ? <WeekOverview dash={dash} /> : null}
      <Link
        to={{ name: 'muscle-map' }}
        className="card mt-2 flex min-h-14 items-center gap-3 p-3.5"
      >
        <Icon name="activity" size={21} className="shrink-0 text-accent-ink" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Muscle map</span>
          <span className="block text-[13px] text-text-2">See training balance and weekly sets by muscle.</span>
        </span>
        <Icon name="chevronRight" size={18} className="shrink-0 text-text-3" />
      </Link>
      <Link
        to={{ name: 'strength-balance' }}
        className="card mt-2 flex min-h-14 items-center gap-3 p-3.5"
      >
        <Icon name="scale" size={21} className="shrink-0 text-accent-ink" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Strength balance</span>
          <span className="block text-[13px] text-text-2">Find a lift or a side that has always been behind.</span>
        </span>
        <Icon name="chevronRight" size={18} className="shrink-0 text-text-3" />
      </Link>
      {!dash ? (
        <div className="space-y-3">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      ) : (
        <div className="grid gap-x-6 lg:grid-cols-2">
          <div>
            <GoalTrainingPriorities dash={dash} unit={unit} openInvestigation={openInvestigation} />
            <SectionTitle>Goals</SectionTitle>
            <div className="space-y-3">
              {dash.goals.length === 0 ? (
                <Card>
                  <EmptyState icon="target" title="No goals">
                    <Link to={{ name: 'settings-section', section: 'goals' }} className="font-semibold text-accent-ink underline">Set a training goal</Link> to track it here.
                  </EmptyState>
                </Card>
              ) : null}
              {dash.goals.map((g) => (
                <GoalCard key={g.goalId} g={g} unit={unit} dash={dash} />
              ))}
            </div>
            <SectionTitle>Lifts</SectionTitle>
            <div className="space-y-3">
              {dash.lifts.map((l) => (
                <Link
                  key={l.lift}
                  to={{ name: 'lift', key: l.lift }}
                  className="card flex items-center gap-3 p-4"
                >
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                      {LIFT_NAME[l.lift]}
                      {plateau ? <PlateauBadge status={plateau.reports.find((r) => r.lift === l.lift)?.analysis.status} /> : null}
                    </p>
                    <p className="num text-[13px] text-text-2">
                      {l.latestE1rm !== null
                        ? `Est. max ${fmt(l.latestE1rm, unit)} ${unit}`
                        : 'No sets on your competition standard yet'}
                      {l.bestSingleAllTime !== null
                        ? ` · best single ${fmt(l.bestSingleAllTime, unit)}`
                        : ''}
                    </p>
                    <p className="text-[13px] text-text-3">
                      {l.trend.status === 'ok' && l.trend.slopePerWeek !== null
                        ? `Trend ${l.trend.slopePerWeek >= 0 ? '+' : '−'}${fmt(Math.abs(l.trend.slopePerWeek), unit, 1)} ${unit}/week (${l.trend.n} sessions)`
                        : l.trend.reason}
                    </p>
                  </div>
                  <div className="w-24 shrink-0">
                    {l.points.filter((p) => p.e1rm !== null).length >= 2 ? (
                      <Sparkline
                        points={l.points
                          .filter((p) => p.e1rm !== null)
                          .slice(-12)
                          .map((p) => fromKg(p.e1rm!, unit))}
                        dashed
                        ariaLabel={`${LIFT_NAME[l.lift]} estimated max trend`}
                        height={40}
                      />
                    ) : null}
                  </div>
                  <Icon name="chevronRight" size={18} className="shrink-0 text-text-3" />
                </Link>
              ))}
              <Link to={{ name: 'plateau' }} className="card flex items-center gap-3 p-4">
                <Icon name="activity" size={22} className="text-accent-ink" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">Plateau check</p>
                  <p className="text-[13px] text-text-2">Status per lift, possible causes and one reversible change to test</p>
                </div>
                <Icon name="chevronRight" size={18} className="shrink-0 text-text-3" />
              </Link>
              {lab ? (
                <Link to={{ name: 'lab' }} className="card flex items-center gap-3 p-4" data-testid="lab-entry">
                  <Icon name="flaskConical" size={22} className="text-accent-ink" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">Strength lab</p>
                    <p className="text-[13px] text-text-2">Your experiments, exploratory exercise links and plan comparisons</p>
                  </div>
                  <Icon name="chevronRight" size={18} className="shrink-0 text-text-3" />
                </Link>
              ) : null}
            </div>
            <SectionTitle>Body</SectionTitle>
            <Link to={{ name: 'body' }} className="card flex items-center gap-3 p-4">
              <Icon name="scale" size={22} className="text-accent-ink" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">Body weight, composition &amp; FFMI</p>
                <p className="num text-[13px] text-text-2">
                  {dash.body.currentKg !== null
                    ? `${fmt(dash.body.currentKg, unit, 1)} ${unit} ${dash.body.enoughData ? 'trend' : 'latest'}`
                    : 'Not logged'}
                  {dash.body.change28Kg !== null
                    ? ` · ${dash.body.change28Kg >= 0 ? '+' : '−'}${fmt(Math.abs(dash.body.change28Kg), unit, 1)} over 28 days`
                    : ''}
                </p>
                {dash.dots !== null ? (
                  <p className="num text-[13px] text-text-3">
                    DOTS {dash.dots.toFixed(1)} (confirmed total, trend body weight)
                  </p>
                ) : null}
              </div>
              <Icon name="chevronRight" size={18} className="text-text-3" />
            </Link>
          </div>
          <div>
            <TrainingLoad dash={dash} />
          </div>
        </div>
      )}
    </div>
  )
}

function GoalCard({
  g,
  unit,
  dash,
}: {
  g: Dashboard['goals'][number]
  unit: MassUnit
  dash: Dashboard
}) {
  return (
    <Card aria-label={g.title}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-semibold">{g.title}</p>
        {g.achieved ? (
          <Badge tone="good">
            <Icon name="trophy" size={13} /> Achieved
          </Badge>
        ) : g.remainingKg !== null ? (
          <Badge tone="accent">
            {fmt(g.remainingKg, unit)} {unit} to go
          </Badge>
        ) : (
          <Badge>Not yet counted</Badge>
        )}
      </div>
      <table className="mt-3 w-full text-[14px]">
        <caption className="sr-only">{g.title} by lift</caption>
        <thead>
          <tr className="text-left text-[12px] text-text-2">
            <th scope="col" className="pb-1 font-semibold">
              Lift
            </th>
            <th scope="col" className="pb-1 text-right font-semibold">
              Confirmed single
            </th>
            <th scope="col" className="pb-1 text-right font-semibold">
              Estimate
            </th>
          </tr>
        </thead>
        <tbody>
          {g.lines.map((l) => (
            <tr key={l.lift} className="border-t border-line">
              <td className="py-1.5">{LIFT_NAME[l.lift]}</td>
              <td className="num py-1.5 text-right font-semibold">
                {l.best
                  ? `${fmt(l.best.kg, unit)}${l.best.localDate ? ` · ${formatLocalDate(l.best.localDate)}` : ''}`
                  : '—'}
              </td>
              <td className="num py-1.5 text-right text-text-2">
                {l.estimatedKg !== null ? `${fmt(l.estimatedKg, unit)} est.` : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {g.kind === 'total' ? (
        <div className="mt-3 space-y-1 text-[13px] text-text-2">
          <p>
            Rolling best total
            {g.windowStart ? ` (since ${formatLocalDate(g.windowStart, { withYear: true })})` : ''}:{' '}
            <span className="num font-semibold text-text">
              {g.rollingTotalKg !== null ? `${fmt(g.rollingTotalKg, unit)} ${unit}` : '—'}
            </span>
          </p>
          <p>
            Best same-day total:{' '}
            <span className="num font-semibold text-text">
              {g.sameDayTotal
                ? `${fmt(g.sameDayTotal.kg, unit)} ${unit} on ${formatLocalDate(g.sameDayTotal.localDate)}`
                : '—'}
            </span>
          </p>
          <p>
            Estimated total:{' '}
            <span className="num">
              {g.estimatedTotalKg !== null ? `${fmt(g.estimatedTotalKg, unit)} ${unit}` : '—'}
            </span>{' '}
            <span className="text-text-3">(never counted as an achievement)</span>
          </p>
          {dash.supporting ? (
            <p className="pt-1">
              Planning targets to reach the total without trading away the bench goal: squat{' '}
              <span className="num font-semibold text-text">
                {fmt(dash.supporting.squatKg, unit)}
              </span>
              , deadlift{' '}
              <span className="num font-semibold text-text">
                {fmt(dash.supporting.deadliftKg, unit)}
              </span>{' '}
              {unit}{' '}
              <span className="text-text-3">
                (
                {dash.supporting.basis === 'your-ratio'
                  ? 'your current squat:deadlift ratio'
                  : 'default 45:55 ratio'}
                )
              </span>
              .
            </p>
          ) : null}
        </div>
      ) : null}
      <p className="mt-2 text-[12px] text-text-3">
        Counts completed singles you confirmed as meeting your standard. Max testing is never
        required.
      </p>
      {!g.achieved && g.kind !== 'bodyweight' ? (
        <div className="mt-3">
          <AskWeaknessCoach goalId={g.goalId} />
        </div>
      ) : null}
    </Card>
  )
}

function WeekOverview({ dash }: { dash: Dashboard }) {
  const { start, metrics } = recentTrainingWeeks(dash.weeks, dash.asOf)[7]!
  const workSets = metrics?.workSets ?? 0
  const rated = workSets - (metrics?.effortUnknown ?? 0)
  return (
    <Card className="my-3" aria-label="Week to date">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="font-semibold">Week to date</h2>
        <span className="num text-[13px] text-text-2">{formatLocalDate(start)} – {formatLocalDate(dash.asOf)}</span>
      </div>
      <dl className="my-3 grid grid-cols-3 divide-x divide-line">
        {[
          ['Sessions finished', dash.sessionsThisWeek],
          ['Work sets logged', workSets],
          ['Effort recorded', workSets ? `${Math.round((rated / workSets) * 100)}%` : '—'],
        ].map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-col-reverse justify-end gap-0.5 px-2 first:pl-0 sm:px-4">
            <dt className="text-[13px] leading-tight text-text-2">{label}</dt>
            <dd className="num text-2xl font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      {rated < workSets ? (
        <p className="mb-1 text-[13px] text-text-2">
          {rated} of {workSets} work sets have an effort rating. Log reps in reserve or perceived exertion to track hard sets.
        </p>
      ) : null}
      <Link to={{ name: 'history' }} className="inline-flex min-h-11 items-center gap-1 text-[14px] font-semibold text-accent-ink">
        Workout history <Icon name="chevronRight" size={15} />
      </Link>
    </Card>
  )
}

function TrainingLoad({ dash }: { dash: Dashboard }) {
  const weeks = recentTrainingWeeks(dash.weeks, dash.asOf)
  const current = weeks[7]!.metrics
  const [figurePref] = useSetting(SETTINGS.bodyFigure)
  const profile = useProfile()
  const figure = figurePref === 'auto' ? (profile?.dotsCategory === 'female' ? 'female' : 'male') : figurePref
  const last4 = weeks.slice(-5, -1).flatMap((week) => week.metrics ? [week.metrics] : [])
  const muscleTotals: Partial<Record<MuscleId, number>> = {}
  for (const w of last4)
    for (const [m, v] of Object.entries(w.muscleSets) as [MuscleId, number][])
      muscleTotals[m] = (muscleTotals[m] ?? 0) + v
  const maxM = Math.max(1, ...Object.values(muscleTotals).map((v) => v ?? 0))
  const intensity = last4.reduce(
    (a, w) => ({
      lt70: a.lt70 + w.intensity.lt70,
      m: a.m + w.intensity.from70to80,
      h: a.h + w.intensity.from80to90,
      vh: a.vh + w.intensity.gte90,
    }),
    { lt70: 0, m: 0, h: 0, vh: 0 },
  )
  const totalInt = intensity.lt70 + intensity.m + intensity.h + intensity.vh
  return (
    <>
      <SectionTitle>Training load</SectionTitle>
      {!dash.weeks.length && !dash.totalSessions ? (
        <Card>
          <EmptyState icon="chartColumn" title="No training logged yet">
            <Link to={{ name: 'train' }} className="font-semibold text-accent-ink underline">Log a workout</Link> to see weekly sets, muscle exposure and intensity.
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-3">
          <Card>
            <h3 className="font-semibold">Weekly hard sets</h3>
            <p className="text-[13px] text-text-2">All exercises · 8 calendar weeks through {formatLocalDate(dash.asOf)}</p>
            <div className="mt-3">
              <BarChart
                bars={weeks.map(({ start, metrics }, i) => ({
                  label: i === 7 ? 'Now' : formatLocalDate(start),
                  value: metrics?.hardSets ?? 0,
                  tone: i === 7 ? 'accent' : 'muted',
                }))}
                format={String}
                ariaLabel={`Logged hard sets by week. ${weeks.map(({ start, metrics }) =>
                  `${formatLocalDate(start)}: ${metrics?.hardSets ?? 0}`,
                ).join(', ')}`}
              />
            </div>
            <table className="mt-3 w-full text-[13px]">
              <caption className="pb-2 text-left font-semibold">This week by lift</caption>
              <tbody>
                {(['bench', 'squat', 'deadlift', 'other'] as const).map((k) => (
                  <tr key={k} className="border-t border-line">
                    <td className="py-1 capitalize text-text-2">{k}</td>
                    <td className="num py-1 text-right font-semibold">
                      {current?.hardSetsByLift[k] ?? 0}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-[12px] text-text-3">
              A hard set has 3 or fewer reps in reserve, or an exertion rating of at least 7/10.
              Unrated sets are excluded. Each side of a unilateral exercise counts as half a set.
            </p>
          </Card>
          <Card data-testid="muscle-exposure">
            <p className="text-[14px] font-semibold text-text-2">
              Muscle exposure, last 4 full weeks <span className="font-normal text-text-3">(proxy)</span>
            </p>
            {!last4.length ? <p className="mt-2 text-[14px] text-text-2">No work sets logged in this period.</p> : null}
            <BodyHeatMap figure={figure} mode="heat" heat={Object.fromEntries(
              BODY_REGIONS.map((region) => [region,
                Math.max(0, ...REGION_INFO[region].muscles.map((muscle) => muscleTotals[muscle] ?? 0)) / maxM,
              ]),
            )} />
            <div className="grid grid-cols-2 text-center text-[12px] text-text-2" aria-hidden>
              <span>Front</span><span>Back</span>
            </div>
            <table className="mt-2 w-full text-[13px]">
              <caption className="sr-only">Sets per muscle, last 4 weeks</caption>
              <tbody>
                {(Object.entries(muscleTotals) as [MuscleId, number][])
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 8)
                  .map(([m, v]) => (
                    <tr key={m} className="border-t border-line">
                      <td className="py-1 text-text-2">{MUSCLE_LABEL[m]}</td>
                      <td className="num py-1 text-right font-semibold">
                        {(v / 4).toFixed(1)}/wk
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <p className="mt-2 text-[12px] text-text-3">
              Weekly average across four completed calendar weeks. Primary muscles count a full set and secondary muscles count half.
            </p>
          </Card>
          <Card>
            <p className="text-[14px] font-semibold text-text-2">
              Intensity, last 4 full weeks{' '}
              <span className="font-normal text-text-3">(% of recent est. max)</span>
            </p>
            {totalInt > 0 ? (
              <p className="mt-1 text-[13px] text-text-2">
                {totalInt} of {totalInt + last4.reduce((n, w) => n + w.intensity.unknown, 0)} loaded sets have a comparable reference.
              </p>
            ) : null}
            {totalInt === 0 ? (
              <p className="mt-2 text-[14px] text-text-2">
                Needs comparable estimated maxes first.
              </p>
            ) : (
              <div className="mt-3 space-y-1.5">
                {(
                  [
                    ['< 70%', intensity.lt70],
                    ['70–80%', intensity.m],
                    ['80–90%', intensity.h],
                    ['≥ 90%', intensity.vh],
                  ] as const
                ).map(([label, v]) => (
                  <div key={label} className="flex items-center gap-2 text-[13px]">
                    <span className="w-16 shrink-0 text-text-2">{label}</span>
                    <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface-3">
                      <span
                        className="block h-full rounded-full bg-accent-bright"
                        style={{ width: `${(v / totalInt) * 100}%` }}
                      />
                    </span>
                    <span className="num w-10 text-right font-semibold">
                      {Math.round((v / totalInt) * 100)}%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
          {dash.avgSessionMin !== null ? (
            <Card>
              <p className="text-[14px] font-semibold text-text-2">Sessions</p>
              <p className="num mt-1 text-[15px]">
                {dash.totalSessions} completed · average {Math.round(dash.avgSessionMin)} min (last
                10)
              </p>
            </Card>
          ) : null}
        </div>
      )}
    </>
  )
}

function PlateauBadge({ status }: { status: PlateauStatus | undefined }) {
  if (!status || status === 'insufficient') return null
  const tone = status === 'progressing' ? 'good' : status === 'regression' ? 'bad' : status === 'plateau' ? 'warn' : 'info'
  return <Badge tone={tone}>{STATUS_LABEL[status]}</Badge>
}

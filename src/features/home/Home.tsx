import { lazy, Suspense, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile, useSetting } from '../../app/db-context'
import { Link, navigate } from '../../app/router'
import { useDashboard } from '../../app/useDashboard'
import { useNow } from '../../app/useNow'
import { useTrainingFocusPrompt } from '../../app/useTrainingFocus'
import { getActiveSession } from '../../data/repositories/sessions'
import { SETTINGS } from '../../data/settings'
import type { Dashboard, LiftSummary } from '../../domain/analytics/dashboard'
import { activeElapsedSec } from '../../domain/session/state'
import {
  addDays,
  dayNumber,
  formatDuration,
  formatLocalDate,
  localDateOf,
  systemClock,
} from '../../domain/time/time'
import { fromKg, type MassUnit } from '../../domain/units/mass'
import { BrandLockup } from '../../ui/Brand'
import { Button } from '../../ui/Button'
import { BarChart, Ring, Sparkline } from '../../ui/charts'
import { cx } from '../../ui/cx'
import { Icon, type IconName } from '../../ui/Icon'
import { Badge, Banner, Skeleton } from '../../ui/primitives'
import { ExerciseThumbnail } from '../exercises/ExerciseTechnique'
import { HomeResilienceCard } from '../resilience/HomeResilienceCard'

const LIFT_NAME = { bench: 'Bench', squat: 'Squat', deadlift: 'Deadlift' } as const

// Suggestions load just after Home renders so the first paint stays light.
const ForYou = lazy(() => import('../coach/ForYou').then((m) => ({ default: m.ForYou })))
const TodayFocusCard = lazy(() =>
  import('./TodayFocusCard').then((module) => ({ default: module.TodayFocusCard })),
)

function fmt(kg: number | null | undefined, unit: MassUnit, digits = 0): string {
  if (kg === null || kg === undefined) return '—'
  const v = fromKg(kg, unit)
  return v.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 })
}

/** Weekly estimated total (sum of each lift's best e1RM to date) for the last 8 weeks. */
function estimatedTotalSeries(d: Dashboard): number[] {
  const lifts = d.lifts
  if (lifts.some((l) => !l.points.some((p) => p.e1rm !== null))) return []
  const end = dayNumber(d.asOf)
  const out: number[] = []
  for (let w = 7; w >= 0; w--) {
    const cutoff = end - w * 7
    let total = 0
    for (const l of lifts) {
      const best = l.points
        .filter((p) => dayNumber(p.localDate) <= cutoff && cutoff - dayNumber(p.localDate) <= 84)
        .reduce<number | null>(
          (m, p) => (p.e1rm !== null && (m === null || p.e1rm > m) ? p.e1rm : m),
          null,
        )
      if (best === null) return out.length >= 2 ? out : []
      total += best
    }
    out.push(total)
  }
  return out
}

export function Home() {
  const { db } = useDb()
  const profile = useProfile()
  const dash = useDashboard()
  const now = useNow(30_000)
  const active = useLiveQuery(() => getActiveSession(db), [db])
  const [lastExportAt] = useSetting(SETTINGS.lastExportAt)
  const unit: MassUnit = profile?.unitSystem ?? 'lb'
  const today = localDateOf(now, systemClock.timeZone())
  const focus = useTrainingFocusPrompt(today)
  const exportOverdue = !lastExportAt || now - lastExportAt > 14 * 86_400_000

  const benchGoal = dash?.goals.find(
    (g) => g.kind === 'lift' && g.lines.length === 1 && g.lines[0]!.lift === 'bench',
  )
  const totalGoal = dash?.goals.find((g) => g.kind === 'total')
  const est = dash ? estimatedTotalSeries(dash) : []

  return (
    <div className="mx-auto max-w-5xl px-4 pb-28">
      <header className="flex items-center justify-between gap-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] lg:hidden">
        <BrandLockup size="sm" />
        <Link
          to={{ name: 'settings' }}
          aria-label="Settings"
          className="flex size-11 shrink-0 items-center justify-center rounded-full border border-[var(--card-border)] bg-surface text-text-2"
        >
          <Icon name="settings" size={20} />
        </Link>
      </header>

      <div className="mt-5 flex items-end justify-between gap-3 lg:mt-8">
        <div className="min-w-0">
          <h1 className="text-[30px] font-bold leading-tight lg:text-[34px]">Today's training</h1>
          <p className="mt-0.5 text-[15px] text-text-2">
            {formatLocalDate(today, { withYear: true })}
          </p>
        </div>
        <Link
          to={{ name: 'train' }}
          className="flex shrink-0 items-center gap-1.5 rounded-full border border-accent-bright/50 bg-accent-soft px-3.5 py-2 text-[15px] font-semibold text-accent-ink"
          aria-label={`Session length ${profile?.sessionMinutes ?? 50} minutes. Change in Train.`}
        >
          <Icon name="timer" size={18} /> {profile?.sessionMinutes ?? 50} min
        </Link>
      </div>

      {active ? (
        <Link
          to={{ name: 'session', id: active.id }}
          className="card glow mt-4 flex items-center gap-3 p-4"
        >
          <span className="flex size-11 items-center justify-center rounded-2xl bg-accent-soft text-accent-ink">
            <Icon name="play" size={22} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold uppercase tracking-wide text-accent-ink">
              Workout in progress
            </span>
            <span className="block truncate text-[17px] font-semibold">{active.title}</span>
          </span>
          <span className="num text-[15px] text-text-2">
            {formatDuration(activeElapsedSec(active.startedAt, active.pauses, now))}
          </span>
        </Link>
      ) : null}

      {focus ? (
        <Suspense fallback={null}>
          <TodayFocusCard focus={focus} asOf={today} />
        </Suspense>
      ) : null}

      <div className="mt-4">
        <Suspense fallback={<Skeleton className="h-24 w-full" />}>
          <ForYou minutes={profile?.sessionMinutes ?? 50} />
        </Suspense>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[1.35fr_1fr]">
        <div className="space-y-4">
          {dash === undefined ? (
            <Skeleton className="h-36 w-full" />
          ) : (
            <PrimaryGoalCard dash={dash} unit={unit} benchGoal={benchGoal} />
          )}
          <div className="grid grid-cols-3 gap-2.5">
            {dash === undefined
              ? [0, 1, 2].map((i) => <Skeleton key={i} className="h-32" />)
              : dash.lifts.map((l) => (
                  <LiftTile
                    key={l.lift}
                    lift={l}
                    unit={unit}
                    highlight={l.lift === 'bench'}
                    dash={dash}
                  />
                ))}
          </div>
          {dash && totalGoal ? (
            <section className="card p-4" aria-labelledby="total-h">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 id="total-h" className="text-[14px] font-semibold text-text-2">
                    Total <span className="font-normal text-text-3">(S + B + D)</span>
                  </h2>
                  <p className="num mt-0.5 text-[34px] font-bold leading-none">
                    {totalGoal.achievedKg !== null
                      ? `${fmt(totalGoal.achievedKg, unit)} ${unit}`
                      : '—'}
                  </p>
                  <p className="mt-1 text-[13px] text-text-2">
                    Goal {fmt(totalGoal.targetKg, unit)} {unit}
                    {totalGoal.estimatedTotalKg !== null
                      ? ` · est. ${fmt(totalGoal.estimatedTotalKg, unit)} ${unit}`
                      : ''}
                  </p>
                </div>
                {totalGoal.achievedKg !== null ? (
                  <Badge tone={totalGoal.achieved ? 'good' : 'accent'}>
                    {totalGoal.achieved ? <Icon name="check" size={13} strokeWidth={3} /> : null}
                    {Math.round((totalGoal.achievedKg / totalGoal.targetKg) * 100)}%
                  </Badge>
                ) : null}
              </div>
              {est.length >= 2 ? (
                <div className="mt-3">
                  <Sparkline
                    points={est.map((v) => fromKg(v, unit))}
                    dashed
                    ariaLabel={`Estimated total over the last ${est.length} weeks, from ${fmt(est[0]!, unit)} to ${fmt(est[est.length - 1]!, unit)} ${unit}`}
                  />
                  <p className="mt-1 text-[12px] text-text-3">
                    Dashed: estimated total from logged sets (8 weeks). Only confirmed singles count
                    toward the goal.
                  </p>
                </div>
              ) : (
                <p className="mt-3 text-[13px] text-text-2">
                  {totalGoal.achievedKg === null
                    ? 'Your total appears once you confirm a single in each lift. '
                    : ''}
                  A trend appears after a few weeks of logging all three lifts.
                </p>
              )}
            </section>
          ) : null}
        </div>

        <div className="space-y-4">
          {dash ? <StatsStrip dash={dash} unit={unit} /> : <Skeleton className="h-24 w-full" />}
          <HomeResilienceCard />
          {dash && dash.weeks.length ? (
            <section className="card p-4" aria-labelledby="load-h">
              <div className="flex items-baseline justify-between">
                <h2 id="load-h" className="text-[14px] font-semibold text-text-2">
                  Hard sets per week
                </h2>
                <Link
                  to={{ name: 'progress' }}
                  className="text-[13px] font-semibold text-accent-ink"
                >
                  Details
                </Link>
              </div>
              <div className="mt-3">
                <BarChart
                  bars={lastWeeks(dash, today).map((w) => ({ label: w.label, value: w.hard }))}
                  ariaLabel={`Hard sets per week: ${lastWeeks(dash, today)
                    .map((w) => `${w.label} ${w.hard}`)
                    .join(', ')}`}
                  format={(v) => (Number.isInteger(v) ? String(v) : v.toFixed(1))}
                />
              </div>
            </section>
          ) : null}
          {exportOverdue ? (
            <Banner
              tone="warn"
              title={lastExportAt ? 'Back up your training' : 'Make your first backup'}
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => navigate({ name: 'settings-section', section: 'data' })}
                >
                  Back up now
                </Button>
              }
            >
              Your data lives only in this browser. An encrypted backup protects it if the browser
              clears storage.
            </Banner>
          ) : null}
        </div>
      </div>

      {!active ? (
        <div className="fixed inset-x-0 bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom))] z-20 px-4 pb-3 lg:static lg:mt-6 lg:px-0 lg:pb-0">
          <div className="mx-auto max-w-5xl">
            <Button
              variant="primary"
              size="xl"
              block
              icon="play"
              onClick={() => navigate({ name: 'train' })}
            >
              Start workout
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function lastWeeks(d: Dashboard, today: string): { label: string; hard: number }[] {
  const out: { label: string; hard: number }[] = []
  for (let i = 7; i >= 0; i--) {
    const start = addDays(today, -((((dayNumber(today) + 3) % 7) + 7) % 7) - i * 7)
    const w = d.weeks.find((x) => x.start === start)
    out.push({
      label: formatLocalDate(start).replace(/^(\w{3}) /, '$1 '),
      hard: w ? Math.round(w.hardSets * 10) / 10 : 0,
    })
  }
  return out
}

function PrimaryGoalCard({
  dash,
  unit,
  benchGoal,
}: {
  dash: Dashboard
  unit: MassUnit
  benchGoal: Dashboard['goals'][number] | undefined
}) {
  const bench = dash.lifts.find((l) => l.lift === 'bench')!
  if (!benchGoal) {
    return (
      <section className="card p-4">
        <p className="text-[15px] text-text-2">
          Set a goal to track progress here.{' '}
          <Link
            to={{ name: 'settings-section', section: 'goals' }}
            className="font-semibold text-accent-ink underline"
          >
            Add a goal
          </Link>
        </p>
      </section>
    )
  }
  const best = benchGoal.lines[0]!.best?.kg ?? null
  const estimate = bench.latestE1rm
  const pct = best !== null ? best / benchGoal.targetKg : 0
  const estPct = estimate !== null ? Math.min(1, estimate / benchGoal.targetKg) : null
  return (
    <section className="card overflow-hidden" aria-labelledby="pg-h">
      <div className="flex items-center gap-2.5 border-b border-line bg-surface-2/60 px-3.5 py-3 sm:gap-3 sm:px-4">
        <ExerciseThumbnail id="bench-press" />
        <div className="min-w-0 flex-1">
          <h2 id="pg-h" className="text-[20px] font-bold leading-tight">
            Bench press
          </h2>
        </div>
        <Badge tone="accent">
          {fmt(benchGoal.targetKg, unit)} {unit} goal
        </Badge>
      </div>
      <div className="p-4">
        <div className="flex items-end justify-between gap-3">
          <span className="text-[14px] text-text-2">Best confirmed single</span>
          <span className="num text-[24px] font-bold leading-none">
            {best !== null ? `${fmt(best, unit)} ${unit}` : '—'}
            {best !== null ? (
              <span className="ml-1.5 text-[14px] font-semibold text-accent-ink">
                {Math.round(pct * 100)}%
              </span>
            ) : null}
          </span>
        </div>
        <div
          className="relative mt-2 h-3 w-full overflow-hidden rounded-full bg-surface-3"
          role="progressbar"
          aria-label="Confirmed bench progress toward goal"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(Math.min(1, pct) * 100)}
        >
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-accent to-accent-bright"
            style={{ width: `${Math.min(1, pct) * 100}%` }}
          />
          {estPct !== null ? (
            <div
              className="absolute inset-y-0 w-[3px] rounded-full bg-text-2"
              style={{ left: `calc(${estPct * 100}% - 1.5px)` }}
              title="Estimated max"
            />
          ) : null}
        </div>
        <p className="mt-2 text-[13px] text-text-2">
          {estimate !== null ? (
            <>
              Estimated max {fmt(estimate, unit)} {unit}{' '}
              <span className="text-text-3">(marker; an estimate, not a lift)</span>
            </>
          ) : (
            'Log bench sets to see an estimated max.'
          )}
        </p>
      </div>
    </section>
  )
}

function LiftTile({
  lift,
  unit,
  highlight,
  dash,
}: {
  lift: LiftSummary
  unit: MassUnit
  highlight: boolean
  dash: Dashboard
}) {
  const goalLine =
    dash.goals.find((g) => g.kind === 'total')?.lines.find((l) => l.lift === lift.lift) ??
    dash.goals
      .find((g) => g.lines.some((l) => l.lift === lift.lift))
      ?.lines.find((l) => l.lift === lift.lift)
  const best = goalLine?.best?.kg ?? null
  const target = lift.targetKg
  const actualPct = best !== null && target ? best / target : null
  const estPct = lift.latestE1rm !== null && target ? lift.latestE1rm / target : null
  const shown = best ?? lift.latestE1rm
  return (
    <Link
      to={{ name: 'lift', key: lift.lift }}
      className={cx('card flex min-w-0 flex-col gap-2 p-3', highlight && 'glow')}
      aria-label={`${LIFT_NAME[lift.lift]}: ${best !== null ? `best confirmed single ${fmt(best, unit)} ${unit}` : lift.latestE1rm !== null ? `estimated max ${fmt(lift.latestE1rm, unit)} ${unit}` : 'no data yet'}${target ? `, target ${fmt(target, unit)}` : ''}`}
    >
      <span className="text-[14px] font-semibold">{LIFT_NAME[lift.lift]}</span>
      {/* On very narrow phones the ring wraps under the number instead of overflowing. */}
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="min-w-0">
          <span className="num block text-[20px] font-bold leading-none">
            {shown !== null ? fmt(shown, unit) : '—'}
          </span>
          <span className="block text-[11px] text-text-3">
            {best !== null ? unit : shown !== null ? `${unit} est.` : 'no data'}
          </span>
        </span>
        <Ring
          actual={actualPct}
          estimate={estPct}
          size={46}
          stroke={5}
          label={
            target ? `${Math.round((actualPct ?? estPct ?? 0) * 100)}% of target` : 'No target'
          }
        >
          <span className="num text-[11px] font-semibold">
            {target ? `${Math.round(Math.min(9.99, actualPct ?? estPct ?? 0) * 100)}%` : '—'}
          </span>
        </Ring>
      </div>
      <span className="truncate text-[11px] text-text-3">
        {target
          ? `${lift.targetBasis === 'goal' ? 'Goal' : 'Target'} ${fmt(target, unit)}`
          : 'No target'}
      </span>
    </Link>
  )
}

function StatsStrip({ dash, unit }: { dash: Dashboard; unit: MassUnit }) {
  const bench = dash.lifts.find((l) => l.lift === 'bench')!
  const items: { icon: IconName; label: string; value: string; sub?: ReactNode }[] = [
    {
      icon: 'scale',
      label: 'Body weight',
      value: dash.body.currentKg !== null ? `${fmt(dash.body.currentKg, unit, 1)} ${unit}` : '—',
      sub:
        dash.body.change7Kg !== null
          ? `${dash.body.change7Kg > 0 ? '▲' : '▼'} ${fmt(Math.abs(dash.body.change7Kg), unit, 1)} (7d trend)`
          : dash.body.points.length
            ? 'trend after 3 entries'
            : 'not logged',
    },
    {
      icon: 'trendingUp',
      label: 'Est. max (bench)',
      value: bench.latestE1rm !== null ? `${fmt(bench.latestE1rm, unit)} ${unit}` : '—',
      sub:
        bench.trend.status === 'ok' && bench.trend.slopePerWeek !== null
          ? `${bench.trend.slopePerWeek >= 0 ? '▲' : '▼'} ${fmt(Math.abs(bench.trend.slopePerWeek), unit, 1)}/wk trend`
          : 'needs 4+ sessions',
    },
    {
      icon: 'calendarDays',
      label: 'Consistency',
      value: `${dash.streakWeeks} wk`,
      sub: `${dash.sessionsThisWeek} this week`,
    },
  ]
  return (
    <section
      className="card grid grid-cols-3 divide-x divide-[var(--line)] p-0"
      aria-label="Key stats"
    >
      {items.map((it) => (
        <div key={it.label} className="min-w-0 px-3 py-3">
          <p className="flex items-center gap-1 text-[12px] text-text-2">
            <Icon name={it.icon} size={14} className="shrink-0 text-accent-ink" />{' '}
            <span className="truncate">{it.label}</span>
          </p>
          <p className="num mt-1 truncate text-[17px] font-bold">{it.value}</p>
          {it.sub ? <p className="num truncate text-[11px] text-text-3">{it.sub}</p> : null}
        </div>
      ))}
    </section>
  )
}

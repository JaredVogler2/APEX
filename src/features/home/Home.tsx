import { lazy, Suspense, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile, useSetting } from '../../app/db-context'
import { Link, navigate, type Route } from '../../app/router'
import { useDashboard } from '../../app/useDashboard'
import { useNow } from '../../app/useNow'
import { useTrainingFocusPrompt } from '../../app/useTrainingFocus'
import { getActiveSession } from '../../data/repositories/sessions'
import { SETTINGS } from '../../data/settings'
import type { Dashboard, LiftSummary } from '../../domain/analytics/dashboard'
import { estimatedTotalSeries } from '../../domain/strength/estimatedTotalSeries'
import { activeElapsedSec } from '../../domain/session/state'
import {
  addDays,
  formatDuration,
  formatLocalDate,
  localDateOf,
  systemClock,
  weekStart,
} from '../../domain/time/time'
import { fromKg, type MassUnit } from '../../domain/units/mass'
import { assetUrl } from '../../ui/AssetSlot'
import styles from './Home.module.css'
import { BrandLockup } from '../../ui/Brand'
import { Button } from '../../ui/Button'
import { BarChart, Ring, Sparkline } from '../../ui/charts'
import { cx } from '../../ui/cx'
import { Icon, type IconName } from '../../ui/Icon'
import { Badge, Banner, Skeleton } from '../../ui/primitives'
import { ExerciseThumbnail } from '../exercises/ExerciseTechnique'
import { HomeResilienceCard } from '../resilience/HomeResilienceCard'

const GOAL_EXERCISE = { bench: 'bench-press', squat: 'back-squat', deadlift: 'deadlift' } as const
const heroUrl = assetUrl('onboarding-hero')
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

export function Home() {
  const { db, mode } = useDb()
  const profile = useProfile()
  const dash = useDashboard()
  const now = useNow(30_000)
  const active = useLiveQuery(() => getActiveSession(db), [db])
  const [lastExportAt] = useSetting(SETTINGS.lastExportAt)
  const unit: MassUnit = profile?.unitSystem ?? 'lb'
  const today = localDateOf(now, systemClock.timeZone())
  const focus = useTrainingFocusPrompt(today)
  const exportOverdue = mode === 'real' && (!lastExportAt || now - lastExportAt > 14 * 86_400_000)

  const liftGoals =
    dash?.goals.filter((goal) => goal.kind === 'lift' && goal.lines.length === 1) ?? []
  const primaryGoal = liftGoals.find((goal) => goal.lines[0]!.lift === 'bench') ?? liftGoals[0]
  const totalGoal = dash?.goals.find((g) => g.kind === 'total')
  const weeks = dash ? lastWeeks(dash, today) : []
  const unknownEffort = weeks.reduce((total, week) => total + week.unknown, 0)
  const est = dash
    ? estimatedTotalSeries(
        dash.lifts.map((lift) => lift.points),
        dash.asOf,
      )
    : []

  return (
    <div className="mx-auto max-w-5xl px-4 pb-5 sm:px-6 lg:px-8">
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

      <section className={styles.hero} aria-labelledby="today-heading">
        {heroUrl ? <img src={heroUrl} alt="" className={styles.photo} /> : null}
        <div className={styles.heroContent}>
          <p className={styles.date}>
            <Icon name="calendarDays" size={14} /> {formatLocalDate(today, { withYear: true })}
          </p>
          <h1 id="today-heading" className={styles.heading}>
            Today's training
          </h1>
          {active ? (
            <Link to={{ name: 'session', id: active.id }} className={styles.resume}>
              <Icon name="play" size={20} />
              <span>
                <span className="block text-xs">Workout in progress</span>
                <strong>{active.title}</strong> ·{' '}
                {formatDuration(activeElapsedSec(active.startedAt, active.pauses, now))}
              </span>
              <Icon name="chevronRight" size={18} />
            </Link>
          ) : (
            <div className={styles.actions}>
              <Button
                variant="primary"
                icon="play"
                className={styles.start}
                onClick={() => navigate({ name: 'train' })}
              >
                Start workout
              </Button>
              <Link
                to={{ name: 'train' }}
                className={styles.budget}
                aria-label={`Session length ${profile?.sessionMinutes ?? 50} minutes. Change in Train.`}
              >
                <Icon name="timer" size={17} /> {profile?.sessionMinutes ?? 50} min
              </Link>
            </div>
          )}
        </div>
      </section>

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

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.15fr_1fr]">
        <div className="space-y-4">
          {dash === undefined ? (
            <Skeleton className="h-36 w-full" />
          ) : (
            <PrimaryGoalCard dash={dash} unit={unit} goal={primaryGoal} />
          )}
          <div className="grid grid-cols-3 gap-2.5">
            {dash === undefined
              ? [0, 1, 2].map((i) => <Skeleton key={i} className="h-32" />)
              : dash.lifts.map((l) => (
                  <LiftTile
                    key={l.lift}
                    lift={l}
                    unit={unit}
                    highlight={l.lift === primaryGoal?.lines[0]?.lift}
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
                    The dashed line shows {est.length} weekly estimates. Each sums the best
                    estimated max for each lift in the preceding 12 weeks.
                  </p>
                </div>
              ) : (
                <p className="mt-3 text-[13px] text-text-2">
                  {totalGoal.achievedKg === null
                    ? 'Your total needs qualifying singles under your goal rules. '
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
                  bars={weeks.map((w) => ({ label: w.label, value: w.hard }))}
                  ariaLabel={`Hard sets per week: ${weeks
                    .map((w) => `${w.label} ${w.hard}`)
                    .join(', ')}`}
                  format={(v) => (Number.isInteger(v) ? String(v) : v.toFixed(1))}
                />
                <p className="mt-2 text-[12px] text-text-2">
                  Counts work sets with 3 or fewer reps in reserve.
                  {unknownEffort > 0 &&
                    ` Effort was unlogged for ${unknownEffort} additional set${unknownEffort === 1 ? '' : 's'}.`}
                </p>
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
              Download a backup to keep a copy of your training records outside this browser.
            </Banner>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function lastWeeks(
  d: Dashboard,
  today: string,
): { label: string; hard: number; unknown: number }[] {
  const out: { label: string; hard: number; unknown: number }[] = []
  for (let i = 7; i >= 0; i--) {
    const start = addDays(weekStart(today), -i * 7)
    const w = d.weeks.find((x) => x.start === start)
    out.push({
      label: formatLocalDate(start),
      hard: w?.hardSets ?? 0,
      unknown: w?.effortUnknown ?? 0,
    })
  }
  return out
}

function PrimaryGoalCard({
  dash,
  unit,
  goal,
}: {
  dash: Dashboard
  unit: MassUnit
  goal: Dashboard['goals'][number] | undefined
}) {
  if (!goal) {
    if (dash.goals.length) return null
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
  const { best: record, lift } = goal.lines[0]!
  const label = lift === 'bench' ? 'Bench press' : LIFT_NAME[lift]
  const singleLabel = record?.baselineId
    ? 'Self-reported single'
    : record?.verification === 'none'
      ? 'Best logged single'
      : 'Best confirmed single'
  const best = record?.kg ?? null
  const estimate = dash.lifts.find((item) => item.lift === lift)?.latestE1rm ?? null
  const pct = best !== null ? best / goal.targetKg : 0
  const estPct = estimate !== null ? Math.min(1, estimate / goal.targetKg) : null
  return (
    <section className="card overflow-hidden" aria-labelledby="pg-h">
      <div className="flex items-center gap-2.5 border-b border-line bg-surface-2/60 px-3.5 py-3 sm:gap-3 sm:px-4">
        <ExerciseThumbnail id={GOAL_EXERCISE[lift]} />
        <div className="min-w-0 flex-1">
          <h2 id="pg-h" className="text-[20px] font-bold leading-tight">
            {label}
          </h2>
        </div>
        <Badge tone="accent">
          {fmt(goal.targetKg, unit)} {unit} goal
        </Badge>
      </div>
      <div className="p-4">
        <div className="flex items-end justify-between gap-3">
          <span className="text-[14px] text-text-2">{singleLabel}</span>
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
          aria-label={`${singleLabel} toward ${label.toLowerCase()} goal`}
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
              <span className="text-text-3">(vertical marker)</span>
            </>
          ) : (
            `Log ${label.toLowerCase()} sets to see an estimated max.`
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
  const goalLine = (
    dash.goals.find((g) => g.kind === 'lift' && g.lines.some((line) => line.lift === lift.lift)) ??
    dash.goals.find((g) => g.kind === 'total')
  )?.lines.find((line) => line.lift === lift.lift)
  const best = goalLine?.best?.kg ?? null
  const target = lift.targetKg
  const actualPct = best !== null && target ? best / target : null
  const estPct = lift.latestE1rm !== null && target ? lift.latestE1rm / target : null
  const shown = best ?? lift.latestE1rm
  const shownPct = actualPct ?? estPct
  const bestKind = goalLine?.best?.baselineId
    ? 'self-reported single'
    : goalLine?.best?.verification === 'none'
      ? 'logged single'
      : 'confirmed single'
  return (
    <Link
      to={{ name: 'lift', key: lift.lift }}
      className={cx('card flex min-w-0 flex-col gap-2 p-3', highlight && 'glow')}
      aria-label={`${LIFT_NAME[lift.lift]}: ${best !== null ? `best ${bestKind} ${fmt(best, unit)} ${unit}` : lift.latestE1rm !== null ? `estimated max ${fmt(lift.latestE1rm, unit)} ${unit}` : 'no data yet'}${target ? `, target ${fmt(target, unit)}` : ''}`}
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
            shownPct !== null
              ? `${Math.round(shownPct * 100)}% of target${actualPct === null ? ', estimated' : ''}`
              : target
                ? 'No lift logged yet'
                : 'No target'
          }
        >
          <span className="num text-[11px] font-semibold">
            {shownPct !== null ? `${Math.round(shownPct * 100)}%` : '—'}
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
  const items: { icon: IconName; label: string; to: Route; value: string; sub?: ReactNode }[] = [
    {
      icon: 'scale',
      label: 'Body weight',
      to: { name: 'body' },
      value: dash.body.currentKg !== null ? `${fmt(dash.body.currentKg, unit, 1)} ${unit}` : '—',
      sub:
        dash.body.change7Kg !== null
          ? `${dash.body.change7Kg === 0 ? '↔' : dash.body.change7Kg > 0 ? '▲' : '▼'} ${fmt(Math.abs(dash.body.change7Kg), unit, 1)} (7d trend)`
          : dash.body.points.length
            ? dash.body.enoughData
              ? 'needs 7 days of history'
              : 'trend after 3 entries'
            : 'not logged',
    },
    {
      icon: 'trendingUp',
      label: 'Bench estimate',
      to: { name: 'lift', key: 'bench' },
      value: bench.latestE1rm !== null ? `${fmt(bench.latestE1rm, unit)} ${unit}` : '—',
      sub:
        bench.trend.status === 'ok' && bench.trend.slopePerWeek !== null
          ? `${bench.trend.slopePerWeek === 0 ? '↔' : bench.trend.slopePerWeek > 0 ? '▲' : '▼'} ${fmt(Math.abs(bench.trend.slopePerWeek), unit, 1)}/wk trend`
          : 'needs 4+ sessions',
    },
    {
      icon: 'calendarDays',
      label: 'Consistency',
      to: { name: 'history' },
      value: `${dash.streakWeeks} wk`,
      sub: `${dash.sessionsThisWeek} this week`,
    },
  ]
  return (
    <section className={`card ${styles.stats}`} aria-label="Key stats">
      {items.map((it) => (
        <Link key={it.label} to={it.to} className={styles.stat}>
          <span className={styles.statLabel}>
            <Icon name={it.icon} size={15} /> {it.label}
          </span>
          <strong className="num text-[18px]">{it.value}</strong>
          {it.sub ? <span className="num text-[12px] text-text-2">{it.sub}</span> : null}
        </Link>
      ))}
    </section>
  )
}

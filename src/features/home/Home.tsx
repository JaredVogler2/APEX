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
import {
  addDays,
  formatLocalDate,
  localDateOf,
  systemClock,
  weekStart,
} from '../../domain/time/time'
import { fromKg, type MassUnit } from '../../domain/units/mass'
import styles from './Home.module.css'
import { BrandLockup } from '../../ui/Brand'
import { Button } from '../../ui/Button'
import { BarChart, Ring } from '../../ui/charts'
import { cx } from '../../ui/cx'
import { Icon, type IconName } from '../../ui/Icon'
import { Banner, Skeleton } from '../../ui/primitives'
import { HomeResilienceCard } from '../resilience/HomeResilienceCard'
import { FirstWeeks, isStarting } from './FirstWeeks'
import { TodayLoading } from './TodayShell'

const LIFT_NAME = { bench: 'Bench', squat: 'Squat', deadlift: 'Deadlift' } as const

// The planner loads just after Home renders so the first paint stays light.
const Today = lazy(() => import('./Today').then((m) => ({ default: m.Today })))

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
  const active = useLiveQuery(async () => (await getActiveSession(db)) ?? null, [db])
  const [lastExportAt] = useSetting(SETTINGS.lastExportAt)
  const unit: MassUnit = profile?.unitSystem ?? 'lb'
  const today = localDateOf(now, systemClock.timeZone())
  const focus = useTrainingFocusPrompt(today)
  const exportOverdue = mode === 'real' && (!lastExportAt || now - lastExportAt > 14 * 86_400_000)

  const weeks = dash ? lastWeeks(dash, today) : []
  // Tiles full of dashes tell a new athlete nothing; they come with the first numbers.
  const empty = !!dash && dash.totalSessions === 0 && dash.lifts.every((l) => !l.now)
  const unknownEffort = weeks.reduce((total, week) => total + week.unknown, 0)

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

      {active === undefined ? (
        <TodayLoading today={today} />
      ) : (
        <Suspense fallback={<TodayLoading today={today} />}>
          <Today today={today} active={active} focus={focus ?? null} />
        </Suspense>
      )}

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.15fr_1fr]">
        <div className="space-y-4">
          {dash && isStarting(dash) ? <FirstWeeks dash={dash} /> : null}
          {empty ? null : (
            <div className="grid grid-cols-3 gap-2.5">
              {dash === undefined
                ? [0, 1, 2].map((i) => <Skeleton key={i} className="h-32" />)
                : dash.lifts.map((l) => (
                    <LiftTile
                      key={l.lift}
                      lift={l}
                      unit={unit}
                      highlight={dash.goals.some((g) => g.kind === 'lift' && g.lines[0]?.lift === l.lift)}
                      dash={dash}
                    />
                  ))}
            </div>
          )}
          <HomeResilienceCard />
        </div>

        <div className="space-y-4">
          {!dash ? <Skeleton className="h-24 w-full" /> : empty ? null : <StatsStrip dash={dash} unit={unit} />}
          {dash && dash.weeks.length ? (
            <section className="card p-4" aria-labelledby="load-h">
              <div className="flex items-baseline justify-between">
                <h2 id="load-h" className="text-[14px] font-semibold text-text-2">
                  Hard sets per week
                </h2>
                <Link
                  to={{ name: 'progress' }}
                  className="reach text-[13px] font-semibold text-accent-ink"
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
        </div>
      </div>
      {exportOverdue ? (
        <div className="mt-4">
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
        </div>
      ) : null}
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
  const estimate = lift.now?.kg ?? null
  const estPct = estimate !== null && target ? estimate / target : null
  const shown = best ?? estimate
  const shownPct = actualPct ?? estPct
  const slope = lift.trend.status === 'ok' ? lift.trend.slopePerWeek : null
  const change = slope === null ? null : fmt(Math.abs(slope), unit, 1)
  const weekly = slope === null ? null : change === '0' ? '↔ steady' : `${slope > 0 ? '▲' : '▼'} ${change} ${unit}/wk`
  const bestKind = goalLine?.best?.baselineId
    ? 'self-reported single'
    : goalLine?.best?.verification === 'none'
      ? 'logged single'
      : 'confirmed single'
  return (
    <Link
      to={{ name: 'lift', key: lift.lift }}
      className={cx('card flex min-w-0 flex-col gap-2 p-3', highlight && 'glow')}
      aria-label={`${LIFT_NAME[lift.lift]}: ${best !== null ? `best ${bestKind} ${fmt(best, unit)} ${unit}` : estimate !== null ? `estimated max ${fmt(estimate, unit)} ${unit}` : 'no data yet'}${target ? `, target ${fmt(target, unit)}` : ''}${slope !== null ? `, ${change === '0' ? 'steady' : `${slope > 0 ? 'up' : 'down'} ${change} ${unit} a week`}` : ''}`}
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
      <span className="num text-[11px] text-text-3">
        <span className="block truncate">{target ? `${lift.targetBasis === 'goal' ? 'Goal' : 'Target'} ${fmt(target, unit)}` : 'No target'}</span>
        <span className="block truncate">{weekly ?? 'Trend after 4 workouts'}</span>
      </span>
    </Link>
  )
}

function StatsStrip({ dash, unit }: { dash: Dashboard; unit: MassUnit }) {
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

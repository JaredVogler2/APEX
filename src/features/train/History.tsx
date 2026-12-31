import { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../app/db-context'
import { back, navigate } from '../../app/router'
import { listSessions } from '../../data/repositories/sessions'
import type { SessionRecord, SetLog } from '../../data/records'
import { getExercise } from '../../domain/catalog/catalog'
import { activeElapsedSec } from '../../domain/session/state'
import {
  addDays,
  dayNumber,
  formatLocalDate,
  formatMinutes,
  localDateOf,
  systemClock,
  weekStart,
} from '../../domain/time/time'
import { formatMass } from '../../domain/units/mass'
import { cx } from '../../ui/cx'
import { EmptyState, PageHeader, SectionTitle } from '../../ui/primitives'
import { Button } from '../../ui/Button'
import { BackButton } from '../settings/SettingsPage'
import { useNow } from '../../app/useNow'

export function History() {
  const { db } = useDb()
  const profile = useProfile()
  const unit = profile?.unitSystem ?? 'lb'
  const now = useNow(60_000)
  const sessions = useLiveQuery(() => listSessions(db), [db])
  const sets = useLiveQuery(
    async () => (await db.sets.toArray()).filter((s) => s.deletedAt === null),
    [db],
  )
  const setsBySession = useMemo(() => {
    const m = new Map<string, SetLog[]>()
    for (const s of sets ?? []) m.set(s.sessionId, [...(m.get(s.sessionId) ?? []), s])
    return m
  }, [sets])

  const today = localDateOf(now, systemClock.timeZone())
  const trainedDays = new Set(
    (sessions ?? []).filter((s) => s.status === 'completed').map((s) => s.localDate),
  )
  const start = addDays(weekStart(today), -7 * 7)
  const weeks = Array.from({ length: 8 }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)),
  )

  const byMonth = new Map<string, SessionRecord[]>()
  for (const s of sessions ?? []) {
    const k = s.localDate.slice(0, 7)
    byMonth.set(k, [...(byMonth.get(k) ?? []), s])
  }

  return (
    <div className="mx-auto max-w-xl px-4 pb-10">
      <PageHeader
        title="History"
        back={<BackButton label="Train" onClick={() => back({ name: 'train' })} />}
      />
      <Button block icon="camera" className="mb-3" onClick={() => navigate({ name: 'paper' })}>
        Import paper workout
      </Button>
      <section aria-label="Last 8 weeks" className="card p-4">
        <div
          className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold text-text-3"
          aria-hidden
        >
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        <div className="mt-1.5 grid grid-cols-7 gap-1.5">
          {weeks.flat().map((d) => {
            const on = trainedDays.has(d)
            const future = dayNumber(d) > dayNumber(today)
            return (
              <span
                key={d}
                title={formatLocalDate(d, { withYear: true })}
                aria-label={`${formatLocalDate(d, { withYear: true })}${on ? ': trained' : ''}`}
                role="img"
                className={cx(
                  'aspect-square rounded-md',
                  on ? 'bg-accent' : future ? 'bg-transparent' : 'bg-surface-2',
                  d === today && 'ring-2 ring-text',
                )}
              />
            )
          })}
        </div>
        <p className="mt-2 text-[13px] text-text-2">
          {[...trainedDays].filter((d) => dayNumber(d) >= dayNumber(start)).length} training days in
          the last 8 weeks
        </p>
      </section>

      {sessions && sessions.length === 0 ? (
        <EmptyState
          icon="calendarDays"
          title="No workouts yet"
          action={
            <Button variant="primary" onClick={() => navigate({ name: 'train' })}>
              Start one
            </Button>
          }
        >
          Finished workouts appear here with their sets and PRs.
        </EmptyState>
      ) : null}

      {[...byMonth.entries()].map(([month, list]) => (
        <div key={month}>
          <SectionTitle>
            {new Date(`${month}-01T12:00:00Z`).toLocaleDateString('en-US', {
              month: 'long',
              year: 'numeric',
              timeZone: 'UTC',
            })}
          </SectionTitle>
          <ul className="card divide-y divide-[var(--line)] p-0">
            {list.map((s) => {
              const ss = setsBySession.get(s.id) ?? []
              const work = ss.filter((x) => x.setType !== 'warmup')
              const top = work
                .filter((x) => x.loadKg !== null && x.loadConvention === 'total')
                .sort((a, b) => (b.loadKg ?? 0) - (a.loadKg ?? 0))[0]
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => navigate({ name: 'session-review', id: s.id })}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2"
                  >
                    <span className="flex w-11 shrink-0 flex-col items-center rounded-xl bg-surface-2 py-1">
                      <span className="text-[11px] font-semibold uppercase text-text-2">
                        {formatLocalDate(s.localDate).split(' ')[0]}
                      </span>
                      <span className="num text-[17px] font-bold leading-tight">
                        {s.localDate.slice(8)}
                      </span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{s.title}</span>
                      <span className="num block truncate text-[13px] text-text-2">
                        {formatMinutes(
                          activeElapsedSec(
                            s.startedAt,
                            s.pauses,
                            s.endedAt ?? s.updatedAt,
                            s.endedAt,
                          ),
                        )}{' '}
                        · {work.length} sets
                        {top
                          ? ` · ${getExercise(top.exerciseId)?.name} ${formatMass(top.loadKg, unit, { entered: top.entered })}×${top.reps}`
                          : ''}
                        {s.status === 'abandoned' ? ' · no sets' : ''}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </div>
  )
}

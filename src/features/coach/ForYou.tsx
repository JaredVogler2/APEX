import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useSetting } from '../../app/db-context'
import { navigate } from '../../app/router'
import { useDashboard } from '../../app/useDashboard'
import { useNow } from '../../app/useNow'
import { usePlateau } from '../../app/usePlateau'
import type { PlannerState } from '../../app/usePlanner'
import { useResilience } from '../../app/useResilience'
import { useWeeklyReview } from '../../app/weeklyReview'
import { screenIntents, type IntentCall } from '../../coach/intents'
import {
  dismiss,
  localSuggestions,
  type Suggestion,
  type SuggestionKind,
} from '../../coach/suggestions'
import { getActiveProgram } from '../../data/repositories/programs'
import { listExperiments } from '../../data/repositories/experiments'
import { useFlag } from '../../app/useFlag'
import { SETTINGS } from '../../data/settings'
import { templateById } from '../../domain/planner/templates'
import { weekReview } from '../../domain/planner/weekly'
import { weekRange } from '../../domain/review/words'
import { Button, IconButton } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Icon, type IconName } from '../../ui/Icon'
import { Skeleton } from '../../ui/primitives'
import { AskApex } from './AskApex'

const KIND_ICON: Record<SuggestionKind, IconName> = {
  safety: 'shieldExclamationPoint',
  checkin: 'heartPulse',
  week: 'clipboardCheck',
  plateau: 'gauge',
  limiter: 'trendingUp',
  tendon: 'activity',
  review: 'clipboardCheck',
  block: 'calendarDays',
  goal: 'trophy',
  experiment: 'flaskConical',
}

const ROUTE_LABEL = {
  resilience: 'Open Resilience',
  plan: 'Open plan',
  progress: 'Open Progress',
  goals: 'Open goals',
  lab: 'Open Strength lab',
  'weekly-review': 'Open your review',
} as const

/** Sessions the athlete already reviewed with the coach (from recent conversations). */
function useReviewedSessions(): Set<string> | undefined {
  const { db } = useDb()
  return useLiveQuery(async () => {
    const recent = await db.coachMessages.orderBy('createdAt').reverse().limit(300).toArray()
    const ids = new Set<string>()
    for (const m of recent) {
      const intent = m.intent as IntentCall | null
      const sid =
        intent?.id === 'review-session'
          ? (intent.params as { sessionId?: unknown }).sessionId
          : null
      if (typeof sid === 'string') ids.add(sid)
    }
    return ids
  }, [db])
}

/**
 * "For you" on Home: proactive suggestions computed on this device from current records (on
 * launch and whenever records change). Free and never sent anywhere; acting on one is a tap.
 */
export function ForYou({ planner, minutes }: { planner: PlannerState | null; minutes: number }) {
  const { db } = useDb()
  const dash = useDashboard()
  const plateau = usePlateau()
  const weekly = useWeeklyReview(planner)
  const resilience = useResilience()
  const now = useNow(60_000)
  const reviewed = useReviewedSessions()
  const [labOn] = useFlag('lab')
  const experiments = useLiveQuery(() => (labOn ? listExperiments(db) : []), [db, labOn])
  const [hidden, setHidden] = useSetting(SETTINGS.suggestionsHidden)
  const [open, setOpen] = useState(false)
  const [autoCall, setAutoCall] = useState<IntentCall | null>(null)
  const [showAll, setShowAll] = useState(false)
  const asOf = dash?.asOf ?? null

  const review = useLiveQuery(async () => {
    if (!asOf) return null
    const program = await getActiveProgram(db)
    const template = program ? templateById(program.templateId) : null
    if (!program || !template) return null
    const sessions = await db.sessions.where('localDate').aboveOrEqual(program.startedOn).toArray()
    return weekReview(template, program, sessions, asOf)
  }, [db, asOf])
  const last = useLiveQuery(
    async () =>
      (await db.sessions.orderBy('startedAt').reverse().limit(10).toArray()).find(
        (s) => s.deletedAt === null && s.status === 'completed',
      ) ?? null,
    [db],
  )

  const ready = dash && resilience && reviewed && review !== undefined && last !== undefined && weekly
  const items: Suggestion[] = ready
    ? localSuggestions({
        now,
        dashboard: dash,
        plateau,
        answer: weekly.review.answer,
        weekly: weekly.unread ? { start: weekly.review.week.start, range: weekRange(weekly.review.week), title: weekly.review.title } : null,
        resilience,
        review,
        lastSession: last
          ? { id: last.id, title: last.title, endedAt: last.endedAt, status: last.status }
          : null,
        reviewed,
        dismissed: hidden,
        experiments: experiments ?? [],
      })
    : []
  const shown = showAll ? items : items.slice(0, 3)

  const ask = (call: IntentCall | null) => {
    setAutoCall(call)
    setOpen(true)
  }

  return (
    <section className="card p-4" aria-labelledby="foryou-h" data-testid="for-you">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="foryou-h" className="text-[17px] font-semibold">
            For you
          </h2>
          <p className="text-[13px] text-text-2">From your records, on this device.</p>
        </div>
        <AskApex
          intents={screenIntents('home', { minutes })}
          open={open}
          autoStart={autoCall}
          onOpenChange={(v) => {
            setOpen(v)
            if (!v) setAutoCall(null)
          }}
        />
      </div>
      {!ready ? (
        <Skeleton className="mt-3 h-16" />
      ) : items.length === 0 ? (
        <p className="mt-3 text-[15px] text-text-2" data-testid="for-you-empty">
          Nothing needs your attention. Ask APEX for a full review any time.
        </p>
      ) : (
        <ul className="mt-3 space-y-2.5" aria-label="Suggestions">
          {shown.map((s) => (
            <li
              key={s.id}
              className={cx(
                'rounded-2xl border p-3',
                s.kind === 'safety' ? 'border-bad/40 bg-bad-soft' : 'border-line bg-surface-2',
              )}
              data-testid="suggestion"
            >
              <div className="flex items-start gap-3">
                <span
                  className={cx(
                    'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl',
                    s.kind === 'safety'
                      ? 'bg-bad text-white dark:text-[#111112]'
                      : 'bg-info-soft text-info',
                  )}
                  aria-hidden
                >
                  <Icon name={KIND_ICON[s.kind]} size={18} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold leading-snug">{s.title}</p>
                  <p className="mt-0.5 text-[14px] text-text-2">{s.body}</p>
                </div>
                {s.kind !== 'safety' ? (
                  <IconButton
                    icon="x"
                    size="sm"
                    label={`Dismiss: ${s.title}`}
                    onClick={() => void setHidden(dismiss(hidden, s, Date.now(), 'dismiss'))}
                  />
                ) : null}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2 pl-12">
                {s.intent ? (
                  <Button size="sm" variant="primary" icon="sparkles" onClick={() => ask(s.intent)}>
                    {s.action ?? 'Ask APEX'}
                  </Button>
                ) : null}
                {s.route ? (
                  <Button
                    size="sm"
                    variant={s.intent ? 'secondary' : 'primary'}
                    iconRight="chevronRight"
                    onClick={() => navigate({ name: s.route! })}
                  >
                    {s.route === 'progress' ? 'See what to do' : ROUTE_LABEL[s.route]}
                  </Button>
                ) : null}
                {s.kind !== 'safety' ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void setHidden(dismiss(hidden, s, Date.now(), 'snooze'))}
                  >
                    Not now
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {items.length > 3 ? (
        <Button className="mt-2" size="sm" variant="ghost" onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Show fewer' : `Show ${items.length - 3} more`}
        </Button>
      ) : null}
    </section>
  )
}

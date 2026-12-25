import { Link } from '../../app/router'
import type { Dashboard } from '../../domain/analytics/dashboard'
import { cx } from '../../ui/cx'
import { Icon } from '../../ui/Icon'

/** Weeks of training a trend needs, as in `e1rmTrend`. */
const TREND_WEEKS = 3

/** Whether the log is still too short for APEX to say much: what it learns next is the useful thing to show. */
export const isStarting = (d: Dashboard) => !(d.lifts.every((l) => l.now?.from === 'log') && d.lifts.some((l) => l.trend.status === 'ok'))

/** What APEX learns in the first weeks, and what the athlete gets for it. */
export function FirstWeeks({ dash }: { dash: Dashboard }) {
  const lifts = dash.lifts.filter((l) => l.now?.from === 'log').length
  const weeks = Math.min(TREND_WEEKS, dash.weeks.filter((w) => w.sessions > 0).length)
  const steps = [
    { done: dash.totalSessions > 0, title: 'Your first workout', text: 'Start light. APEX sets the next weights from what you log.' },
    { done: lifts === dash.lifts.length, title: 'All three lifts', count: lifts ? `${lifts} of ${dash.lifts.length}` : null, text: 'Then your maxes, your total and your goals fill in.' },
    { done: dash.lifts.some((l) => l.trend.status === 'ok'), title: 'Three weeks of training', count: weeks ? `${weeks} of ${TREND_WEEKS}` : null, text: 'Then APEX can tell what holds a lift back, and fix it in your plan.' },
    { done: dash.body.points.length > 0, title: 'Your body weight', text: 'For calories, and how strong you are for your size.', link: true },
  ]
  return (
    <section className="card p-4" aria-labelledby="first-weeks-h" data-testid="first-weeks">
      <h2 id="first-weeks-h" className="text-[17px] font-bold">Your first weeks</h2>
      <p className="text-[13px] text-text-2">What APEX learns from your log, and what you get for it.</p>
      <ol className="mt-3 space-y-3">
        {steps.map((s) => (
          <li key={s.title} className="flex gap-3">
            <span className={cx('mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border-2', s.done ? 'border-transparent bg-good-soft text-good' : 'border-line')}>
              {s.done ? <Icon name="check" size={14} strokeWidth={3} /> : null}
            </span>
            <span className="min-w-0 flex-1 text-[14px]">
              <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="font-semibold">{s.title}</span>
                {s.done ? <span className="text-[13px] text-text-2">Done</span> : s.count ? <span className="num text-[13px] text-text-2">{s.count}</span> : null}
              </span>
              <span className="block text-text-2">{s.text}</span>
              {s.link && !s.done ? <Link to={{ name: 'body' }} className="inline-flex min-h-11 items-center font-semibold text-accent-ink">Log body weight</Link> : null}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

import { useEffect, useRef } from 'react'
import { useSetting } from '../../app/db-context'
import { SETTINGS } from '../../data/settings'
import type { RestTimer } from '../../data/records'
import { remainingSec, restProgress } from '../../domain/timing/restTimer'
import { formatDuration } from '../../domain/time/time'
import { buzz, chime } from '../../ui/feedback'
import { cx } from '../../ui/cx'

/**
 * Rest countdown derived from the stored deadline. Announces the end once (polite live region),
 * with optional sound/vibration. Overtime counts up instead of hiding the timer.
 */
export function RestPanel({
  timer,
  now,
  onAdjust,
  onSkip,
  nextLabel,
}: {
  timer: RestTimer
  now: number
  onAdjust: (delta: number) => void
  onSkip: () => void
  nextLabel?: string
}) {
  const [sound] = useSetting(SETTINGS.timerSound)
  const [haptics] = useSetting(SETTINGS.timerHaptics)
  const left = remainingSec(timer, now)
  const done = left <= 0
  const firedFor = useRef<number | null>(null)
  useEffect(() => {
    if (done && firedFor.current !== timer.deadlineAt && now - timer.deadlineAt < 5000) {
      firedFor.current = timer.deadlineAt
      if (sound) chime()
      if (haptics) buzz()
    }
  }, [done, timer.deadlineAt, now, sound, haptics])
  const pct = restProgress(timer, now)
  return (
    <section
      aria-label="Rest timer"
      className={cx('rounded-3xl p-4', done ? 'bg-good-soft' : 'bg-surface-2')}
    >
      <div className="flex items-center gap-4">
        <div className="relative size-20 shrink-0">
          <svg viewBox="0 0 80 80" className="size-20 -rotate-90" aria-hidden>
            <circle cx="40" cy="40" r="34" fill="none" stroke="var(--surface-3)" strokeWidth="8" />
            <circle
              cx="40"
              cy="40"
              r="34"
              fill="none"
              stroke={done ? 'var(--good)' : 'var(--accent)'}
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={`${2 * Math.PI * 34 * pct} ${2 * Math.PI * 34}`}
            />
          </svg>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold uppercase tracking-wide text-text-2">
            {done ? 'Rest complete' : 'Resting'}
          </p>
          <p
            className={cx(
              'num text-[44px] font-bold leading-none tracking-tight',
              done && 'text-good',
            )}
            aria-hidden
          >
            {done ? `+${formatDuration(-left)}` : formatDuration(Math.ceil(left))}
          </p>
          <p className="sr-only" aria-live="polite">
            {done ? 'Rest complete. Start your next set when ready.' : ''}
          </p>
          {nextLabel ? (
            <p className="mt-1 truncate text-[14px] text-text-2">Next: {nextLabel}</p>
          ) : null}
        </div>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => onAdjust(-15)}
          className="min-h-12 rounded-2xl bg-surface font-semibold"
          aria-label="Subtract 15 seconds"
        >
          −15 s
        </button>
        <button
          type="button"
          onClick={() => onAdjust(15)}
          className="min-h-12 rounded-2xl bg-surface font-semibold"
          aria-label="Add 15 seconds"
        >
          +15 s
        </button>
        <button
          type="button"
          onClick={onSkip}
          className="min-h-12 rounded-2xl bg-surface font-semibold"
        >
          {done ? 'Dismiss' : 'Skip'}
        </button>
      </div>
      <p className="mt-2 text-center text-[12px] text-text-3">
        A guide, not a rule — start when you're ready.
      </p>
    </section>
  )
}

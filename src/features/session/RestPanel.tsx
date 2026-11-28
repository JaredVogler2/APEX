import { useEffect, useRef } from 'react'
import { useSetting } from '../../app/db-context'
import { SETTINGS } from '../../data/settings'
import type { RestTimer } from '../../data/records'
import { remainingSec, restProgress } from '../../domain/timing/restTimer'
import { formatDuration } from '../../domain/time/time'
import { buzz, chime } from '../../ui/feedback'
import { cx } from '../../ui/cx'

/**
 * Compact rest countdown derived from the stored deadline (one row, so the logging controls stay
 * visible on small phones). Announces the end once via a polite live region, with optional
 * sound/vibration. Overtime counts up instead of hiding the timer.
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
  const C = 2 * Math.PI * 20
  return (
    <section
      aria-label="Rest timer"
      className={cx(
        'rounded-3xl border px-3 py-2.5',
        done ? 'border-good/40 bg-good-soft' : 'border-line bg-surface-2',
      )}
    >
      <div className="flex items-center gap-3">
        <div className="relative size-12 shrink-0">
          <svg viewBox="0 0 48 48" className="size-12 -rotate-90" aria-hidden>
            <circle cx="24" cy="24" r="20" fill="none" stroke="var(--surface-3)" strokeWidth="5" />
            <circle
              cx="24"
              cy="24"
              r="20"
              fill="none"
              stroke={done ? 'var(--good)' : 'var(--accent-bright)'}
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={`${C * pct} ${C}`}
            />
          </svg>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-text-2">
            {done ? 'Rest complete' : 'Resting'}
          </p>
          <p
            className={cx(
              'num text-[30px] font-bold leading-none tracking-tight',
              done && 'text-good',
            )}
            aria-hidden
          >
            {done ? `+${formatDuration(-left)}` : formatDuration(Math.ceil(left))}
          </p>
          <p className="sr-only" aria-live="polite">
            {done ? 'Rest complete. Start your next set when ready.' : ''}
          </p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          <button
            type="button"
            onClick={() => onAdjust(-15)}
            className="min-h-11 rounded-2xl bg-surface px-2.5 text-[14px] font-semibold"
            aria-label="Subtract 15 seconds"
          >
            −15
          </button>
          <button
            type="button"
            onClick={() => onAdjust(15)}
            className="min-h-11 rounded-2xl bg-surface px-2.5 text-[14px] font-semibold"
            aria-label="Add 15 seconds"
          >
            +15
          </button>
          <button
            type="button"
            onClick={onSkip}
            className="min-h-11 rounded-2xl bg-surface px-3 text-[14px] font-semibold"
          >
            {done ? 'Done' : 'Skip'}
          </button>
        </div>
      </div>
      {nextLabel ? (
        <p className="mt-1.5 truncate text-[13px] text-text-2">
          Next: {nextLabel} <span className="text-text-3">· rest is a guide, not a rule</span>
        </p>
      ) : null}
    </section>
  )
}

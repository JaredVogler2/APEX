import { useEffect, useRef } from 'react'
import { useSetting } from '../../app/db-context'
import { SETTINGS } from '../../data/settings'
import type { RestTimer } from '../../data/records'
import { remainingSec, restProgress } from '../../domain/timing/restTimer'
import { formatDuration, spokenDuration } from '../../domain/time/time'
import { buzz, chime } from '../../ui/feedback'
import { cx } from '../../ui/cx'

const BUTTON = 'min-h-11 min-w-11 rounded-xl bg-surface-2 px-2 text-[14px] font-semibold'

/**
 * Rest countdown in one row, derived from the stored deadline. Announces the end once via a polite
 * live region, with optional sound and vibration. Overtime counts up instead of hiding the timer.
 */
export function RestPanel({ timer, now, onAdjust, onSkip }: { timer: RestTimer; now: number; onAdjust: (delta: number) => void; onSkip: () => void }) {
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
  return (
    <section aria-label="Rest timer" className="pb-2">
      <div className="-mx-4 mb-2 h-1 bg-surface-2" aria-hidden>
        <div className={cx('h-full rounded-r-full transition-[width] duration-500 ease-linear', done ? 'bg-good' : 'bg-accent-bright')} style={{ width: `${restProgress(timer, now) * 100}%` }} />
      </div>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className={cx('num text-[26px] font-bold leading-none tracking-tight', done && 'text-good')} aria-hidden>
            {done ? `+${formatDuration(-left)}` : formatDuration(Math.ceil(left))}
          </p>
          {/* To look up when wanted; only the end is announced. */}
          <p className="sr-only" role="timer">
            {done ? `Resting ${spokenDuration(-left)} longer than planned` : `${spokenDuration(Math.ceil(left))} of rest left`}
          </p>
          <p className="mt-0.5 text-[12px] font-medium leading-tight text-text-2">{done ? 'Rest complete' : 'Rest · a guide, not a rule'}</p>
          <p className="sr-only" aria-live="polite">
            {done ? 'Rest complete. Start your next set when ready.' : ''}
          </p>
        </div>
        <button type="button" onClick={() => onAdjust(-15)} className={BUTTON} aria-label="Subtract 15 seconds">
          −15
        </button>
        <button type="button" onClick={() => onAdjust(15)} className={BUTTON} aria-label="Add 15 seconds">
          +15
        </button>
        <button type="button" onClick={onSkip} className={cx(BUTTON, 'px-3')}>
          {done ? 'Done' : 'Skip'}
        </button>
      </div>
    </section>
  )
}

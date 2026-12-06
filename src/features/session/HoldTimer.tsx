import { useEffect, useRef, useState } from 'react'
import { useSetting } from '../../app/db-context'
import { SETTINGS } from '../../data/settings'
import { buzz, chime, primeAudio } from '../../ui/feedback'
import { cx } from '../../ui/cx'
import { Stepper } from '../../ui/Stepper'

/**
 * Isometric/timed-set timer. Measured durations come from start/stop taps; a manual value can be
 * entered instead (stored as not measured). Optional tempo cue for slow sets is shown by the parent.
 */
export function HoldTimer({
  target,
  value,
  onChange,
}: {
  target: number | null
  value: { sec: number | null; measured: boolean }
  onChange: (v: { sec: number | null; measured: boolean }) => void
}) {
  const [running, setRunning] = useState<number | null>(null)
  const [tick, setTick] = useState(0)
  const [sound] = useSetting(SETTINGS.timerSound)
  const [haptics] = useSetting(SETTINGS.timerHaptics)
  const signalled = useRef(false)
  useEffect(() => {
    if (running === null) return
    const t = setInterval(() => setTick(Date.now()), 100)
    return () => clearInterval(t)
  }, [running])
  const elapsed = running !== null ? Math.max(0, (tick - running) / 1000) : (value.sec ?? 0)
  useEffect(() => {
    if (running !== null && target && elapsed >= target && !signalled.current) {
      signalled.current = true
      if (sound) chime()
      if (haptics) buzz(200)
    }
  }, [elapsed, target, running, sound, haptics])
  const pct = target ? Math.min(1, elapsed / target) : 0
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative flex size-40 items-center justify-center">
        <svg viewBox="0 0 160 160" className="absolute inset-0 -rotate-90" aria-hidden>
          <circle cx="80" cy="80" r="70" fill="none" stroke="var(--surface-2)" strokeWidth="12" />
          <circle
            cx="80"
            cy="80"
            r="70"
            fill="none"
            stroke={pct >= 1 ? 'var(--good)' : 'var(--accent)'}
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={`${2 * Math.PI * 70 * pct} ${2 * Math.PI * 70}`}
          />
        </svg>
        <div className="text-center">
          <p className="num text-[44px] font-bold leading-none" aria-live="off">
            {elapsed.toFixed(running !== null ? 1 : 0)}
          </p>
          <p className="text-[13px] text-text-2">{target ? `of ${target} s` : 'seconds'}</p>
        </div>
      </div>
      {running === null ? (
        <button
          type="button"
          onClick={() => {
            primeAudio()
            signalled.current = false
            const start = Date.now()
            onChange({ sec: null, measured: false })
            setTick(start)
            setRunning(start)
          }}
          className="min-h-14 w-full rounded-2xl bg-text text-[17px] font-bold text-bg"
        >
          {value.sec ? 'Restart hold' : 'Start hold'}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => {
            const sec = Math.round(((Date.now() - running) / 1000) * 10) / 10
            setRunning(null)
            onChange({ sec, measured: true })
          }}
          className={cx(
            'min-h-14 w-full rounded-2xl text-[17px] font-bold',
            'bg-accent text-on-accent',
          )}
        >
          Stop
        </button>
      )}
      {running === null ? (
        <div className="w-full">
          <p className="mb-1 text-center text-[13px] text-text-2">
            {value.measured ? 'Timed by APEX' : 'Time the hold or enter your seconds'}
          </p>
          <Stepper
            value={value.sec}
            onChange={(v) => onChange({ sec: v, measured: false })}
            step={5}
            min={0}
            max={3600}
            label="Hold seconds"
            unit="sec"
            decimals={1}
            size="md"
            allowNull
          />
        </div>
      ) : null}
    </div>
  )
}

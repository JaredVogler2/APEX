import { useEffect, useRef, useState } from 'react'
import { useSetting } from '../../app/db-context'
import { SETTINGS } from '../../data/settings'
import { HOLD_LEAD_SEC, heldSec, holdClock, type HoldClock } from '../../domain/timing/hold'
import { buzz, chime, primeAudio, tick } from '../../ui/feedback'
import { cx } from '../../ui/cx'
import { Button } from '../../ui/Button'
import { Stepper } from '../../ui/Stepper'

export interface HoldValue {
  sec: number | null
  measured: boolean
}

/** One hold: a short countdown to get into position, the hold itself, and the measured seconds. */
export function useHold(key: string, onChange: (v: HoldValue) => void) {
  const [lead] = useSetting(SETTINGS.holdLead)
  const [state, setState] = useState<{ key: string; startAt: number; phase: 'ready' | 'running' } | null>(null)
  // A hold belongs to the set it was started for.
  const own = state?.key === key ? state : null
  const startAt = own?.startAt ?? null
  const waiting = own?.phase === 'ready'
  useEffect(() => {
    if (!waiting || startAt === null) return
    const t = setTimeout(() => setState((s) => s && { ...s, phase: 'running' }), Math.max(0, startAt - Date.now()))
    return () => clearTimeout(t)
  }, [waiting, startAt])
  return {
    startAt,
    phase: own?.phase ?? ('idle' as const),
    start: () => {
      primeAudio()
      onChange({ sec: null, measured: false })
      setState(lead ? { key, startAt: Date.now() + HOLD_LEAD_SEC * 1000, phase: 'ready' } : { key, startAt: Date.now(), phase: 'running' })
    },
    startNow: () => setState({ key, startAt: Date.now(), phase: 'running' }),
    /** A second tap that comes with the first isn't a hold. */
    stop: () => {
      const now = Date.now()
      if (startAt === null || now - startAt < 500) return
      setState(null)
      onChange({ sec: heldSec(startAt, now), measured: true })
    },
  }
}

/** The dial: big enough to read from the floor while holding. */
export function HoldDial({ startAt, target, value }: { startAt: number | null; target: number | null; value: HoldValue }) {
  const [now, setNow] = useState(() => Date.now())
  const [sound] = useSetting(SETTINGS.timerSound)
  const [haptics] = useSetting(SETTINGS.timerHaptics)
  useEffect(() => {
    if (startAt === null) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 100)
    return () => clearInterval(t)
  }, [startAt])
  const clock: HoldClock = holdClock(startAt, now)
  const sec = clock.phase === 'idle' ? (value.sec ?? 0) : clock.elapsed
  const reached = !!target && sec >= target
  // One cue per second of the countdown, one at the start and one when the target is reached.
  const cue = clock.phase === 'ready' ? `lead:${clock.lead}` : clock.phase === 'running' ? (reached ? 'target' : 'go') : null
  const last = useRef<string | null>(null)
  useEffect(() => {
    if (last.current === cue) return
    last.current = cue
    if (cue === null) return
    if (cue === 'target') {
      if (sound) chime()
      if (haptics) buzz(200)
    } else {
      if (sound) tick(cue === 'go' ? 'high' : 'low')
      if (haptics) buzz(cue === 'go' ? 80 : 30)
    }
  }, [cue, sound, haptics])
  const big = clock.phase !== 'idle'
  const pct = clock.phase === 'ready' ? 0 : target ? Math.min(1, sec / target) : 0
  const C = 2 * Math.PI * 70
  return (
    <div className={cx('relative mx-auto flex items-center justify-center', big ? 'size-44' : 'size-28')}>
      <svg viewBox="0 0 160 160" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="80" cy="80" r="70" fill="none" stroke="var(--surface-2)" strokeWidth="12" />
        <circle cx="80" cy="80" r="70" fill="none" stroke={reached ? 'var(--good)' : 'var(--accent-bright)'} strokeWidth="12" strokeLinecap="round" strokeDasharray={pct ? `${C * pct} ${C}` : `0 ${C}`} />
      </svg>
      <div className="text-center">
        <p className={cx('num font-bold leading-none', big ? 'text-[56px]' : 'text-[34px]')} aria-live="off">
          {clock.phase === 'ready' ? clock.lead : clock.phase === 'running' ? Math.floor(sec) : Math.round(sec * 10) / 10}
        </p>
        <p className="mt-0.5 text-[13px] text-text-2">{clock.phase === 'ready' ? 'Get set' : target ? `of ${target} s` : 'seconds'}</p>
      </div>
      <p className="sr-only" aria-live="polite">
        {clock.phase === 'ready' ? 'Get into position.' : clock.phase === 'running' ? (reached ? `${target} seconds reached.` : 'Hold.') : ''}
      </p>
    </div>
  )
}

/** Seconds typed by hand: for a hold timed elsewhere, or to correct the clock, which can also start again. */
export function HoldSeconds({ value, onChange, onAgain }: { value: HoldValue; onChange: (v: HoldValue) => void; onAgain?: (() => void) | undefined }) {
  return (
    <div>
      <p className="flex min-h-8 items-center justify-center gap-2 text-center text-[13px] text-text-2">
        {value.measured ? 'Timed by APEX' : 'Start the clock, or enter your seconds'}
        {value.sec && onAgain ? (
          <Button variant="quiet" size="sm" icon="rotateCcw" onClick={onAgain}>
            Start again
          </Button>
        ) : null}
      </p>
      <Stepper value={value.sec} onChange={(v) => onChange({ sec: v, measured: false })} step={5} min={0} max={3600} label="Hold seconds" decimals={1} size="md" allowNull />
    </div>
  )
}

/** The timer on its own, outside a workout. */
export function HoldTimer({ target, value, onChange }: { target: number | null; value: HoldValue; onChange: (v: HoldValue) => void }) {
  const hold = useHold('alone', onChange)
  return (
    <div className="space-y-3">
      <HoldDial startAt={hold.startAt} target={target} value={value} />
      <Button variant="primary" size="lg" block onClick={hold.phase === 'idle' ? hold.start : hold.phase === 'ready' ? hold.startNow : hold.stop}>
        {hold.phase === 'idle' ? (value.sec ? 'Start again' : 'Start hold') : hold.phase === 'ready' ? 'Start now' : 'Stop'}
      </Button>
      {hold.phase === 'idle' ? <HoldSeconds value={value} onChange={onChange} /> : null}
    </div>
  )
}

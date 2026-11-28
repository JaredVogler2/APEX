import { useEffect, useRef, useState } from 'react'
import { useSetting } from '../../app/db-context'
import { SETTINGS } from '../../data/settings'
import { cx } from '../../ui/cx'
import { buzz, primeAudio, tick } from '../../ui/feedback'

type Phase = 'ecc' | 'pauseBottom' | 'con' | 'pauseTop'
const LABEL: Record<Phase, string> = { ecc: 'Lower', pauseBottom: 'Pause', con: 'Lift', pauseTop: 'Top' }

/**
 * Tempo boxes (eccentric / pause / concentric) with an optional running cue. The cue is a pacing
 * aid only; the athlete stays in control of every rep.
 */
export function TempoGuide({ tempo, reps, compact }: { tempo: { ecc: number; pauseBottom: number; con: number; pauseTop: number }; reps?: number | null; compact?: boolean }) {
  const [running, setRunning] = useState(false)
  const [t, setT] = useState(0)
  const phases = (['ecc', 'pauseBottom', 'con', 'pauseTop'] as Phase[]).filter((p) => tempo[p] > 0)
  const cycle = phases.reduce((s, p) => s + tempo[p], 0)
  useEffect(() => {
    if (!running) return
    const start = performance.now() - t * 1000
    const id = setInterval(() => setT((performance.now() - start) / 1000), 100)
    return () => clearInterval(id)
  }, [running]) // eslint-disable-line react-hooks/exhaustive-deps
  const within = cycle ? t % cycle : 0
  let acc = 0
  let current: Phase | null = null
  for (const p of phases) {
    if (within < acc + tempo[p]) {
      current = p
      break
    }
    acc += tempo[p]
  }
  const rep = cycle ? Math.floor(t / cycle) + 1 : 0
  // Optional cue at each phase change, following the timer sound / vibration settings.
  const [sound] = useSetting(SETTINGS.timerSound)
  const [haptics] = useSetting(SETTINGS.timerHaptics)
  const lastCue = useRef<string | null>(null)
  const cueKey = running && current ? `${rep}:${current}` : null
  useEffect(() => {
    if (cueKey === null) {
      lastCue.current = null
      return
    }
    if (lastCue.current === cueKey) return
    lastCue.current = cueKey
    if (sound) tick(cueKey.endsWith(':con') ? 'high' : 'low')
    if (haptics) buzz(40)
  }, [cueKey, sound, haptics])
  const tut = reps ? reps * cycle : null
  return (
    <div className="rounded-2xl border border-[var(--card-border)] bg-surface-2/60 p-3">
      <div className="grid grid-cols-3 gap-2" role="group" aria-label={`Tempo ${tempo.ecc}-${tempo.pauseBottom}-${tempo.con}-${tempo.pauseTop}`}>
        {(['ecc', 'pauseBottom', 'con'] as Phase[]).map((p) => (
          <div key={p} className={cx('rounded-xl border px-2 py-2 text-center transition-colors', running && current === p ? 'border-accent-bright bg-accent-soft' : 'border-[var(--card-border)] bg-surface')}>
            <p className="text-[12px] font-semibold text-text-2">{p === 'ecc' ? 'Eccentric' : p === 'pauseBottom' ? 'Pause' : 'Concentric'}</p>
            <p className="num text-[22px] font-bold leading-tight">{tempo[p]}s</p>
          </div>
        ))}
      </div>
      {!compact ? (
        <div className="mt-2 flex items-center justify-between gap-2 text-[13px] text-text-2">
          <span className="num">{tut ? `Time under tension ≈ ${tut} s per set (estimated)` : `${cycle} s per rep`}</span>
          <button type="button" onClick={() => { if (running) { setRunning(false); setT(0) } else { primeAudio(); setRunning(true) } }} className="min-h-10 rounded-xl bg-surface px-3 font-semibold text-text">
            {running ? `Stop · rep ${rep} ${current ? LABEL[current] : ''}` : 'Pace me'}
          </button>
        </div>
      ) : null}
      <p className="sr-only" aria-live="polite">{running && current ? `${LABEL[current]}` : ''}</p>
    </div>
  )
}

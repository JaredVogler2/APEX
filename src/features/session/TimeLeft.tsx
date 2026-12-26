import { useMemo, useState } from 'react'
import { useDb } from '../../app/db-context'
import type { SessionRecord, SetLog, Slot } from '../../data/records'
import { RepoError } from '../../data/errors'
import { fitSession, setTimeBudget, undoFit } from '../../data/repositories/sessions'
import { getExercise } from '../../domain/catalog/catalog'
import { refitWords, refitWorkout, type Refit } from '../../domain/session/refit'
import { Button } from '../../ui/Button'
import { Banner, Chip } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'

/** The app speaks up from this much over time, and stays until there is time again. */
const LATE_SEC = 300
const ON_TIME_SEC = 60
const CHOICES = [5, 10, 15, 20, 30, 45, 60]

export interface WorkoutTime {
  elapsed: number
  /** Time for everything still planned, the rest that is running included. */
  remaining: number
  /** What is left of that rest. */
  resting: number
}

interface Props {
  session: SessionRecord
  slots: Slot[]
  sets: SetLog[]
  time: WorkoutTime
}

const minutes = (sec: number) => Math.max(1, Math.round(sec / 60))
/** "Leaves out wall sit." → "Trimming leaves out wall sit." */
const trimming = (words: string) => words.replace(/^Leaves out/, 'Trimming leaves out').replace(/^Fewer sets/, 'Trimming means fewer sets')

/** The workout fitted to `leftSec`. The clock ticks twice a second; half a minute is close enough. */
function useRefit({ session, slots, sets, time }: Props, leftSec: number | null): Refit | null {
  const half = leftSec === null || leftSec === Infinity ? leftSec : Math.round((leftSec - time.resting) / 30) * 30
  return useMemo(() => (half === null ? null : refitWorkout({ slots, sets, leftSec: half, pace: session.pace, exerciseOf: getExercise })), [slots, sets, half, session.pace])
}

/** Changes the time and says what that means, with a way back. */
function useFitTime(session: SessionRecord) {
  const { ctx } = useDb()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    try {
      await work()
      return true
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not change the time.', tone: 'bad' })
      return false
    } finally {
      setBusy(false)
    }
  }
  return {
    busy,
    fit: (minutesLeft: number | null) =>
      run(async () => {
        const { before, changes } = await fitSession(ctx(), session.id, minutesLeft)
        const message = minutesLeft === null ? 'Everything is back in.' : changes.length ? 'The rest now fits your time.' : `${Math.round(minutesLeft)} more minutes. Everything fits.`
        toast({ message, tone: 'good', action: { label: 'Undo', run: () => undoFit(ctx(), before) } })
      }),
    keep: (budgetMin: number) =>
      run(async () => {
        const before = session.timeBudgetMin
        await setTimeBudget(ctx(), session.id, budgetMin)
        toast({ message: `Planned for ${budgetMin} minutes now.`, action: { label: 'Undo', run: () => setTimeBudget(ctx(), session.id, before) } })
      }),
  }
}

/** Running late: one tap leaves out what matters least, another keeps everything. */
export function TimeNotice(props: Props) {
  const { session, time } = props
  const over = time.elapsed + time.remaining - session.timeBudgetMin * 60
  const [late, setLate] = useState(false)
  if (!late && over > LATE_SEC) setLate(true)
  if (late && over < ON_TIME_SEC) setLate(false)
  const left = session.timeBudgetMin * 60 - time.elapsed
  const refit = useRefit(props, late ? left : null)
  const { busy, fit, keep } = useFitTime(session)
  const saves = refit ? time.remaining - time.resting - refit.remainingSec : 0
  if (!refit || saves < ON_TIME_SEC) return null
  const still = over - saves
  return (
    <div className="mt-3" data-testid="time-notice">
      <Banner
        tone="info"
        icon="timer"
        title={`About ${minutes(over)} min over ${session.timeBudgetMin}`}
        action={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" className="min-h-11" loading={busy} onClick={() => void fit(Math.max(0, left / 60))}>Trim to fit</Button>
            <Button size="sm" variant="ghost" className="min-h-11" disabled={busy} onClick={() => void keep(Math.min(240, Math.ceil((time.elapsed + time.remaining) / 300) * 5))}>Keep everything</Button>
          </div>
        }
      >
        {trimming([...refitWords(refit.changes), still > ON_TIME_SEC * 2 ? `Still about ${minutes(still)} min over then.` : 'Rests stay as they are.'].join(' '))}
      </Banner>
    </div>
  )
}

/** "How much longer do you have?": shows what stays and what goes before anything changes. */
export function TimeLeftView({ onDone, ...props }: Props & { onDone: () => void }) {
  const { session, slots, time } = props
  const [pick, setPick] = useState<number | null>(null)
  const refit = useRefit(props, pick === null ? null : pick * 60)
  const all = useRefit(props, Infinity)
  const { busy, fit } = useFitTime(session)
  const cut = slots.some((s) => s.fullPrescription)
  const apply = async (minutesLeft: number | null) => {
    if (await fit(minutesLeft)) onDone()
  }
  return (
    <div className="space-y-4 pb-2">
      <p className="text-[15px] text-text-2">
        {time.remaining > 0 ? `What is planned takes about ${minutes(time.remaining)} more minutes.` : 'Everything planned is done.'}
      </p>
      <div role="group" aria-label="Minutes left" className="flex flex-wrap gap-2">
        {CHOICES.map((m) => (
          <Chip key={m} selected={pick === m} onClick={() => setPick(m)}>
            {m} min
          </Chip>
        ))}
      </div>
      {refit ? (
        <div className="space-y-1 rounded-2xl bg-surface-2 p-3 text-[14px]" role="status" data-testid="time-preview">
          <p className="font-semibold">{!refit.fits ? 'Only the most important sets stay' : refit.changes.length ? `About ${minutes(refit.remainingSec + time.resting)} min of work` : 'Everything fits'}</p>
          {refitWords(refit.changes).map((w) => <p key={w} className="text-text-2">{w}</p>)}
          {!refit.fits ? <p className="text-text-2">They take about {minutes(refit.remainingSec + time.resting)} min with safe rests. You can stop whenever you like.</p> : null}
        </div>
      ) : (
        <p className="text-[13px] text-text-2">Less time leaves out what matters least. Rests are never shortened.</p>
      )}
      <Button variant="primary" size="lg" block loading={busy} disabled={pick === null} onClick={() => void apply(pick)}>
        {pick === null ? 'Pick your time' : `Plan the last ${pick} minutes`}
      </Button>
      {cut && all ? (
        <Button variant="secondary" block disabled={busy} onClick={() => void apply(null)}>
          Bring everything back · {minutes(all.remainingSec + time.resting)} min
        </Button>
      ) : null}
    </div>
  )
}

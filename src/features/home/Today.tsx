/**
 * Everything on Home that depends on today's plan: the workout itself, the running goal focus, what
 * stands out and where the goals stand. It loads just after the first paint and works the plan out once.
 */
import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../app/db-context'
import { Link, navigate } from '../../app/router'
import { useNow } from '../../app/useNow'
import { useTodayPlan, type TodayPlan } from '../../app/useToday'
import type { SessionRecord, TrainingFocus } from '../../data/records'
import type { PlannerState } from '../../app/usePlanner'
import { getExercise, inSentence } from '../../domain/catalog/catalog'
import type { PlannedSlot } from '../../domain/planner/generate'
import { shortSets } from '../../domain/session/setText'
import { activeElapsedSec } from '../../domain/session/state'
import { formatDuration, formatMinutes, type LocalDate } from '../../domain/time/time'
import type { MassUnit } from '../../domain/units/mass'
import { inWords } from '../../domain/words'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Icon } from '../../ui/Icon'
import { Banner } from '../../ui/primitives'
import { useToastPlacement } from '../../ui/Toast'
import { ForYou } from '../coach/ForYou'
import { ExerciseThumbnail } from '../exercises/ExerciseTechnique'
import { GoalsCard } from '../goals/GoalsCard'
import { CheckinSheet } from '../resilience/CheckinSheet'
import { ChangeExerciseSheet } from '../train/ChangeExerciseSheet'
import { TestOffer } from '../train/TestOffer'
import { FeelingChoice, TimeChoice } from '../train/TodayChoices'
import { useStartWorkout } from '../train/useStartWorkout'
import { TodayFocusCard } from './TodayFocusCard'
import { TodayLoading, TodayShell } from './TodayShell'
import styles from './Today.module.css'

/** The last workout finished today, with its number of work sets. */
function useTrainedToday(today: LocalDate): { session: SessionRecord; sets: number } | null | undefined {
  const { db } = useDb()
  return useLiveQuery(async () => {
    const done = (await db.sessions.where('localDate').equals(today).toArray()).filter((s) => s.deletedAt === null && s.status === 'completed')
    const session = done.sort((a, b) => b.startedAt - a.startedAt)[0]
    if (!session) return null
    const sets = await db.sets.where('sessionId').equals(session.id).toArray()
    return { session, sets: sets.filter((s) => s.deletedAt === null && s.setType !== 'warmup').length }
  }, [db, today])
}

export function Today({ today, active, focus }: { today: LocalDate; active: SessionRecord | null; focus: TrainingFocus | null }) {
  const profile = useProfile()
  const plan = useTodayPlan()
  const trained = useTrainedToday(today)
  const [again, setAgain] = useState(false)
  const card = active ? (
    <InProgress session={active} today={today} />
  ) : trained === undefined || !plan.state ? (
    <TodayLoading today={today} />
  ) : trained && !again ? (
    <DoneToday {...trained} today={today} state={plan.state} onAgain={() => setAgain(true)} />
  ) : (
    <TodayWorkout today={today} plan={plan} state={plan.state} unit={profile?.unitSystem ?? 'lb'} />
  )
  return (
    <>
      {card}
      {focus ? <TodayFocusCard focus={focus} asOf={today} /> : null}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1.15fr_1fr]">
        <ForYou planner={plan.state} minutes={Math.round(plan.state?.input.budgetMin ?? profile?.sessionMinutes ?? 50)} />
        <GoalsCard planner={plan.state} />
      </div>
    </>
  )
}

function InProgress({ session, today }: { session: SessionRecord; today: LocalDate }) {
  const { db } = useDb()
  const now = useNow(1000)
  const sets = useLiveQuery(async () => (await db.sets.where('sessionId').equals(session.id).toArray()).filter((s) => s.deletedAt === null).length, [db, session.id])
  return (
    <TodayShell
      today={today}
      title={session.title}
      sub={
        <span className="num">
          In progress · {formatDuration(activeElapsedSec(session.startedAt, session.pauses, now))}
          {sets ? ` · ${sets} ${sets === 1 ? 'set' : 'sets'} logged` : ''}
        </span>
      }
    >
      <div className={styles.start}>
        <Button variant="primary" size="xl" block icon="play" onClick={() => navigate({ name: 'session', id: session.id })}>
          Resume workout
        </Button>
      </div>
    </TodayShell>
  )
}

function DoneToday({ session, sets, today, state, onAgain }: { session: SessionRecord; sets: number; today: LocalDate; state: PlannerState; onAgain: () => void }) {
  const minutes = session.endedAt === null ? null : formatMinutes(activeElapsedSec(session.startedAt, session.pauses, session.endedAt, session.endedAt))
  const week = state.review && `${state.review.done} of ${state.review.target} this week`
  return (
    <TodayShell today={today} title="Done for today" sub={<span className="num">{[session.title, `${sets} work ${sets === 1 ? 'set' : 'sets'}`, minutes, week].filter(Boolean).join(' · ')}</span>}>
      <div className={cx(styles.body, 'space-y-3')}>
        {state.plan.blocked ? null : (
          <p className="text-[15px] text-text-2">
            Next time: <span className="font-semibold text-text">{state.plan.title}</span>. Eat, sleep and let it work.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button icon="clipboardCheck" onClick={() => navigate({ name: 'session-review', id: session.id })}>
            Look back
          </Button>
          <Button variant="ghost" onClick={onAgain}>
            Do another workout
          </Button>
        </div>
      </div>
    </TodayShell>
  )
}

function TodayWorkout({ today, plan: { today: chosen, change }, state, unit }: { today: LocalDate; plan: TodayPlan; state: PlannerState; unit: MassUnit }) {
  const [changing, setChanging] = useState<string | null>(null)
  const [hurts, setHurts] = useState(false)
  const { start, busy } = useStartWorkout(state)
  useToastPlacement('raised')
  const { plan, review, template, program } = state
  const minutes = Math.round(state.input.budgetMin)
  const changingSlot = plan.slots.find((s) => s.exerciseId === changing)
  const hurting = <CheckinSheet open={hurts} onClose={() => setHurts(false)} />

  if (plan.blocked)
    return (
      <TodayShell today={today} title="Training is paused">
        <div className={cx(styles.body, 'space-y-3')}>
          {plan.warnings.map((w) => <Banner key={w} tone="bad" role="alert">{w}</Banner>)}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => setHurts(true)}>Check in again</Button>
            <Button onClick={() => navigate({ name: 'resilience' })}>Open Resilience</Button>
          </div>
        </div>
        {hurting}
      </TodayShell>
    )

  const week = !review ? template.name : review.done >= review.target ? 'an extra this week' : `${review.done + 1} of ${review.target} this week`
  const count = plan.slots.length
  const weights = plan.slots.some((s) => s.prescription.some((p) => p.setType !== 'warmup' && p.targetLoadKg !== null))
  // Fewer sets show in the exercise's own line.
  const leftOut = plan.trimmed.filter((t) => !plan.slots.some((s) => s.exerciseId === t.exerciseId)).map((t) => inSentence(t.what))
  // What makes today different from a normal day; everything else is on the plan screen.
  const notes = [...plan.warnings, ...plan.notes.filter((n) => /Lighter week|Low readiness|goes first today/.test(n))]
  return (
    <TodayShell today={today} title={plan.title} sub={<span className="num">≈ {Math.round(plan.estimate.total / 60)} min · {count} {count === 1 ? 'exercise' : 'exercises'} · {week}</span>}>
      <div className={styles.workout}>
        <div className={cx(styles.body, styles.choices, 'space-y-3.5')}>
          <TimeChoice minutes={minutes} onPick={(budgetMin) => void change({ budgetMin })} />
          <FeelingChoice value={chosen.readiness} onPick={(readiness) => void change({ readiness })} onPain={() => setHurts(true)} />
          {notes.length ? (
            <ul className="space-y-1 rounded-xl bg-surface-2 px-3 py-2 text-[13px] text-text-2" aria-label="About today">
              {notes.map((n) => <li key={n}>{n}</li>)}
            </ul>
          ) : null}
        </div>

        <div className={cx(styles.list, 'px-2 lg:py-2')}>
          <ol aria-label="Exercises today">
            {plan.slots.map((s) => <ExerciseRow key={s.exerciseId} slot={s} unit={unit} onChange={() => setChanging(s.exerciseId)} />)}
          </ol>
          {!count ? <p className="px-2 text-[15px] text-text-2">Nothing on this day can be trained right now. Pick another day in the plan.</p> : null}
          {count && !weights ? <p className="px-2 pt-1 text-[13px] text-text-2">First time: start light and work up. APEX sets the next weights from what you log.</p> : null}
          {leftOut.length ? <p className="px-2 pt-1 text-[13px] text-text-2">Left out to fit {minutes} min: {inWords(leftOut.length > 3 ? [...leftOut.slice(0, 2), `${leftOut.length - 2} more`] : leftOut)}.</p> : null}
          <Link to={{ name: 'plan' }} className="flex min-h-11 items-center justify-between gap-2 px-2 text-[14px] font-semibold text-accent-ink">
            {program ? 'Pick another day, add or change' : 'Pick a weekly plan, add or change'}
            <Icon name="chevronRight" size={17} />
          </Link>
          <div className="px-2 pb-2 empty:hidden"><TestOffer state={state} /></div>
        </div>

        {count ? (
          <div className={styles.start}>
            <Button variant="primary" size="xl" block icon="play" loading={busy} data-testid="start-today" onClick={() => void start()}>
              Start workout
            </Button>
          </div>
        ) : null}
      </div>
      {hurting}
      {changingSlot ? <ChangeExerciseSheet slot={changingSlot} state={state} today={chosen.edits} onClose={() => setChanging(null)} /> : null}
    </TodayShell>
  )
}

/** One exercise; a tap swaps it, re-sizes it or takes it out. */
function ExerciseRow({ slot, unit, onChange }: { slot: PlannedSlot; unit: MassUnit; onChange: () => void }) {
  const name = getExercise(slot.exerciseId)?.name ?? slot.exerciseId
  const why = slot.scheme === 'check' ? 'test' : slot.today || slot.editId ? 'your change' : slot.due ? 'weekly tendon work' : slot.from === 'balance' ? 'evens out your week' : null
  return (
    <li>
      <button type="button" aria-haspopup="dialog" onClick={onChange} className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-surface-2">
        <ExerciseThumbnail id={slot.exerciseId} />
        <span className="min-w-0 flex-1">
          <span className={cx('block text-[15px] leading-snug', slot.role === 'main' ? 'font-bold' : 'font-semibold')}>{name}</span>
          <span className="num block text-[13px] text-text-2">
            {shortSets(slot.prescription, unit)}
            {why ? ` · ${why}` : ''}
          </span>
        </span>
        <span className="sr-only">Change</span>
        <Icon name="arrowLeftRight" size={16} className="shrink-0 text-text-3" />
      </button>
    </li>
  )
}

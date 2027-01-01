import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../app/db-context'
import { Link, navigate } from '../../app/router'
import { useAttempt } from '../../app/useAttempt'
import { useNow } from '../../app/useNow'
import { useTodayPlan } from '../../app/useToday'
import { RepoError } from '../../data/errors'
import {
  draftsFromSession,
  getActiveSession,
  listSessions,
  sessionBundle,
  startSession,
  type StartSessionInput,
} from '../../data/repositories/sessions'
import { deleteTemplate, listTemplates, restoreTemplate } from '../../data/repositories/templates'
import type { SlotDraft } from '../../data/records'
import { getExercise } from '../../domain/catalog/catalog'
import { defaultPrescription } from '../../domain/session/drafts'
import { activeElapsedSec } from '../../domain/session/state'
import { formatDuration, formatLocalDate } from '../../domain/time/time'
import { Button, IconButton } from '../../ui/Button'
import { Icon, type IconName } from '../../ui/Icon'
import { Card, ListRow, List, PageHeader, SectionTitle, Skeleton } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { screenIntents } from '../../coach/intents'
import { AskApex } from '../coach/AskApex'
import { exerciseArtwork } from '../exercises/ExerciseTechnique'
import { TimeChoice } from './TodayChoices'
import { useStartWorkout } from './useStartWorkout'

export function TrainScreen() {
  const { db, ctx } = useDb()
  const profile = useProfile()
  const toast = useToast()
  const attempt = useAttempt()
  const now = useNow(1000)
  const active = useLiveQuery(() => getActiveSession(db), [db])
  const recent = useLiveQuery(() => listSessions(db, { limit: 5 }), [db])
  const templates = useLiveQuery(() => listTemplates(db), [db])
  const { today, state, change } = useTodayPlan()
  const planned = useStartWorkout(state)
  const [busy, setBusy] = useState<string | null>(null)
  const minutes = Math.round(today.budgetMin ?? state?.input.budgetMin ?? profile?.sessionMinutes ?? 50)

  async function start(key: string, input: Omit<StartSessionInput, 'timeBudgetMin'>) {
    setBusy(key)
    try {
      const s = await startSession(ctx(), { ...input, timeBudgetMin: minutes })
      navigate({ name: 'session', id: s.id })
    } catch (e) {
      toast({
        message: e instanceof RepoError ? e.userMessage : 'Could not start the workout.',
        tone: 'bad',
      })
    } finally {
      setBusy(null)
    }
  }

  const quickLift = (exerciseId: string): SlotDraft[] => {
    const ex = getExercise(exerciseId)!
    return [
      {
        exerciseId,
        equipmentId: null,
        role: 'main',
        prescription: defaultPrescription(ex, { role: 'main', sets: 3, reps: 5 }),
        supersetGroup: null,
      },
    ]
  }

  // The last workout with something in it: one that was opened by mistake isn't worth repeating.
  const last = useLiveQuery(async () => {
    for (const session of await listSessions(db, { limit: 10 })) {
      const bundle = await sessionBundle(db, session.id)
      const slots = bundle ? draftsFromSession(bundle) : []
      if (slots.length) return { session, slots }
    }
    return null
  }, [db])

  return (
    <div className="mx-auto max-w-xl px-4 pb-10 pt-3">
      <PageHeader
        title="Train"
        actions={<AskApex intents={screenIntents('train', { minutes })} />}
      />

      {active ? (
        <Card className="border-accent">
          <p className="text-[13px] font-semibold uppercase tracking-wide text-accent-ink">
            In progress
          </p>
          <p className="mt-1 text-[20px] font-bold">{active.title}</p>
          <p className="num text-[15px] text-text-2">
            {formatDuration(activeElapsedSec(active.startedAt, active.pauses, now))} elapsed
          </p>
          <div className="mt-3">
            <Button
              variant="primary"
              size="xl"
              block
              icon="play"
              onClick={() => navigate({ name: 'session', id: active.id })}
            >
              Resume workout
            </Button>
          </div>
        </Card>
      ) : (
        <>
          <Card aria-labelledby="todays-workout" className="space-y-3.5">
            <div>
              <h2 id="todays-workout" className="text-[13px] font-semibold text-text-2">
                Today's workout
              </h2>
              {!state ? (
                <Skeleton className="mt-1 h-12" />
              ) : state.plan.blocked ? (
                <p className="mt-0.5 text-[20px] font-bold leading-tight">Training is paused</p>
              ) : (
                <>
                  <p className="mt-0.5 text-[20px] font-bold leading-tight">{state.plan.title}</p>
                  <p className="num text-[14px] text-text-2">
                    ≈ {Math.round(state.plan.estimate.total / 60)} min · {state.plan.slots.length}{' '}
                    {state.plan.slots.length === 1 ? 'exercise' : 'exercises'}
                  </p>
                </>
              )}
            </div>
            <TimeChoice minutes={minutes} onPick={(budgetMin) => void change({ budgetMin })} />
            <div className="space-y-2">
              {state?.plan.blocked ? (
                <Button variant="primary" size="lg" block onClick={() => navigate({ name: 'resilience' })}>
                  See why and check in again
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="xl"
                  block
                  icon="play"
                  disabled={!state?.plan.slots.length}
                  loading={planned.busy}
                  onClick={() => void planned.start()}
                >
                  Start workout
                </Button>
              )}
              <Button block onClick={() => navigate({ name: 'plan' })}>
                See or change the plan
              </Button>
            </div>
          </Card>

          <SectionTitle>Something else</SectionTitle>
          <List>
            <ListRow
              icon="zap"
              title="Quick workout"
              subtitle="Add exercises as you go"
              onClick={() =>
                void start('quick', { kind: 'freeform', title: 'Quick workout', slots: [] })
              }
              trailing={busy === 'quick' ? <Spinner /> : undefined}
            />
            <Row
              to={{ name: 'paper' }}
              icon="camera"
              title="Paper workout"
              subtitle="Print a log or import a photo"
            />
            {last ? (
              <ListRow
                icon="repeat"
                title="Repeat last workout"
                subtitle={`${last.session.title} · ${formatLocalDate(last.session.localDate)}`}
                onClick={() => void start('repeat', { kind: 'repeat', title: last.session.title, slots: last.slots })}
                trailing={busy === 'repeat' ? <Spinner /> : undefined}
              />
            ) : null}
          </List>

          <SectionTitle>Single lift</SectionTitle>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['bench-press', 'Bench'],
                ['back-squat', 'Squat'],
                ['deadlift', 'Deadlift'],
              ] as const
            ).map(([id, label]) => {
              const artwork = exerciseArtwork(id)
              const starting = busy === id
              return (
                <button
                  key={id}
                  type="button"
                  disabled={starting}
                  aria-busy={starting || undefined}
                  className="card flex min-w-0 flex-col overflow-hidden text-text active:scale-[0.985] disabled:opacity-45"
                  onClick={() =>
                    void start(id, {
                      kind: 'freeform',
                      title: `${label} workout`,
                      slots: quickLift(id),
                    })
                  }
                >
                  <span className="flex min-h-11 w-full items-center justify-center gap-1 border-b border-line px-1 text-[14px] font-semibold">
                    {starting ? (
                      <span aria-hidden>
                        <Spinner />
                      </span>
                    ) : null}
                    {label}
                  </span>
                  {artwork ? (
                    <img
                      src={artwork}
                      alt=""
                      width={760}
                      height={562}
                      loading="lazy"
                      decoding="async"
                      className="aspect-[4/3] w-full bg-surface-2 object-contain"
                    />
                  ) : null}
                </button>
              )
            })}
          </div>

          {templates && templates.length ? (
            <>
              <SectionTitle>Saved templates</SectionTitle>
              <List>
                {templates.map((t) => (
                  <div key={t.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center pr-2">
                    <ListRow
                      icon="clipboardList"
                      title={t.name}
                      subtitle={t.slots
                        .map((s) => getExercise(s.exerciseId)?.name ?? '?')
                        .join(' · ')}
                      onClick={() =>
                        void start(t.id, { kind: 'template', title: t.name, slots: t.slots })
                      }
                    />
                    <IconButton
                      icon="trash"
                      label={`Delete template ${t.name}`}
                      onClick={() => void attempt(() => deleteTemplate(ctx(), t.id).then(() => () => restoreTemplate(ctx(), t.id)), 'Template deleted.')}
                    />
                  </div>
                ))}
              </List>
            </>
          ) : null}
        </>
      )}

      <SectionTitle>Library & history</SectionTitle>
      <List>
        <Row
          to={{ name: 'exercises' }}
          icon="search"
          title="Exercise library"
          subtitle="Search, details, substitutes"
        />
        <Row
          to={{ name: 'history' }}
          icon="calendarDays"
          title="History"
          subtitle={
            recent && recent.length
              ? `${recent.length >= 5 ? '5+' : recent.length} recent workouts`
              : 'No workouts yet'
          }
        />
        <Row
          to={{ name: 'resilience' }}
          icon="heartPulse"
          title="Tendon & recovery"
          subtitle="Exposure, check-ins, timers"
        />
      </List>
    </div>
  )
}

function Row({
  to,
  icon,
  title,
  subtitle,
}: {
  to: Parameters<typeof Link>[0]['to']
  icon: IconName
  title: string
  subtitle: string
}) {
  return (
    <Link
      to={to}
      className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-text hover:bg-surface-2"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-text-2">
        <Icon name={icon} size={19} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold">{title}</span>
        <span className="block text-[13px] text-text-2">{subtitle}</span>
      </span>
      <Icon name="chevronRight" size={18} className="text-text-3" />
    </Link>
  )
}

function Spinner() {
  return (
    <span
      className="inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
      aria-label="Starting"
    />
  )
}

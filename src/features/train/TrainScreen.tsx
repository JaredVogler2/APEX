import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../app/db-context'
import { Link, navigate } from '../../app/router'
import { useNow } from '../../app/useNow'
import { RepoError } from '../../data/errors'
import {
  draftsFromSession,
  getActiveSession,
  listSessions,
  sessionBundle,
  startSession,
  type StartSessionInput,
} from '../../data/repositories/sessions'
import { deleteTemplate, listTemplates } from '../../data/repositories/templates'
import type { SlotDraft } from '../../data/records'
import { getExercise } from '../../domain/catalog/catalog'
import { defaultPrescription } from '../../domain/session/drafts'
import { activeElapsedSec } from '../../domain/session/state'
import { formatDuration, formatLocalDate } from '../../domain/time/time'
import { Button } from '../../ui/Button'
import { Icon, type IconName } from '../../ui/Icon'
import { Card, Chip, ListRow, List, PageHeader, SectionTitle } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { screenIntents } from '../../coach/intents'
import { AskApex } from '../coach/AskApex'
import { AVAILABLE_TRAIN_FEATURES } from './features'

export function TrainScreen() {
  const { db, ctx } = useDb()
  const profile = useProfile()
  const toast = useToast()
  const now = useNow(1000)
  const active = useLiveQuery(() => getActiveSession(db), [db])
  const recent = useLiveQuery(() => listSessions(db, { limit: 5 }), [db])
  const templates = useLiveQuery(() => listTemplates(db), [db])
  const [budget, setBudget] = useState<number | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const minutes = budget ?? profile?.sessionMinutes ?? 50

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

  const last = recent?.[0]

  return (
    <div className="mx-auto max-w-xl px-4 pb-10">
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
          <Card>
            <p className="text-[14px] font-semibold">Time available</p>
            <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Time available">
              {[20, 30, 40, 50, 60, 75].map((m) => (
                <Chip key={m} selected={minutes === m} onClick={() => setBudget(m)}>
                  {m} min
                </Chip>
              ))}
            </div>
            <p className="mt-2 text-[13px] text-text-2">
              Includes warm-up, setup, rest and transitions.
            </p>
            {AVAILABLE_TRAIN_FEATURES.planner ? (
              <div className="mt-4">
                <Button
                  variant="primary"
                  size="xl"
                  block
                  icon="sparkles"
                  onClick={() => navigate({ name: 'plan' })}
                >
                  Plan today's session
                </Button>
              </div>
            ) : null}
          </Card>

          <SectionTitle>Start</SectionTitle>
          <List>
            <ListRow
              icon="zap"
              title="Quick session"
              subtitle="Add exercises as you go"
              onClick={() =>
                void start('quick', { kind: 'freeform', title: 'Quick session', slots: [] })
              }
              trailing={busy === 'quick' ? <Spinner /> : undefined}
            />
            {last ? (
              <ListRow
                icon="repeat"
                title="Repeat last workout"
                subtitle={`${last.title} · ${formatLocalDate(last.localDate)}`}
                onClick={async () => {
                  const b = await sessionBundle(db, last.id)
                  const drafts = b ? draftsFromSession(b) : []
                  if (!drafts.length)
                    return toast({
                      message: 'That workout has no completed sets to repeat.',
                      tone: 'warn',
                    })
                  await start('repeat', { kind: 'repeat', title: last.title, slots: drafts })
                }}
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
            ).map(([id, label]) => (
              <Button
                key={id}
                variant="secondary"
                size="lg"
                onClick={() =>
                  void start(id, {
                    kind: 'freeform',
                    title: `${label} session`,
                    slots: quickLift(id),
                  })
                }
                loading={busy === id}
              >
                {label}
              </Button>
            ))}
          </div>

          {templates && templates.length ? (
            <>
              <SectionTitle>Saved templates</SectionTitle>
              <List>
                {templates.map((t) => (
                  <ListRow
                    key={t.id}
                    icon="clipboardList"
                    title={t.name}
                    subtitle={t.slots
                      .map((s) => getExercise(s.exerciseId)?.name ?? '?')
                      .join(' · ')}
                    onClick={() =>
                      void start(t.id, { kind: 'template', title: t.name, slots: t.slots })
                    }
                    trailing={
                      <button
                        type="button"
                        aria-label={`Delete template ${t.name}`}
                        className="flex size-10 items-center justify-center rounded-full text-text-3 hover:bg-surface-2"
                        onClick={(e) => {
                          e.stopPropagation()
                          void deleteTemplate(ctx(), t.id)
                        }}
                      >
                        <Icon name="trash" size={18} />
                      </button>
                    }
                  />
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
        {AVAILABLE_TRAIN_FEATURES.resilience ? (
          <Row
            to={{ name: 'resilience' }}
            icon="heartPulse"
            title="Tendon & recovery"
            subtitle="Exposure, check-ins, timers"
          />
        ) : null}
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

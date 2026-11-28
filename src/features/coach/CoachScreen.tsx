import { useEffect, useId, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../app/db-context'
import { navigate } from '../../app/router'
import { useDashboard } from '../../app/useDashboard'
import { usePlateau } from '../../app/usePlateau'
import { intentDef, starterIntents, type IntentCall } from '../../coach/intents'
import { listThreads } from '../../data/repositories/coach'
import { deterministicInsights, type Insight } from '../../domain/coach/insights'
import { formatLocalDate, localDateOf, systemClock } from '../../domain/time/time'
import { Button } from '../../ui/Button'
import { Icon, type IconName } from '../../ui/Icon'
import {
  Card,
  Chip,
  List,
  ListRow,
  PageHeader,
  SectionTitle,
  Skeleton,
  TextInput,
} from '../../ui/primitives'
import { AiStatusCard } from './AiStatusCard'
import { stopCoach, useCoachRun } from './coachService'
import { clearPendingIntent, peekPendingIntent } from './pendingIntent'
import { MemoryCard } from './MemoryCard'
import { useAskFlow } from './useAskFlow'

const KIND_ICON: Record<Insight['kind'], IconName> = {
  start: 'play',
  goal: 'target',
  trend: 'trendingUp',
  data: 'database',
  consistency: 'calendarDays',
  body: 'scale',
  plan: 'route',
}

function label(call: IntentCall): string {
  return intentDef(call.id).label(call.params as never)
}

export function CoachScreen() {
  const { db } = useDb()
  const profile = useProfile()
  const dash = useDashboard()
  const plateau = usePlateau()
  const flow = useAskFlow()
  const run = useCoachRun()
  const threads = useLiveQuery(() => listThreads(db), [db])
  const [pendingCall, setPendingCall] = useState<IntentCall | null>(() => peekPendingIntent())
  useEffect(() => clearPendingIntent(), [])
  const [text, setText] = useState('')
  const inputId = useId()
  const insights = dash
    ? deterministicInsights(dash, {
        unit: profile?.unitSystem ?? 'lb',
        daysPerWeek: profile?.trainingDaysPerWeek ?? null,
      })
    : null
  const starters = dash
    ? starterIntents({
        dashboard: dash,
        plateau,
        profile: profile ?? null,
        planner: profile ? {} : null,
      })
    : []

  return (
    <div className="mx-auto max-w-3xl px-4 pb-10">
      <PageHeader
        title="Coach"
        subtitle={
          flow.aiReady
            ? 'Ask about your training. Answers cite your own logs; changes are only proposals.'
            : 'On-device answers from your logs. Connect an AI for conversations.'
        }
      />

      {pendingCall ? (
        <Card
          className="mb-3 flex flex-wrap items-center gap-3 border border-info/40"
          data-testid="pending-intent"
        >
          <span className="min-w-0 flex-1 font-semibold">{label(pendingCall)}</span>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              const c = pendingCall
              setPendingCall(null)
              flow.start(c)
            }}
          >
            Ask
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setPendingCall(null)}>
            Not now
          </Button>
        </Card>
      ) : null}

      <SectionTitle>Ask APEX</SectionTitle>
      <Card className="space-y-3">
        {!dash ? (
          <Skeleton className="h-20" />
        ) : (
          <div
            className="flex flex-wrap gap-2"
            aria-label="Suggested questions"
            data-testid="starter-intents"
          >
            {starters.map((c) => (
              <Chip key={`${c.id}:${JSON.stringify(c.params)}`} onClick={() => flow.start(c)}>
                {label(c)}
              </Chip>
            ))}
          </div>
        )}
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!text.trim()) return
            flow.start({ id: 'ask', params: {} }, { question: text })
            setText('')
          }}
        >
          <label htmlFor={inputId} className="sr-only">
            Ask a question
          </label>
          <TextInput
            id={inputId}
            placeholder={
              flow.aiReady ? 'Or ask anything…' : 'Free-form questions need an AI connection'
            }
            value={text}
            maxLength={1000}
            disabled={!flow.aiReady}
            onChange={(e) => setText(e.target.value)}
          />
          <Button
            type="submit"
            variant="primary"
            icon="send"
            disabled={!flow.aiReady || !text.trim()}
            aria-label="Send"
          >
            Send
          </Button>
        </form>
        <p className="text-[13px] text-text-2">
          {flow.aiReady
            ? 'Nothing is sent until you tap. You review every proposed change.'
            : 'Suggestions above work on this device without AI.'}
        </p>
      </Card>

      {run ? (
        <Card className="mt-3 flex items-center gap-3" data-testid="coach-running">
          <Icon name="sparkles" size={18} className="animate-pulse text-info" />
          <span className="min-w-0 flex-1 text-[15px]">
            {run.progress.at(-1) ?? 'Working on it…'}
          </span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => navigate({ name: 'coach-thread', id: run.threadId })}
          >
            Open
          </Button>
          <Button size="sm" variant="ghost" onClick={stopCoach}>
            Stop
          </Button>
        </Card>
      ) : null}

      {threads?.length ? (
        <>
          <SectionTitle>Conversations</SectionTitle>
          <List>
            {threads.slice(0, 20).map((t) => (
              <ListRow
                key={t.id}
                icon="messageCircle"
                title={t.title}
                subtitle={formatLocalDate(localDateOf(t.updatedAt, systemClock.timeZone()))}
                onClick={() => navigate({ name: 'coach-thread', id: t.id })}
              />
            ))}
          </List>
        </>
      ) : null}

      <SectionTitle>What APEX remembers</SectionTitle>
      <MemoryCard />

      <SectionTitle>On-device insights</SectionTitle>
      {!insights ? (
        <div className="space-y-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : (
        <div className="space-y-3">
          {insights.map((i) => (
            <Card key={i.id}>
              <div className="flex gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-ink">
                  <Icon name={KIND_ICON[i.kind]} size={20} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{i.title}</p>
                  <p className="mt-0.5 text-[14px] text-text-2">{i.body}</p>
                  {i.evidence.length ? (
                    <p className="mt-1 text-[12px] text-text-3">
                      Based on {i.evidence.length} logged record{i.evidence.length === 1 ? '' : 's'}
                    </p>
                  ) : null}
                  {i.action ? (
                    <div className="mt-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          const a = i.action!
                          if (a.route === 'lift')
                            navigate({ name: 'lift', key: a.liftKey ?? 'bench' })
                          else if (a.route === 'goals')
                            navigate({ name: 'settings-section', section: 'goals' })
                          else if (a.route === 'train') navigate({ name: 'train' })
                          else if (a.route === 'body') navigate({ name: 'body' })
                          else navigate({ name: 'progress' })
                        }}
                      >
                        {i.action.label}
                      </Button>
                    </div>
                  ) : null}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      <SectionTitle>AI</SectionTitle>
      <AiStatusCard />
      {flow.sheet}
    </div>
  )
}

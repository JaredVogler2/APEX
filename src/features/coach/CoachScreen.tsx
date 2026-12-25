import { useId, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../app/db-context'
import { navigate } from '../../app/router'
import { useDashboard } from '../../app/useDashboard'
import { useActiveGoals } from '../../app/useGoals'
import { usePlateau } from '../../app/usePlateau'
import { useTodayPlan } from '../../app/useToday'
import { intentDef, starterIntents, type IntentCall } from '../../coach/intents'
import { listThreads } from '../../data/repositories/coach'
import { deterministicInsights, type Insight } from '../../domain/coach/insights'
import { formatLocalDate, localDateOf, systemClock } from '../../domain/time/time'
import { Button } from '../../ui/Button'
import { Icon, type IconName } from '../../ui/Icon'
import {
  Card,
  List,
  ListRow,
  PageHeader,
  SectionTitle,
  Skeleton,
  TextInput,
} from '../../ui/primitives'
import { WeeklyReviewCard } from '../review/WeeklyReviewCard'
import { AiStatusCard } from './AiStatusCard'
import { stopCoach, useCoachRun } from './coachService'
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
  const goals = useActiveGoals()
  const planner = useTodayPlan().state
  const flow = useAskFlow()
  const run = useCoachRun()
  const threads = useLiveQuery(() => listThreads(db), [db])
  const [text, setText] = useState('')
  const inputId = useId()
  const ready = dash && plateau && planner && goals
  const week = planner?.review
  const insights = ready
    ? deterministicInsights(dash, {
        unit: profile?.unitSystem ?? 'lb',
        daysPerWeek: profile?.trainingDaysPerWeek ?? null,
        week: week ? { done: week.done, target: week.target, next: week.nextDay.label } : null,
        reports: plateau.reports,
      })
    : null
  const starters = ready
    ? starterIntents(
        { dashboard: dash, plateau, profile: profile ?? null, planner, goals },
        Math.round(planner.input.budgetMin),
      )
    : null

  return (
    <div className="mx-auto max-w-3xl px-4 pb-10">
      <PageHeader
        title="Coach"
        subtitle={
          flow.aiReady
            ? 'Ask about your training and follow citations back to your logs.'
            : 'On-device answers from your logs. Connect an AI for conversations.'
        }
      />

      <WeeklyReviewCard planner={planner} />

      <Card className="mt-3 space-y-4 border border-accent/20 bg-linear-to-br from-accent-soft/55 to-surface">
        <div className="flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent-ink">
            <Icon name="sparkles" size={22} />
          </span>
          <h2 className="text-[21px] font-bold tracking-tight">Ask APEX</h2>
        </div>
        {!starters ? (
          <Skeleton className="h-20" />
        ) : (
          <div
            className="grid gap-2 sm:grid-cols-2"
            role="group"
            aria-label="Suggested questions"
            data-testid="starter-intents"
          >
            {starters.map((c) => (
              <Button
                key={`${c.id}:${JSON.stringify(c.params)}`}
                variant="secondary"
                className="grid! grid-cols-[minmax(0,1fr)_auto] bg-surface py-2 text-left"
                onClick={() => flow.start(c)}
              >
                <span>{label(c)}</span>
                <Icon name="chevronRight" size={17} className="shrink-0 text-accent-ink" />
              </Button>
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
            placeholder={flow.aiReady ? 'Or ask about your training…' : 'AI connection needed'}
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
            : 'Suggested questions work without AI.'}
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
                  <h3 className="text-[16px] font-semibold">{i.title}</h3>
                  <p className="mt-0.5 text-[14px] text-text-2">{i.body}</p>
                  {i.evidence.length ? (
                    <p className="mt-2 flex items-center gap-1.5 text-[13px] text-text-2">
                      <Icon name="database" size={14} className="shrink-0" />
                      {i.evidence.length} supporting log{i.evidence.length === 1 ? '' : 's'}
                    </p>
                  ) : null}
                  {i.action ? (
                    <div className="mt-2">
                      <Button
                        size="sm"
                        variant="quiet"
                        className="-ml-3 min-h-11!"
                        iconRight="chevronRight"
                        onClick={() => {
                          const a = i.action!
                          if (a.route === 'lift')
                            navigate({ name: 'lift', key: a.liftKey ?? 'bench' })
                          else if (a.route === 'goals')
                            navigate({ name: 'goals' })
                          else if (a.route === 'train') navigate({ name: 'train' })
                          else if (a.route === 'body') navigate({ name: 'body' })
                          else navigate({ name: 'plateau' })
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
      <SectionTitle>What APEX remembers</SectionTitle>
      <MemoryCard />
      <SectionTitle>AI</SectionTitle>
      <AiStatusCard />
      {flow.sheet}
    </div>
  )
}

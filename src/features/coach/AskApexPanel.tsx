import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useProfile } from '../../app/db-context'
import { navigate } from '../../app/router'
import { useDashboard } from '../../app/useDashboard'
import { useActiveGoals } from '../../app/useGoals'
import { useOnline } from '../../app/useOnline'
import { connectionLabel, modelSummary } from '../../ai/readiness'
import { intentDef, offerable, type IntentCall } from '../../coach/intents'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Banner, Skeleton } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'
import { AnswerCard } from './AnswerCard'
import {
  failedCost,
  stopCoach,
  useCoachError,
  useCoachRun,
  useCoachRunner,
  useThreadMessages,
} from './coachService'
import { useAskFlow, type StartOpts } from './useAskFlow'

function label(call: IntentCall): string {
  return intentDef(call.id).label(call.params as never)
}

/** One line saying where answers come from right now, with the fix when AI is not usable. */
function AiLine({ onLeave }: { onLeave: () => void }) {
  const { config, status } = useCoachRunner()
  const online = useOnline()
  if (!config || !status) return null
  const ready = status.ready && online
  const text = !config.enabled
    ? 'Answers come from this device (AI is off).'
    : !online
      ? 'Offline — answers come from this device.'
      : status.ready
        ? `${connectionLabel(config)} · ${modelSummary(config)}`
        : `AI: ${status.label.toLowerCase()} — answers come from this device.`
  return (
    <p
      className="flex flex-wrap items-center gap-x-2 text-[13px] text-text-2"
      data-testid="ask-status"
    >
      <Icon
        name={ready ? 'sparkles' : 'smartphoneNfc'}
        size={14}
        className={ready ? 'text-info' : ''}
      />
      <span>{text}</span>
      {!status.ready ? (
        <button
          type="button"
          className="min-h-11 font-semibold text-accent-ink underline-offset-2 hover:underline"
          onClick={() => {
            onLeave()
            navigate({ name: 'settings-section', section: 'ai' })
          }}
        >
          {config.enabled ? 'Fix in Settings' : 'Set up AI'}
        </button>
      ) : null}
    </p>
  )
}

/** The actions local data can support (mounted only while the sheet is open). */
function IntentList({
  intents,
  onPick,
}: {
  intents: IntentCall[]
  onPick: (c: IntentCall) => void
}) {
  const dash = useDashboard()
  const profile = useProfile()
  const goals = useActiveGoals()
  if (!dash || profile === undefined || !goals)
    return (
      <div className="space-y-2" aria-busy="true">
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
      </div>
    )
  const calls = offerable(intents, {
    dashboard: dash,
    plateau: null,
    profile,
    planner: profile ? {} : null,
    goals,
  })
  if (!calls.length)
    return (
      <p className="rounded-2xl bg-surface-2 p-3 text-[15px] text-text-2" data-testid="ask-empty">
        Log a few sessions first — APEX only answers from your own records.
      </p>
    )
  return (
    <ul className="space-y-2" aria-label="Suggested questions" data-testid="ask-intents">
      {calls.map((c) => (
        <li key={`${c.id}:${JSON.stringify(c.params)}`}>
          <button
            type="button"
            onClick={() => onPick(c)}
            className="flex min-h-14 w-full items-center gap-3 rounded-2xl border border-line bg-surface px-4 text-left text-[16px] font-semibold hover:bg-surface-2 active:scale-[0.99]"
          >
            <Icon name="sparkles" size={18} className="shrink-0 text-info" />
            <span className="min-w-0 flex-1">{label(c)}</span>
            <Icon name="chevronRight" size={18} className="shrink-0 text-text-3" />
          </button>
        </li>
      ))}
    </ul>
  )
}

function Conversation({
  threadId,
  start,
  aiReady,
}: {
  threadId: string
  start: (call: IntentCall, opts?: StartOpts) => void
  aiReady: boolean
}) {
  const messages = useThreadMessages(threadId)
  const run = useCoachRun()
  const error = useCoachError(threadId)
  const running = run?.threadId === threadId
  const last = messages?.filter((m) => m.role === 'coach').at(-1)
  const lastQuestion = messages?.filter((m) => m.role === 'athlete').at(-1)
  const waiting = !running && lastQuestion && (!last || last.createdAt < lastQuestion.createdAt)

  if (running || waiting || !messages)
    return (
      <div
        className="space-y-2 rounded-2xl bg-surface-2 p-3"
        data-testid="ask-working"
        aria-live="polite"
      >
        <p className="flex items-center gap-2 font-semibold">
          <Icon name="sparkles" size={18} className="animate-pulse text-info" /> Working on it…
        </p>
        {running
          ? run.progress.map((p) => (
              <p key={p} className="flex items-center gap-2 text-[14px] text-text-2">
                <Icon name="check" size={14} /> {p}
              </p>
            ))
          : null}
        {running ? (
          <Button size="sm" variant="secondary" icon="square" onClick={stopCoach}>
            Stop
          </Button>
        ) : null}
      </div>
    )
  if (!last) return null
  if (last.answer)
    return (
      <div aria-live="polite">
        <AnswerCard
          message={last}
          onFollowUp={
            aiReady
              ? (q) => start({ id: 'ask', params: {} }, { question: q, threadId, stay: true })
              : undefined
          }
        />
      </div>
    )
  return (
    <div
      className="space-y-2 rounded-2xl bg-surface-2 p-3"
      data-testid="coach-error"
      aria-live="polite"
    >
      <p className="font-semibold">{last.error ?? 'No answer.'}</p>
      {error?.hint ? <Banner tone="info">{error.hint}</Banner> : null}
      <p className="text-[14px] text-text-2">Nothing was changed.{failedCost(last.costUsd)}</p>
      {last.intent ? (
        <Button
          size="sm"
          variant="secondary"
          icon="smartphoneNfc"
          onClick={() =>
            start(last.intent as IntentCall, { threadId, forceLocal: true, stay: true })
          }
        >
          Show on-device summary
        </Button>
      ) : null}
    </div>
  )
}

/**
 * The Ask APEX panel (loaded on first open, mounted only while open): one-tap actions, then the
 * answer in place (bottom sheet on phones, side panel on desktop), so the screen underneath —
 * including a running workout, its timer and unsaved entries — stays exactly as it was. Nothing is
 * sent until an action is tapped (and, for a new destination or data category, confirmed).
 */
export default function AskApexPanel({
  intents,
  autoStart,
  onClose,
}: {
  intents: IntentCall[]
  /** Run this action as soon as the panel opens (the opening tap was the explicit request). */
  autoStart: IntentCall | null
  onClose: () => void
}) {
  const [threadId, setThreadId] = useState<string | null>(null)
  const flow = useAskFlow()
  const run = useCoachRun()
  const toast = useToast()
  const autoRan = useRef(false)

  const ask = (call: IntentCall, opts: StartOpts = {}) =>
    flow.start(call, { ...opts, stay: true, onThread: setThreadId })
  const startAutomatically = useEffectEvent((call: IntentCall) => ask(call))

  useEffect(() => {
    if (autoStart && flow.loaded && !autoRan.current) {
      autoRan.current = true
      startAutomatically(autoStart)
    }
  }, [autoStart, flow.loaded])

  const close = () => {
    if (run && run.threadId === threadId)
      toast({ message: 'APEX keeps working — the answer will be in Coach.', tone: 'neutral' })
    onClose()
  }

  return (
    <>
      <Sheet open onClose={close} title="Ask APEX" size="tall" side>
        <div className="space-y-4" data-testid="ask-sheet">
          <AiLine onLeave={close} />
          {autoStart?.id === 'investigate-weakness' && flow.aiReady && !flow.sharesTraining ? (
            <p className="text-sm text-text-2">
              This review uses your device. Switch on “Training log and plan” in AI Settings to let your
              AI coach review the logged evidence.
            </p>
          ) : null}
          {threadId ? (
            <>
              <Conversation threadId={threadId} start={ask} aiReady={flow.aiReady} />
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  icon="arrowLeft"
                  onClick={() => setThreadId(null)}
                >
                  Other questions
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  iconRight="chevronRight"
                  onClick={() => {
                    const id = threadId
                    close()
                    navigate({ name: 'coach-thread', id })
                  }}
                >
                  Open in Coach
                </Button>
              </div>
            </>
          ) : autoStart && !flow.loaded ? (
            <Skeleton className="h-16" />
          ) : (
            <IntentList intents={intents} onPick={(c) => ask(c)} />
          )}
        </div>
      </Sheet>
      {flow.sheet}
    </>
  )
}

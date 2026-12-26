import { useId, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb } from '../../app/db-context'
import { back, navigate } from '../../app/router'
import type { IntentCall } from '../../coach/intents'
import { deleteThread } from '../../data/repositories/coach'
import { ctxFor } from '../../data/repo'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Banner, Card, TextInput } from '../../ui/primitives'
import { ConfirmSheet } from '../../ui/Sheet'
import { BackButton } from '../settings/SettingsPage'
import { AnswerCard } from './AnswerCard'
import { failedCost, stopCoach, useCoachError, useCoachRun, useThreadMessages } from './coachService'
import { useAskFlow } from './useAskFlow'

export function CoachThread({ id }: { id: string }) {
  const { db } = useDb()
  const thread = useLiveQuery(async () => (await db.coachThreads.get(id)) ?? null, [db, id])
  const messages = useThreadMessages(id)
  const run = useCoachRun()
  const error = useCoachError(id)
  const flow = useAskFlow()
  const [text, setText] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const inputId = useId()
  const running = run?.threadId === id
  const lastIntent = [...(messages ?? [])].reverse().find((m) => m.intent)?.intent as
    IntentCall | undefined

  if (thread === undefined || !messages)
    return <div className="mx-auto max-w-2xl px-4 pt-10 text-text-2">Loading…</div>
  if (thread === null)
    return (
      <div className="mx-auto max-w-2xl px-4 pt-10">
        <p className="text-text-2">This conversation no longer exists.</p>
        <Button className="mt-3" onClick={() => navigate({ name: 'coach' })}>
          Back to Coach
        </Button>
      </div>
    )

  const followUp = (q: string) =>
    flow.start({ id: 'ask', params: {} }, { question: q, threadId: id })

  return (
    <div className="mx-auto max-w-2xl px-4 pb-40">
      <header className="safe-top">
        <BackButton label="Coach" onClick={() => back({ name: 'coach' })} />
        <div className="flex items-start justify-between gap-2">
          <h1 className="text-[24px] font-bold leading-tight">{thread.title}</h1>
          <Button size="sm" variant="ghost" icon="trash" onClick={() => setConfirmDelete(true)}>
            Delete
          </Button>
        </div>
      </header>
      <div className="mt-4 space-y-4" aria-live="polite">
        {messages.map((m) =>
          m.role === 'athlete' ? (
            <div key={m.id} className="flex justify-end">
              <p className="max-w-[85%] rounded-2xl rounded-br-md bg-accent-soft px-3.5 py-2.5 text-[15px] text-accent-ink">
                {m.text}
              </p>
            </div>
          ) : m.answer ? (
            <AnswerCard key={m.id} message={m} onFollowUp={flow.aiReady ? followUp : undefined} />
          ) : (
            <Card key={m.id} className="space-y-2" data-testid="coach-error">
              <p className="font-semibold">{m.error ?? 'No answer.'}</p>
              <p className="text-[14px] text-text-2">
                Nothing was changed.{failedCost(m.costUsd)} You can still see what APEX finds on this device.
              </p>
              {m.intent ? (
                <Button
                  size="sm"
                  variant="secondary"
                  icon="smartphoneNfc"
                  onClick={() =>
                    flow.start(m.intent as IntentCall, { threadId: id, forceLocal: true })
                  }
                >
                  Show on-device summary
                </Button>
              ) : null}
            </Card>
          ),
        )}
        {running ? (
          <Card className="space-y-2" data-testid="coach-working">
            <p className="flex items-center gap-2 font-semibold">
              <Icon name="sparkles" size={18} className="animate-pulse text-info" /> Working on it…
            </p>
            <ul className="space-y-1 text-[14px] text-text-2">
              {run.progress.map((p) => (
                <li key={p} className="flex items-center gap-2">
                  <Icon name="check" size={14} /> {p}
                </li>
              ))}
            </ul>
            <Button size="sm" variant="secondary" icon="square" onClick={stopCoach}>
              Stop
            </Button>
          </Card>
        ) : null}
        {error && error.hint ? <Banner tone="info">{error.hint}</Banner> : null}
      </div>

      <form
        className="fixed inset-x-0 bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom))] z-20 border-t border-line bg-bg/95 px-4 py-3 backdrop-blur lg:bottom-0 lg:pl-64"
        onSubmit={(e) => {
          e.preventDefault()
          if (!text.trim()) return
          followUp(text)
          setText('')
        }}
      >
        <div className="mx-auto flex max-w-2xl items-center gap-2">
          <label htmlFor={inputId} className="sr-only">
            Follow-up question
          </label>
          <TextInput
            id={inputId}
            placeholder={
              flow.aiReady ? 'Ask a follow-up…' : 'Connect AI in Settings for follow-ups'
            }
            value={text}
            maxLength={1000}
            disabled={!flow.aiReady || running}
            onChange={(e) => setText(e.target.value)}
          />
          <Button
            type="submit"
            variant="primary"
            icon="send"
            disabled={!flow.aiReady || running || !text.trim()}
            aria-label="Send"
          >
            Send
          </Button>
        </div>
        {!flow.aiReady && lastIntent ? (
          <p className="mx-auto mt-1 max-w-2xl text-[12px] text-text-3">
            On-device answers are shown without AI.
          </p>
        ) : null}
      </form>
      {flow.sheet}
      <ConfirmSheet
        open={confirmDelete}
        title="Delete this conversation?"
        tone="danger"
        confirmLabel="Delete"
        body="Its messages are removed from this device. Changes you already accepted stay."
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await deleteThread(ctxFor(db, 'user'), id)
          navigate({ name: 'coach' })
        }}
      />
    </div>
  )
}

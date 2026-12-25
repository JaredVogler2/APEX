import { useState, type ReactNode } from 'react'
import { CATEGORY_INFO, type DataCategory } from '../../ai/consent'
import { formatUsd } from '../../ai/budget'
import { connectionLabel, modelName } from '../../ai/readiness'
import { modelForTier } from '../../ai/routing'
import { resolveIntent, type IntentCall } from '../../coach/intents'
import { navigate } from '../../app/router'
import { useOnline } from '../../app/useOnline'
import { Button } from '../../ui/Button'
import { Sheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'
import {
  acknowledge,
  categoriesFor,
  needsAck,
  useCoachRun,
  useCoachRunner,
  worstCaseQuestionUsd,
} from './coachService'

export interface StartOpts {
  question?: string
  threadId?: string | null
  forceLocal?: boolean
  /** Stay on the current screen (the caller shows the conversation itself). */
  stay?: boolean
  onThread?: (id: string) => void
}

interface Pending {
  call: IntentCall
  opts: StartOpts
  origin: string
  categories: DataCategory[]
}

/**
 * Starts a coach question: on-device when AI is not ready; otherwise, before the first request
 * to a destination (or when the shared categories grow) it shows exactly where the request goes,
 * what is shared and the worst-case cost, and waits for the athlete.
 */
export function useAskFlow(): {
  start: (call: IntentCall, opts?: StartOpts) => void
  sheet: ReactNode
  aiReady: boolean
  loaded: boolean
  sharesTraining: boolean
} {
  const { ask, config, status } = useCoachRunner()
  const run = useCoachRun()
  const toast = useToast()
  // Offline: answer on the device straight away instead of attempting (and failing) a request.
  const online = useOnline()
  const aiReady = status?.ready === true && online
  const [pending, setPending] = useState<Pending | null>(null)
  const [remember, setRemember] = useState(true)

  const go = (call: IntentCall, opts: StartOpts) => {
    void ask(call, {
      question: opts.question,
      threadId: opts.threadId,
      forceLocal: opts.forceLocal,
      onThread: (id) => {
        opts.onThread?.(id)
        if (!opts.threadId && !opts.stay) navigate({ name: 'coach-thread', id })
      },
    })
  }

  const start = (call: IntentCall, opts: StartOpts = {}) => {
    if (run) {
      toast({ message: 'APEX is still working on the last question.', tone: 'warn' })
      return
    }
    if (opts.forceLocal || !aiReady || !status?.ready || !config)
      return go(call, { ...opts, forceLocal: true })
    // Without the facts there is nothing to ask about.
    if (resolveIntent(call)?.def.prepared && !config.consent.training) return go(call, { ...opts, forceLocal: true })
    const categories = categoriesFor(call, config.consent)
    if (needsAck(config, status.origin, categories)) {
      setPending({ call, opts, origin: status.origin, categories })
      return
    }
    go(call, opts)
  }

  const tier = pending ? (resolveIntent(pending.call)?.def.tier ?? 'analyst') : 'analyst'
  const est = config ? worstCaseQuestionUsd(config, tier, pending?.call.id) : null
  const sheet = (
    <Sheet open={pending !== null} onClose={() => setPending(null)} title="Before APEX asks the AI">
      {pending && config ? (
        <div className="space-y-3 text-[15px]">
          <p>
            This question goes from this device straight to <strong>{pending.origin}</strong> (
            {connectionLabel(config)}, {modelName(modelForTier(config, tier))}). The APEX website
            never receives it.
          </p>
          <div className="rounded-2xl bg-surface-2 p-3">
            <p className="font-semibold">What may be shared</p>
            {pending.categories.length ? (
              <ul className="mt-1 list-disc pl-5 text-text-2" data-testid="ask-categories">
                {pending.categories.map((c) => (
                  <li key={c}>{CATEGORY_INFO[c].title}</li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-text-2">
                Only your question — no training data is shared yet.
              </p>
            )}
          </div>
          <p className="text-[14px] text-text-2">
            {est !== null
              ? `Cost: up to ${formatUsd(est)} for this question (usually far less). `
              : ''}
            Your provider’s retention policy applies. You can stop it at any time.
          </p>
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              className="size-5"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            <span className="text-[14px]">
              Don’t ask again for this destination and these categories
            </span>
          </label>
          <div className="flex flex-col gap-2">
            <Button
              variant="primary"
              size="lg"
              onClick={async () => {
                const p = pending
                setPending(null)
                if (remember) await acknowledge(p.origin, p.categories)
                go(p.call, p.opts)
              }}
            >
              Ask
            </Button>
            <Button variant="ghost" onClick={() => setPending(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
    </Sheet>
  )
  return {
    start,
    sheet,
    aiReady,
    loaded: config !== undefined,
    sharesTraining: config?.consent.training === true,
  }
}

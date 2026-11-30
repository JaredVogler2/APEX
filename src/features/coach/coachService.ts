/**
 * Coach application service for screens: resolves fresh context at invocation, runs the AI coach
 * (or the on-device answer when AI is unavailable), and records the turn. Only an explicit tap
 * starts a request; nothing runs in the background.
 */
import { useCallback, useSyncExternalStore } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb } from '../../app/db-context'
import { useAiReadiness } from '../../app/useAi'
import { estimateTokens, priceFor, worstCaseUsd } from '../../ai/budget'
import { DATA_CATEGORIES, NO_CONSENT, type Consent, type DataCategory } from '../../ai/consent'
import { asAiError, type AiError } from '../../ai/errors'
import { modelForTier, route } from '../../ai/routing'
import type { Tier } from '../../ai/types'
import { saveAiConfig, type AiConfig } from '../../ai/store'
import { addMessage, listMessages, startThread } from '../../data/repositories/coach'
import { ctxFor } from '../../data/repo'
import { systemClock } from '../../domain/time/time'
import { LIMITS, runCoach, WEAKNESS_REVIEW_OUTPUT_TOKENS, type CoachTurn } from '../../coach/agent'
import { AnswerSchema, type FinalAnswer } from '../../coach/answer'
import { buildCoachEnv } from '../../coach/buildEnv'
import { resolveIntent, type IntentCall, type IntentId } from '../../coach/intents'
import { localAnswer } from '../../coach/local'
import { toolCategory } from '../../coach/tools'

export function categoriesFor(call: IntentCall, consent: Consent): DataCategory[] {
  const r = resolveIntent(call)
  if (!r) return []
  const cats = new Set<DataCategory>(['training', ...r.def.tools.map(toolCategory)])
  if (consent.notes && call.id !== 'investigate-weakness') cats.add('notes')
  return [...cats].filter((c) => consent[c])
}

export function needsAck(config: AiConfig, origin: string, categories: readonly string[]): boolean {
  const ack = config.coachAck
  return !ack || ack.origin !== origin || categories.some((c) => !ack.categories.includes(c))
}

export async function acknowledge(origin: string, categories: readonly string[]): Promise<void> {
  await saveAiConfig({ coachAck: { origin, categories: [...categories], at: Date.now() } })
}

/** Upper bound for one coach question of a tier (every allowed call at its worst case). */
export function worstCaseQuestionUsd(config: AiConfig, tier: Tier = 'analyst', intent?: IntentId): number | null {
  const price = priceFor(modelForTier(config, tier), config.customPrice, config.mode)
  if (!price) return null
  if (intent === 'investigate-weakness') {
    return worstCaseUsd(price, estimateTokens('x'.repeat(32_000)), Math.min(
      WEAKNESS_REVIEW_OUTPUT_TOKENS, config.limits.maxOutputTokens,
    ))
  }
  const r = route(tier, config.depth, config.limits.maxOutputTokens)
  return (
    worstCaseUsd(price, estimateTokens('x'.repeat(24_000)), r.maxOutputTokens) * LIMITS.modelCalls
  )
}

/** The one coach request in flight (shared by every screen so progress and Stop show anywhere). */
export interface CoachRun {
  threadId: string
  progress: string[]
  controller: AbortController
}
let current: CoachRun | null = null
let lastError: { threadId: string; error: AiError } | null = null
const listeners = new Set<() => void>()
function emit(): void {
  for (const f of listeners) f()
}
function setRun(r: CoachRun | null): void {
  current = r
  emit()
}
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => {
    listeners.delete(f)
  }
}
export function useCoachRun(): CoachRun | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  )
}
export function useCoachError(threadId: string): AiError | null {
  const e = useSyncExternalStore(
    subscribe,
    () => lastError,
    () => lastError,
  )
  return e && e.threadId === threadId ? e.error : null
}
export function stopCoach(): void {
  current?.controller.abort()
}

async function historyOf(
  db: Parameters<typeof listMessages>[0],
  threadId: string,
  allowed: readonly DataCategory[],
): Promise<CoachTurn[]> {
  const msgs = await listMessages(db, threadId)
  const turns: CoachTurn[] = []
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i]!
    if (m.role !== 'coach' || !m.answer) continue
    const a = AnswerSchema.safeParse(m.answer)
    const q = msgs
      .slice(0, i)
      .reverse()
      .find((x) => x.role === 'athlete')
    const sharedCategories = DATA_CATEGORIES.filter((c) => m.sharedCategories?.includes(c))
    if (
      a.success && q && sharedCategories.every((c) => allowed.includes(c)) &&
      (m.sharedCategories?.length ?? 0) === sharedCategories.length
    ) turns.push({ question: q.text, answer: a.data, at: m.createdAt, sharedCategories })
  }
  return turns
}

export function useCoachRunner() {
  const { db, mode } = useDb()
  const { config, status } = useAiReadiness()

  const ask = useCallback(
    async (
      call: IntentCall,
      opts: {
        question?: string
        threadId?: string | null
        forceLocal?: boolean
        onThread?: (id: string) => void
      } = {},
    ): Promise<string | null> => {
      const resolved = resolveIntent(call)
      if (!resolved || current) return null
      const label = (opts.question?.trim() || resolved.def.label(resolved.params as never)).slice(
        0,
        1000,
      )
      const ctx = ctxFor(db, 'user')
      const threadId =
        opts.threadId ?? (await startThread(ctx, { title: label, intentId: call.id })).id
      lastError = null
      opts.onThread?.(threadId)
      await addMessage(ctx, {
        threadId,
        role: 'athlete',
        text: label,
        intent: call,
        answer: null,
        answerSource: null,
        model: null,
        costUsd: null,
        evidence: [],
        proposals: [],
        unverified: 0,
        error: null,
      })
      const consent = config?.consent ?? NO_CONSENT
      const env = await buildCoachEnv(db, {
        now: Date.now(),
        tz: systemClock.timeZone(),
        consent,
        demo: mode === 'demo',
      })
      const record = (
        r: FinalAnswer,
        source: 'ai' | 'local',
        extra: { model?: string | null; costUsd?: number | null } = {},
      ) =>
        addMessage(ctx, {
          threadId,
          role: 'coach',
          text: '',
          intent: call,
          answer: r.answer,
          answerSource: source,
          sharedCategories: r.sharedCategories,
          model: extra.model ?? null,
          costUsd: extra.costUsd ?? null,
          evidence: r.evidence.slice(0, 120),
          proposals: r.proposals,
          unverified: r.unverified,
          error: null,
        })
      if (opts.forceLocal || !status?.ready) {
        await record(await localAnswer(call, env), 'local')
        return threadId
      }
      const controller = new AbortController()
      setRun({ threadId, progress: [], controller })
      try {
        const r = await runCoach({
          call,
          question: opts.question,
          history: opts.threadId ? await historyOf(db, threadId, categoriesFor(call, consent)) : [],
          env,
          signal: controller.signal,
          onProgress: (p) => {
            if (p.kind === 'tool' && current)
              setRun({ ...current, progress: [...new Set([...current.progress, p.label])] })
          },
        })
        await record(r, r.source, { model: r.model, costUsd: r.costUsd })
      } catch (e) {
        const err = asAiError(e)
        await addMessage(ctx, {
          threadId,
          role: 'coach',
          text: '',
          intent: call,
          answer: null,
          answerSource: null,
          model: null,
          costUsd: null,
          evidence: [],
          proposals: [],
          unverified: 0,
          error: `${err.title}${err.detail ? ` ${err.detail}` : ''}`.slice(0, 300),
        })
        lastError = { threadId, error: err }
      } finally {
        setRun(null)
      }
      return threadId
    },
    [db, mode, config, status],
  )

  return { ask, config, status }
}

export function useThreadMessages(threadId: string) {
  const { db } = useDb()
  return useLiveQuery(() => listMessages(db, threadId), [db, threadId])
}

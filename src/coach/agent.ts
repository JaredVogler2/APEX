/**
 * The coach agent loop: bounded (model calls, tool calls, time, budget), cancellable, with a tool
 * allowlist per intent. Native tool use where the provider supports it; otherwise a structured
 * one-step-at-a-time JSON protocol. Tool results are tagged data, consent-checked at egress on
 * every call. Nothing is written: proposals wait for the athlete.
 */
import { capabilitiesFor } from '../ai/capabilities'
import { defaultDeps, runAi, type AiDeps, type AiRunResult } from '../ai/client'
import type { ContextFragment, DataCategory } from '../ai/consent'
import { AiError, asAiError } from '../ai/errors'
import { modelForTier } from '../ai/routing'
import type { AiMessage, ContentPart } from '../ai/types'
import {
  AnswerSchema,
  finalizeAnswer,
  StepSchema,
  type CoachAnswer,
  type CoachStep,
  type FinalAnswer,
} from './answer'
import { choicesOf, type CaseFile } from './caseFile'
import type { CoachEnv } from './env'
import { EvidenceRegistry, type EvidenceRecord } from './evidence'
import { INTENTS, resolveIntent, type IntentCall, type IntentDef } from './intents'
import { localAnswer } from './local'
import { COACH_INSTRUCTIONS, consentNote, SECOND_OPINION_INSTRUCTIONS, structuredProtocol, WEAKNESS_REVIEW_INSTRUCTIONS } from './prompt'
import { offerLimiter, ProposalStore } from './proposals'
import { checkOpinion, composeOpinion, SecondOpinionSchema, type CheckedOpinion, type SecondOpinion } from './secondOpinion'
import { withoutHealthText } from './sharing'
import { runTool, toolCategory, TOOLS, toolSpecs, type ToolName } from './tools'
import { composeWeaknessReview, WeaknessReviewSelection, type WeaknessPacket } from './weakness'

export const LIMITS = {
  modelCalls: 5,
  toolCallsPerStep: 4,
  toolCallsTotal: 12,
  timeMs: 150_000,
  repairs: 1,
} as const

export const TOOL_LABEL: Record<ToolName, string> = {
  get_limiters: 'Ranking what holds you back',
  get_weekly_review: 'Reading your weekly review',
  get_lift_history: 'Reading lift history',
  get_session_summary: 'Reading the workout',
  get_strength_trends: 'Checking strength trends',
  get_goal_status: 'Checking goals',
  detect_plateaus: 'Running the plateau check',
  get_muscle_workload: 'Checking muscle workload',
  get_tendon_exposure: 'Checking tendon load',
  get_recovery_profile: 'Checking recovery',
  get_equipment: 'Checking equipment',
  get_program: 'Reading your plan',
  optimize_session: 'Planning the session',
  compare_blocks: 'Comparing training blocks',
  simulate_program_change: 'Previewing a plan change',
  get_exercise_supports: 'Finding supporting exercises',
  get_active_session: 'Reading the workout in progress',
  get_exercise_info: 'Reading exercise cues',
  get_substitutes: 'Finding safe alternatives',
  get_experiments: 'Reading your experiments',
  get_training_focus: 'Checking your training focus',
  get_weakness_investigation: 'Comparing weak links and goal impacts',
  get_workout_energy: 'Estimating workout energy',
  get_fueling_plan: 'Reading your fueling targets',
  get_second_opinion_facts: 'Gathering the facts of your training',
  propose_program_change: 'Preparing a plan proposal',
  propose_plan_edit: 'Preparing a plan change',
  propose_workout: 'Preparing a workout proposal',
  propose_set_log: 'Preparing a set to log',
  propose_shorter_workout: 'Fitting the workout to your time',
  propose_intervention: 'Preparing a plateau change',
}

export type CoachProgress =
  | { kind: 'thinking'; step: number }
  | { kind: 'tool'; name: ToolName; label: string }
  | { kind: 'done' }

export interface CoachTurn {
  question: string
  answer: CoachAnswer
  at: number
  sharedCategories?: readonly DataCategory[]
}

export interface CoachRequest {
  call: IntentCall
  /** Free text; defaults to the intent's own question. */
  question?: string
  /** Earlier turns of the same conversation (sent as a short, consent-checked summary). */
  history?: CoachTurn[]
  env: CoachEnv
  signal?: AbortSignal
  onProgress?: (p: CoachProgress) => void
}

export interface CoachResult extends FinalAnswer {
  source: 'ai' | 'local'
  model: string | null
  /** Estimated cost of all calls, also of replies that couldn't be used. Null without a call, or if one's cost is unknown. */
  costUsd: number | null
  calls: number
  toolCalls: number
}
type Unpriced = Omit<CoachResult, 'costUsd'>

function contextFragments(
  def: IntentDef,
  params: Record<string, unknown>,
  env: CoachEnv,
  history: CoachTurn[],
  registry: EvidenceRegistry,
): ContextFragment[] {
  const out: ContextFragment[] = []
  out.push({
    category: 'training',
    title: 'Context',
    body: `Today: ${env.asOf}. Athlete's units: ${env.unit}. Coach action: ${def.label(params as never)}.${env.demo ? ' This is the isolated demo database with made-up example training; say so if relevant.' : ''}`,
  })
  const told = (text: string) => (env.consent.recovery ? text : withoutHealthText(text))
  if (history.length)
    out.push({
      category: 'training',
      title: 'Earlier in this conversation',
      body: history
        .slice(-3)
        .map(
          (t) =>
            `Athlete asked: ${told(t.question)}\nYour earlier answer (${new Date(t.at).toISOString().slice(0, 10)}): ${told(t.answer.headline)} ${told(t.answer.summary)}`,
        )
        .join('\n\n')
        .slice(0, 2500),
    })
  if (env.consent.notes && env.memories.length) {
    for (const m of env.memories.slice(0, 12))
      registry.add({ id: `memory:${m.id}`, kind: 'memory', label: m.text.slice(0, 80) })
    out.push({
      category: 'notes',
      title: 'What the athlete asked APEX to remember',
      body: env.memories
        .slice(0, 12)
        .map(
          (m) =>
            `${m.kind === 'preference' ? 'Preference' : 'Note'} (ref memory:${m.id}): ${m.text}`,
        )
        .join('\n'),
    })
  }
  return out.filter((f) => env.consent[f.category])
}

/** What goes along with any new question before the AI has asked for anything. */
export const openingFragments = (env: CoachEnv): ContextFragment[] => contextFragments(INTENTS.ask, {}, env, [], new EvidenceRegistry())

export async function runCoach(req: CoachRequest, deps: AiDeps = defaultDeps()): Promise<CoachResult> {
  // Every call ends in the usage log, whether its reply was any good or not.
  const costs: (number | null)[] = []
  const spent = () => (costs.length && costs.every((c) => c !== null) ? costs.reduce<number>((a, b) => a + b!, 0) : null)
  try {
    const result = await answerWithAi(req, {
      ...deps,
      record: (e) => {
        costs.push(e.costUsd)
        return deps.record(e)
      },
    })
    return { ...result, costUsd: spent() }
  } catch (e) {
    throw Object.assign(asAiError(e), { spentUsd: spent() })
  }
}

async function answerWithAi(req: CoachRequest, deps: AiDeps): Promise<Unpriced> {
  const resolved = resolveIntent(req.call)
  if (!resolved) throw new AiError('bad-request', { detail: 'Unknown coach action.' })
  const { def, params } = resolved
  const question = (req.question?.trim() || def.question(params as never)).slice(0, 1000)
  if (!question) throw new AiError('bad-request', { detail: 'Type a question first.' })
  if (def.id === 'investigate-weakness') return runWeaknessCoach(req, deps, params, question)
  if (def.id === 'weekly-review') return runSecondOpinion(req, deps, question)
  const config = await deps.loadConfig()
  const native = capabilitiesFor(config.provider).toolCalls
  // Only tools whose data the athlete shares are offered; egress checks run again regardless.
  const allowed = def.tools.filter((t) => req.env.consent[toolCategory(t)])
  const specs = toolSpecs(allowed)
  const instructions = [
    COACH_INSTRUCTIONS,
    consentNote(req.env.consent),
    native ? '' : structuredProtocol(specs),
  ]
    .filter(Boolean)
    .join('\n\n')

  const registry = new EvidenceRegistry()
  const proposals = new ProposalStore()
  const history = (req.history ?? []).filter((turn) =>
    turn.sharedCategories?.every((c) => req.env.consent[c]) ?? true,
  )
  const context = contextFragments(def, params, req.env, history, registry)
  const sharedCategories = new Set<DataCategory>(context.map((f) => f.category))
  for (const turn of history)
    for (const category of turn.sharedCategories ?? []) sharedCategories.add(category)
  // A condition the athlete named themselves may be named in the answer.
  const said = [question, ...history.map((t) => t.question), ...(req.env.consent.notes ? req.env.memories.map((m) => m.text) : [])].join('\n')
  const messages: AiMessage[] = [
    {
      role: 'user',
      content: [
        ...context.map((fragment) => ({ type: 'data' as const, fragment })),
        { type: 'text', text: question },
      ],
    },
  ]

  const timeout = AbortSignal.timeout(LIMITS.timeMs)
  const signal = req.signal ? AbortSignal.any([req.signal, timeout]) : timeout
  let calls = 0
  let toolCount = 0
  let repairs = 0
  let model = modelForTier(config, def.tier)

  for (let step = 0; step < LIMITS.modelCalls; step++) {
    if (req.signal?.aborted) throw new AiError('aborted')
    if (timeout.aborted) throw new AiError('timeout')
    const last = step === LIMITS.modelCalls - 1
    if (last && step > 0)
      messages.push({
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Answer now with the results you have. Do not request more tools.',
          },
        ],
      })
    req.onProgress?.({ kind: 'thinking', step })
    let res: AiRunResult<unknown>
    try {
      res = await runAi<unknown>(
        {
          purpose: `coach:${def.id}`,
          tier: def.tier,
          instructions,
          messages,
          tools: native && specs.length ? specs : undefined,
          schema: native ? AnswerSchema : StepSchema,
          plannedCalls: LIMITS.modelCalls - step,
          signal,
        },
        deps,
      )
    } catch (e) {
      const err = asAiError(e)
      if (timeout.aborted && !req.signal?.aborted) throw new AiError('timeout')
      if (err.kind === 'malformed' && repairs < LIMITS.repairs && !last) {
        repairs++
        messages.push({
          role: 'user',
          content: [
            {
              type: 'text',
              text: `Your previous reply could not be used (${err.detail ?? 'it was not valid JSON'}). Reply again with only a JSON object that matches the required schema.`,
            },
          ],
        })
        continue
      }
      throw err
    }
    calls++
    model = res.model

    let wanted: { id: string; name: string; input: unknown }[] = []
    let answer: CoachAnswer | null = null
    if (native) {
      if (res.toolCalls.length) wanted = res.toolCalls
      else answer = res.parsed as CoachAnswer
    } else {
      const s = res.parsed as CoachStep
      if (s.action === 'tools' && s.calls.length)
        wanted = s.calls.map((c, i) => ({ id: `call_${step}_${i}`, name: c.name, input: c.input }))
      else answer = s.answer
    }
    if (answer) {
      req.onProgress?.({ kind: 'done' })
      return {
        ...finalizeAnswer(answer, registry, proposals, { said }),
        source: 'ai',
        sharedCategories: [...sharedCategories],
        model,
        calls,
        toolCalls: toolCount,
      }
    }
    if (!wanted.length || last) break

    messages.push(
      native
        ? {
            role: 'assistant',
            content: wanted.map((c) => ({
              type: 'tool-call' as const,
              id: c.id,
              name: c.name,
              input: c.input,
            })),
            raw: res.raw,
          }
        : {
            role: 'assistant',
            content: JSON.stringify({
              action: 'tools',
              calls: wanted.map((c) => ({ name: c.name, input: c.input })),
              answer: null,
            }),
          },
    )
    const results: ContentPart[] = []
    for (const [i, c] of wanted.entries()) {
      if (i >= LIMITS.toolCallsPerStep || toolCount >= LIMITS.toolCallsTotal) {
        results.push({
          type: 'tool-result',
          callId: c.id,
          name: c.name,
          fragment: null,
          error: 'Tool limit for this answer reached; answer with what you have.',
        })
        continue
      }
      toolCount++
      if (c.name in TOOLS)
        req.onProgress?.({
          kind: 'tool',
          name: c.name as ToolName,
          label: TOOL_LABEL[c.name as ToolName],
        })
      const r = await runTool(c.name, c.input, allowed, req.env, { proposals })
      if (r.ok) {
        const category = toolCategory(c.name as ToolName)
        for (const used of r.used) sharedCategories.add(used)
        registry.add(...r.result.evidence)
        results.push({
          type: 'tool-result',
          callId: c.id,
          name: c.name,
          fragment: {
            category,
            title: r.result.title,
            body: JSON.stringify(r.result.data),
          },
        })
      } else
        results.push({
          type: 'tool-result',
          callId: c.id,
          name: c.name,
          fragment: null,
          error: r.error,
        })
    }
    messages.push({ role: 'user', content: results })
  }

  req.onProgress?.({ kind: 'done' })
  return {
    ...finalizeAnswer(
      {
        kind: 'insufficient-data',
        headline: 'I couldn’t finish this answer within the safety limits for one question.',
        summary: 'Try a narrower question, or open the on-device summary.',
        points: [],
        proposalIds: [],
        followUps: [],
        needs: [],
      },
      registry,
      proposals,
    ),
    source: 'ai',
    sharedCategories: [...sharedCategories],
    model,
    calls,
    toolCalls: toolCount,
  }
}

async function runWeaknessCoach(
  req: CoachRequest,
  deps: AiDeps,
  scope: Record<string, unknown>,
  question: string,
): Promise<Unpriced> {
  const { env, onProgress } = req
  const name = 'get_weakness_investigation'
  const registry = new EvidenceRegistry()
  const proposals = new ProposalStore()
  onProgress?.({ kind: 'tool', name, label: TOOL_LABEL[name] })
  const read = await runTool(name, scope, [name], env, { proposals })
  if (!read.ok) throw new AiError(env.consent.training ? 'malformed' : 'consent', { detail: read.error })
  const packet = read.result.data as WeaknessPacket
  registry.add(...read.result.evidence)
  if (!packet.goals.length || packet.selectionUnavailable) {
    onProgress?.({ kind: 'done' })
    return {
      ...finalizeAnswer(composeWeaknessReview(packet, env, null), registry, proposals),
      source: 'local',
      model: null,
      calls: 0,
      toolCalls: 1,
      sharedCategories: read.used,
    }
  }
  const timeout = AbortSignal.timeout(LIMITS.timeMs)
  const signal = req.signal ? AbortSignal.any([req.signal, timeout]) : timeout
  onProgress?.({ kind: 'thinking', step: 0 })
  const res = await runAi({
    purpose: 'coach:investigate-weakness',
    tier: 'analyst',
    instructions: WEAKNESS_REVIEW_INSTRUCTIONS,
    question,
    fragments: [{ category: 'training', title: read.result.title, body: JSON.stringify(packet) }],
    schema: WeaknessReviewSelection,
    maxOutputTokens: INTENTS['investigate-weakness'].prepared?.outputTokens,
    plannedCalls: 1,
    signal,
  }, deps).catch((error: unknown) => {
    const failure = asAiError(error)
    if (failure.kind === 'malformed') return null
    throw failure
  })
  onProgress?.({ kind: 'done' })
  return {
    ...finalizeAnswer(composeWeaknessReview(packet, env, res?.parsed ?? null), registry, proposals),
    source: res?.parsed ? 'ai' : 'local',
    model: res?.model ?? modelForTier(await deps.loadConfig(), 'analyst'),
    calls: 1,
    toolCalls: 1,
    sharedCategories: read.used,
  }
}

/** The one tool a second opinion reads. */
const FACTS = 'get_second_opinion_facts'

export interface OpinionRun {
  /** What passed the checks; null when no reply could be used. */
  opinion: CheckedOpinion | null
  /** Why replies could not be used, in order. */
  problems: string[]
  results: AiRunResult<SecondOpinion>[]
  evidence: EvidenceRecord[]
  shared: DataCategory[]
}

const NOT_ASKED = {
  learning: 'Your AI wasn’t asked, because too little is logged to judge your lifts.',
  safety: 'Your AI wasn’t asked, because pain comes first and the safety rules decide.',
}

/** With pain, or with too little logged, there is nothing for an AI to weigh up: nothing is sent. */
export function whyNotAsked(env: CoachEnv): keyof typeof NOT_ASKED | null {
  const real = env.review?.({ recovery: true, profile: true, nutrition: true })
  if (!real?.started || real.decision.kind === 'learning') return 'learning'
  return real.decision.kind === 'safety' ? 'safety' : null
}

/** Asks for a second opinion on the facts, once more if the first reply can't be used. */
export async function askSecondOpinion(
  { env, onProgress, signal: stop, question }: Pick<CoachRequest, 'env' | 'onProgress' | 'signal'> & { question: string },
  deps: AiDeps,
): Promise<OpinionRun> {
  onProgress?.({ kind: 'tool', name: FACTS, label: TOOL_LABEL[FACTS] })
  const read = await runTool(FACTS, {}, [FACTS], env, { proposals: new ProposalStore() })
  if (!read.ok) throw new AiError(env.consent.training ? 'malformed' : 'consent', { detail: read.error })
  const { title, evidence } = read.result
  const facts = read.result.data as CaseFile
  const choices = choicesOf(env)
  const refs = new Set(evidence.map((e) => e.id))
  const run: OpinionRun = { opinion: null, problems: [], results: [], evidence, shared: read.used }
  const messages: AiMessage[] = [{
    role: 'user',
    content: [
      ...(Object.keys(facts) as DataCategory[]).map((category) => ({ type: 'data' as const, fragment: { category, title, body: JSON.stringify(facts[category]) } })),
      { type: 'text', text: question },
    ],
  }]
  const timeout = AbortSignal.timeout(LIMITS.timeMs)
  const signal = stop ? AbortSignal.any([stop, timeout]) : timeout
  const calls = INTENTS['weekly-review'].prepared!.calls
  for (let left = calls; left > 0; left--) {
    onProgress?.({ kind: 'thinking', step: calls - left })
    let problem: string
    try {
      const res = await runAi({ purpose: 'coach:weekly-review', tier: 'strategist', instructions: `${SECOND_OPINION_INSTRUCTIONS}\n\n${consentNote(env.consent)}`, messages, schema: SecondOpinionSchema, plannedCalls: left, signal }, deps)
      run.results.push(res)
      const checked = res.parsed ? checkOpinion(res.parsed, { facts, choices, known: (ref) => refs.has(ref) }) : 'It was empty.'
      if (typeof checked !== 'string') return { ...run, opinion: checked }
      problem = checked
    } catch (e) {
      const err = asAiError(e)
      if (timeout.aborted && !stop?.aborted) throw new AiError('timeout')
      if (err.kind !== 'malformed') throw err
      problem = err.detail ?? 'It was not valid JSON.'
    }
    run.problems.push(problem)
    messages.push({ role: 'user', content: [{ type: 'text', text: `Your last reply could not be used. ${problem} Reply again to the same facts, in the required form.` }] })
  }
  return run
}

async function runSecondOpinion(req: CoachRequest, deps: AiDeps, question: string): Promise<Unpriced> {
  const { env, onProgress } = req
  const done = (r: FinalAnswer, source: CoachResult['source'], results: OpinionRun['results'], calls: number): Unpriced => {
    onProgress?.({ kind: 'done' })
    return { ...r, source, model: results.at(-1)?.model ?? null, calls, toolCalls: 1 }
  }
  const ownAnswer = async (note: string): Promise<FinalAnswer> => {
    const own = await localAnswer(req.call, env)
    return { ...own, answer: { ...own.answer, summary: `${note} ${own.answer.summary}`.trim().slice(0, 900) } }
  }
  const without = whyNotAsked(env)
  if (without) return done(await ownAnswer(NOT_ASKED[without]), 'local', [], 0)
  const { opinion, results, problems, evidence, shared } = await askSecondOpinion({ ...req, question }, deps)
  if (!opinion) {
    const own = done(await ownAnswer('Your AI’s reply couldn’t be used, so this is APEX’s own review.'), 'local', results, problems.length)
    return { ...own, model: own.model ?? modelForTier(await deps.loadConfig(), 'strategist') }
  }
  const registry = new EvidenceRegistry()
  registry.add(...evidence)
  const proposals = new ProposalStore()
  if (opinion.choice && opinion.action) offerLimiter(env, proposals, { ...opinion.choice.item, action: opinion.action })
  const answer = finalizeAnswer(composeOpinion(opinion, env.review!(env.consent), env.unit), registry, proposals)
  return done({ ...answer, sharedCategories: shared }, 'ai', results, problems.length + 1)
}

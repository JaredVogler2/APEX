/**
 * Typed, versioned intent registry: each one-tap coach action declares its parameters, the tools
 * it may use, the data categories it needs, its reasoning tier and how fresh context is resolved.
 * Screens invoke intents; the coach service never dumps whole histories.
 */
import { z } from 'zod'
import type { DataCategory } from '../ai/consent'
import type { Tier } from '../ai/types'
import type { CoachEnv } from './env'

/** The parts of the environment that decide whether an intent can be offered. */
export type IntentAvailability = Pick<CoachEnv, 'dashboard' | 'plateau' | 'profile'> & {
  planner: unknown
}
import { TOOL_NAMES, type ToolName } from './tools'

const LIFT = z.enum(['squat', 'bench', 'deadlift'])
const LIFT_NAME = { squat: 'squat', bench: 'bench press', deadlift: 'deadlift' } as const

export type IntentId =
  | 'full-review'
  | 'why-plateau'
  | 'allocate-minutes'
  | 'support-lift'
  | 'compare-blocks'
  | 'goal-status'
  | 'review-session'
  | 'explain-exposure'
  | 'ask'

export interface IntentDef<P extends Record<string, unknown> = Record<string, unknown>> {
  id: IntentId
  version: 1
  tier: Tier
  params: z.ZodType<P>
  label(p: P): string
  question(p: P): string
  tools: readonly ToolName[]
  /** Categories the intent needs for a grounded answer. */
  needs: readonly DataCategory[]
  /** Whether local data can support this intent right now. */
  available(env: IntentAvailability, p: P): boolean
}

const READ_TOOLS = TOOL_NAMES.filter((n) => !n.startsWith('propose_'))

function intent<P extends Record<string, unknown>>(d: IntentDef<P>): IntentDef<P> {
  return d
}

export const INTENTS = {
  'full-review': intent({
    id: 'full-review',
    version: 1,
    tier: 'strategist',
    params: z.object({}),
    label: () => 'Review everything',
    question: () =>
      'Review all of my training data: strength trends, plateaus, workload balance, tendon load, goals and how well I am following my plan (and recovery, if shared). What is going well, what is most likely limiting my progress, and what are the top three changes ranked by expected impact? Propose changes where they are clearly warranted.',
    tools: [...READ_TOOLS, 'propose_program_change', 'propose_workout', 'propose_intervention'],
    needs: ['training'],
    available: (env) => env.dashboard.totalSessions >= 3,
  }),
  'why-plateau': intent({
    id: 'why-plateau',
    version: 1,
    tier: 'analyst',
    params: z.object({ lift: LIFT }),
    label: (p) => `Why is my ${LIFT_NAME[p.lift]} stalling?`,
    question: (p) =>
      `Is my ${LIFT_NAME[p.lift]} plateauing, and if so, what are the most likely reasons and the safest thing to try next?`,
    tools: [
      'detect_plateaus',
      'get_lift_history',
      'get_strength_trends',
      'get_muscle_workload',
      'get_tendon_exposure',
      'get_recovery_profile',
      'get_exercise_supports',
      'get_program',
      'propose_intervention',
    ],
    needs: ['training'],
    available: (env, p) =>
      (env.dashboard.lifts.find((l) => l.lift === p.lift)?.points.length ?? 0) >= 3,
  }),
  'allocate-minutes': intent({
    id: 'allocate-minutes',
    version: 1,
    tier: 'analyst',
    params: z.object({ minutes: z.number().int().min(15).max(180) }),
    label: (p) => `Best use of ${p.minutes} minutes today`,
    question: (p) =>
      `I have ${p.minutes} minutes today. What should I do, and what is worth leaving out?`,
    tools: [
      'optimize_session',
      'get_program',
      'get_recovery_profile',
      'get_tendon_exposure',
      'get_equipment',
      'get_strength_trends',
      'propose_workout',
    ],
    needs: ['training'],
    available: (env) => env.planner !== null,
  }),
  'support-lift': intent({
    id: 'support-lift',
    version: 1,
    tier: 'analyst',
    params: z.object({ lift: LIFT }),
    label: (p) => `What supports my ${LIFT_NAME[p.lift]}?`,
    question: (p) =>
      `Which accessories would best support my ${LIFT_NAME[p.lift]}, given what I already do?`,
    tools: [
      'get_exercise_supports',
      'get_muscle_workload',
      'get_lift_history',
      'detect_plateaus',
      'get_program',
    ],
    needs: ['training'],
    available: () => true,
  }),
  'compare-blocks': intent({
    id: 'compare-blocks',
    version: 1,
    tier: 'analyst',
    params: z.object({ weeks: z.number().int().min(2).max(12) }),
    label: (p) => `Compare my last ${p.weeks} weeks`,
    question: (p) =>
      `How do my last ${p.weeks} weeks of training compare with the ${p.weeks} before?`,
    tools: ['compare_blocks', 'get_strength_trends', 'get_program', 'get_muscle_workload'],
    needs: ['training'],
    available: (env) => env.dashboard.totalSessions >= 4,
  }),
  'goal-status': intent({
    id: 'goal-status',
    version: 1,
    tier: 'analyst',
    params: z.object({}),
    label: () => 'Where am I on my goals?',
    question: () => 'Where do I stand on my goals, and what matters most for reaching them?',
    tools: ['get_goal_status', 'get_strength_trends', 'get_program', 'detect_plateaus'],
    needs: ['training'],
    available: (env) => env.dashboard.goals.length > 0,
  }),
  'review-session': intent({
    id: 'review-session',
    version: 1,
    tier: 'analyst',
    params: z.object({ sessionId: z.string().max(80).optional() }),
    label: () => 'Review my last workout',
    question: (p) =>
      p.sessionId
        ? `Review workout ${p.sessionId}: what went well, what to watch, and anything to adjust next time.`
        : 'Review my most recent workout: what went well, what to watch, and anything to adjust next time.',
    tools: [
      'get_session_summary',
      'get_lift_history',
      'get_recovery_profile',
      'get_program',
      'get_tendon_exposure',
    ],
    needs: ['training'],
    available: (env) => env.dashboard.totalSessions > 0,
  }),
  'explain-exposure': intent({
    id: 'explain-exposure',
    version: 1,
    tier: 'analyst',
    params: z.object({}),
    label: () => 'Explain my tendon load',
    question: () =>
      'Explain my connective-tissue load this week compared with usual, and whether anything needs attention.',
    tools: ['get_tendon_exposure', 'get_recovery_profile', 'get_program'],
    needs: ['training'],
    available: (env) => env.dashboard.totalSessions > 0,
  }),
  ask: intent({
    id: 'ask',
    version: 1,
    tier: 'analyst',
    params: z.object({}),
    label: () => 'Ask a question',
    question: () => '',
    tools: [
      ...READ_TOOLS,
      'propose_program_change',
      'propose_workout',
      'propose_set_log',
      'propose_intervention',
    ],
    needs: ['training'],
    available: () => true,
  }),
} as const satisfies Record<IntentId, { id: IntentId; version: 1 }>

export interface IntentCall {
  id: IntentId
  params: Record<string, unknown>
}

export function intentDef(id: IntentId): IntentDef<Record<string, unknown>> {
  return INTENTS[id] as unknown as IntentDef<Record<string, unknown>>
}

/** Validates parameters; returns null for anything malformed (deep links cannot inject values). */
export function resolveIntent(
  call: IntentCall,
): { def: IntentDef<Record<string, unknown>>; params: Record<string, unknown> } | null {
  const def = intentDef(call.id)
  if (!def) return null
  const p = def.params.safeParse(call.params)
  return p.success ? { def, params: p.data } : null
}

/** Starter actions for the Coach tab, based on what local data can actually support. */
export function starterIntents(env: IntentAvailability): IntentCall[] {
  const out: IntentCall[] = [{ id: 'full-review', params: {} }]
  const stalled =
    env.plateau?.reports.filter(
      (r) => r.analysis.status === 'plateau' || r.analysis.status === 'regression',
    ) ?? []
  for (const r of stalled.slice(0, 2)) out.push({ id: 'why-plateau', params: { lift: r.lift } })
  out.push({ id: 'allocate-minutes', params: { minutes: env.profile?.sessionMinutes ?? 50 } })
  if (env.dashboard.goals.length) out.push({ id: 'goal-status', params: {} })
  if (env.dashboard.totalSessions > 0) out.push({ id: 'review-session', params: {} })
  out.push({ id: 'support-lift', params: { lift: 'bench' } })
  if (env.dashboard.totalSessions >= 4) out.push({ id: 'compare-blocks', params: { weeks: 4 } })
  if (env.dashboard.totalSessions > 0) out.push({ id: 'explain-exposure', params: {} })
  return out.filter((c) => {
    const r = resolveIntent(c)
    return r !== null && r.def.available(env, r.params as never)
  })
}

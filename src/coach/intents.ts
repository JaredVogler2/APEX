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
  /** Active goals of every kind. */
  goals: readonly unknown[]
}
import { TOOL_NAMES, type ToolName } from './toolNames'

const LIFT = z.enum(['squat', 'bench', 'deadlift'])
const LIFT_NAME = { squat: 'squat', bench: 'bench press', deadlift: 'deadlift' } as const
export const weaknessScope = z.object({
  candidateId: z.string().min(1).max(100).optional(),
  goalId: z.string().min(1).max(100).optional(),
})
export type WeaknessScope = z.infer<typeof weaknessScope>

export type IntentId =
  | 'full-review'
  | 'why-today'
  | 'explain-load'
  | 'technique-cues'
  | 'substitute'
  | 'shorten-session'
  | 'explain-trends'
  | 'forecast'
  | 'review-conditioning'
  | 'safety-check'
  | 'compare-plans'
  | 'evaluate-experiment'
  | 'why-plateau'
  | 'allocate-minutes'
  | 'support-lift'
  | 'compare-blocks'
  | 'goal-status'
  | 'review-session'
  | 'explain-exposure'
  | 'review-focus'
  | 'investigate-weakness'
  | 'weekly-review'
  | 'review-fueling'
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
  /** Reads one prepared set of facts in at most this many calls, instead of choosing its tools as it goes. */
  prepared?: { calls: number; outputTokens?: number }
}

// The facts for a second opinion hide APEX's own answer, which a normal question should start from.
const READ_TOOLS = TOOL_NAMES.filter((n) => !n.startsWith('propose_') && n !== 'get_second_opinion_facts')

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
      'Review my strength trends, plateaus, workload balance, goals, accepted training focus and related evidence. Include recovery and fueling context when shared. What is going well, what is most likely limiting progress, and what should I do next?',
    tools: [...READ_TOOLS, 'propose_program_change', 'propose_plan_edit', 'propose_workout', 'propose_intervention'],
    needs: ['training'],
    available: (env) => env.dashboard.totalSessions >= 3,
  }),
  'why-today': intent({
    id: 'why-today',
    version: 1,
    tier: 'analyst',
    params: z.object({}),
    label: () => 'Why today’s workout?',
    question: () =>
      'Why is today’s planned workout set up this way (exercises, loads, sets), and is there anything I should adjust before I start?',
    tools: [
      'optimize_session',
      'get_training_focus',
      'get_workout_energy',
      'get_program',
      'get_strength_trends',
      'get_recovery_profile',
      'get_tendon_exposure',
      'get_equipment',
      'propose_workout',
    ],
    needs: ['training'],
    available: (env) => env.planner !== null,
  }),
  'explain-load': intent({
    id: 'explain-load',
    version: 1,
    tier: 'live',
    params: z.object({ exerciseId: z.string().max(80), name: z.string().max(80).optional() }),
    label: (p) => `Why this load for ${p.name ?? 'this exercise'}?`,
    question: (p) =>
      `Why is the load for ${p.name ?? p.exerciseId} (exerciseId ${p.exerciseId}) set where it is today? Keep it short — I’m mid-workout.`,
    tools: [
      'get_active_session',
      'get_lift_history',
      'get_strength_trends',
      'get_exercise_info',
      'get_recovery_profile',
    ],
    needs: ['training'],
    available: () => true,
  }),
  'technique-cues': intent({
    id: 'technique-cues',
    version: 1,
    tier: 'live',
    params: z.object({ exerciseId: z.string().max(80), name: z.string().max(80).optional() }),
    label: (p) => `Technique cues: ${p.name ?? 'this exercise'}`,
    question: (p) =>
      `Give me the two or three most useful technique cues for ${p.name ?? p.exerciseId} (exerciseId ${p.exerciseId}) right now, considering my recent sets. Short.`,
    tools: ['get_exercise_info', 'get_active_session', 'get_lift_history'],
    needs: ['training'],
    available: () => true,
  }),
  substitute: intent({
    id: 'substitute',
    version: 1,
    tier: 'live',
    params: z.object({ exerciseId: z.string().max(80), name: z.string().max(80).optional() }),
    label: (p) => `Swap ${p.name ?? 'this exercise'}?`,
    question: (p) =>
      `What is the best substitute for ${p.name ?? p.exerciseId} (exerciseId ${p.exerciseId}) with my equipment and current safety rules? Short.`,
    tools: ['get_substitutes', 'get_equipment', 'get_active_session', 'get_recovery_profile'],
    needs: ['training'],
    available: () => true,
  }),
  'shorten-session': intent({
    id: 'shorten-session',
    version: 1,
    tier: 'live',
    params: z.object({ minutes: z.number().int().min(5).max(180) }),
    label: (p) => `Only ${p.minutes} min left — what to cut?`,
    question: (p) =>
      `I only have about ${p.minutes} minutes left in this workout. Fit the rest to that with propose_shorter_workout, and tell me what stays and what goes. Short.`,
    tools: ['propose_shorter_workout', 'get_active_session', 'get_program', 'get_recovery_profile', 'get_tendon_exposure'],
    needs: ['training'],
    available: () => true,
  }),
  'explain-trends': intent({
    id: 'explain-trends',
    version: 1,
    tier: 'analyst',
    params: z.object({ lift: LIFT.optional() }),
    label: (p) => (p.lift ? `Explain my ${LIFT_NAME[p.lift]} trend` : 'Explain my strength trends'),
    question: (p) =>
      `Explain my ${p.lift ? LIFT_NAME[p.lift] : 'strength'} trend${p.lift ? '' : 's'}: what is driving it and how confident can I be?`,
    tools: [
      'get_strength_trends',
      'get_lift_history',
      'compare_blocks',
      'detect_plateaus',
      'get_muscle_workload',
    ],
    needs: ['training'],
    available: (env) => env.dashboard.totalSessions >= 3,
  }),
  forecast: intent({
    id: 'forecast',
    version: 1,
    tier: 'analyst',
    params: z.object({}),
    label: () => 'When might I reach my goals?',
    question: () => 'When am I likely to reach my strength goals, what does that forecast rest on, and what would bring them closer?',
    tools: ['get_goal_status', 'get_strength_trends', 'get_limiters', 'get_program'],
    needs: ['training'],
    available: (env) => env.dashboard.goals.length > 0,
  }),
  'review-conditioning': intent({
    id: 'review-conditioning',
    version: 1,
    tier: 'analyst',
    params: z.object({}),
    label: () => 'Is my tendon work enough?',
    question: () =>
      'Is my targeted tendon and conditioning work enough and well placed for my lifts this week?',
    tools: ['get_tendon_exposure', 'get_program', 'get_recovery_profile', 'get_exercise_supports', 'propose_plan_edit'],
    needs: ['training'],
    available: (env) => env.dashboard.totalSessions > 0,
  }),
  'safety-check': intent({
    id: 'safety-check',
    version: 1,
    tier: 'analyst',
    params: z.object({}),
    label: () => 'What should I adjust for my symptoms?',
    question: () =>
      'Given my recent symptom check-ins and the safety rules APEX applied, what should I adjust in training this week? Do not diagnose; tell me when to get care.',
    tools: ['get_recovery_profile', 'get_tendon_exposure', 'get_program', 'get_active_session'],
    needs: ['training', 'recovery'],
    available: () => true,
  }),
  'compare-plans': intent({
    id: 'compare-plans',
    version: 1,
    tier: 'strategist',
    params: z.object({}),
    label: () => 'Would another plan fit me better?',
    question: () =>
      'Compare my current plan with the alternatives APEX offers for my schedule. Would another one fit me better, and why?',
    tools: [
      'get_program',
      'simulate_program_change',
      'get_strength_trends',
      'get_goal_status',
      'propose_program_change',
    ],
    needs: ['training'],
    available: (env) => env.planner !== null,
  }),
  'evaluate-experiment': intent({
    id: 'evaluate-experiment',
    version: 1,
    tier: 'analyst',
    params: z.object({}),
    label: () => 'How are my experiments going?',
    question: () =>
      'Evaluate my running and recent experiments: what does each comparison show, how confident can I be, what else could explain it, and should I keep, adjust or revert each? Do not claim that a change caused a result.',
    tools: [
      'get_experiments',
      'get_strength_trends',
      'get_recovery_profile',
      'get_program',
      'detect_plateaus',
    ],
    needs: ['training'],
    available: () => true,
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
      'propose_plan_edit',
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
    tools: ['get_goal_status', 'get_limiters', 'get_strength_trends', 'get_program', 'detect_plateaus', 'propose_plan_edit', 'propose_intervention', 'propose_program_change'],
    needs: ['training'],
    available: (env) => env.goals.length > 0,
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
  'review-focus': intent({
    id: 'review-focus',
    version: 1,
    tier: 'analyst',
    params: z.object({}),
    label: () => 'Review my training focus',
    question: () =>
      'What weakness am I working on, which goals does it support, and how much prescribed work did I complete? Explain the recorded review, or the next evidence needed to judge capacity, movement and transfer.',
    tools: ['get_training_focus', 'get_goal_status', 'detect_plateaus'],
    needs: ['training'],
    available: () => true,
  }),
  'investigate-weakness': intent({
    id: 'investigate-weakness',
    version: 1,
    tier: 'analyst',
    params: weaknessScope,
    label: () => 'Investigate my weak links',
    question: () => 'What is the best-supported bottleneck for my strength goals, what else could explain it, and what check would help tell the difference?',
    tools: ['get_weakness_investigation'],
    needs: ['training'],
    available: (env) => env.dashboard.goals.some((goal) => goal.kind !== 'bodyweight' && !goal.achieved),
    // The reply is short, but a model that thinks first counts that as output too.
    prepared: { calls: 1, outputTokens: 4_000 },
  }),
  'weekly-review': intent({
    id: 'weekly-review',
    version: 1,
    tier: 'strategist',
    params: z.object({}),
    label: () => 'A second opinion on my training',
    question: () => 'These are the facts of my training. What should I act on first, if anything?',
    tools: ['get_second_opinion_facts'],
    needs: ['training'],
    available: (env) => env.dashboard.totalSessions >= 3,
    prepared: { calls: 2 },
  }),
  'review-fueling': intent({
    id: 'review-fueling',
    version: 1,
    tier: 'analyst',
    params: z.object({}),
    label: () => 'Review my fueling',
    question: () =>
      'Explain my saved calorie and protein targets and the local fueling review. Use training and recovery context when shared. Identify the next action supported by the available data.',
    tools: ['get_fueling_plan', 'get_strength_trends', 'get_training_focus', 'get_recovery_profile'],
    needs: ['nutrition'],
    available: () => true,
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
      'propose_plan_edit',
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

/** Starter actions for the Coach tab, based on what local data can actually support. `minutes`: the time for the next workout. */
export function starterIntents(env: IntentAvailability, minutes: number): IntentCall[] {
  const out: IntentCall[] = [
    { id: 'full-review', params: {} },
    { id: 'investigate-weakness', params: {} },
  ]
  const stalled =
    env.plateau?.reports.filter(
      (r) => r.analysis.status === 'plateau' || r.analysis.status === 'regression',
    ) ?? []
  for (const r of stalled.slice(0, 2)) out.push({ id: 'why-plateau', params: { lift: r.lift } })
  out.push({ id: 'allocate-minutes', params: { minutes } })
  if (env.goals.length) out.push({ id: 'goal-status', params: {} })
  if (env.dashboard.totalSessions > 0) out.push({ id: 'review-session', params: {} })
  out.push({ id: 'support-lift', params: { lift: 'bench' } })
  if (env.dashboard.totalSessions >= 4) out.push({ id: 'compare-blocks', params: { weeks: 4 } })
  if (env.dashboard.totalSessions > 0) out.push({ id: 'explain-exposure', params: {} })
  return out.filter((c) => {
    const r = resolveIntent(c)
    return r !== null && r.def.available(env, r.params as never)
  })
}

export type CoachScreen =
  'home' | 'train' | 'plan' | 'session' | 'progress' | 'goals' | 'lift' | 'resilience' | 'review' | 'lab'

export interface ScreenContext {
  hasFocus?: boolean
  lift?: 'squat' | 'bench' | 'deadlift'
  stalled?: ('squat' | 'bench' | 'deadlift')[]
  sessionId?: string
  exerciseId?: string
  exerciseName?: string
  minutes?: number
  minutesLeft?: number
}

/** The contextual one-tap actions offered on each screen (no typing needed). */
export function screenIntents(screen: CoachScreen, c: ScreenContext = {}): IntentCall[] {
  const ex = c.exerciseId
    ? { exerciseId: c.exerciseId, ...(c.exerciseName ? { name: c.exerciseName.slice(0, 80) } : {}) }
    : null
  const calls: IntentCall[] = (() => {
    switch (screen) {
      case 'home':
        return [
          { id: 'full-review', params: {} },
          { id: 'why-today', params: {} },
          { id: 'allocate-minutes', params: { minutes: c.minutes ?? 50 } },
          { id: 'goal-status', params: {} },
        ]
      case 'train':
      case 'plan':
        return [
          { id: 'why-today', params: {} },
          { id: 'allocate-minutes', params: { minutes: c.minutes ?? 50 } },
          { id: 'compare-plans', params: {} },
        ]
      case 'session':
        return [
          ...(ex
            ? [
                { id: 'explain-load' as const, params: ex },
                { id: 'technique-cues' as const, params: ex },
                { id: 'substitute' as const, params: ex },
              ]
            : []),
          ...(c.minutesLeft !== undefined
            ? [
                {
                  id: 'shorten-session' as const,
                  params: { minutes: Math.max(5, Math.min(180, Math.round(c.minutesLeft))) },
                },
              ]
            : []),
        ]
      case 'progress':
        return [
          ...(c.hasFocus ? [{ id: 'review-focus' as const, params: {} }] : []),
          ...(c.stalled?.length
            ? [{ id: 'why-plateau' as const, params: { lift: c.stalled[0]! } }]
            : []),
          { id: 'explain-trends', params: {} },
          { id: 'compare-blocks', params: { weeks: 4 } },
          { id: 'support-lift', params: { lift: c.stalled?.[0] ?? 'bench' } },
          { id: 'forecast', params: {} },
        ]
      case 'goals':
        return [
          { id: 'goal-status', params: {} },
          { id: 'forecast', params: {} },
          ...(c.stalled?.length ? [{ id: 'why-plateau' as const, params: { lift: c.stalled[0]! } }] : []),
          { id: 'full-review', params: {} },
        ]
      case 'lift':
        return c.lift
          ? [
              { id: 'why-plateau', params: { lift: c.lift } },
              { id: 'explain-trends', params: { lift: c.lift } },
              { id: 'support-lift', params: { lift: c.lift } },
            ]
          : []
      case 'resilience':
        return [
          { id: 'explain-exposure', params: {} },
          { id: 'review-conditioning', params: {} },
          { id: 'safety-check', params: {} },
        ]
      case 'review':
        return [
          { id: 'review-session', params: c.sessionId ? { sessionId: c.sessionId } : {} },
          { id: 'compare-plans', params: {} },
          { id: 'compare-blocks', params: { weeks: 4 } },
        ]
      case 'lab':
        return [
          { id: 'evaluate-experiment', params: {} },
          { id: 'compare-plans', params: {} },
          ...(c.lift ? [{ id: 'support-lift' as const, params: { lift: c.lift } }] : []),
        ]
    }
  })()
  return calls.filter((x) => resolveIntent(x) !== null)
}

/** The calls that local data can support right now (unsupported actions are not offered). */
export function offerable(calls: readonly IntentCall[], env: IntentAvailability): IntentCall[] {
  return calls.filter((c) => {
    const r = resolveIntent(c)
    return r !== null && r.def.available(env, r.params as never)
  })
}

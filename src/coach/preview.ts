/**
 * What the AI can read right now, part by part. The preview runs the same tools with the same consent as a
 * real question, so it can't drift from what is sent.
 */
import { DATA_CATEGORIES, renderFragments, type Consent, type DataCategory } from '../ai/consent'
import { openingFragments } from './agent'
import type { CoachEnv } from './env'
import { ProposalStore } from './proposals'
import { runTool, toolCategory, TOOLS, type ToolName } from './tools'

/** Tools that only read; what a proposal says comes from these. */
type ReadTool = Exclude<ToolName, `propose_${string}`>

const BENCH = { lift: 'bench' }
/** Every part by name, with an example where the AI has to say what it wants. */
const PARTS: Record<ReadTool, string | { title: string; input: object }> = {
  get_weekly_review: 'Your weekly review',
  get_limiters: 'What holds you back, in order',
  get_goal_status: 'Your goals',
  get_strength_trends: 'Your lifts and their trends',
  get_lift_history: { title: 'One lift, workout by workout (bench press)', input: BENCH },
  get_session_summary: 'One workout, set by set (your last)',
  get_active_session: 'The workout in progress',
  get_program: 'Your plan and its changes',
  optimize_session: { title: 'A workout for the time you have (50 minutes)', input: { minutes: 50 } },
  simulate_program_change: { title: 'Another plan, tried on your training (4 days)', input: { templateId: 'apex-4', minutesPerSession: 50 } },
  detect_plateaus: 'The plateau check',
  compare_blocks: { title: 'The last 4 weeks and the 4 before', input: { weeks: 4 } },
  get_muscle_workload: 'Sets per muscle',
  get_tendon_exposure: 'Tendon work',
  get_training_focus: 'Your training focus',
  get_weakness_investigation: 'Weak links',
  get_experiments: 'Your experiments',
  get_second_opinion_facts: 'The facts for a second opinion',
  get_equipment: 'Your equipment',
  get_exercise_supports: { title: 'Exercises that help one lift (bench press)', input: BENCH },
  get_substitutes: { title: 'Alternatives to one exercise (bench press)', input: { exerciseId: 'bench-press' } },
  get_exercise_info: { title: 'The guide to one exercise (bench press)', input: { exerciseId: 'bench-press' } },
  get_recovery_profile: 'Pain, stiffness and limits',
  get_workout_energy: 'Calories of the next workout',
  get_fueling_plan: 'Your fueling targets',
}

export interface SharePart {
  name: ReadTool
  title: string
  category: DataCategory
}

/** The parts an AI may ask for with this consent, by category. */
export const sharedParts = (consent: Consent): SharePart[] =>
  (Object.entries(PARTS) as [ReadTool, (typeof PARTS)[ReadTool]][])
    .map(([name, p]) => ({ name, title: typeof p === 'string' ? p : p.title, category: toolCategory(name) }))
    .filter((p) => consent[p.category])
    .sort((a, b) => DATA_CATEGORIES.indexOf(a.category) - DATA_CATEGORIES.indexOf(b.category))

/** One part exactly as it goes out, with line breaks added for reading. */
export async function readPart(env: CoachEnv, name: ReadTool): Promise<string> {
  const p = PARTS[name]
  const r = await runTool(name, typeof p === 'string' ? {} : p.input, [name], env, { proposals: new ProposalStore() })
  return r.ok ? renderFragments([{ category: TOOLS[name].category, title: r.result.title, body: JSON.stringify(r.result.data, null, 2) }]) : r.error
}

/** What goes along with every question, whatever the AI asks for. Empty when nothing of it is shared. */
export const opening = (env: CoachEnv): string => renderFragments(openingFragments(env))

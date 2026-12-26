/**
 * Coach tool names. A light module so screens can describe one-tap actions without loading the
 * tool implementations; `tools.ts` checks at compile time that its table matches this list.
 */
export const TOOL_NAMES = [
  'get_limiters',
  'get_weekly_review',
  'get_lift_history',
  'get_session_summary',
  'get_strength_trends',
  'get_goal_status',
  'detect_plateaus',
  'get_muscle_workload',
  'get_tendon_exposure',
  'get_recovery_profile',
  'get_equipment',
  'get_program',
  'optimize_session',
  'compare_blocks',
  'simulate_program_change',
  'get_exercise_supports',
  'get_active_session',
  'get_exercise_info',
  'get_substitutes',
  'get_experiments',
  'get_training_focus',
  'get_weakness_investigation',
  'get_workout_energy',
  'get_fueling_plan',
  'get_second_opinion_facts',
  'propose_program_change',
  'propose_plan_edit',
  'propose_workout',
  'propose_set_log',
  'propose_shorter_workout',
  'propose_intervention',
] as const

export type ToolName = (typeof TOOL_NAMES)[number]

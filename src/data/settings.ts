/**
 * Typed settings registry. Values are validated on read (corrupt values fall back to defaults) and
 * on write. Credentials are never settings.
 */
import { z } from 'zod'
import { BODY_REGIONS } from '../domain/body/muscleBalance'
import { FuelingGoalSchema } from '../domain/fueling/fueling'
import { EDIT_KINDS } from '../domain/planner/edits'

const goalFocusSchema = z
  .object({
    region: z.enum(BODY_REGIONS),
    exerciseId: z.string().min(1),
    startedOn: z.iso.date(),
    reviewOn: z.iso.date(),
    lifts: z.array(z.enum(['bench', 'squat', 'deadlift'])).min(1).max(3).optional(),
    reviewNote: z.string().min(1).max(500).optional(),
  })
  .refine((focus) => focus.startedOn < focus.reviewOn)

export type GoalFocus = z.infer<typeof goalFocusSchema>

const exerciseId = z.string().min(1).max(80)
const todaySchema = z.object({
  date: z.iso.date(),
  /** Goes up with every change, so a screen knows whether what it shows has been saved yet. */
  rev: z.number().int().nonnegative(),
  /** Null = the next day of the weekly plan. */
  dayKey: z.string().min(1).max(8).nullable(),
  /** Null = the usual session length. */
  budgetMin: z.number().int().min(15).max(180).nullable(),
  /** How the athlete feels today. Null until they say so. Low makes the workout lighter. */
  readiness: z.enum(['good', 'normal', 'low']).nullable(),
  edits: z
    .array(
      z.object({
        kind: z.enum(EDIT_KINDS),
        exerciseId,
        withExerciseId: exerciseId.nullish(),
        dayKey: z.string().min(1).max(8).nullish(),
        sets: z.number().int().min(1).max(8).nullish(),
        side: z.enum(['left', 'right']).nullish(),
        check: z.boolean().nullish(),
        insteadOf: exerciseId.nullish(),
      }),
    )
    .max(20),
})
/** What the athlete chose for one day's workout. It lapses when the day is over. */
export type TodayChoice = z.infer<typeof todaySchema>
/** The choices themselves. */
export type Today = Omit<TodayChoice, 'date' | 'rev'>
export const NOTHING_CHOSEN: Today = { dayKey: null, budgetMin: null, readiness: null, edits: [] }
/** The planner only needs to know whether to go easier. */
export const planReadiness = (r: Today['readiness']): 'low' | 'normal' => (r === 'low' ? 'low' : 'normal')

export interface SettingDef<T> {
  readonly key: string
  readonly schema: z.ZodType<T>
  readonly default: T
}

function def<T>(key: string, schema: z.ZodType<T>, d: T): SettingDef<T> {
  return { key, schema, default: d }
}

export const FLAG_IDS = [
  'lab',
  'voice',
  'equipmentTags',
  'videoAnnotation',
  'wakeLock',
  'bodyImport',
] as const
export type FlagId = (typeof FLAG_IDS)[number]

export const SETTINGS = {
  theme: def('ui.theme', z.enum(['system', 'light', 'dark']), 'system'),
  reducedMotion: def('ui.reducedMotion', z.enum(['system', 'reduce']), 'system'),
  oneHand: def('ui.oneHand', z.boolean(), true),
  timerSound: def('timer.sound', z.boolean(), false),
  timerHaptics: def('timer.haptics', z.boolean(), true),
  /** A few seconds to get into position before a timed hold starts. */
  holdLead: def('timer.holdLead', z.boolean(), true),
  wakeLock: def('timer.wakeLock', z.boolean(), false),
  e1rmMethod: def('analytics.e1rmMethod', z.enum(['epley', 'brzycki', 'mean']), 'epley'),
  e1rmMaxReps: def('analytics.e1rmMaxReps', z.number().int().min(2).max(12), 8),
  lastExportAt: def('storage.lastExportAt', z.number().int().min(0).max(8_640_000_000_000_000).nullable(), null),
  persistRequested: def('storage.persistRequested', z.boolean(), false),
  flags: def('flags', z.record(z.string(), z.boolean()), {} as Record<string, boolean>),
  retentionDays: def('storage.softDeleteRetentionDays', z.number().int().min(1).max(3650), 30),
  strengthBenchmarks: def(
    'analytics.strengthBenchmarks',
    z.record(z.string().max(300), z.number().positive().max(5000)),
    {} as Record<string, number>,
  ),
  bodyFigure: def('ui.bodyFigure', z.enum(['auto', 'male', 'female']), 'auto'),
  goalFocus: def('training.goalFocus', goalFocusSchema.nullable(), null),
  autoGoalWork: def('training.autoGoalWork', z.boolean(), true),
  /** Spend spare and optional minutes on the muscles the week leaves short. */
  autoBalance: def('training.autoBalance', z.boolean(), true),
  /** Plan with how long the athlete's own workouts take, not only with the time model. */
  realPace: def('training.realPace', z.boolean(), true),
  /** Choices for today's workout only: day, minutes, readiness and one-off changes. */
  today: def('training.today', todaySchema.nullable(), null),
  fuelingGoal: def('fueling.goal', FuelingGoalSchema.nullable(), null),
  /** When the athlete accepted the voice-input disclosure (null = not yet; stage 11). */
  voiceConsentAt: def('input.voiceConsentAt', z.number().int().nullable(), null),
  /** Monday of the last week whose review the athlete opened. */
  weeklyReviewSeen: def('coach.weeklyReviewSeen', z.iso.date().nullable(), null as string | null),
  /** Proactive coach suggestions hidden until a time (snoozed or dismissed). */
  suggestionsHidden: def(
    'coach.suggestionsHidden',
    z.record(z.string().max(200), z.number()),
    {} as Record<string, number>,
  ),
} as const

export function parseSetting<T>(d: SettingDef<T>, raw: unknown): T {
  if (raw === undefined) return d.default
  const r = d.schema.safeParse(raw)
  return r.success ? r.data : d.default
}

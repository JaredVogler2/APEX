/**
 * Typed settings registry. Values are validated on read (corrupt values fall back to defaults) and
 * on write. Credentials are never settings.
 */
import { z } from 'zod'
import { BODY_REGIONS } from '../domain/body/muscleBalance'
import { FuelingGoalSchema } from '../domain/fueling/fueling'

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
  fuelingGoal: def('fueling.goal', FuelingGoalSchema.nullable(), null),
  /** When the athlete accepted the voice-input disclosure (null = not yet; stage 11). */
  voiceConsentAt: def('input.voiceConsentAt', z.number().int().nullable(), null),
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

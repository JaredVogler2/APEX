import { REGION_INFO } from '../domain/body/muscleBalance'
import { fnv1a } from '../domain/ids/ids'
import type { TrainingFocus } from './records'
import { SettingSchema, TrainingFocusSchema } from './schema'
import { SETTINGS, parseSetting } from './settings'

export const LEGACY_FOCUS_KEY = SETTINGS.goalFocus.key

/** Stable on repeated import of the same backup. Old focuses had no stored benchmark or dose. */
export function migrateLegacyTrainingFocus(
  raw: unknown,
  source: 'import' | 'system' | 'demo',
): TrainingFocus | undefined {
  const row = SettingSchema.safeParse(raw)
  if (!row.success || row.data.key !== LEGACY_FOCUS_KEY) return undefined
  const legacy = parseSetting(SETTINGS.goalFocus, row.data.value)
  if (!legacy) return undefined
  const timestamp = row.data.updatedAt
  const fingerprint = fnv1a(JSON.stringify(legacy)).toString(36)
  const focus = TrainingFocusSchema.safeParse({
    ...legacy,
    id: `legacy-focus-${timestamp.toString(36)}-${fingerprint}`,
    createdAt: timestamp,
    updatedAt: timestamp,
    source,
    rev: 1,
    title:
      legacy.region === 'abs' && legacy.exerciseId === 'plank'
        ? 'Core bracing'
        : REGION_INFO[legacy.region].label,
    goalIds: [],
    goalTitles: [],
    evidence: [],
    paths: [],
    baseline: [],
    dose: { setsPerSession: 2, sessionsPerWeek: 2 },
    trialNumber: 1,
    status: 'active',
    endedOn: null,
    previousTrials: [],
    reviews: [],
    pauses: [],
  })
  return focus.success ? focus.data : undefined
}

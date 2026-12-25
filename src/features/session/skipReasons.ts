import type { SkipReason } from '../../data/repositories/sessions'

type Said = Exclude<SkipReason, 'other'>

/** Why an exercise is left out, in the words of the workout menu. */
export const SKIP_REASON: Record<Said, string> = {
  time: 'Short on time',
  'equipment-busy': 'Equipment busy',
  'equipment-missing': 'No equipment',
  fatigue: 'Fatigue',
  pain: 'Pain',
  preference: 'Not today',
}
export const SKIP_REASONS = Object.keys(SKIP_REASON) as Said[]

/** "Other" is no reason worth showing. */
export const skipReasonText = (reason: SkipReason | null): string | null => (reason === null || reason === 'other' ? null : SKIP_REASON[reason])

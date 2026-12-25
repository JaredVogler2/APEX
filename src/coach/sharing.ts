/**
 * What training tools may say while recovery data is not shared. A plan, an option or a refusal keeps
 * its training content (this exercise, this weight, not that one); the sentence with the health reason
 * stays on the device. One filter at the exit covers every tool, so a new sentence in the planner
 * cannot leak through a tool nobody thought of.
 */

/** Words that give away a symptom, a limit or how the athlete felt. Lift names such as “Paused squat” are safe. */
const HEALTH =
  /\b(symptom|restrict|pain|hurt|injur|sore|stiffness|swelling|medical|red flag|warning sign|run down|check-in|readiness|safety (rule|restriction|hold)|paused area|cautioned area|training (is )?paused)/i

/** State that exists only because of a symptom, a limit or how the athlete felt. */
const HEALTH_KEYS = new Set(['safety', 'symptomContext', 'blockedBySafety', 'holdLoads'])

export const NOT_NOW = 'APEX can’t plan that right now. Suggest something else.'

/** The text without the sentences that mention health. */
export function withoutHealthText(text: string): string {
  if (!HEALTH.test(text)) return text
  return text
    .split(/(?<=[.!?])\s+/)
    .filter((s) => !HEALTH.test(s))
    .join(' ')
}

/** Tool data without health: sentences and list entries about it are left out, and so are the states it causes. */
export function withoutHealth(value: unknown): unknown {
  if (typeof value === 'string') return withoutHealthText(value)
  if (Array.isArray(value)) return value.map(withoutHealth).filter((x) => x !== '')
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).flatMap(([k, v]) => (HEALTH_KEYS.has(k) ? [] : [[k, withoutHealth(v)]])))
  return value
}

/** Why a proposal was refused, when that may be said. */
export const refusal = (message: string, sharesRecovery: boolean) => (sharesRecovery || !HEALTH.test(message) ? message : NOT_NOW)

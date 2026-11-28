import type { IntentCall } from '../../coach/intents'

/** One pending one-tap coach action handed over from another screen. Never sent automatically. */
let pending: IntentCall | null = null

export function setPendingIntent(call: IntentCall): void {
  pending = call
}

/** Pure read, safe during render (React may render more than once before committing). */
export function peekPendingIntent(): IntentCall | null {
  return pending
}

/** Call after the receiving screen has mounted. */
export function clearPendingIntent(): void {
  pending = null
}

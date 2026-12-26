/** A timed hold starts a few seconds after the tap, so there is time to get into position. */
export const HOLD_LEAD_SEC = 5

export interface HoldClock {
  phase: 'idle' | 'ready' | 'running'
  /** Whole seconds until the hold starts, counting down. */
  lead: number
  elapsed: number
}

/** Read from the wall clock, so a sleeping screen or a slow tab can't make a hold look shorter. */
export function holdClock(startAt: number | null, now: number): HoldClock {
  if (startAt === null) return { phase: 'idle', lead: 0, elapsed: 0 }
  return now < startAt
    ? { phase: 'ready', lead: Math.ceil((startAt - now) / 1000), elapsed: 0 }
    : { phase: 'running', lead: 0, elapsed: (now - startAt) / 1000 }
}

/** Seconds held, to a tenth: finer than a tap can tell. */
export const heldSec = (startAt: number, now: number): number => Math.max(0, Math.round((now - startAt) / 100) / 10)

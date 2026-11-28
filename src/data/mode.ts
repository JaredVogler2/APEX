/** Real vs demo database selection (non-sensitive UI preference in localStorage). */
import type { DbMode } from './db'

const KEY = 'apex.mode'

export function readMode(): DbMode {
  try {
    return localStorage.getItem(KEY) === 'demo' ? 'demo' : 'real'
  } catch {
    return 'real'
  }
}

export function writeMode(mode: DbMode): void {
  try {
    localStorage.setItem(KEY, mode)
  } catch {
    /* storage blocked: mode stays per-session */
  }
}

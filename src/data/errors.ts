import type { z } from 'zod'

export type RepoErrorCode =
  'validation' | 'not-found' | 'conflict' | 'reference' | 'quota' | 'closed' | 'state' | 'unknown'

/** Typed repository error. `userMessage` is safe to show; it never contains record contents. */
export class RepoError extends Error {
  readonly code: RepoErrorCode
  readonly userMessage: string
  readonly issues?: readonly string[]
  constructor(code: RepoErrorCode, userMessage: string, issues?: readonly string[]) {
    super(`${code}: ${userMessage}`)
    this.name = 'RepoError'
    this.code = code
    this.userMessage = userMessage
    if (issues) this.issues = issues
  }
}

export function zodIssues(error: z.ZodError): string[] {
  return error.issues.slice(0, 10).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
}

/** Normalize IndexedDB/Dexie failures into RepoError without leaking data. */
export function toRepoError(e: unknown): RepoError {
  if (e instanceof RepoError) return e
  const name = (e as { name?: string } | null)?.name ?? ''
  const inner = (e as { inner?: { name?: string } } | null)?.inner?.name ?? ''
  if (name === 'QuotaExceededError' || inner === 'QuotaExceededError') {
    return new RepoError(
      'quota',
      'Device storage is full. Export a backup, then free up space in your browser or device.',
    )
  }
  if (name === 'ConstraintError' || inner === 'ConstraintError') {
    return new RepoError('conflict', 'That record already exists.')
  }
  if (name === 'DatabaseClosedError' || name === 'VersionError' || name === 'InvalidStateError') {
    return new RepoError(
      'closed',
      'The local database was closed (another tab may have updated APEX). Reload to continue.',
    )
  }
  return new RepoError('unknown', 'Something went wrong saving data on this device.')
}

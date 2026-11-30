/**
 * Credential vault. Default: the credential lives only in this tab's memory and is gone on reload.
 * Optional: saved encrypted on this device (AES-GCM-256, PBKDF2-SHA-256 600,000 iterations, random
 * salt and IV — see data/crypto.ts); the passphrase is never stored. The credential is bound to the
 * endpoint origin it was entered for (the origin is inside the authenticated ciphertext), so
 * changing the address never sends an old credential somewhere new.
 *
 * Limits, stated plainly: while unlocked, anything that can run script in this page (XSS, a
 * malicious extension, a compromised deployment) can use the credential. Encryption protects the
 * saved copy at rest, not the running app. JS strings cannot be zeroed; locking drops references.
 */
import { z } from 'zod'
import { decryptString, DEFAULT_PBKDF2_ITERATIONS, encryptString } from '../data/crypto'
import { AiError } from './errors'
import { aiDb, VaultRecordSchema, type AiDB, type VaultRecord } from './store'
import type { ConnectionMode } from './types'

const PAYLOAD_FORMAT = 'apex-vault'
const PayloadSchema = z.object({
  v: z.literal(1),
  secret: z.string().min(8).max(512),
  origin: z.string().min(1).max(300),
})

export const MIN_PASSPHRASE = 10

export interface VaultStorage {
  load(): Promise<VaultRecord | null>
  save(rec: VaultRecord): Promise<void>
  clear(): Promise<void>
}

export function dexieVaultStorage(db: () => AiDB = aiDb): VaultStorage {
  return {
    async load() {
      const row = await db().vault.get('credential')
      const parsed = VaultRecordSchema.safeParse(row?.value)
      return parsed.success ? parsed.data : null
    },
    async save(rec) {
      await db().vault.put({ key: 'credential', value: VaultRecordSchema.parse(rec) })
    },
    async clear() {
      await db().vault.delete('credential')
    },
  }
}

export function memoryVaultStorage(): VaultStorage & { peek(): VaultRecord | null } {
  let rec: VaultRecord | null = null
  return {
    load: async () => rec,
    save: async (r) => {
      rec = r
    },
    clear: async () => {
      rec = null
    },
    peek: () => rec,
  }
}

export type VaultState =
  | { state: 'empty' }
  | { state: 'memory'; hint: string; origin: string }
  | { state: 'locked'; hint: string }
  | { state: 'unlocked'; hint: string; origin: string }

function hintOf(secret: string): string {
  return `…${secret.slice(-4)}`
}

/**
 * Returns a problem description, or null if the credential is acceptable for the connection.
 * Admin keys and provider keys sent to a gateway are refused outright.
 */
export function credentialProblem(raw: string, mode: ConnectionMode): string | null {
  const s = raw.trim()
  if (s.length < 8) return 'That’s too short to be a key or token.'
  if (s.length > 512) return 'That’s too long to be a key or token.'
  if (/\s/.test(s)) return 'Remove spaces and line breaks.'
  if (/[^\x21-\x7e]/.test(s)) return 'Keys and tokens contain only plain ASCII characters.'
  if (mode === 'direct') {
    if (s.startsWith('sk-ant-admin'))
      return 'Admin keys must never be used in a browser. Create a regular API key instead.'
    if (!/^sk-ant-(?:api[0-9]*|usr|svc)-[A-Za-z0-9_-]+$/.test(s))
      return 'Enter a Personal, Service account, or legacy API key from the Claude Console.'
    return null
  }
  if (/^sk-ant-/.test(s) || /^sk-(proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}$/.test(s))
    return 'This looks like a provider API key. Keep provider keys on your gateway and give APEX the gateway’s separate client token.'
  return null
}

export class CredentialVault {
  #secret: string | null = null
  #origin: string | null = null
  #hint: string | null = null
  #persisted = false
  #autoLockMs = 30 * 60_000
  #timer: ReturnType<typeof setTimeout> | null = null
  #snapshot: VaultState = { state: 'empty' }
  #listeners = new Set<() => void>()
  #ready: Promise<void> | null = null
  readonly #storage: VaultStorage

  constructor(storage: VaultStorage) {
    this.#storage = storage
  }

  /** Loads whether an encrypted credential exists (it starts locked). Idempotent. */
  init(): Promise<void> {
    if (!this.#ready)
      this.#ready = this.#storage.load().then((rec) => {
        if (rec && !this.#secret) {
          this.#persisted = true
          this.#hint = rec.hint
          this.#emit()
        }
      })
    return this.#ready
  }

  getState = (): VaultState => this.#snapshot

  subscribe = (fn: () => void): (() => void) => {
    this.#listeners.add(fn)
    return () => {
      this.#listeners.delete(fn)
    }
  }

  /** Keeps the credential in memory only; removes any saved encrypted copy. */
  async storeInMemory(secret: string, origin: string): Promise<void> {
    await this.init()
    if (this.#persisted) {
      await this.#storage.clear()
      this.#persisted = false
    }
    this.#set(secret.trim(), origin)
  }

  /** Saves the credential encrypted with the passphrase and keeps it unlocked. */
  async storeEncrypted(
    secret: string,
    origin: string,
    passphrase: string,
    iterations = DEFAULT_PBKDF2_ITERATIONS,
  ): Promise<void> {
    if (passphrase.length < MIN_PASSPHRASE)
      throw new Error(`Use a passphrase of at least ${MIN_PASSPHRASE} characters.`)
    await this.init()
    const clean = secret.trim()
    const envelope = await encryptString(
      JSON.stringify({ v: 1, secret: clean, origin }),
      passphrase,
      {
        format: PAYLOAD_FORMAT,
        iterations,
      },
    )
    await this.#storage.save({ envelope, hint: hintOf(clean), createdAt: Date.now() })
    this.#persisted = true
    this.#set(clean, origin)
  }

  /** Throws DecryptError on a wrong passphrase or a modified record. */
  async unlock(passphrase: string): Promise<void> {
    const rec = await this.#storage.load()
    if (!rec) throw new AiError('not-configured')
    const text = await decryptString(rec.envelope, passphrase, PAYLOAD_FORMAT)
    const payload = PayloadSchema.parse(JSON.parse(text))
    this.#persisted = true
    this.#set(payload.secret, payload.origin)
  }

  /** Drops the credential from memory. A memory-only credential is forgotten. */
  lock(): void {
    this.#disarm()
    this.#secret = null
    this.#origin = null
    if (!this.#persisted) this.#hint = null
    this.#emit()
  }

  /** Removes the credential from memory and this device. */
  async forget(): Promise<void> {
    this.lock()
    await this.#storage.clear()
    this.#persisted = false
    this.#hint = null
    this.#emit()
  }

  /** The credential, for the outbound boundary only. Refuses a different origin. */
  reveal(origin: string): string {
    if (!this.#secret) throw new AiError(this.#persisted ? 'locked' : 'not-configured')
    if (origin !== this.#origin)
      throw new AiError('origin', {
        detail: 'The credential was entered for a different address. Enter it again for this one.',
      })
    this.#arm()
    return this.#secret
  }

  boundOrigin(): string | null {
    return this.#origin
  }

  /** 0 keeps the credential until the app is closed. */
  setAutoLockMinutes(minutes: number): void {
    this.#autoLockMs = Math.max(0, minutes) * 60_000
    this.#arm()
  }

  #set(secret: string, origin: string): void {
    this.#secret = secret
    this.#origin = origin
    this.#hint = hintOf(secret)
    this.#arm()
    this.#emit()
  }

  #disarm(): void {
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = null
  }

  #arm(): void {
    this.#disarm()
    if (this.#secret && this.#autoLockMs > 0)
      this.#timer = setTimeout(() => this.lock(), this.#autoLockMs)
  }

  #emit(): void {
    const hint = this.#hint ?? ''
    this.#snapshot = this.#secret
      ? this.#persisted
        ? { state: 'unlocked', hint, origin: this.#origin ?? '' }
        : { state: 'memory', hint, origin: this.#origin ?? '' }
      : this.#persisted
        ? { state: 'locked', hint }
        : { state: 'empty' }
    for (const fn of this.#listeners) fn()
  }
}

let shared: CredentialVault | null = null
/** The app-wide vault (memory + encrypted storage in the AI database). */
export function vault(): CredentialVault {
  if (!shared) shared = new CredentialVault(dexieVaultStorage())
  return shared
}

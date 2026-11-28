/**
 * Passphrase-based authenticated encryption with Web Crypto.
 * KDF: PBKDF2-HMAC-SHA-256, 600,000 iterations by default (OWASP Password Storage Cheat Sheet
 * recommendation for PBKDF2-SHA256), 16-byte random salt. Cipher: AES-GCM-256 with a 12-byte random
 * IV and the envelope header bound as additional authenticated data, so tampering with KDF
 * parameters or the IV makes decryption fail. The passphrase is never stored.
 */
import { z } from 'zod'

export const DEFAULT_PBKDF2_ITERATIONS = 600_000
const MIN_ITERATIONS = 100_000
const MAX_ITERATIONS = 10_000_000

export const EnvelopeSchema = z.object({
  format: z.string().min(1).max(40),
  formatVersion: z.literal(1),
  kdf: z.object({
    name: z.literal('PBKDF2'),
    hash: z.literal('SHA-256'),
    iterations: z.number().int().min(MIN_ITERATIONS).max(MAX_ITERATIONS),
    salt: z.string().min(16).max(64),
  }),
  cipher: z.object({ name: z.literal('AES-GCM'), iv: z.string().min(12).max(32) }),
  ciphertext: z.string().min(1),
  createdAt: z.number().int(),
})
export type Envelope = z.infer<typeof EnvelopeSchema>

export function bytesToB64(bytes: Uint8Array): string {
  let s = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk)
    s += String.fromCharCode(...bytes.subarray(i, i + chunk))
  return btoa(s)
}

export function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(n)
  crypto.getRandomValues(b)
  return b
}

async function deriveKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase.normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

function aad(
  format: string,
  iterations: number,
  salt: string,
  iv: string,
): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(`${format}|v1|PBKDF2-SHA-256|${iterations}|${salt}|AES-GCM|${iv}`)
}

export class DecryptError extends Error {
  constructor(message = 'Could not decrypt: wrong passphrase or the file was modified.') {
    super(message)
    this.name = 'DecryptError'
  }
}

export async function encryptString(
  plaintext: string,
  passphrase: string,
  opts: { format: string; iterations?: number; now?: number },
): Promise<Envelope> {
  if (passphrase.length < 8) throw new Error('Passphrase must be at least 8 characters.')
  const iterations = opts.iterations ?? DEFAULT_PBKDF2_ITERATIONS
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const saltB64 = bytesToB64(salt)
  const ivB64 = bytesToB64(iv)
  const key = await deriveKey(passphrase, salt, iterations)
  const ct = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: aad(opts.format, iterations, saltB64, ivB64),
      tagLength: 128,
    },
    key,
    new TextEncoder().encode(plaintext),
  )
  return {
    format: opts.format,
    formatVersion: 1,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: saltB64 },
    cipher: { name: 'AES-GCM', iv: ivB64 },
    ciphertext: bytesToB64(new Uint8Array(ct)),
    createdAt: opts.now ?? Date.now(),
  }
}

export async function decryptString(
  envelope: unknown,
  passphrase: string,
  expectedFormat: string,
): Promise<string> {
  const parsed = EnvelopeSchema.safeParse(envelope)
  if (!parsed.success || parsed.data.format !== expectedFormat)
    throw new DecryptError('This is not a valid encrypted APEX file.')
  const env = parsed.data
  try {
    const key = await deriveKey(passphrase, b64ToBytes(env.kdf.salt), env.kdf.iterations)
    const pt = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: b64ToBytes(env.cipher.iv),
        additionalData: aad(env.format, env.kdf.iterations, env.kdf.salt, env.cipher.iv),
        tagLength: 128,
      },
      key,
      b64ToBytes(env.ciphertext),
    )
    return new TextDecoder().decode(pt)
  } catch {
    throw new DecryptError()
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Deterministic JSON (sorted object keys) for checksums. */
export function canonicalJson(v: unknown): string {
  return JSON.stringify(v, (_k, val: unknown) => {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const o = val as Record<string, unknown>
      return Object.keys(o)
        .sort()
        .reduce<Record<string, unknown>>((acc, k) => {
          acc[k] = o[k]
          return acc
        }, {})
    }
    return val
  })
}

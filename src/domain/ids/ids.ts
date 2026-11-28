/**
 * UUIDv7 (RFC 9562): 48-bit Unix ms timestamp + random bits. Time-ordered for index locality and
 * stable ordering; randomness from crypto.getRandomValues. Clock and RNG are injectable for tests.
 */
export type RandomBytes = (n: number) => Uint8Array

export const cryptoRandomBytes: RandomBytes = (n) => {
  const b = new Uint8Array(n)
  globalThis.crypto.getRandomValues(b)
  return b
}

let lastMs = -1
let seq = 0

export function uuidv7(now: number = Date.now(), random: RandomBytes = cryptoRandomBytes): string {
  // Monotonic within the same millisecond: increment a 12-bit sequence in rand_a.
  if (now === lastMs) {
    seq = (seq + 1) & 0xfff
  } else {
    lastMs = now
    seq = random(2).reduce((a, v) => (a << 8) | v, 0) & 0x7ff // leave headroom
  }
  const bytes = new Uint8Array(16)
  const ms = BigInt(Math.max(0, Math.floor(now)))
  for (let i = 0; i < 6; i++) bytes[i] = Number((ms >> BigInt(8 * (5 - i))) & 0xffn)
  bytes[6] = 0x70 | ((seq >> 8) & 0x0f)
  bytes[7] = seq & 0xff
  const r = random(8)
  for (let i = 0; i < 8; i++) bytes[8 + i] = r[i] ?? 0
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export const ID_RE = /^[a-z0-9][a-z0-9:._-]{0,79}$/i

export function newId(): string {
  return uuidv7()
}

/** Deterministic PRNG (mulberry32) for seeded bootstrap and tie-breaking in pure modules. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Stable 32-bit FNV-1a hash of a string (for seeds and cache keys, not security). */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

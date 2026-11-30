import { afterEach, describe, expect, it, vi } from 'vitest'
import { DecryptError } from '../data/crypto'
import { AiError } from './errors'
import { CredentialVault, credentialProblem, memoryVaultStorage } from './vault'

// Built at runtime so no key-shaped literal exists in the repository.
const SECRET = ['sk', 'ant', 'api03', 'TESTONLY'.repeat(5)].join('-')
const personalKey = ['sk', 'ant', 'usr', 'TESTONLY'.repeat(5)].join('-')
const serviceKey = ['sk', 'ant', 'svc', 'TESTONLY'.repeat(5)].join('-')
const ORIGIN = 'https://api.anthropic.com'
const FAST = 100_000 // minimum allowed PBKDF2 iterations, to keep tests quick

afterEach(() => {
  vi.useRealTimers()
})

describe('credential vault', () => {
  it('starts empty and refuses to reveal', async () => {
    const v = new CredentialVault(memoryVaultStorage())
    await v.init()
    expect(v.getState()).toEqual({ state: 'empty' })
    expect(() => v.reveal(ORIGIN)).toThrow(AiError)
  })

  it('memory-only: available in this session, bound to its origin, nothing stored', async () => {
    const storage = memoryVaultStorage()
    const v = new CredentialVault(storage)
    await v.storeInMemory(`  ${SECRET}  `, ORIGIN)
    expect(v.getState()).toMatchObject({
      state: 'memory',
      origin: ORIGIN,
      hint: `…${SECRET.slice(-4)}`,
    })
    expect(v.reveal(ORIGIN)).toBe(SECRET)
    expect(() => v.reveal('https://evil.example')).toThrow(/different address/)
    expect(storage.peek()).toBeNull()
    // A "reload" (new vault over the same storage) has nothing.
    const reloaded = new CredentialVault(storage)
    await reloaded.init()
    expect(reloaded.getState()).toEqual({ state: 'empty' })
  })

  it('encrypted: round-trips through storage; the stored record never contains the secret', async () => {
    const storage = memoryVaultStorage()
    const v = new CredentialVault(storage)
    await v.storeEncrypted(SECRET, ORIGIN, 'correct horse battery', FAST)
    expect(v.getState()).toMatchObject({ state: 'unlocked' })
    const rec = storage.peek()!
    const stored = JSON.stringify(rec)
    expect(stored).not.toContain(SECRET)
    expect(stored).not.toContain(SECRET.slice(8, 30))
    expect(stored).not.toContain('correct horse')
    expect(rec.envelope.cipher.name).toBe('AES-GCM')
    expect(rec.envelope.kdf.iterations).toBe(FAST)

    const reloaded = new CredentialVault(storage)
    await reloaded.init()
    expect(reloaded.getState()).toMatchObject({ state: 'locked' })
    expect(() => reloaded.reveal(ORIGIN)).toThrow(expect.objectContaining({ kind: 'locked' }))
    await expect(reloaded.unlock('wrong passphrase!')).rejects.toBeInstanceOf(DecryptError)
    await reloaded.unlock('correct horse battery')
    expect(reloaded.getState()).toMatchObject({ state: 'unlocked', origin: ORIGIN })
    expect(reloaded.reveal(ORIGIN)).toBe(SECRET)
  })

  it('detects a tampered record', async () => {
    const storage = memoryVaultStorage()
    const v = new CredentialVault(storage)
    await v.storeEncrypted(SECRET, ORIGIN, 'correct horse battery', FAST)
    const rec = storage.peek()!
    const ct = rec.envelope.ciphertext
    await storage.save({
      ...rec,
      envelope: { ...rec.envelope, ciphertext: (ct[0] === 'A' ? 'B' : 'A') + ct.slice(1) },
    })
    await expect(
      new CredentialVault(storage).unlock('correct horse battery'),
    ).rejects.toBeInstanceOf(DecryptError)
  })

  it('requires a real passphrase', async () => {
    const v = new CredentialVault(memoryVaultStorage())
    await expect(v.storeEncrypted(SECRET, ORIGIN, 'short', FAST)).rejects.toThrow(/at least/)
  })

  it('lock keeps a saved credential locked; memory-only is forgotten; forget clears storage', async () => {
    const storage = memoryVaultStorage()
    const v = new CredentialVault(storage)
    await v.storeEncrypted(SECRET, ORIGIN, 'correct horse battery', FAST)
    v.lock()
    expect(v.getState()).toMatchObject({ state: 'locked' })
    await v.forget()
    expect(v.getState()).toEqual({ state: 'empty' })
    expect(storage.peek()).toBeNull()

    await v.storeInMemory(SECRET, ORIGIN)
    v.lock()
    expect(v.getState()).toEqual({ state: 'empty' })
  })

  it('choosing memory-only removes a previously saved copy', async () => {
    const storage = memoryVaultStorage()
    const v = new CredentialVault(storage)
    await v.storeEncrypted(SECRET, ORIGIN, 'correct horse battery', FAST)
    await v.storeInMemory(SECRET, ORIGIN)
    expect(storage.peek()).toBeNull()
    expect(v.getState()).toMatchObject({ state: 'memory' })
  })

  it('auto-locks after the idle timeout; use resets the timer', async () => {
    vi.useFakeTimers()
    const v = new CredentialVault(memoryVaultStorage())
    await v.storeInMemory(SECRET, ORIGIN)
    v.setAutoLockMinutes(1)
    vi.advanceTimersByTime(50_000)
    v.reveal(ORIGIN) // activity
    vi.advanceTimersByTime(50_000)
    expect(v.getState()).toMatchObject({ state: 'memory' })
    vi.advanceTimersByTime(11_000)
    expect(v.getState()).toEqual({ state: 'empty' })
  })

  it('notifies subscribers with stable snapshots', async () => {
    const v = new CredentialVault(memoryVaultStorage())
    const seen: string[] = []
    const off = v.subscribe(() => seen.push(v.getState().state))
    const before = v.getState()
    expect(v.getState()).toBe(before)
    await v.storeInMemory(SECRET, ORIGIN)
    v.lock()
    off()
    expect(seen).toEqual(['memory', 'empty'])
  })
})

describe('credential checks', () => {
  it.each([
    ['short', 'direct', /too short/],
    [`${SECRET} x`, 'direct', /spaces/],
    ['sk-ant-admin01-' + 'x'.repeat(30), 'direct', /Admin keys/],
    ['abcdefghijklmnop', 'direct', /API key from the Claude Console/],
    ['sk-ant-usr-', 'direct', /API key from the Claude Console/],
    [['sk', 'ant', 'oat01', 'x'.repeat(32)].join('-'), 'direct', /API key from the Claude Console/],
    [SECRET, 'gateway', /provider API key/],
    [personalKey, 'gateway', /provider API key/],
    [serviceKey, 'loopback', /provider API key/],
    ['sk-proj-' + 'y'.repeat(40), 'gateway', /provider API key/],
    ['tok_é' + 'z'.repeat(20), 'gateway', /ASCII/],
  ] as const)('%#: rejects', (secret, mode, re) => {
    expect(credentialProblem(secret, mode)).toMatch(re)
  })

  it.each([SECRET, personalKey, serviceKey])('accepts direct key format %#', (key) => {
    expect(credentialProblem(`  ${key}\n`, 'direct')).toBeNull()
  })

  it('accepts an opaque token for a gateway', () => {
    expect(credentialProblem('apex_client_' + 'q'.repeat(24), 'gateway')).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import { onboardedDb, testCtx, testDb } from '../test/fixtures'
import { addBodyMass } from './repositories/body'
import {
  applyImport,
  assertNoForbiddenKeys,
  bodyMassToCsv,
  buildEncryptedBackup,
  buildExport,
  csvCell,
  decryptBackup,
  parseImportText,
  previewImport,
} from './exportImport'
import { DecryptError } from './crypto'
import { DATA_TABLES, type ApexDB } from './db'

async function snapshot(db: ApexDB) {
  const out: Record<string, unknown[]> = {}
  for (const t of DATA_TABLES) out[t] = await db.table(t).toArray()
  return out
}

describe('export / import', () => {
  it('round-trips losslessly into an empty database', async () => {
    const { db } = await onboardedDb()
    const exp = await buildExport(db, 'test')
    expect(exp.checksum).toMatch(/^[0-9a-f]{64}$/)
    const text = JSON.stringify(exp)
    const target = testDb()
    const parsed = parseImportText(text)
    expect(parsed.kind).toBe('export')
    const preview = await previewImport(target, parsed.kind === 'export' ? parsed.data : null)
    expect(preview.totals.added).toBe(preview.totals.incoming)
    await applyImport(testCtx(target), preview, 'merge')
    const a = await snapshot(db)
    const b = await snapshot(target)
    for (const t of DATA_TABLES) {
      if (t === 'auditEvents') continue // import adds one audit event
      expect(b[t]).toEqual(a[t])
    }
    expect((b['auditEvents'] as unknown[]).length).toBe((a['auditEvents'] as unknown[]).length + 1)
  })

  it('re-importing the same file is idempotent', async () => {
    const { db, ctx } = await onboardedDb()
    const exp = await buildExport(db, 'test')
    const preview = await previewImport(db, exp)
    expect(preview.totals.added).toBe(0)
    expect(preview.totals.identical).toBe(preview.totals.incoming)
    const before = await db.goals.count()
    await applyImport(ctx, preview, 'merge')
    expect(await db.goals.count()).toBe(before)
  })

  it('rejects tampered files (checksum) without writing', async () => {
    const { db } = await onboardedDb()
    const exp = await buildExport(db, 'test')
    ;(exp.tables.goals![0] as { targetKg: number }).targetKg = 1
    const target = testDb()
    await expect(previewImport(target, exp)).rejects.toMatchObject({ code: 'validation' })
    expect(await target.goals.count()).toBe(0)
  })

  it('rolls back the whole import when one record is invalid', async () => {
    const { db } = await onboardedDb()
    const exp = await buildExport(db, 'test')
    ;(exp.tables.goals![0] as { targetKg: unknown }).targetKg = 'heavy'
    // Recompute checksum so validation (not checksum) is what fails.
    const { canonicalJson, sha256Hex } = await import('./crypto')
    exp.checksum = await sha256Hex(canonicalJson(exp.tables))
    const target = testDb()
    await addBodyMass(testCtx(target), { entered: { value: 90, unit: 'kg' } })
    const before = await snapshot(target)
    await expect(previewImport(target, exp)).rejects.toMatchObject({ code: 'validation' })
    expect(await snapshot(target)).toEqual(before)
  })

  it('rejects prototype-pollution keys, non-JSON and foreign files', () => {
    expect(() => parseImportText('{"format":"apex-export","__proto__":{"x":1}}')).toThrow(
      /forbidden/,
    )
    expect(() => parseImportText('<script>alert(1)</script>')).toThrow(/not valid JSON/)
    expect(() => parseImportText('{"format":"something-else"}')).toThrow(/not an APEX/)
    expect(() => assertNoForbiddenKeys({ a: [{ b: { constructor: 1 } }] })).toThrow()
  })

  it('refuses demo exports into the real database', async () => {
    const demo = testDb('demo')
    await addBodyMass(testCtx(demo), { entered: { value: 80, unit: 'kg' } })
    const exp = await buildExport(demo, 'test')
    expect(exp.mode).toBe('demo')
    const real = testDb('real')
    const preview = await previewImport(real, exp)
    await expect(applyImport(testCtx(real), preview, 'merge')).rejects.toMatchObject({
      code: 'state',
    })
    expect(await real.bodyMetrics.count()).toBe(0)
  })

  it('replace strategy clears existing data first', async () => {
    const { db } = await onboardedDb()
    const exp = await buildExport(db, 'test')
    const target = testDb()
    await addBodyMass(testCtx(target), { entered: { value: 70, unit: 'kg' } })
    const preview = await previewImport(target, exp)
    await applyImport(testCtx(target), preview, 'replace')
    const masses = await target.bodyMetrics.toArray()
    expect(masses).toHaveLength(1)
    expect(masses[0]!.entered.unit).toBe('lb')
  })

  it('encrypted backup round-trips and fails closed on a wrong passphrase', async () => {
    const { db } = await onboardedDb()
    const env = await buildEncryptedBackup(db, 'test', 'correct horse battery', 100_000)
    const text = JSON.stringify(env)
    // Base64 ciphertext can contain digit runs like "315" by chance; check for quoted plaintext keys
    // instead, which base64 (no quote characters) can never produce.
    const plain = JSON.stringify(await buildExport(db, 'test'))
    expect(plain).toContain('"unitSystem"')
    expect(plain).toContain('"profiles"')
    expect(text).not.toContain('"unitSystem"')
    expect(text).not.toContain('"profiles"')
    const parsed = parseImportText(text)
    expect(parsed.kind).toBe('encrypted')
    if (parsed.kind !== 'encrypted') return
    await expect(decryptBackup(parsed.envelope, 'wrong passphrase!')).rejects.toBeInstanceOf(
      DecryptError,
    )
    const tamperedIter = { ...env, kdf: { ...env.kdf, iterations: env.kdf.iterations + 1 } }
    await expect(decryptBackup(tamperedIter, 'correct horse battery')).rejects.toBeInstanceOf(
      DecryptError,
    )
    const data = await decryptBackup(parsed.envelope, 'correct horse battery')
    const preview = await previewImport(testDb(), data)
    expect(preview.totals.incoming).toBeGreaterThan(5)
  })

  it('exports never include secret-like settings', async () => {
    const db = testDb()
    await db.settings.put({ key: 'ai.apiKey', value: 'sk-ant-should-never-export', updatedAt: 1 })
    await db.settings.put({ key: 'ui.theme', value: 'dark', updatedAt: 1 })
    const exp = await buildExport(db, 'test')
    expect(JSON.stringify(exp)).not.toContain('sk-ant')
    expect(exp.tables.settings).toHaveLength(1)
  })

  it('neutralizes CSV formula injection', async () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`)
    expect(csvCell('-5')).toBe('-5')
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(csvCell('a,b')).toBe('"a,b"')
    const db = testDb()
    const ctx = testCtx(db)
    await addBodyMass(ctx, { entered: { value: 200, unit: 'lb' }, note: '=cmd' })
    const csv = bodyMassToCsv(await db.bodyMetrics.toArray())
    expect(csv.split('\r\n')[0]).toContain('mass_kg')
    expect(csv).toContain("'=cmd")
  })
})

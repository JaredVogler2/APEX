import { describe, expect, it } from 'vitest'
import { onboardedDb, testCtx, testDb } from '../test/fixtures'
import { addBodyMass } from './repositories/body'
import { listGoals, saveGoal, setGoalStatus } from './repositories/profile'
import { startProgram } from './repositories/programs'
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
import { canonicalJson, DecryptError, sha256Hex } from './crypto'
import { startSession, type StartSessionInput } from './repositories/sessions'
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

  it('keeps goals of every kind, reached ones included', async () => {
    const { db, ctx } = await onboardedDb()
    const common = { status: 'active' as const, deletedAt: null, targetDate: null }
    await saveGoal(ctx, { ...common, kind: 'muscle', region: 'biceps', setsPerWeek: 10, priority: 2, title: 'Biceps: 10 sets a week' })
    await saveGoal(ctx, { ...common, kind: 'tendon', lift: 'squat', daysPerWeek: 2, priority: 2, title: 'Squat tendons: 2 days a week' })
    await saveGoal(ctx, { ...common, kind: 'consistency', daysPerWeek: 3, priority: 3, title: 'Train 3 days a week' })
    await setGoalStatus(ctx, (await listGoals(db))[1]!.id, 'achieved')
    const target = testDb()
    const parsed = parseImportText(JSON.stringify(await buildExport(db, 'test')))
    await applyImport(testCtx(target), await previewImport(target, parsed.kind === 'export' ? parsed.data : null), 'merge')
    const goals = await listGoals(target)
    expect(goals).toEqual(await listGoals(db))
    expect(goals.map((g) => [g.kind, g.status])).toEqual([['total', 'active'], ['lift', 'achieved'], ['muscle', 'active'], ['tendon', 'active'], ['consistency', 'active']])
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

  it('keeps personal backups out of the demo database', async () => {
    const { db } = await onboardedDb()
    const demo = testDb('demo')
    const preview = await previewImport(demo, await buildExport(db, 'test'))
    const before = await snapshot(demo)
    await expect(applyImport(testCtx(demo), preview, 'merge')).rejects.toThrow(/Exit demo/)
    expect(await snapshot(demo)).toEqual(before)
  })

  it('counts local-only records and rejects a replace if any changed after review', async () => {
    const { db, ctx } = await onboardedDb()
    const preview = await previewImport(db, await buildExport(testDb(), 'test'))
    expect(preview.tables.find((table) => table.table === 'bodyMetrics')?.localOnly).toBe(1)
    await db.settings.put({ key: 'ui.theme', value: 'light', updatedAt: 1 })
    const before = await snapshot(db)
    await expect(applyImport(ctx, preview, 'replace')).rejects.toMatchObject({ code: 'conflict' })
    expect(await snapshot(db)).toEqual(before)
  })

  it('allows a partial legacy backup to merge and prevents using it to replace local history', async () => {
    const { db, ctx } = await onboardedDb()
    const partial = await buildExport(db, 'test')
    delete partial.tables.sets
    delete partial.counts.sets
    partial.checksum = await sha256Hex(canonicalJson(partial.tables))
    const preview = await previewImport(db, partial)
    expect(preview.complete).toBe(false)
    await expect(applyImport(ctx, preview, 'replace')).rejects.toThrow(/only some tables/)
    await expect(applyImport(ctx, preview, 'merge')).resolves.toMatchObject({ written: 0 })
  })

  it('rejects a file whose header reports missing records', async () => {
    const { db } = await onboardedDb()
    const file = await buildExport(db, 'test')
    file.counts.sets = 1
    await expect(previewImport(db, file)).rejects.toThrow(/counts/)
  })

  it('rolls back a merge that would hide an unfinished workout', async () => {
    const { db, ctx } = await onboardedDb()
    const other = testDb()
    const draft: StartSessionInput = {
      kind: 'freeform',
      title: 'Workout',
      timeBudgetMin: 30,
      slots: [],
    }
    await startSession(ctx, draft)
    await startSession(testCtx(other), draft)
    const preview = await previewImport(db, await buildExport(other, 'test'))
    const before = await snapshot(db)
    await expect(applyImport(ctx, preview, 'merge')).rejects.toThrow(/two workouts/)
    expect(await snapshot(db)).toEqual(before)
  })

  it('says which weekly plan goes on when both sides had one', async () => {
    const { db, ctx } = await onboardedDb()
    await startProgram(ctx, { templateId: 'apex-4', minutesPerSession: 50 })
    const phone = testDb()
    await startProgram(testCtx(phone), { templateId: 'apex-3', minutesPerSession: 60 })
    const result = await applyImport(ctx, await previewImport(db, await buildExport(phone, 'test')), 'merge')
    const active = (await db.programs.toArray()).filter((p) => p.status === 'active')
    expect(active).toHaveLength(1)
    expect(result.plan).toBe(active[0]!.name)

    // One plan in all: nothing to say.
    const empty = testDb()
    expect((await applyImport(testCtx(empty), await previewImport(empty, await buildExport(phone, 'test')), 'merge')).plan).toBeNull()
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

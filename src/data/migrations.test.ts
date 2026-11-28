import { describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { ApexDB, SCHEMA_V1 } from './db'
import { migrateTables, previewImport } from './exportImport'
import { canonicalJson, sha256Hex } from './crypto'
import { testDb } from '../test/fixtures'

describe('schema migrations', () => {
  it('opens a frozen v1 database at the current version without losing data', async () => {
    const name = `apex-migration-${Math.random().toString(36).slice(2)}`
    const v1 = new Dexie(name)
    v1.version(1).stores(SCHEMA_V1)
    await v1.open()
    await v1.table('settings').put({ key: 'ui.theme', value: 'dark', updatedAt: 1 })
    await v1.table('bodyMetrics').put({
      id: '0190d1e2-0000-7000-8000-000000000001',
      createdAt: 1,
      updatedAt: 1,
      source: 'user',
      rev: 1,
      deletedAt: null,
      tz: 'UTC',
      localDate: '2026-01-01',
      kind: 'body-mass',
      valueKg: 90,
      entered: { value: 90, unit: 'kg' },
      measuredAt: 1,
      context: null,
    })
    v1.close()

    const db = new ApexDB('real', name)
    await db.open()
    expect(db.verno).toBe(2)
    expect((await db.settings.get('ui.theme'))?.value).toBe('dark')
    expect(await db.bodyMetrics.count()).toBe(1)
    expect(await db.templates.count()).toBe(0)
    db.close()
  })

  it('imports a v1 export into the v2 schema', async () => {
    const tables = { settings: [{ key: 'ui.theme', value: 'light', updatedAt: 5 }] }
    const file = {
      format: 'apex-export',
      formatVersion: 1,
      schemaVersion: 1,
      appVersion: '0.0.1',
      exportedAt: 1,
      mode: 'real',
      counts: { settings: 1 },
      tables,
      checksum: await sha256Hex(canonicalJson(tables)),
    }
    const preview = await previewImport(testDb(), file)
    expect(preview.tables.find((t) => t.table === 'templates')?.incoming).toBe(0)
    expect(migrateTables({}, 1).templates).toEqual([])
    expect(() => migrateTables({}, 99)).toThrow(/newer version/)
  })
})

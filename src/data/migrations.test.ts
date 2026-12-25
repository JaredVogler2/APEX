import { describe, expect, it } from 'vitest'
import Dexie from 'dexie'
import { ApexDB, CURRENT_SCHEMA_VERSION, SCHEMA_V1, SCHEMA_V2, SCHEMA_V7, SCHEMA_V8 } from './db'
import { PROFILE_ID, updateProfile } from './repositories/profile'
import { addBodyComp, listBodyComps } from './repositories/body'
import { migrateTables, previewImport } from './exportImport'
import { canonicalJson, sha256Hex } from './crypto'
import { testCtx, testDb } from '../test/fixtures'
import { SETTINGS } from './settings'

const oldFocus = {
  key: SETTINGS.goalFocus.key,
  updatedAt: 1_770_000_000_000,
  value: {
    title: 'Ignored legacy extra',
    region: 'abs',
    exerciseId: 'plank',
    lifts: ['squat', 'deadlift'],
    startedOn: '2026-02-04',
    reviewOn: '2026-03-04',
    reviewNote: 'Check consistent brace under load.',
  },
}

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
    expect(db.verno).toBe(CURRENT_SCHEMA_VERSION)
    expect((await db.settings.get('ui.theme'))?.value).toBe('dark')
    expect(await db.bodyMetrics.count()).toBe(1)
    expect(await db.templates.count()).toBe(0)
    db.close()
  })

  it('upgrades a frozen v2 database to v3: profiles gain heightCm, body composition works', async () => {
    const name = `apex-migration-${Math.random().toString(36).slice(2)}`
    const v2 = new Dexie(name)
    v2.version(1).stores(SCHEMA_V1)
    v2.version(2).stores(SCHEMA_V2)
    await v2.open()
    await v2.table('profiles').put({
      id: PROFILE_ID,
      createdAt: 1,
      updatedAt: 1,
      source: 'user',
      rev: 1,
      unitSystem: 'lb',
      experience: 'intermediate',
      trainingDaysPerWeek: 3,
      preferredDays: [],
      sessionMinutes: 50,
      dotsCategory: 'male',
      liftStandards: { benchPause: 'paused', squatDepth: 'competition', deadliftStyle: 'either', gear: 'raw', deadliftStrapsAllowed: false },
      onboardingCompletedAt: 1,
    })
    v2.close()

    const db = new ApexDB('real', name)
    await db.open()
    expect(db.verno).toBe(CURRENT_SCHEMA_VERSION)
    expect(await db.interventions.count()).toBe(0)
    expect(await db.programs.count()).toBe(0)
    const p = await db.profiles.get(PROFILE_ID)
    expect(p).toMatchObject({ heightCm: null, dotsCategory: 'male' })
    // The migrated record still validates on the next write.
    const ctx = testCtx(db)
    await expect(updateProfile(ctx, { heightCm: 180.34 })).resolves.toMatchObject({ heightCm: 180.34, rev: 2 })
    await addBodyComp(ctx, { bodyFatPct: 15.04, method: 'dexa', weight: { value: 200, unit: 'lb' }, muscle: null })
    const comps = await listBodyComps(db)
    expect(comps).toHaveLength(1)
    expect(comps[0]).toMatchObject({ bodyFatPct: 15, weightEntered: { value: 200, unit: 'lb' }, muscleMassKg: null })
    db.close()
  })

  it('imports a v2 export: adds the body composition table and profile height', () => {
    const out = migrateTables({ profiles: [{ id: 'profile', unitSystem: 'kg' }], templates: [] }, 2)
    expect(out.bodyComps).toEqual([])
    expect(out.profiles).toEqual([{ id: 'profile', unitSystem: 'kg', heightCm: null }])
    expect(out.interventions).toEqual([])
    expect(out.programs).toEqual([])
    // A current file keeps its height.
    expect(migrateTables({ profiles: [{ id: 'profile', heightCm: 170 }] }, 3).profiles).toEqual([{ id: 'profile', heightCm: 170 }])
  })

  it('imports a v1 export into the current schema', async () => {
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

  it('moves browser and backup v7 focuses to the same durable identity', async () => {
    const name = `apex-migration-v7-${Math.random().toString(36).slice(2)}`
    const v7 = new Dexie(name)
    v7.version(7).stores(SCHEMA_V7)
    await v7.open()
    await v7.table('settings').add(oldFocus)
    v7.close()

    const db = new ApexDB('real', name)
    await db.open()
    const [focus] = await db.trainingFocuses.toArray()
    expect(focus).toMatchObject({
      title: 'Core bracing',
      status: 'active',
      region: 'abs',
      exerciseId: 'plank',
      startedOn: '2026-02-04',
      reviewOn: '2026-03-04',
      lifts: ['squat', 'deadlift'],
      baseline: [],
      evidence: [],
      reviews: [],
    })
    expect(await db.settings.get(SETTINGS.goalFocus.key)).toBeUndefined()
    const migrated = migrateTables({ settings: [oldFocus] }, 7)
    expect(migrated.trainingFocuses).toEqual([{ ...focus, source: 'import' }])
    expect(migrated.settings).toEqual([])
    expect(db.slots.schema.indexes.some((i) => i.name === 'focusId')).toBe(true)
    db.close()
  })

  it('opens a frozen v8 database: plan changes start empty and existing records stay', async () => {
    const name = `apex-migration-v8-${Math.random().toString(36).slice(2)}`
    const v8 = new Dexie(name)
    v8.version(8).stores(SCHEMA_V8)
    await v8.open()
    await v8.table('settings').put({ key: 'ui.theme', value: 'dark', updatedAt: 1 })
    v8.close()

    const db = new ApexDB('real', name)
    await db.open()
    expect(db.verno).toBe(CURRENT_SCHEMA_VERSION)
    expect(await db.planEdits.count()).toBe(0)
    expect((await db.settings.get('ui.theme'))?.value).toBe('dark')
    expect(migrateTables({}, 8).planEdits).toEqual([])
    db.close()
  })
})

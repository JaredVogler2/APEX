/**
 * Lossless JSON export, CSV export, encrypted backups and validated, previewed, transactional
 * import. Imports never execute content: everything is parsed as JSON data, scanned for
 * prototype-pollution keys, migrated by pure functions and validated record by record. Any failure
 * leaves the database untouched (single transaction).
 */
import Dexie from 'dexie'
import { z } from 'zod'
import { fromKg, type MassUnit } from '../domain/units/mass'
import { CURRENT_SCHEMA_VERSION, DATA_TABLES, upgradeProfileV3, type ApexDB, type DataTable } from './db'
import { canonicalJson, decryptString, encryptString, sha256Hex, type Envelope } from './crypto'
import { RepoError, toRepoError, zodIssues } from './errors'
import { writeAudit, type RepoCtx } from './repo'
import { keepOneProgram } from './repositories/programs'
import { LEGACY_FOCUS_KEY, migrateLegacyTrainingFocus } from './trainingFocusMigration'
import {
  AuditEventSchema,
  BaselineSchema,
  BodyMetricSchema,
  BodyCompSchema,
  InterventionSchema,
  PlanEditSchema,
  ProgramSchema,
  CoachThreadSchema,
  CoachMessageSchema,
  CoachMemorySchema,
  ExperimentSchema,
  CustomExerciseSchema,
  EquipmentSchema,
  ExercisePrefSchema,
  GoalSchema,
  ProfileSchema,
  ReadinessSchema,
  RestrictionSchema,
  SessionSchema,
  SetLogSchema,
  SettingSchema,
  SlotSchema,
  SymptomSchema,
  TemplateSchema,
  TrainingFocusSchema,
} from './schema'
import type { BodyMetric, SetLog } from './records'

export const EXPORT_FORMAT = 'apex-export'
export const BACKUP_FORMAT = 'apex-encrypted-backup'
export const MAX_IMPORT_BYTES = 50 * 1024 * 1024
const MAX_RECORDS_PER_TABLE = 500_000

/** Setting keys that could ever hold secret material are never exported (defense in depth). */
const SECRET_KEY_RE = /secret|token|password|passphrase|credential|api[-_.]?key/i

export const TABLE_SCHEMAS: Record<DataTable, z.ZodType> = {
  profiles: ProfileSchema,
  goals: GoalSchema,
  baselines: BaselineSchema,
  exercises: CustomExerciseSchema,
  exercisePrefs: ExercisePrefSchema,
  equipment: EquipmentSchema,
  sessions: SessionSchema,
  slots: SlotSchema,
  sets: SetLogSchema,
  bodyMetrics: BodyMetricSchema,
  readiness: ReadinessSchema,
  symptoms: SymptomSchema,
  restrictions: RestrictionSchema,
  auditEvents: AuditEventSchema,
  settings: SettingSchema,
  templates: TemplateSchema,
  bodyComps: BodyCompSchema,
  interventions: InterventionSchema,
  programs: ProgramSchema,
  coachThreads: CoachThreadSchema,
  coachMessages: CoachMessageSchema,
  coachMemories: CoachMemorySchema,
  experiments: ExperimentSchema,
  trainingFocuses: TrainingFocusSchema,
  planEdits: PlanEditSchema,
}

const PRIMARY_KEY: Partial<Record<DataTable, string>> = { settings: 'key' }
const keyOf = (table: DataTable, rec: Record<string, unknown>): string =>
  String(rec[PRIMARY_KEY[table] ?? 'id'])

export interface ApexExport {
  format: typeof EXPORT_FORMAT
  formatVersion: 1
  schemaVersion: number
  appVersion: string
  exportedAt: number
  mode: 'real' | 'demo'
  counts: Partial<Record<DataTable, number>>
  tables: Partial<Record<DataTable, unknown[]>>
  checksum: string
}

const ExportEnvelopeSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  formatVersion: z.literal(1),
  schemaVersion: z.number().int().min(1).max(1000),
  appVersion: z.string().max(40),
  exportedAt: z.number().int().min(0).max(8_640_000_000_000_000),
  mode: z.enum(['real', 'demo']),
  counts: z.record(z.string(), z.number().int().min(0)),
  tables: z.record(z.string(), z.array(z.unknown()).max(MAX_RECORDS_PER_TABLE)),
  checksum: z.string().regex(/^[0-9a-f]{64}$/),
})

export async function buildExport(
  db: ApexDB,
  appVersion: string,
  now = Date.now(),
): Promise<ApexExport> {
  const tables: Partial<Record<DataTable, unknown[]>> = {}
  const counts: Partial<Record<DataTable, number>> = {}
  await db.transaction(
    'r',
    DATA_TABLES.map((t) => db.table(t)),
    async () => {
      for (const t of DATA_TABLES) {
        let rows = (await db.table(t).toArray()) as Record<string, unknown>[]
        if (t === 'settings') rows = rows.filter((r) => !SECRET_KEY_RE.test(String(r['key'])))
        tables[t] = rows
        counts[t] = rows.length
      }
    },
  )
  const checksum = await sha256Hex(canonicalJson(tables))
  return {
    format: EXPORT_FORMAT,
    formatVersion: 1,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    appVersion,
    exportedAt: now,
    mode: db.mode,
    counts,
    tables,
    checksum,
  }
}

export async function buildEncryptedBackup(
  db: ApexDB,
  appVersion: string,
  passphrase: string,
  iterations?: number,
): Promise<Envelope> {
  const data = await buildExport(db, appVersion)
  return encryptString(JSON.stringify(data), passphrase, {
    format: BACKUP_FORMAT,
    ...(iterations ? { iterations } : {}),
  })
}

// ---------------------------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------------------------

/** Escapes a CSV cell and neutralizes spreadsheet formula injection (=, +, -, @, tab, CR). */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return ''
  let s = String(v)
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`
  return s
}

export function setsToCsv(
  sets: SetLog[],
  exerciseName: (id: string) => string,
  unit: MassUnit,
): string {
  const header = [
    'local_date',
    'completed_at_utc',
    'time_zone',
    'session_id',
    'exercise_id',
    'exercise',
    'set_type',
    'side',
    'load_convention',
    `load_${unit}`,
    'load_kg',
    'entered_value',
    'entered_unit',
    'assistance_kg',
    'reps',
    'duration_sec',
    'duration_measured',
    'rir',
    'rpe',
    'completed',
    'failed_reps',
    'verification',
    'note',
  ]
  const rows = sets
    .filter((s) => s.deletedAt === null)
    .sort((a, b) => a.completedAt - b.completedAt)
    .map((s) => [
      s.localDate,
      new Date(s.completedAt).toISOString(),
      s.tz,
      s.sessionId,
      s.exerciseId,
      exerciseName(s.exerciseId),
      s.setType,
      s.side,
      s.loadConvention,
      s.loadKg === null ? '' : Math.round(fromKg(s.loadKg, unit) * 100) / 100,
      s.loadKg ?? '',
      s.entered?.value ?? '',
      s.entered?.unit ?? '',
      s.assistanceKg ?? '',
      s.reps ?? '',
      s.durationSec ?? '',
      s.durationMeasured,
      s.rir ?? '',
      s.rpe ?? '',
      s.completed,
      s.failedReps ?? '',
      s.verification,
      s.note ?? '',
    ])
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

export function bodyMassToCsv(rows: BodyMetric[]): string {
  const header = [
    'local_date',
    'measured_at_utc',
    'time_zone',
    'mass_kg',
    'entered_value',
    'entered_unit',
    'context',
    'note',
  ]
  const body = rows
    .filter((r) => r.deletedAt === null)
    .sort((a, b) => a.measuredAt - b.measuredAt)
    .map((r) => [
      r.localDate,
      new Date(r.measuredAt).toISOString(),
      r.tz,
      r.valueKg,
      r.entered.value,
      r.entered.unit,
      r.context ?? '',
      r.note ?? '',
    ])
  return [header, ...body].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

// ---------------------------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------------------------

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

/** Throws if any object key could be used for prototype pollution. Iterative to avoid deep recursion. */
export function assertNoForbiddenKeys(root: unknown, maxDepth = 32): void {
  const stack: { v: unknown; d: number }[] = [{ v: root, d: 0 }]
  while (stack.length) {
    const { v, d } = stack.pop()!
    if (v === null || typeof v !== 'object') continue
    if (d > maxDepth) throw new RepoError('validation', 'File structure is nested too deeply.')
    for (const k of Object.keys(v as object)) {
      if (FORBIDDEN_KEYS.has(k))
        throw new RepoError('validation', 'File contains forbidden keys and was rejected.')
      stack.push({ v: (v as Record<string, unknown>)[k], d: d + 1 })
    }
  }
}

/** Pure schema migrations applied to imported tables (file version → current). */
export function migrateTables(
  tables: Partial<Record<DataTable, unknown[]>>,
  fromVersion: number,
  fileMode: 'real' | 'demo' = 'real',
): Partial<Record<DataTable, unknown[]>> {
  if (fromVersion > CURRENT_SCHEMA_VERSION) {
    throw new RepoError(
      'validation',
      'This file was made by a newer version of APEX. Update the app, then import again.',
    )
  }
  const out = { ...tables }
  // v1 → v2: templates table added (absent in v1 files → empty).
  if (fromVersion < 2 && !out.templates) out.templates = []
  // v2 → v3: body-composition table added; profiles gain heightCm (null).
  if (fromVersion < 3) {
    if (!out.bodyComps) out.bodyComps = []
    if (out.profiles)
      out.profiles = out.profiles.map((p) =>
        p && typeof p === 'object' && !Array.isArray(p) ? upgradeProfileV3(p as Record<string, unknown>) : p,
      )
  }
  // v3 → v4: interventions table added.
  if (fromVersion < 4 && !out.interventions) out.interventions = []
  // v4 → v5: programs table added.
  if (fromVersion < 5 && !out.programs) out.programs = []
  // v5 → v6: coach conversations and memory added.
  if (fromVersion < 6) {
    if (!out.coachThreads) out.coachThreads = []
    if (!out.coachMessages) out.coachMessages = []
    if (!out.coachMemories) out.coachMemories = []
  }
  // v6 → v7: experiments table added.
  if (fromVersion < 7 && !out.experiments) out.experiments = []
  if (fromVersion < 8) {
    const oldFocus = out.settings?.find((row) => SettingSchema.safeParse(row).data?.key === LEGACY_FOCUS_KEY)
    const focus = migrateLegacyTrainingFocus(oldFocus, fileMode === 'demo' ? 'demo' : 'import')
    if (!out.trainingFocuses) out.trainingFocuses = focus ? [focus] : []
    if (out.settings) out.settings = out.settings.filter((row) => row !== oldFocus)
  }
  // v8 → v9: plan changes added.
  if (fromVersion < 9 && !out.planEdits) out.planEdits = []
  return out
}

export interface TablePreview {
  table: DataTable
  incoming: number
  added: number
  identical: number
  updated: number
  keptExisting: number
  localOnly: number
  localChecksum: string | null
}

export interface ImportPreview {
  ok: true
  complete: boolean
  fileMode: 'real' | 'demo'
  exportedAt: number
  appVersion: string
  schemaVersion: number
  tables: TablePreview[]
  totals: {
    incoming: number
    added: number
    updated: number
    identical: number
    keptExisting: number
    localOnly: number
  }
  /** Records grouped by table, validated and migrated, ready to apply. */
  readonly records: Partial<Record<DataTable, Record<string, unknown>[]>>
}

export type ParsedFile =
  { kind: 'export'; data: unknown } | { kind: 'encrypted'; envelope: unknown }

export function parseImportText(text: string): ParsedFile {
  if (text.length > MAX_IMPORT_BYTES)
    throw new RepoError('validation', 'File is larger than 50 MB.')
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new RepoError('validation', 'File is not valid JSON.')
  }
  assertNoForbiddenKeys(data)
  const format = (data as { format?: unknown } | null)?.format
  if (format === BACKUP_FORMAT) return { kind: 'encrypted', envelope: data }
  if (format === EXPORT_FORMAT) return { kind: 'export', data }
  throw new RepoError('validation', 'This is not an APEX export or backup file.')
}

export async function decryptBackup(envelope: unknown, passphrase: string): Promise<unknown> {
  const text = await decryptString(envelope, passphrase, BACKUP_FORMAT)
  const data: unknown = JSON.parse(text)
  assertNoForbiddenKeys(data)
  return data
}

function updatedAtOf(r: Record<string, unknown>): number {
  const u = r['updatedAt']
  return typeof u === 'number' ? u : 0
}

/** Validates an export object and computes what an import would change. Never writes. */
export async function previewImport(db: ApexDB, data: unknown): Promise<ImportPreview> {
  const env = ExportEnvelopeSchema.safeParse(data)
  if (!env.success)
    throw new RepoError('validation', 'The file header is invalid.', zodIssues(env.error))
  const e = env.data
  const tablesRaw = e.tables as Partial<Record<string, unknown[]>>
  for (const name of Object.keys(tablesRaw)) {
    if (!(DATA_TABLES as readonly string[]).includes(name))
      throw new RepoError('validation', `Unknown table "${name.slice(0, 40)}" in file.`)
  }
  for (const name of new Set([...Object.keys(tablesRaw), ...Object.keys(e.counts)])) {
    if (tablesRaw[name]?.length !== e.counts[name])
      throw new RepoError('validation', 'The record counts do not match the contents of this backup.')
  }
  const checksum = await sha256Hex(canonicalJson(tablesRaw))
  if (checksum !== e.checksum)
    throw new RepoError('validation', 'Checksum mismatch: the file is damaged or was modified.')

  const migrated = migrateTables(
    tablesRaw as Partial<Record<DataTable, unknown[]>>,
    e.schemaVersion,
    e.mode,
  )
  const records: Partial<Record<DataTable, Record<string, unknown>[]>> = {}
  const previews: TablePreview[] = []
  for (const table of DATA_TABLES) {
    const rows = migrated[table] ?? []
    const schema = TABLE_SCHEMAS[table]
    const valid: Record<string, unknown>[] = []
    const seen = new Set<string>()
    for (let i = 0; i < rows.length; i++) {
      const r = schema.safeParse(rows[i])
      if (!r.success) {
        throw new RepoError(
          'validation',
          `Invalid record in "${table}" (row ${i + 1}). Nothing was imported.`,
          zodIssues(r.error),
        )
      }
      const rec = r.data as Record<string, unknown>
      if (table === 'settings' && SECRET_KEY_RE.test(String(rec['key']))) continue
      const k = keyOf(table, rec)
      if (seen.has(k))
        throw new RepoError('validation', `The file contains duplicate records in "${table}".`)
      seen.add(k)
      valid.push(rec)
    }
    let added = 0
    let identical = 0
    let updated = 0
    let keptExisting = 0
    // Primary-key order is stable across reads. A replace must still match the data reviewed here.
    const local = await db.table(table).toArray() as Record<string, unknown>[]
    const localChecksum = local.length ? await sha256Hex(canonicalJson(local)) : null
    const existing = new Map(local.map((row) => [keyOf(table, row), row]))
    valid.forEach((rec) => {
      const cur = existing.get(keyOf(table, rec))
      if (!cur) added++
      else if (canonicalJson(cur) === canonicalJson(rec)) identical++
      else if (updatedAtOf(rec) > updatedAtOf(cur)) updated++
      else keptExisting++
    })
    records[table] = valid
    const localOnly = local.length - (valid.length - added)
    previews.push({ table, incoming: valid.length, added, identical, updated, keptExisting, localOnly, localChecksum })
  }
  const totals = previews.reduce(
    (acc, p) => ({
      incoming: acc.incoming + p.incoming,
      added: acc.added + p.added,
      updated: acc.updated + p.updated,
      identical: acc.identical + p.identical,
      keptExisting: acc.keptExisting + p.keptExisting,
      localOnly: acc.localOnly + p.localOnly,
    }),
    { incoming: 0, added: 0, updated: 0, identical: 0, keptExisting: 0, localOnly: 0 },
  )
  return {
    ok: true,
    complete: DATA_TABLES.every((table) => Array.isArray(migrated[table])),
    fileMode: e.mode,
    exportedAt: e.exportedAt,
    appVersion: e.appVersion,
    schemaVersion: e.schemaVersion,
    tables: previews,
    totals,
    records,
  }
}

export type ImportStrategy = 'merge' | 'replace'

/**
 * Applies a preview in one transaction. merge: add new, overwrite only when the incoming record is
 * newer (updatedAt), skip identical; replace: clear every data table first. Sets are also
 * deduplicated by their idempotency key (opId). Demo and personal records remain in separate databases.
 */
export async function applyImport(
  ctx: RepoCtx,
  preview: ImportPreview,
  strategy: ImportStrategy,
): Promise<{ written: number; plan: string | null }> {
  const { db } = ctx
  if (preview.fileMode !== db.mode) {
    throw new RepoError(
      'state',
      preview.fileMode === 'demo'
        ? 'Switch to demo mode to restore this demo backup.'
        : 'Exit demo mode to restore your personal backup.',
    )
  }
  if (strategy === 'replace' && !preview.complete)
    throw new RepoError('validation', 'This backup contains only some tables. Choose Merge to restore its records.')
  let written = 0
  // Named when both sides had a weekly plan, so the athlete knows which one goes on.
  let plan: string | null = null
  try {
    await db.transaction(
      'rw',
      DATA_TABLES.map((t) => db.table(t)),
      async () => {
        if (strategy === 'replace') {
          for (const { table, localChecksum } of preview.tables) {
            const local = await db.table(table).toArray()
            const checksum = local.length ? await Dexie.waitFor(sha256Hex(canonicalJson(local))) : null
            if (checksum !== localChecksum)
              throw new RepoError('conflict', 'Your local records changed during review. Choose the file again to review those changes.')
            await db.table(table).clear()
          }
        }
        for (const table of DATA_TABLES) {
          const rows = preview.records[table] ?? []
          if (!rows.length) continue
          if (strategy === 'replace') {
            await db.table(table).bulkAdd(rows)
            written += rows.length
            continue
          }
          const existing = await db.table(table).bulkGet(rows.map((r) => keyOf(table, r)))
          const toPut: Record<string, unknown>[] = []
          rows.forEach((rec, i) => {
            const cur = existing[i] as Record<string, unknown> | undefined
            if (
              !cur ||
              (canonicalJson(cur) !== canonicalJson(rec) && updatedAtOf(rec) > updatedAtOf(cur))
            )
              toPut.push(rec)
          })
          if (table === 'sets' && toPut.length) {
            // Skip sets whose opId already exists under another id (same logged action twice).
            const opIds = await db.sets
              .where('opId')
              .anyOf(toPut.map((r) => String(r['opId'])))
              .toArray()
            const taken = new Map(opIds.map((s) => [s.opId, s.id]))
            for (let i = toPut.length - 1; i >= 0; i--) {
              const r = toPut[i]!
              const owner = taken.get(String(r['opId']))
              if (owner && owner !== r['id']) toPut.splice(i, 1)
            }
          }
          if (toPut.length) await db.table(table).bulkPut(toPut)
          written += toPut.length
        }
        const activeSessions = await db.sessions.where('status').equals('in-progress').filter((s) => s.deletedAt === null).count()
        if (activeSessions > 1)
          throw new RepoError('state', 'This import would leave two workouts in progress. Finish the current workout and try again.')
        const openFocuses = await db.trainingFocuses.where('status').anyOf(['active', 'paused']).count()
        if (openFocuses > 1)
          throw new RepoError('state', 'This import would leave two training focuses open. Close your active focus before merging.')
        plan = (await keepOneProgram(ctx))?.name ?? null
        await writeAudit(ctx, {
          entity: 'database',
          entityId: db.name,
          action: 'import',
          actor: 'import',
          summary: `Imported ${written} records (${strategy}) from export of ${new Date(preview.exportedAt).toISOString().slice(0, 10)}`,
        })
      },
    )
  } catch (e) {
    throw toRepoError(e)
  }
  return { written, plan }
}

/** Deletes every training record in the current database (keeps nothing). */
export async function clearAllTables(ctx: RepoCtx): Promise<void> {
  await ctx.db.transaction(
    'rw',
    DATA_TABLES.map((t) => ctx.db.table(t)),
    async () => {
      for (const t of DATA_TABLES) await ctx.db.table(t).clear()
    },
  )
}

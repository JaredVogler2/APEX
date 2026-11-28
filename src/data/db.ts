/**
 * Dexie database definition and connection management.
 *
 * Two physically separate databases share this schema: `apex` (real data) and `apex-demo`
 * (labelled demonstration data). Credentials never live here (see ai/vault.ts → `apex-vault`).
 *
 * Migration rules: never edit a published version's stores; add a new version with an explicit
 * upgrade function and a test that opens a frozen fixture of the previous version.
 */
import Dexie, { type EntityTable, type Table } from 'dexie'
import type {
  AuditEvent,
  Baseline,
  BodyMetric,
  CustomExercise,
  Equipment,
  ExercisePref,
  Goal,
  Profile,
  Readiness,
  Restriction,
  SessionRecord,
  SetLog,
  Setting,
  Slot,
  Symptom,
  Template,
} from './records'

export type DbMode = 'real' | 'demo'
export const DB_NAMES: Record<DbMode, string> = { real: 'apex', demo: 'apex-demo' }

/** Stores per schema version. Index changes only; data changes go in upgrade functions. */
export const SCHEMA_V1 = {
  profiles: 'id',
  goals: 'id, status',
  baselines: 'id, liftGroup',
  exercises: 'id, name',
  exercisePrefs: 'id',
  equipment: 'id, kind',
  sessions: 'id, status, startedAt, localDate',
  slots: 'id, sessionId, [sessionId+order]',
  sets: 'id, sessionId, slotId, exerciseId, completedAt, localDate, &opId',
  bodyMetrics: 'id, measuredAt, localDate',
  readiness: 'id, at, sessionId',
  symptoms: 'id, at, region',
  restrictions: 'id',
  auditEvents: 'id, at, [entity+entityId]',
  settings: 'key',
} as const

/** v2 (stage 03): saved workout templates. Additive; no data transformation needed. */
export const SCHEMA_V2 = { ...SCHEMA_V1, templates: 'id, name' } as const

export const CURRENT_SCHEMA_VERSION = 2

export class ApexDB extends Dexie {
  profiles!: EntityTable<Profile, 'id'>
  goals!: EntityTable<Goal, 'id'>
  baselines!: EntityTable<Baseline, 'id'>
  exercises!: EntityTable<CustomExercise, 'id'>
  exercisePrefs!: EntityTable<ExercisePref, 'id'>
  equipment!: EntityTable<Equipment, 'id'>
  sessions!: EntityTable<SessionRecord, 'id'>
  slots!: EntityTable<Slot, 'id'>
  sets!: EntityTable<SetLog, 'id'>
  bodyMetrics!: EntityTable<BodyMetric, 'id'>
  readiness!: EntityTable<Readiness, 'id'>
  symptoms!: EntityTable<Symptom, 'id'>
  restrictions!: EntityTable<Restriction, 'id'>
  auditEvents!: EntityTable<AuditEvent, 'id'>
  settings!: Table<Setting, string>
  templates!: EntityTable<Template, 'id'>

  readonly mode: DbMode

  constructor(mode: DbMode, name: string = DB_NAMES[mode]) {
    super(name)
    this.mode = mode
    this.version(1).stores(SCHEMA_V1)
    this.version(2).stores(SCHEMA_V2)
  }
}

/** Tables that hold user training data (exported, cleared by "delete all"). */
export const DATA_TABLES = [
  'profiles',
  'goals',
  'baselines',
  'exercises',
  'exercisePrefs',
  'equipment',
  'sessions',
  'slots',
  'sets',
  'bodyMetrics',
  'readiness',
  'symptoms',
  'restrictions',
  'auditEvents',
  'settings',
  'templates',
] as const
export type DataTable = (typeof DATA_TABLES)[number]

export function openDb(mode: DbMode, name?: string): ApexDB {
  return new ApexDB(mode, name)
}

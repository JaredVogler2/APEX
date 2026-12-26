/**
 * Dexie database definition and connection management.
 *
 * Two physically separate databases share this schema: `apex` (real data) and `apex-demo`
 * (labelled demonstration data). Credentials never live here (see ai/store.ts → `apex-ai`).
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
  BodyComp,
  Intervention,
  Program,
  PlanEditRecord,
  CoachThread,
  CoachMessage,
  CoachMemory,
  Experiment,
  TrainingFocus,
} from './records'
import { LEGACY_FOCUS_KEY, migrateLegacyTrainingFocus } from './trainingFocusMigration'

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

/** v3: body-composition entries; profiles gain `heightCm` (null until entered). */
export const SCHEMA_V3 = { ...SCHEMA_V2, bodyComps: 'id, measuredAt, localDate' } as const

/** v4 (stage 06): plateau interventions and planned deloads. Additive. */
export const SCHEMA_V4 = { ...SCHEMA_V3, interventions: 'id, liftKey, status, startedOn' } as const

/** v5 (stage 07): versioned weekly programs. Additive. */
export const SCHEMA_V5 = { ...SCHEMA_V4, programs: 'id, status, startedOn' } as const

/** v6 (stage 09): coach conversations and athlete-controlled memory. Additive. */
export const SCHEMA_V6 = {
  ...SCHEMA_V5,
  coachThreads: 'id, updatedAt',
  coachMessages: 'id, threadId, createdAt',
  coachMemories: 'id, updatedAt',
} as const

export const SCHEMA_V7 = {
  ...SCHEMA_V6,
  experiments: 'id, status, liftKey, startedOn, updatedAt',
} as const

/** v8 persists training focus history and indexes planned exercise assignments. */
export const SCHEMA_V8 = {
  ...SCHEMA_V7,
  slots: 'id, sessionId, [sessionId+order], focusId',
  trainingFocuses: 'id, status, startedOn, updatedAt',
} as const

/** v9: changes to the weekly plan. Additive. */
export const SCHEMA_V9 = { ...SCHEMA_V8, planEdits: 'id, status, startedOn' } as const

export const CURRENT_SCHEMA_VERSION = 9

/** v2 → v3 data change, shared by the IndexedDB upgrade and file import. */
export function upgradeProfileV3<T extends Record<string, unknown>>(p: T): T & { heightCm: number | null } {
  return 'heightCm' in p && (typeof p.heightCm === 'number' || p.heightCm === null) ? (p as T & { heightCm: number | null }) : { ...p, heightCm: null }
}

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
  bodyComps!: EntityTable<BodyComp, 'id'>
  interventions!: EntityTable<Intervention, 'id'>
  programs!: EntityTable<Program, 'id'>
  coachThreads!: EntityTable<CoachThread, 'id'>
  coachMessages!: EntityTable<CoachMessage, 'id'>
  coachMemories!: EntityTable<CoachMemory, 'id'>
  experiments!: EntityTable<Experiment, 'id'>
  trainingFocuses!: EntityTable<TrainingFocus, 'id'>
  planEdits!: EntityTable<PlanEditRecord, 'id'>

  readonly mode: DbMode

  constructor(mode: DbMode, name: string = DB_NAMES[mode]) {
    super(name)
    this.mode = mode
    this.version(1).stores(SCHEMA_V1)
    this.version(2).stores(SCHEMA_V2)
    this.version(3)
      .stores(SCHEMA_V3)
      .upgrade(async (tx) => {
        await tx
          .table('profiles')
          .toCollection()
          .modify((p: Record<string, unknown>) => {
            if (!('heightCm' in p)) p.heightCm = null
          })
      })
    this.version(4).stores(SCHEMA_V4)
    this.version(5).stores(SCHEMA_V5)
    this.version(6).stores(SCHEMA_V6)
    this.version(7).stores(SCHEMA_V7)
    this.version(8).stores(SCHEMA_V8).upgrade(async (transaction) => {
      const settings = transaction.table('settings')
      const focus = migrateLegacyTrainingFocus(
        await settings.get(LEGACY_FOCUS_KEY),
        mode === 'demo' ? 'demo' : 'system',
      )
      if (focus) await transaction.table('trainingFocuses').put(focus)
      await settings.delete(LEGACY_FOCUS_KEY)
    })
    this.version(9).stores(SCHEMA_V9)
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
  'bodyComps',
  'interventions',
  'programs',
  'coachThreads',
  'coachMessages',
  'coachMemories',
  'experiments',
  'trainingFocuses',
  'planEdits',
] as const
export type DataTable = (typeof DATA_TABLES)[number]

export function openDb(mode: DbMode, name?: string): ApexDB {
  const db = new ApexDB(mode, name)
  if (mode === 'demo') {
    db.on('ready', async (readyDb) => {
      const { seedDemoBraceObservations } = await import('./demo')
      await seedDemoBraceObservations(readyDb as ApexDB)
    })
  }
  return db
}

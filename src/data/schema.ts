/**
 * Runtime schemas for every persisted record. These are the trust boundary for writes, imports and
 * AI tool payloads. Types are inferred from the schemas so code and validation cannot drift.
 * See docs/DATA_DICTIONARY.md for semantics.
 */
import { z } from 'zod'
import { BODY_REGIONS } from '../domain/body/muscleBalance'
import { REGION_IDS, TISSUE_IDS } from '../domain/body/regions'
import { MOVEMENT_PATTERNS, MUSCLE_IDS } from '../domain/catalog/types'
import { ID_RE } from '../domain/ids/ids'
import { EDIT_KINDS, EDIT_PURPOSES, EDIT_SOURCES } from '../domain/planner/edits'
import { PLAN_METRICS, PLAN_VERDICTS } from '../domain/planner/editReview'
import { isLocalDate } from '../domain/time/time'

export const IdSchema = z.string().regex(ID_RE, 'invalid id')
export const EpochSchema = z.number().int().min(0).max(8.64e15)
export const LocalDateSchema = z.string().refine(isLocalDate, 'invalid local date (YYYY-MM-DD)')
export const TzSchema = z.string().min(1).max(64)
export const ShortText = z.string().max(200)
export const LongText = z.string().max(4000)

export const SourceSchema = z.enum([
  'user',
  'baseline',
  'import',
  'demo',
  'planner',
  'coach-proposal',
  'system',
])
export type Source = z.infer<typeof SourceSchema>

export const MassUnitSchema = z.enum(['kg', 'lb'])
export const EnteredMassSchema = z.object({
  value: z.number().min(0).max(5000),
  unit: MassUnitSchema,
})
/** Upper bound protects against unit-confusion typos (e.g. 2250 instead of 225). */
export const MassKgSchema = z.number().min(0).max(1500)

const meta = {
  id: IdSchema,
  createdAt: EpochSchema,
  updatedAt: EpochSchema,
  source: SourceSchema,
  rev: z.number().int().min(1),
}
const soft = { deletedAt: EpochSchema.nullable() }
const eventTime = { tz: TzSchema, localDate: LocalDateSchema }

export const LiftGroupSchema = z.enum(['squat', 'bench', 'deadlift'])
export type LiftGroup = z.infer<typeof LiftGroupSchema>

export const LiftStandardsSchema = z.object({
  benchPause: z.enum(['paused', 'touch-and-go']),
  squatDepth: z.enum(['competition', 'parallel', 'unspecified']),
  deadliftStyle: z.enum(['conventional', 'sumo', 'either']),
  gear: z.enum(['raw', 'wraps', 'equipped']),
  deadliftStrapsAllowed: z.boolean(),
})
export type LiftStandards = z.infer<typeof LiftStandardsSchema>

/** Standard snapshot recorded on a set; only fields relevant to the lift are present. */
export const SetStandardSchema = z.object({
  pause: z.enum(['paused', 'touch-and-go']).optional(),
  depth: z.enum(['competition', 'parallel', 'unspecified']).optional(),
  gear: z.enum(['raw', 'wraps', 'equipped']).optional(),
  straps: z.boolean().optional(),
})
export type SetStandard = z.infer<typeof SetStandardSchema>

export const ExperienceSchema = z.enum(['new', 'novice', 'intermediate', 'advanced', 'unknown'])

export const ProfileSchema = z.object({
  ...meta,
  displayName: ShortText.optional(),
  unitSystem: MassUnitSchema,
  experience: ExperienceSchema,
  trainingDaysPerWeek: z.number().int().min(1).max(7).nullable(),
  preferredDays: z.array(z.number().int().min(0).max(6)).max(7),
  sessionMinutes: z.number().int().min(10).max(180),
  dotsCategory: z.enum(['male', 'female']).nullable(),
  /** Standing height (cm), used for FFMI. Null until the athlete enters it (v3). */
  heightCm: z.number().min(120).max(230).nullable(),
  liftStandards: LiftStandardsSchema,
  limitationsNote: LongText.optional(),
  onboardingCompletedAt: EpochSchema.nullable(),
})
export type Profile = z.infer<typeof ProfileSchema>

const goalMeta = {
  ...meta,
  ...soft,
  title: ShortText,
  status: z.enum(['active', 'achieved', 'archived']),
  priority: z.number().int().min(0).max(100),
  /** The day to reach it by, if the athlete set one. */
  targetDate: LocalDateSchema.nullable(),
}
/** A weight to lift. Reached only by a real, confirmed single. */
export const StrengthGoalSchema = z.object({
  ...goalMeta,
  kind: z.enum(['total', 'lift', 'bodyweight']),
  lifts: z.array(LiftGroupSchema).max(3),
  targetKg: MassKgSchema.max(2000),
  entered: EnteredMassSchema,
  rule: z.literal('actual-single'),
  window: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('rolling-days'), days: z.number().int().min(1).max(3650) }),
    z.object({ kind: z.literal('same-day') }),
  ]),
  minVerification: z.enum(['none', 'self-confirmed', 'witnessed', 'video']),
  includeBaselines: z.boolean(),
  independent: z.boolean(),
})
export type StrengthGoalRecord = z.infer<typeof StrengthGoalSchema>

/** Weekly habits. They raise a target in the plan and are judged week by week. */
export const MuscleGoalSchema = z.object({ ...goalMeta, kind: z.literal('muscle'), region: z.enum(BODY_REGIONS), setsPerWeek: z.number().int().min(2).max(30) })
export const TendonGoalSchema = z.object({ ...goalMeta, kind: z.literal('tendon'), lift: LiftGroupSchema, daysPerWeek: z.number().int().min(1).max(3) })
export const ConsistencyGoalSchema = z.object({ ...goalMeta, kind: z.literal('consistency'), daysPerWeek: z.number().int().min(1).max(7) })

export const GoalSchema = z.discriminatedUnion('kind', [StrengthGoalSchema, MuscleGoalSchema, TendonGoalSchema, ConsistencyGoalSchema])
export type Goal = z.infer<typeof GoalSchema>
export const isStrengthGoal = (g: Goal): g is StrengthGoalRecord => g.kind === 'total' || g.kind === 'lift' || g.kind === 'bodyweight'

export const BaselineSchema = z.object({
  ...meta,
  ...soft,
  liftGroup: LiftGroupSchema,
  exerciseId: IdSchema,
  loadKg: MassKgSchema,
  entered: EnteredMassSchema,
  reps: z.number().int().min(1).max(30),
  rir: z.number().min(0).max(10).nullable(),
  performedOn: LocalDateSchema.nullable(),
  standard: SetStandardSchema,
  note: LongText.optional(),
})
export type Baseline = z.infer<typeof BaselineSchema>

export const ExercisePrefSchema = z.object({
  id: IdSchema, // = exerciseId
  favorite: z.boolean(),
  hidden: z.boolean(),
  note: LongText.optional(),
  lastUsedAt: EpochSchema.nullable(),
  updatedAt: EpochSchema,
})
export type ExercisePref = z.infer<typeof ExercisePrefSchema>

export const EquipmentKindSchema = z.enum([
  'barbell',
  'plates',
  'dumbbells',
  'kettlebells',
  'machine-selectorized',
  'machine-plate-loaded',
  'cable',
  'bench',
  'rack',
  'band',
  'bodyweight-station',
  'smith',
  'trap-bar',
  'ez-bar',
  'landmine',
  'other',
])
export type EquipmentKind = z.infer<typeof EquipmentKindSchema>

export const PlateSchema = z.object({
  weight: z.number().positive().max(100),
  pairs: z.number().int().min(0).max(40),
})

export const EquipmentSchema = z.object({
  ...meta,
  ...soft,
  kind: EquipmentKindSchema,
  name: ShortText.min(1),
  unit: MassUnitSchema,
  available: z.boolean(),
  location: ShortText.optional(),
  barWeight: z.number().min(0).max(100).optional(),
  collarsWeight: z.number().min(0).max(10).optional(),
  plates: z.array(PlateSchema).max(20).optional(),
  dumbbells: z.array(z.number().positive().max(200)).max(120).optional(),
  stack: z
    .object({
      min: z.number().min(0),
      max: z.number().positive().max(1000),
      step: z.number().positive().max(100),
    })
    .optional(),
  cableRatio: z.string().max(20).optional(),
  brand: ShortText.optional(),
  model: ShortText.optional(),
  settings: z.record(z.string().max(40), z.string().max(80)).optional(),
  smallestIncrement: z.number().positive().max(50).optional(),
})
export type Equipment = z.infer<typeof EquipmentSchema>

export const SetTypeSchema = z.enum([
  'warmup',
  'working',
  'top',
  'backoff',
  'amrap',
  'drop',
  'timed',
])
export type SetType = z.infer<typeof SetTypeSchema>
export const SideSchema = z.enum(['both', 'left', 'right'])
export type Side = z.infer<typeof SideSchema>
export const LoadConventionSchema = z.enum([
  'total',
  'per-hand',
  'stack',
  'plate-loaded',
  'assistance',
  'bodyweight-plus',
  'band',
  'none',
])
export type LoadConvention = z.infer<typeof LoadConventionSchema>

export const TempoSchema = z.object({
  ecc: z.number().min(0).max(30),
  pauseBottom: z.number().min(0).max(30),
  con: z.number().min(0).max(30),
  pauseTop: z.number().min(0).max(30),
})
export type Tempo = z.infer<typeof TempoSchema>

export const PlannedSetSchema = z.object({
  setType: SetTypeSchema,
  targetReps: z.number().int().min(0).max(100).nullable(),
  targetRepsMax: z.number().int().min(0).max(100).nullable(),
  targetLoadKg: MassKgSchema.nullable(),
  targetRir: z.number().min(0).max(10).nullable(),
  targetDurationSec: z.number().int().min(1).max(600).nullable(),
  restSec: z.number().int().min(0).max(900),
  tempo: TempoSchema.nullable(),
  side: SideSchema,
  note: ShortText.optional(),
})
export type PlannedSet = z.infer<typeof PlannedSetSchema>

export const RestTimerSchema = z.object({
  startedAt: EpochSchema,
  durationSec: z.number().int().min(0).max(1800),
  deadlineAt: EpochSchema,
  afterSetId: IdSchema.nullable(),
})
export type RestTimer = z.infer<typeof RestTimerSchema>

export const SessionSchema = z.object({
  ...meta,
  ...soft,
  ...eventTime,
  status: z.enum(['in-progress', 'completed', 'abandoned']),
  kind: z.enum(['freeform', 'repeat', 'template', 'generated']),
  /** A paper log has a session duration and row order, but no measured per-set timestamps. */
  paper: z.literal(true).optional(),
  title: ShortText,
  programId: IdSchema.nullable(),
  /** Day of the weekly plan (for example "A"), so the plan can continue from it. */
  dayKey: z.string().max(40).nullable().optional(),
  planEstimateSec: z.number().int().min(0).max(36000).nullable(),
  startedAt: EpochSchema,
  endedAt: EpochSchema.nullable(),
  timeBudgetMin: z.number().int().min(5).max(240),
  /** How long this athlete's workouts take compared with the time model, when it was planned that way. */
  pace: z.number().min(0.5).max(2.5).optional(),
  pauses: z.array(z.object({ start: EpochSchema, end: EpochSchema.nullable() })).max(200),
  restTimer: RestTimerSchema.nullable(),
  activeSlotId: IdSchema.nullable(),
  endReason: z.enum(['completed', 'time', 'fatigue', 'pain', 'equipment', 'other']).nullable(),
  notes: LongText.optional(),
  nextSessionNote: LongText.optional(),
  readinessId: IdSchema.nullable(),
})
export type Session = z.infer<typeof SessionSchema>

/** What the planner knows about an exercise, so a running workout is trimmed in the same order. */
const fitFields = {
  /** 1 = main lift … 4 = tendon work. */
  priority: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
  /** Tendon work the week still needs. */
  due: z.boolean().optional(),
  /** Picked by the athlete for this workout. */
  chosen: z.boolean().optional(),
}

export const SlotSchema = z.object({
  ...meta,
  ...soft,
  sessionId: IdSchema,
  order: z.number().int().min(0).max(1000),
  exerciseId: IdSchema,
  equipmentId: IdSchema.nullable(),
  role: z.enum(['main', 'secondary', 'accessory', 'resilience']),
  prescription: z.array(PlannedSetSchema).max(40),
  status: z.enum(['pending', 'active', 'done', 'skipped']),
  skipReason: z
    .enum(['time', 'equipment-busy', 'equipment-missing', 'pain', 'fatigue', 'preference', 'other'])
    .nullable(),
  substitutedFrom: IdSchema.nullable(),
  supersetGroup: z.string().max(8).nullable(),
  addedMidSession: z.boolean(),
  rationale: ShortText.optional(),
  /** The day of the workout its planned weight comes from. */
  lastOn: LocalDateSchema.optional(),
  focusId: IdSchema.optional(),
  focusTrial: z.number().int().positive().optional(),
  /** The plan change this exercise came from, when there is one. */
  planEditId: IdSchema.optional(),
  /** One test set, to compare this lift with the others. */
  test: z.boolean().optional(),
  ...fitFields,
  /** Every planned set, while some or all of them are left out for time. More time brings them back. */
  fullPrescription: z.array(PlannedSetSchema).max(40).optional(),
})
export type Slot = z.infer<typeof SlotSchema>

export const VerificationSchema = z.enum(['none', 'self-confirmed', 'witnessed', 'video'])
export type Verification = z.infer<typeof VerificationSchema>
const stickingPointSchema = z.enum(['bottom', 'off-chest', 'midrange', 'lockout', 'floor', 'knee', 'grip', 'other'])

export const SetLogSchema = z
  .object({
    ...meta,
    ...soft,
    ...eventTime,
    sessionId: IdSchema,
    slotId: IdSchema.nullable(),
    exerciseId: IdSchema,
    equipmentId: IdSchema.nullable(),
    opId: IdSchema,
    order: z.number().int().min(0).max(10000),
    setType: SetTypeSchema,
    side: SideSchema,
    loadConvention: LoadConventionSchema,
    loadKg: MassKgSchema.nullable(),
    entered: EnteredMassSchema.nullable(),
    assistanceKg: MassKgSchema.nullable(),
    bodyMassKg: MassKgSchema.nullable(),
    bandLabel: ShortText.nullable(),
    reps: z.number().int().min(0).max(200).nullable(),
    failedReps: z.number().int().min(0).max(50).nullable(),
    completed: z.boolean(),
    durationSec: z.number().min(0).max(3600).nullable(),
    durationMeasured: z.boolean(),
    rir: z.number().min(0).max(10).nullable(),
    rpe: z.number().min(1).max(10).nullable(),
    tempo: TempoSchema.nullable(),
    isometricAngle: z.number().min(0).max(180).nullable(),
    romNote: ShortText.nullable(),
    standard: SetStandardSchema.nullable(),
    verification: VerificationSchema,
    stickingPoint: stickingPointSchema.nullable(),
    braceLoss: z.boolean().optional(),
    braceAssessment: z.enum(['held', 'lost']).nullable().optional(),
    phaseAssessment: z.object({
      phase: stickingPointSchema.or(z.literal('general')),
      outcome: z.enum(['controlled', 'limited']),
    }).nullable().optional(),
    techniqueNote: ShortText.nullable(),
    painScore: z.number().int().min(0).max(10).nullable(),
    painRegion: z.enum(REGION_IDS).nullable(),
    note: LongText.nullable(),
    planned: PlannedSetSchema.nullable(),
    startedAt: EpochSchema.nullable(),
    completedAt: EpochSchema,
    restBeforeSec: z.number().min(0).max(7200).nullable(),
  })
  .superRefine((s, ctx) => {
    if (s.loadConvention === 'none' || s.loadConvention === 'band') {
      if (s.loadKg !== null && s.loadKg !== 0)
        ctx.addIssue({
          code: 'custom',
          message: 'unloaded convention cannot carry loadKg',
          path: ['loadKg'],
        })
    }
    if (s.loadConvention === 'assistance' && s.assistanceKg === null) {
      ctx.addIssue({
        code: 'custom',
        message: 'assisted sets need assistanceKg',
        path: ['assistanceKg'],
      })
    }
    if (s.setType === 'timed' && s.durationSec === null) {
      ctx.addIssue({
        code: 'custom',
        message: 'timed sets need durationSec',
        path: ['durationSec'],
      })
    }
    if (s.setType !== 'timed' && s.reps === null) {
      ctx.addIssue({
        code: 'custom',
        message: 'rep-based sets need reps (use 0 for a failed attempt)',
        path: ['reps'],
      })
    }
    if (s.rir !== null && s.rpe !== null && Math.abs(10 - s.rpe - s.rir) > 1.01) {
      ctx.addIssue({
        code: 'custom',
        message: 'RIR and RPE disagree; record one of them',
        path: ['rpe'],
      })
    }
    if (s.startedAt !== null && s.startedAt > s.completedAt) {
      ctx.addIssue({ code: 'custom', message: 'startedAt after completedAt', path: ['startedAt'] })
    }
  })
export type SetLog = z.infer<typeof SetLogSchema>

export const BodyMetricSchema = z.object({
  ...meta,
  ...soft,
  ...eventTime,
  kind: z.literal('body-mass'),
  valueKg: z.number().min(20).max(400),
  entered: EnteredMassSchema,
  measuredAt: EpochSchema,
  context: z.enum(['morning', 'evening', 'post-workout', 'other']).nullable(),
  note: ShortText.optional(),
})
export type BodyMetric = z.infer<typeof BodyMetricSchema>

/** A body-composition measurement (v3). Weight is optional; FFMI uses the nearest weigh-in if absent. */
export const BodyCompSchema = z.object({
  ...meta,
  ...soft,
  ...eventTime,
  measuredAt: EpochSchema,
  bodyFatPct: z.number().min(3).max(60),
  method: z.enum(['dexa', 'bia-scale', 'bia-device', 'calipers', 'tape', 'bod-pod', 'visual', 'other']),
  weightKg: z.number().min(30).max(300).nullable(),
  weightEntered: EnteredMassSchema.nullable(),
  /** Skeletal muscle mass reported by a scan or scale, if any. Not the same as lean mass. */
  muscleMassKg: z.number().min(5).max(150).nullable(),
  muscleEntered: EnteredMassSchema.nullable(),
  note: ShortText.optional(),
})
export type BodyComp = z.infer<typeof BodyCompSchema>

const Scale5 = z.number().int().min(1).max(5).nullable()
export const ReadinessSchema = z.object({
  ...meta,
  ...soft,
  ...eventTime,
  at: EpochSchema,
  sessionId: IdSchema.nullable(),
  sleepHours: z.number().min(0).max(24).nullable(),
  sleepQuality: Scale5,
  energy: Scale5,
  soreness: Scale5,
  stress: Scale5,
  note: ShortText.optional(),
})
export type Readiness = z.infer<typeof ReadinessSchema>

export const RedFlagsSchema = z.object({
  suddenPop: z.boolean(),
  severeWeakness: z.boolean(),
  lossOfFunction: z.boolean(),
  numbness: z.boolean(),
  rapidSwelling: z.boolean(),
  worsening: z.boolean(),
  systemic: z.boolean(),
})
export type RedFlags = z.infer<typeof RedFlagsSchema>

export const SymptomSchema = z.object({
  ...meta,
  ...soft,
  ...eventTime,
  at: EpochSchema,
  phase: z.enum(['before', 'during', 'after', 'next-day', 'general']),
  region: z.enum(REGION_IDS),
  side: z.enum(['left', 'right', 'both', 'center']).nullable(),
  pain: z.number().int().min(0).max(10),
  quality: z.enum(['ache', 'sharp', 'stiffness', 'burning', 'tingling', 'other']).nullable(),
  morningStiffnessMin: z.number().int().min(0).max(600).nullable(),
  redFlags: RedFlagsSchema,
  sessionId: IdSchema.nullable(),
  exerciseId: IdSchema.nullable(),
  note: LongText.optional(),
})
export type Symptom = z.infer<typeof SymptomSchema>

export const RestrictionSchema = z.object({
  ...meta,
  ...soft,
  origin: z.enum(['clinician', 'self']),
  regions: z.array(z.enum(REGION_IDS)).max(16),
  exerciseIds: z.array(IdSchema).max(100),
  patterns: z.array(z.string().max(40)).max(30),
  rule: z.enum(['avoid', 'no-progression', 'max-load', 'rom-limit']),
  maxLoadKg: MassKgSchema.nullable(),
  note: LongText.optional(),
  startsOn: LocalDateSchema,
  reviewOn: LocalDateSchema.nullable(),
  active: z.boolean(),
})
export type Restriction = z.infer<typeof RestrictionSchema>

export const AuditEventSchema = z.object({
  id: IdSchema,
  at: EpochSchema,
  entity: z.string().max(40),
  entityId: z.string().max(80),
  action: z.enum([
    'create',
    'update',
    'delete',
    'restore',
    'accept',
    'reject',
    'import',
    'migrate',
    'purge',
  ]),
  actor: z.enum(['user', 'coach-proposal', 'planner', 'system', 'import']),
  summary: z.string().max(300),
  before: z.unknown().optional(),
  after: z.unknown().optional(),
})
export type AuditEvent = z.infer<typeof AuditEventSchema>

export const SettingSchema = z.object({
  key: z.string().min(1).max(80),
  value: z.unknown(),
  updatedAt: EpochSchema,
})
export type Setting = z.infer<typeof SettingSchema>

// ---------------------------------------------------------------------------------------------
// Custom exercises (same shape as the seeded catalog; see domain/catalog/types.ts)
// ---------------------------------------------------------------------------------------------

const Level = z.enum(['high', 'moderate', 'low'])
export const CustomExerciseSchema = z.object({
  id: IdSchema,
  name: ShortText.min(1),
  aliases: z.array(ShortText).max(20),
  pattern: z.enum(MOVEMENT_PATTERNS),
  category: z.enum(['competition', 'variation', 'compound', 'accessory', 'resilience']),
  variationOf: IdSchema.optional(),
  liftGroup: LiftGroupSchema.optional(),
  primary: z.array(z.enum(MUSCLE_IDS)).max(10),
  secondary: z.array(z.enum(MUSCLE_IDS)).max(15),
  tissues: z.array(z.object({ id: z.enum(TISSUE_IDS), level: Level })).max(18),
  action: ShortText,
  rom: ShortText,
  equipment: z.array(EquipmentKindSchema).max(6),
  loadConvention: LoadConventionSchema,
  laterality: z.enum(['bilateral', 'unilateral', 'alternating']),
  tracking: z.enum(['reps', 'time']),
  increments: z.object({ kg: z.number().positive().max(50), lb: z.number().positive().max(100) }),
  setTypes: z.array(SetTypeSchema).min(1).max(7),
  cues: z.array(ShortText).max(12),
  cautions: z.array(ShortText).max(12),
  typical: z.object({
    setupSec: z.number().int().min(0).max(900),
    restSec: z.tuple([z.number().int().min(0).max(900), z.number().int().min(0).max(900)]),
    secPerRep: z.number().min(0.5).max(30),
    repRange: z.tuple([z.number().int().min(1).max(100), z.number().int().min(1).max(100)]),
  }),
  fatigue: Level,
  skill: Level,
  comparability: z.enum(['exercise', 'equipment-instance']),
  resilience: z
    .object({
      focus: z.array(z.enum(TISSUE_IDS)).max(10),
      mode: z.enum(['isometric', 'eccentric', 'heavy-slow', 'controlled', 'stability', 'reactive']),
      holdSec: z.number().int().min(1).max(600).optional(),
      tempo: TempoSchema.optional(),
      angleNote: ShortText.optional(),
      evidence: z.enum(['strong', 'moderate', 'limited', 'practice']),
      evidenceNote: ShortText,
      advanced: z.boolean().optional(),
    })
    .optional(),
  tags: z.array(z.string().max(40)).max(20),
  provenance: z.object({
    sources: z.array(z.object({ ref: z.string().max(60), note: ShortText.optional() })).max(10),
    reviewed: z.string().max(20),
    uncertainty: ShortText.optional(),
  }),
  deprecated: z.boolean().optional(),
  source: z.literal('custom'),
  createdAt: EpochSchema,
  updatedAt: EpochSchema,
  rev: z.number().int().min(1),
  deletedAt: EpochSchema.nullable(),
})
export type CustomExercise = z.infer<typeof CustomExerciseSchema>

// ---------------------------------------------------------------------------------------------
// Saved workout templates (schema v2)
// ---------------------------------------------------------------------------------------------
export const SlotDraftSchema = z.object({
  exerciseId: IdSchema,
  equipmentId: IdSchema.nullable(),
  role: z.enum(['main', 'secondary', 'accessory', 'resilience']),
  prescription: z.array(PlannedSetSchema).max(40),
  supersetGroup: z.string().max(8).nullable(),
  rationale: ShortText.optional(),
  lastOn: LocalDateSchema.optional(),
  focusId: IdSchema.optional(),
  focusTrial: z.number().int().positive().optional(),
  planEditId: IdSchema.optional(),
  test: z.boolean().optional(),
  ...fitFields,
})
export type SlotDraft = z.infer<typeof SlotDraftSchema>

/** Plateau interventions and planned deloads (v4). A rejected option is a preference record only. */
export const InterventionSchema = z.object({
  ...meta,
  ...soft,
  liftKey: z.enum(['bench', 'squat', 'deadlift', 'all']),
  kind: z.enum([
    'hold-load',
    'smaller-increments',
    'add-backoff',
    'reduce-volume',
    'redistribute-frequency',
    'rep-range-lower',
    'heavy-single',
    'variation',
    'accessory',
    'technique-practice',
    'recovery-focus',
    'log-effort',
    'keep-standard',
    'deload',
  ]),
  title: ShortText,
  hypothesis: z.string().max(40).nullable(),
  evidenceIds: z.array(z.string().max(80)).max(200),
  exerciseId: z.string().max(80).nullable(),
  /** The only plan day it is for; every day with the lift when left out. */
  dayKey: z.string().min(1).max(8).optional(),
  status: z.enum(['active', 'completed', 'abandoned', 'rejected']),
  startedOn: LocalDateSchema,
  reviewOn: LocalDateSchema.nullable(),
  test: ShortText.nullable(),
  analysisStatus: z.enum(['progressing', 'stable', 'plateau', 'regression', 'deload', 'insufficient']).nullable(),
  outcome: z.enum(['improved', 'no-change', 'worse', 'inconclusive']).nullable(),
  decidedAt: EpochSchema.nullable(),
})
export type Intervention = z.infer<typeof InterventionSchema>

/** A weekly program (v5). Changing it creates a new version; old versions are kept (superseded). */
export const ProgramSchema = z.object({
  ...meta,
  ...soft,
  templateId: z.string().max(40),
  name: ShortText,
  daysPerWeek: z.number().int().min(2).max(6),
  minutesPerSession: z.number().int().min(15).max(180),
  startedOn: LocalDateSchema,
  status: z.enum(['active', 'superseded', 'archived']),
  version: z.number().int().min(1).max(10_000),
  parentId: IdSchema.nullable(),
  createdBy: z.enum(['user', 'planner', 'coach-proposal']),
  changeNote: ShortText.nullable(),
})
export type Program = z.infer<typeof ProgramSchema>

/**
 * A change to the weekly plan (v9): add, swap, take out or re-size one exercise. `source` says how
 * the record was written; `origin` says who suggested the change. Nothing is applied until the
 * athlete accepts it, and a declined suggestion is stored only so that it isn't repeated.
 */
export const PlanEditSchema = z
  .object({
    ...meta,
    ...soft,
    kind: z.enum(EDIT_KINDS),
    exerciseId: IdSchema,
    withExerciseId: IdSchema.nullable(),
    /** Null = every day the change fits. Belongs to `templateId`. */
    dayKey: z.string().min(1).max(8).nullable(),
    templateId: z.string().max(40).nullable(),
    sets: z.number().int().min(1).max(8).nullable(),
    timesPerWeek: z.number().int().min(1).max(6).nullable(),
    side: z.enum(['left', 'right']).nullable(),
    purpose: z.enum(EDIT_PURPOSES),
    origin: z.enum(EDIT_SOURCES),
    title: ShortText.min(1),
    reason: z.string().max(600),
    /** Identifies the finding behind a suggestion ("balance:side-delts"), so it isn't made twice. */
    suggestionKey: z.string().max(160).nullable(),
    evidence: z.array(z.object({ label: ShortText, value: ShortText })).max(12),
    /** What should be different at the review, in numbers. */
    prediction: z
      .object({
        metric: z.enum(PLAN_METRICS),
        target: z.string().min(1).max(80),
        label: ShortText,
        baseline: z.number().finite().nullable(),
        expected: z.number().finite(),
      })
      .nullable(),
    status: z.enum(['active', 'ended', 'rejected']),
    startedOn: LocalDateSchema,
    reviewOn: LocalDateSchema.nullable(),
    endedOn: LocalDateSchema.nullable(),
    endReason: z.enum(['stopped', 'replaced']).nullable(),
    reviews: z
      .array(
        z.object({
          on: LocalDateSchema,
          verdict: z.enum(PLAN_VERDICTS),
          measured: z.number().finite().nullable(),
          sessionsDone: z.number().int().min(0).max(500),
          action: z.enum(['keep', 'extend', 'stop']),
        }),
      )
      .max(24),
  })
  .refine((e) => e.kind !== 'swap' || (e.withExerciseId !== null && e.withExerciseId !== e.exerciseId), 'a swap needs a different exercise')
  .refine((e) => e.kind !== 'sets' || e.sets !== null || e.side !== null, 'a change of sets needs a number or a side')
export type PlanEditRecord = z.infer<typeof PlanEditSchema>

const CoachEvidenceSchema = z.object({
  id: z.string().max(160),
  kind: z.string().max(20),
  label: z.string().max(200),
  date: LocalDateSchema.optional(),
  detail: z.string().max(400).optional(),
  link: z.object({ route: z.string().max(30), id: z.string().max(160).optional() }).optional(),
})

/** A coach conversation (v6). Local only; deleting it deletes its messages. */
export const CoachThreadSchema = z.object({
  ...meta,
  title: ShortText,
  intentId: z.string().max(40),
})
export type CoachThread = z.infer<typeof CoachThreadSchema>

/**
 * One turn (v6). `answer` and `proposals` are JSON validated by the coach module when read
 * (invalid ones are shown as unavailable and can never be applied). No hidden reasoning is stored.
 */
export const CoachMessageSchema = z.object({
  ...meta,
  threadId: IdSchema,
  role: z.enum(['athlete', 'coach']),
  text: z.string().max(1000),
  intent: z.object({ id: z.string().max(40), params: z.record(z.string(), z.unknown()) }).nullable(),
  answer: z.unknown().nullable(),
  answerSource: z.enum(['ai', 'local']).nullable(),
  sharedCategories: z.array(z.string().max(20)).max(10).optional(),
  model: z.string().max(130).nullable(),
  costUsd: z.number().min(0).max(1000).nullable(),
  evidence: z.array(CoachEvidenceSchema).max(120),
  proposals: z.array(z.unknown()).max(6),
  unverified: z.number().int().min(0).max(200),
  error: z.string().max(300).nullable(),
})
export type CoachMessage = z.infer<typeof CoachMessageSchema>

/** Something the athlete explicitly asked APEX to remember (v6). Never inferred by the model. */
export const CoachMemorySchema = z.object({
  ...meta,
  kind: z.enum(['preference', 'note']),
  text: z.string().min(1).max(280),
})
export type CoachMemory = z.infer<typeof CoachMemorySchema>

/** An N-of-1 experiment (v7): one planned change compared on comparable sets of one lift. */
export const ExperimentSchema = z.object({
  ...meta,
  ...soft,
  templateId: z.string().max(40),
  variable: z.enum([
    'paused-bench',
    'rest-duration',
    'accessory-swap',
    'progression-increment',
    'tendon-distribution',
    'plateau-change',
  ]),
  liftKey: z.enum(['bench', 'squat', 'deadlift']),
  title: ShortText.min(1),
  hypothesis: z.string().min(1).max(500),
  change: z.string().min(1).max(300),
  safety: z.string().max(300),
  /** The plan change made for this experiment (rolled back on "revert"), if any. */
  interventionId: IdSchema.nullable(),
  evidenceIds: z.array(z.string().max(80)).max(50),
  baselineStart: LocalDateSchema,
  baselineEnd: LocalDateSchema,
  startedOn: LocalDateSchema,
  reviewOn: LocalDateSchema,
  endedOn: LocalDateSchema.nullable(),
  status: z.enum(['active', 'paused', 'completed', 'inconclusive', 'stopped']),
  pauses: z
    .array(z.object({ start: LocalDateSchema, end: LocalDateSchema.nullable() }))
    .max(20),
  reported: z.object({
    sleep: z.boolean(),
    technique: z.boolean(),
    otherProgramming: z.boolean(),
    note: z.string().max(300),
  }),
  /** Snapshot of the analysis when the athlete decided (the live analysis is recomputed). */
  result: z
    .object({
      verdict: z.enum(['improved', 'no-clear-change', 'worse', 'inconclusive', 'insufficient']),
      headline: z.string().max(300),
      effectKg: z.number().nullable(),
      low: z.number().nullable(),
      high: z.number().nullable(),
      baselineN: z.number().int().min(0),
      followN: z.number().int().min(0),
      computedOn: LocalDateSchema,
    })
    .nullable(),
  decision: z.enum(['keep', 'modify', 'revert']).nullable(),
  decidedAt: EpochSchema.nullable(),
})
export type Experiment = z.infer<typeof ExperimentSchema>

const FocusEvidenceSchema = z.object({
  kind: z.enum(['benchmark', 'brace-report', 'mechanism']),
  summary: LongText.min(1),
  lift: LiftGroupSchema.optional(),
  supportExerciseId: IdSchema.optional(),
  sessionIds: z.array(IdSchema).max(100).optional(),
  setIds: z.array(IdSchema).max(100).optional(),
})

const FocusPathSchema = z.object({
  lift: LiftGroupSchema,
  goalIds: z.array(IdSchema).max(30),
  capacity: ShortText.min(1),
  function: ShortText.min(1),
  phase: ShortText.min(1),
  links: z.array(z.object({
    from: ShortText.min(1),
    to: ShortText.min(1),
    rank: z.enum(['measured', 'observed', 'curated', 'missing']),
    evidenceIds: z.array(z.string().max(160)).max(100),
    explanation: LongText.min(1),
  })).max(12),
  alternatives: z.array(ShortText).max(12),
  nextTest: LongText.min(1),
})
export type TrainingFocusPath = z.infer<typeof FocusPathSchema>

const focusMetricKind = z.enum(['capacity', 'movement', 'lift'])
const focusMetricTracking = z.enum(['load', 'duration', 'brace', 'e1rm', 'phase'])
const FocusMetricSchema = z.object({
  id: z.string().min(1).max(320),
  label: ShortText.min(1),
  kind: focusMetricKind,
  tracking: focusMetricTracking,
  exerciseId: IdSchema,
  key: z.string().min(1).max(300).optional(),
  lift: LiftGroupSchema.optional(),
  reps: z.number().int().min(1).max(200).optional(),
  side: SideSchema.optional(),
  fixedLoadKg: MassKgSchema.optional(),
  rir: z.number().min(0).max(10).optional(),
  phase: stickingPointSchema.or(z.literal('general')).optional(),
  e1rmMethod: z.enum(['epley', 'brzycki', 'mean']).optional(),
  maxReps: z.number().int().min(2).max(12).optional(),
  target: z.number().min(0).max(10_000).optional(),
  minimumChange: z.number().positive().max(10_000).optional(),
  observations: z.array(z.object({
    value: z.number().min(0).max(10_000),
    sessionId: IdSchema,
    setId: IdSchema.optional(),
    localDate: LocalDateSchema,
    loadKg: MassKgSchema.optional(),
    rir: z.number().min(0).max(10).optional(),
  })).max(60).optional(),
})
export type TrainingFocusMetric = z.infer<typeof FocusMetricSchema>

const focusInvestigationRule = {
  measurementId: z.string().min(1).max(320),
  supportsWhen: z.enum(['below', 'at-least']),
  threshold: z.number().min(0).max(10_000),
}
const FocusInvestigationSchema = z.object({
  candidateId: z.string().min(1).max(320),
  checkId: z.string().min(1).max(320),
  stage: z.enum(['check', 'training']),
  title: ShortText.min(1),
  instructions: LongText.min(1),
  measurementIds: z.array(z.string().min(1).max(320)).min(1).max(30),
  decision: z.object({
    ...focusInvestigationRule,
    comparison: z.object(focusInvestigationRule).optional(),
  }).optional(),
  training: z.object({
    exerciseId: IdSchema,
    objective: LongText.min(1),
    measurements: z.array(FocusMetricSchema).min(1).max(30),
  }).optional(),
  startedAt: EpochSchema.optional(),
})
export type TrainingFocusInvestigation = z.infer<typeof FocusInvestigationSchema>

const FocusMeasurementSchema = z.object({
  id: z.string().min(1).max(320),
  label: ShortText.min(1),
  kind: focusMetricKind,
  tracking: focusMetricTracking,
  baseline: z.number().min(0).max(10_000).nullable(),
  followup: z.number().min(0).max(10_000).nullable(),
  baselineCount: z.number().int().min(0),
  followupCount: z.number().int().min(0),
  verdict: z.enum(['improved', 'worse', 'steady', 'insufficient', 'inconclusive']),
  evidenceIds: z.array(z.string().max(160)).max(120).optional(),
})
export type TrainingFocusMeasurement = z.infer<typeof FocusMeasurementSchema>

const FocusReviewSchema = z.object({
  trialNumber: z.number().int().positive(),
  reviewedOn: LocalDateSchema,
  action: z.enum(['continue', 'reassess', 'extend', 'maintenance', 'close', 'stop', 'adjust']),
  verdict: z.enum(['resolved', 'transfer-unclear', 'improving', 'insufficient', 'reassess', 'restricted', 'stopped']),
  summary: LongText.min(1),
  measurements: z.array(FocusMeasurementSchema).max(30).optional(),
  cautions: z.array(LongText).max(30).optional(),
  dose: z.object({
    completedSets: z.number().int().min(0),
    plannedSets: z.number().int().min(0),
    completedSessions: z.number().int().min(0),
  }).optional(),
  nextReviewOn: LocalDateSchema.optional(),
  followupCheckedOn: LocalDateSchema.optional(),
  investigationOutcome: z.enum(['supports', 'weakens', 'mixed', 'recorded']).optional(),
})
export type TrainingFocusReview = z.infer<typeof FocusReviewSchema>

const focusTrialFields = {
  title: ShortText.min(1),
  region: z.enum(BODY_REGIONS),
  exerciseId: IdSchema,
  lifts: z.array(LiftGroupSchema).min(1).max(3).optional(),
  reviewNote: z.string().min(1).max(500).optional(),
  confidence: z.enum(['candidate', 'supported']).optional(),
  goalIds: z.array(IdSchema).max(30),
  goalTitles: z.array(ShortText).max(30),
  evidence: z.array(FocusEvidenceSchema).max(30),
  paths: z.array(FocusPathSchema).max(18),
  baseline: z.array(FocusMetricSchema).max(30),
  investigation: FocusInvestigationSchema.optional(),
  dose: z.object({
    setsPerSession: z.number().int().min(1).max(4),
    sessionsPerWeek: z.number().int().min(1).max(7),
  }),
  trialNumber: z.number().int().positive(),
  startedOn: LocalDateSchema,
  reviewOn: LocalDateSchema,
  pauses: z.array(z.object({
    startedOn: LocalDateSchema,
    endedOn: LocalDateSchema.nullable(),
  }).refine((p) => p.endedOn === null || p.endedOn >= p.startedOn)).max(100),
}

/** The current trial and all prior evidence, decisions and pauses for one accepted focus. */
export const TrainingFocusSchema = z.object({
  ...meta,
  ...focusTrialFields,
  status: z.enum(['active', 'paused', 'closed']),
  endedOn: LocalDateSchema.nullable(),
  previousTrials: z.array(z.object({
    ...focusTrialFields,
    endedOn: LocalDateSchema,
  })).max(100),
  reviews: z.array(FocusReviewSchema).max(200),
}).refine((f) => f.reviewOn > f.startedOn)
export type TrainingFocus = z.infer<typeof TrainingFocusSchema>

export const TemplateSchema = z.object({
  ...meta,
  ...soft,
  name: ShortText.min(1),
  slots: z.array(SlotDraftSchema).min(1).max(30),
  timeBudgetMin: z.number().int().min(5).max(240).nullable(),
  note: LongText.optional(),
})
export type Template = z.infer<typeof TemplateSchema>

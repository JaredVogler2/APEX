/**
 * Exercise catalog model. The seeded catalog is versioned code (CATALOG_VERSION); user-created
 * exercises share the same shape and live in IndexedDB. Seeded IDs are permanent slugs.
 */
import type { TissueId } from '../body/regions'

export const MUSCLE_IDS = [
  'pec-sternal',
  'pec-clavicular',
  'front-delt',
  'side-delt',
  'rear-delt',
  'triceps',
  'biceps',
  'brachialis',
  'brachioradialis',
  'forearm-flexors',
  'forearm-extensors',
  'lats',
  'upper-traps',
  'mid-traps-rhomboids',
  'lower-traps',
  'rotator-cuff',
  'serratus',
  'erectors',
  'abs',
  'obliques',
  'glute-max',
  'glute-med',
  'quads',
  'hamstrings',
  'adductors',
  'hip-flexors',
  'gastrocnemius',
  'soleus',
  'tibialis',
  'neck',
] as const
export type MuscleId = (typeof MUSCLE_IDS)[number]

export const MOVEMENT_PATTERNS = [
  'squat',
  'hinge',
  'horizontal-press',
  'incline-press',
  'vertical-press',
  'dip',
  'horizontal-pull',
  'vertical-pull',
  'lunge',
  'single-leg',
  'carry',
  'core-anti-extension',
  'core-anti-rotation',
  'core-flexion',
  'elbow-flexion',
  'elbow-extension',
  'shoulder-abduction',
  'shoulder-external-rotation',
  'scapular',
  'chest-fly',
  'knee-extension',
  'knee-flexion',
  'hip-extension',
  'hip-abduction',
  'hip-adduction',
  'calf-raise',
  'grip',
  'wrist',
  'neck',
  'reactive',
] as const
export type MovementPattern = (typeof MOVEMENT_PATTERNS)[number]

export type LoadConvention =
  | 'total'
  | 'per-hand'
  | 'stack'
  | 'plate-loaded'
  | 'assistance'
  | 'bodyweight-plus'
  | 'band'
  | 'none'
export type Laterality = 'bilateral' | 'unilateral' | 'alternating'
export type Tracking = 'reps' | 'time'
export type ExposureLevel = 'high' | 'moderate' | 'low'
export type EvidenceLevel = 'strong' | 'moderate' | 'limited' | 'practice'
export type Category = 'competition' | 'variation' | 'compound' | 'accessory' | 'resilience'
export type CostLevel = 'high' | 'moderate' | 'low'
export type CatalogSetType = 'warmup' | 'working' | 'top' | 'backoff' | 'amrap' | 'drop' | 'timed'
export type CatalogEquipmentKind =
  | 'barbell'
  | 'plates'
  | 'dumbbells'
  | 'kettlebells'
  | 'machine-selectorized'
  | 'machine-plate-loaded'
  | 'cable'
  | 'bench'
  | 'rack'
  | 'band'
  | 'bodyweight-station'
  | 'smith'
  | 'trap-bar'
  | 'ez-bar'
  | 'landmine'
  | 'other'

export interface SourceRef {
  /** Key into SOURCES (domain/catalog/sources.ts). */
  readonly ref: string
  readonly note?: string
}

export interface ResilienceMeta {
  readonly focus: readonly TissueId[]
  readonly mode: 'isometric' | 'eccentric' | 'heavy-slow' | 'controlled' | 'stability' | 'reactive'
  /** Default hold for isometric work (seconds). */
  readonly holdSec?: number
  /** Default tempo for slow work, seconds: eccentric / bottom pause / concentric / top pause. */
  readonly tempo?: {
    readonly ecc: number
    readonly pauseBottom: number
    readonly con: number
    readonly pauseTop: number
  }
  readonly angleNote?: string
  readonly evidence: EvidenceLevel
  readonly evidenceNote: string
  /** True when it requires a solid base (e.g. reactive/plyometric). Never suggested by default. */
  readonly advanced?: boolean
}

export interface CatalogExercise {
  readonly id: string
  readonly name: string
  readonly aliases: readonly string[]
  readonly pattern: MovementPattern
  readonly category: Category
  /** Parent exercise for variations (e.g. paused bench → bench press). */
  readonly variationOf?: string
  /** Competition lift group this exercise can count toward (canonical lifts only). */
  readonly liftGroup?: 'squat' | 'bench' | 'deadlift'
  readonly primary: readonly MuscleId[]
  readonly secondary: readonly MuscleId[]
  readonly tissues: readonly { readonly id: TissueId; readonly level: ExposureLevel }[]
  readonly action: string
  readonly rom: string
  /** Equipment kinds required (all). */
  readonly equipment: readonly CatalogEquipmentKind[]
  readonly loadConvention: LoadConvention
  readonly laterality: Laterality
  readonly tracking: Tracking
  /** Smallest sensible load jump per unit (per hand for per-hand). */
  readonly increments: { readonly kg: number; readonly lb: number }
  readonly setTypes: readonly CatalogSetType[]
  readonly cues: readonly string[]
  readonly cautions: readonly string[]
  readonly typical: {
    readonly setupSec: number
    readonly restSec: readonly [number, number]
    readonly secPerRep: number
    readonly repRange: readonly [number, number]
  }
  readonly fatigue: CostLevel
  readonly skill: CostLevel
  /** 'equipment-instance' = loads only comparable on the same machine. */
  readonly comparability: 'exercise' | 'equipment-instance'
  readonly resilience?: ResilienceMeta
  readonly tags: readonly string[]
  readonly provenance: {
    readonly sources: readonly SourceRef[]
    readonly reviewed: string
    readonly uncertainty?: string
  }
  readonly deprecated?: boolean
  readonly source?: 'seed' | 'custom'
}

export type EdgeType =
  'variation-of' | 'supports' | 'transfer' | 'similar' | 'substitute' | 'fatigue-overlap'

export interface CatalogEdge {
  readonly from: string
  readonly to: string
  readonly type: EdgeType
  readonly evidence: EvidenceLevel
  readonly note: string
  /** For 'supports': which phase of the target lift this is commonly used for (observation only). */
  readonly phase?:
    'off-chest' | 'midrange' | 'lockout' | 'bottom' | 'top' | 'floor' | 'knee' | 'grip' | 'general'
}

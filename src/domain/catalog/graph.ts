/**
 * Exercise graph: curated "supports" edges with evidence tags, derived variation/transfer edges,
 * and computed similarity, fatigue overlap and substitution ranking. Everything is deterministic
 * (ties broken by id). Similarity numbers are ranking heuristics, not physiological quantities.
 */
import type { TissueId } from '../body/regions'
import type {
  CatalogEdge,
  CatalogExercise,
  CatalogEquipmentKind,
  ExposureLevel,
  MovementPattern,
} from './types'

/** Curated support relationships (observational, practice-based unless noted). */
export const CURATED_EDGES: readonly CatalogEdge[] = [
  // Bench
  {
    from: 'paused-bench',
    to: 'bench-press',
    type: 'supports',
    evidence: 'practice',
    phase: 'off-chest',
    note: 'Removes the stretch reflex; commonly used for strength off the chest.',
  },
  {
    from: 'spoto-press',
    to: 'bench-press',
    type: 'supports',
    evidence: 'practice',
    phase: 'off-chest',
    note: 'Position control just above the chest.',
  },
  {
    from: 'close-grip-bench',
    to: 'bench-press',
    type: 'supports',
    evidence: 'practice',
    phase: 'lockout',
    note: 'More triceps emphasis; often used for mid-range and lockout.',
  },
  {
    from: 'pin-press',
    to: 'bench-press',
    type: 'supports',
    evidence: 'practice',
    phase: 'lockout',
    note: 'Partial range overload at the pin height.',
  },
  {
    from: 'floor-press',
    to: 'bench-press',
    type: 'supports',
    evidence: 'practice',
    phase: 'lockout',
    note: 'Shortened range with triceps emphasis.',
  },
  {
    from: 'tempo-bench',
    to: 'bench-press',
    type: 'supports',
    evidence: 'practice',
    phase: 'general',
    note: 'Bar-path practice under control.',
  },
  {
    from: 'incline-bench',
    to: 'bench-press',
    type: 'supports',
    evidence: 'limited',
    phase: 'general',
    note: 'Shared pressing muscles; specificity is lower.',
  },
  {
    from: 'db-bench',
    to: 'bench-press',
    type: 'supports',
    evidence: 'limited',
    phase: 'general',
    note: 'Pressing volume with free shoulder path.',
  },
  {
    from: 'dip',
    to: 'bench-press',
    type: 'supports',
    evidence: 'practice',
    phase: 'lockout',
    note: 'Triceps and chest volume.',
  },
  {
    from: 'triceps-pushdown',
    to: 'bench-press',
    type: 'supports',
    evidence: 'practice',
    phase: 'lockout',
    note: 'Isolated triceps volume.',
  },
  {
    from: 'skull-crusher',
    to: 'bench-press',
    type: 'supports',
    evidence: 'practice',
    phase: 'lockout',
    note: 'Triceps volume, long-head stretch.',
  },
  {
    from: 'overhead-press',
    to: 'bench-press',
    type: 'supports',
    evidence: 'limited',
    phase: 'general',
    note: 'Shoulder and triceps strength.',
  },
  {
    from: 'barbell-row',
    to: 'bench-press',
    type: 'supports',
    evidence: 'practice',
    phase: 'general',
    note: 'Upper-back stability for a stable bench base.',
  },
  {
    from: 'chest-supported-row',
    to: 'bench-press',
    type: 'supports',
    evidence: 'practice',
    phase: 'general',
    note: 'Upper-back volume without lower-back fatigue.',
  },
  // Squat
  {
    from: 'paused-squat',
    to: 'back-squat',
    type: 'supports',
    evidence: 'practice',
    phase: 'bottom',
    note: 'Strength and position out of the hole.',
  },
  {
    from: 'tempo-squat',
    to: 'back-squat',
    type: 'supports',
    evidence: 'practice',
    phase: 'general',
    note: 'Bar-path and position practice.',
  },
  {
    from: 'front-squat',
    to: 'back-squat',
    type: 'supports',
    evidence: 'practice',
    phase: 'midrange',
    note: 'Upright torso, quad emphasis.',
  },
  {
    from: 'box-squat',
    to: 'back-squat',
    type: 'supports',
    evidence: 'practice',
    phase: 'bottom',
    note: 'Consistent depth, posterior-chain emphasis.',
  },
  {
    from: 'leg-press',
    to: 'back-squat',
    type: 'supports',
    evidence: 'limited',
    phase: 'general',
    note: 'Leg volume with less spinal load.',
  },
  {
    from: 'hack-squat',
    to: 'back-squat',
    type: 'supports',
    evidence: 'limited',
    phase: 'general',
    note: 'Quad volume.',
  },
  {
    from: 'bulgarian-split-squat',
    to: 'back-squat',
    type: 'supports',
    evidence: 'limited',
    phase: 'general',
    note: 'Single-leg strength.',
  },
  {
    from: 'leg-extension',
    to: 'back-squat',
    type: 'supports',
    evidence: 'limited',
    phase: 'midrange',
    note: 'Isolated quad volume.',
  },
  {
    from: 'good-morning',
    to: 'back-squat',
    type: 'supports',
    evidence: 'practice',
    phase: 'top',
    note: 'Back extensor strength for staying upright.',
  },
  // Deadlift
  {
    from: 'deficit-deadlift',
    to: 'deadlift',
    type: 'supports',
    evidence: 'practice',
    phase: 'floor',
    note: 'Longer range off the floor.',
  },
  {
    from: 'paused-deadlift',
    to: 'deadlift',
    type: 'supports',
    evidence: 'practice',
    phase: 'knee',
    note: 'Position control below the knee.',
  },
  {
    from: 'block-pull',
    to: 'deadlift',
    type: 'supports',
    evidence: 'practice',
    phase: 'lockout',
    note: 'Partial overload knee to lockout.',
  },
  {
    from: 'romanian-deadlift',
    to: 'deadlift',
    type: 'supports',
    evidence: 'practice',
    phase: 'knee',
    note: 'Hamstring and hip-hinge strength.',
  },
  {
    from: 'hip-thrust',
    to: 'deadlift',
    type: 'supports',
    evidence: 'limited',
    phase: 'lockout',
    note: 'Glute strength at full hip extension.',
  },
  {
    from: 'back-extension',
    to: 'deadlift',
    type: 'supports',
    evidence: 'practice',
    phase: 'general',
    note: 'Back extensor endurance.',
  },
  {
    from: 'good-morning',
    to: 'deadlift',
    type: 'supports',
    evidence: 'practice',
    phase: 'general',
    note: 'Hip hinge with high back demand.',
  },
  {
    from: 'trap-bar-deadlift',
    to: 'deadlift',
    type: 'supports',
    evidence: 'limited',
    phase: 'general',
    note: 'Hinge strength with different leverage.',
  },
  {
    from: 'barbell-row',
    to: 'deadlift',
    type: 'supports',
    evidence: 'practice',
    phase: 'general',
    note: 'Upper-back and lat strength to keep the bar close.',
  },
  {
    from: 'farmer-carry',
    to: 'deadlift',
    type: 'supports',
    evidence: 'practice',
    phase: 'grip',
    note: 'Grip endurance.',
  },
  {
    from: 'dead-hang',
    to: 'deadlift',
    type: 'supports',
    evidence: 'practice',
    phase: 'grip',
    note: 'Grip endurance.',
  },
  {
    from: 'plate-pinch',
    to: 'deadlift',
    type: 'supports',
    evidence: 'practice',
    phase: 'grip',
    note: 'Thumb and finger strength.',
  },
  {
    from: 'deadlift',
    to: 'sumo-deadlift',
    type: 'similar',
    evidence: 'practice',
    note: 'Same lift group, different stance and leverage.',
  },
]

const LEVEL_WEIGHT: Record<ExposureLevel, number> = { high: 1, moderate: 0.6, low: 0.3 }

const RELATED_PATTERNS: Partial<Record<MovementPattern, readonly MovementPattern[]>> = {
  'horizontal-press': ['incline-press', 'dip', 'chest-fly'],
  'incline-press': ['horizontal-press', 'vertical-press'],
  'vertical-press': ['incline-press'],
  dip: ['horizontal-press', 'elbow-extension'],
  squat: ['lunge', 'single-leg', 'knee-extension'],
  lunge: ['squat', 'single-leg'],
  'single-leg': ['lunge', 'squat', 'hinge'],
  hinge: ['hip-extension', 'single-leg'],
  'hip-extension': ['hinge'],
  'horizontal-pull': ['vertical-pull', 'scapular'],
  'vertical-pull': ['horizontal-pull'],
  'knee-flexion': ['hip-extension'],
  'elbow-extension': ['dip'],
  'shoulder-external-rotation': ['scapular'],
  scapular: ['shoulder-external-rotation', 'horizontal-pull'],
  carry: ['grip'],
  grip: ['carry'],
  'calf-raise': ['reactive'],
  'core-anti-extension': ['core-anti-rotation', 'core-flexion'],
  'core-anti-rotation': ['core-anti-extension'],
}

/** Symmetric pattern relation (the table above is written one-directionally). */
export function patternsRelated(a: MovementPattern, b: MovementPattern): boolean {
  return !!(RELATED_PATTERNS[a]?.includes(b) || RELATED_PATTERNS[b]?.includes(a))
}

function jaccard<T>(a: readonly T[], b: readonly T[]): number {
  if (!a.length && !b.length) return 0
  const sa = new Set(a)
  let inter = 0
  for (const x of new Set(b)) if (sa.has(x)) inter++
  return inter / (sa.size + new Set(b).size - inter)
}

function tissueVector(e: CatalogExercise): Map<TissueId, number> {
  return new Map(e.tissues.map((t) => [t.id, LEVEL_WEIGHT[t.level]]))
}

/** Weighted overlap of tissue exposure (0..1): Σmin / Σmax over the union. */
export function tissueOverlap(a: CatalogExercise, b: CatalogExercise): number {
  const va = tissueVector(a)
  const vb = tissueVector(b)
  const keys = new Set([...va.keys(), ...vb.keys()])
  let num = 0
  let den = 0
  for (const k of keys) {
    const x = va.get(k) ?? 0
    const y = vb.get(k) ?? 0
    num += Math.min(x, y)
    den += Math.max(x, y)
  }
  return den === 0 ? 0 : num / den
}

/** Movement similarity (0..1): pattern match, primary-muscle overlap and lift group. */
export function similarity(a: CatalogExercise, b: CatalogExercise): number {
  if (a.id === b.id) return 1
  const pattern = a.pattern === b.pattern ? 1 : patternsRelated(a.pattern, b.pattern) ? 0.5 : 0
  const prim = jaccard(a.primary, b.primary)
  const all = jaccard([...a.primary, ...a.secondary], [...b.primary, ...b.secondary])
  const group = a.liftGroup && a.liftGroup === b.liftGroup ? 1 : 0
  const fam =
    a.variationOf === b.id ||
    b.variationOf === a.id ||
    (a.variationOf && a.variationOf === b.variationOf)
      ? 1
      : 0
  return Math.min(1, 0.4 * pattern + 0.3 * prim + 0.1 * all + 0.1 * group + 0.1 * fam)
}

/**
 * Fatigue overlap (0..1) between two exercises: shared prime movers and tissue exposure, scaled by
 * how fatiguing the lighter of the two is. Used to avoid stacking redundant work.
 */
export function fatigueOverlap(a: CatalogExercise, b: CatalogExercise): number {
  const cost = { high: 1, moderate: 0.7, low: 0.4 }
  const muscle = jaccard(a.primary, b.primary)
  const tissue = tissueOverlap(a, b)
  return Math.min(
    1,
    ((0.6 * muscle + 0.4 * tissue) * Math.min(cost[a.fatigue], cost[b.fatigue])) / 0.7,
  )
}

export interface Inventory {
  /** Equipment kinds currently available (from the athlete's equipment list). */
  readonly kinds: ReadonlySet<CatalogEquipmentKind>
}

/** Assumed when the athlete hasn't listed any equipment. */
export const TYPICAL_GYM: Inventory = {
  kinds: new Set([
    'barbell',
    'plates',
    'rack',
    'bench',
    'dumbbells',
    'cable',
    'machine-selectorized',
    'machine-plate-loaded',
    'bodyweight-station',
    'band',
    'ez-bar',
    'trap-bar',
  ]),
}

/** True when every required equipment kind is available. Bodyweight-only exercises always pass. */
export function equipmentAvailable(e: CatalogExercise, inv: Inventory): boolean {
  return e.equipment.every((k) => inv.kinds.has(k))
}

export interface SubstitutionConstraints {
  readonly inventory: Inventory
  /** Tissues that must not be loaded above `maxLevel` (from symptoms/restrictions). */
  readonly blockedTissues?: ReadonlyMap<TissueId, ExposureLevel | 'none'>
  readonly excludeIds?: ReadonlySet<string>
  readonly allowAdvanced?: boolean
}

const LEVEL_RANK: Record<ExposureLevel, number> = { low: 1, moderate: 2, high: 3 }

/** Whether an exercise loads any constrained tissue above its permitted level. */
export function violatesTissueLimits(
  e: CatalogExercise,
  blocked?: ReadonlyMap<TissueId, ExposureLevel | 'none'>,
): TissueId[] {
  if (!blocked?.size) return []
  const out: TissueId[] = []
  for (const t of e.tissues) {
    const limit = blocked.get(t.id)
    if (limit === undefined) continue
    const allowed = limit === 'none' ? 0 : LEVEL_RANK[limit]
    if (LEVEL_RANK[t.level] > allowed) out.push(t.id)
  }
  return out
}

export interface SubstituteOption {
  readonly exercise: CatalogExercise
  readonly score: number
  readonly reasons: readonly string[]
}

/**
 * Ranked substitutes for an exercise under equipment and tissue constraints. Candidates must share
 * the pattern (or a related one) or a prime mover. Deterministic.
 */
export function substitutes(
  target: CatalogExercise,
  pool: readonly CatalogExercise[],
  c: SubstitutionConstraints,
  limit = 6,
): SubstituteOption[] {
  const out: SubstituteOption[] = []
  for (const e of pool) {
    if (e.id === target.id || e.deprecated || c.excludeIds?.has(e.id)) continue
    if (e.resilience?.advanced && !c.allowAdvanced) continue
    if (e.tracking !== target.tracking && target.tracking === 'reps' && e.category !== 'resilience')
      continue
    if (!equipmentAvailable(e, c.inventory)) continue
    if (violatesTissueLimits(e, c.blockedTissues).length) continue
    const sim = similarity(target, e)
    const sharesPrime = target.primary.some((m) => e.primary.includes(m))
    if (sim < 0.35 && !sharesPrime) continue
    const reasons: string[] = []
    if (e.pattern === target.pattern) reasons.push('Same movement pattern')
    else if (patternsRelated(target.pattern, e.pattern)) reasons.push('Related movement')
    const shared = target.primary.filter((m) => e.primary.includes(m))
    if (shared.length)
      reasons.push(
        `Trains ${shared.length === target.primary.length ? 'the same prime movers' : 'some of the same prime movers'}`,
      )
    if (e.variationOf === target.id || target.variationOf === e.id) reasons.push('Close variation')
    const categoryPenalty =
      target.category === 'competition' && e.category === 'resilience' ? 0.2 : 0
    out.push({ exercise: e, score: Math.round((sim - categoryPenalty) * 1000) / 1000, reasons })
  }
  return out
    .sort((a, b) => b.score - a.score || a.exercise.id.localeCompare(b.exercise.id))
    .slice(0, limit)
}

/** Every edge, curated plus derived (variation-of, plausible transfer). */
export function allEdges(exercises: readonly CatalogExercise[]): CatalogEdge[] {
  const ids = new Set(exercises.map((e) => e.id))
  const derived: CatalogEdge[] = []
  for (const e of exercises) {
    if (e.variationOf && ids.has(e.variationOf)) {
      derived.push({
        from: e.id,
        to: e.variationOf,
        type: 'variation-of',
        evidence: 'practice',
        note: 'Catalog variation.',
      })
      derived.push({
        from: e.id,
        to: e.variationOf,
        type: 'transfer',
        evidence: 'limited',
        note: 'Plausible transfer from shared movement; magnitude unknown and individual.',
      })
    }
  }
  return [...CURATED_EDGES.filter((e) => ids.has(e.from) && ids.has(e.to)), ...derived]
}

export function supportersOf(
  targetId: string,
  exercises: readonly CatalogExercise[],
): CatalogEdge[] {
  return allEdges(exercises).filter(
    (e) => e.to === targetId && (e.type === 'supports' || e.type === 'transfer'),
  )
}

export function supportedBy(fromId: string, exercises: readonly CatalogExercise[]): CatalogEdge[] {
  return allEdges(exercises).filter(
    (e) => e.from === fromId && (e.type === 'supports' || e.type === 'transfer'),
  )
}

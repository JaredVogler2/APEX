/**
 * Comparable-lift keys. Loads are only compared within the same key: same exercise (which fixes the
 * load convention), the same equipment instance for machine-specific movements, and the same lift
 * standard for competition lifts (paused vs touch-and-go, depth, gear, straps).
 */
import type { CatalogExercise, LoadConvention } from '../catalog/types'

export interface StandardLike {
  pause?: 'paused' | 'touch-and-go' | undefined
  depth?: 'competition' | 'parallel' | 'unspecified' | undefined
  gear?: 'raw' | 'wraps' | 'equipped' | undefined
  straps?: boolean | undefined
}

export interface SetLike {
  exerciseId: string
  equipmentId: string | null
  standard: StandardLike | null
  side?: 'both' | 'left' | 'right'
}

export function standardKey(ex: CatalogExercise, st: StandardLike | null): string {
  if (!ex.liftGroup || !st) return ''
  const parts: string[] = []
  if (ex.liftGroup === 'bench' && st.pause) parts.push(st.pause)
  if (ex.liftGroup === 'squat' && st.depth) parts.push(st.depth)
  if (ex.liftGroup === 'deadlift' && st.straps) parts.push('straps')
  if (st.gear && st.gear !== 'raw') parts.push(st.gear)
  return parts.join('+')
}

/** Stable key; sets with different keys must never be treated as equivalent loads. */
export function comparableKey(ex: CatalogExercise, set: SetLike): string {
  let key = ex.id
  if (ex.comparability === 'equipment-instance') key += `@${set.equipmentId ?? 'unspecified'}`
  const st = standardKey(ex, set.standard)
  if (st) key += `#${st}`
  return key
}

export function parseComparableKey(key: string): {
  exerciseId: string
  equipmentId: string | null
  standard: string | null
} {
  const [head, standard] = key.split('#') as [string, string | undefined]
  const [exerciseId, equipmentId] = head.split('@') as [string, string | undefined]
  return { exerciseId, equipmentId: equipmentId ?? null, standard: standard ?? null }
}

export const LOAD_CONVENTION_LABEL: Record<LoadConvention, string> = {
  total: 'Total load (bar included)',
  'per-hand': 'Per hand',
  stack: 'Machine stack (this machine only)',
  'plate-loaded': 'Plates added (this machine only)',
  assistance: 'Assistance (lower is harder)',
  'bodyweight-plus': 'Added to body weight',
  band: 'Band (no weight)',
  none: 'Body weight only',
}

export type EffectiveLoad =
  | { kind: 'external'; kg: number }
  | { kind: 'per-hand'; kgEach: number }
  | { kind: 'machine'; kg: number; equipmentId: string | null }
  | { kind: 'assisted'; assistanceKg: number; estimatedNetKg: number | null }
  | { kind: 'bodyweight'; addedKg: number; bodyMassKg: number | null }
  | { kind: 'band'; label: string | null }
  | { kind: 'unloaded' }

/** Semantic description of a set's load; never converts assistance into fake added load. */
export function effectiveLoad(
  convention: LoadConvention,
  s: {
    loadKg: number | null
    assistanceKg: number | null
    bodyMassKg: number | null
    bandLabel: string | null
    equipmentId: string | null
  },
): EffectiveLoad {
  switch (convention) {
    case 'total':
      return { kind: 'external', kg: s.loadKg ?? 0 }
    case 'per-hand':
      return { kind: 'per-hand', kgEach: s.loadKg ?? 0 }
    case 'stack':
    case 'plate-loaded':
      return { kind: 'machine', kg: s.loadKg ?? 0, equipmentId: s.equipmentId }
    case 'assistance': {
      const a = s.assistanceKg ?? 0
      return {
        kind: 'assisted',
        assistanceKg: a,
        estimatedNetKg: s.bodyMassKg !== null ? Math.max(0, s.bodyMassKg - a) : null,
      }
    }
    case 'bodyweight-plus':
      return { kind: 'bodyweight', addedKg: s.loadKg ?? 0, bodyMassKg: s.bodyMassKg }
    case 'band':
      return { kind: 'band', label: s.bandLabel }
    case 'none':
      return { kind: 'unloaded' }
  }
}

/** Whether "more load = harder" holds for this convention (false for assistance). */
export function loadIncreasesDifficulty(convention: LoadConvention): boolean {
  return convention !== 'assistance' && convention !== 'band' && convention !== 'none'
}

/**
 * Display groups for the Resilience view: collapses tissue tags into athlete-friendly areas and
 * combines exposure status with symptom flags — keeping "no data", "exposure" and "symptom" distinct.
 */
import type { RegionId, TissueId } from '../body/regions'
import type { TissueExposure, ExposureStatus } from './exposure'
import type { SafetyConstraints, SafetyLevel } from './safety'

export type AreaGroupId = 'shoulder' | 'elbow' | 'wrist' | 'back' | 'hip' | 'groin' | 'knee' | 'achilles'

export interface AreaGroup {
  id: AreaGroupId
  label: string
  tissues: readonly TissueId[]
  regions: readonly RegionId[]
}

export const AREA_GROUPS: readonly AreaGroup[] = [
  { id: 'shoulder', label: 'Shoulders & pecs', tissues: ['rotator-cuff', 'pec-tendon', 'proximal-biceps'], regions: ['shoulder', 'chest'] },
  { id: 'elbow', label: 'Elbows & triceps', tissues: ['distal-triceps', 'distal-biceps', 'elbow-flexor-origin', 'elbow-extensor-origin'], regions: ['elbow'] },
  { id: 'wrist', label: 'Wrists & grip', tissues: ['wrist-finger-flexors'], regions: ['wrist-hand'] },
  { id: 'back', label: 'Lower back', tissues: ['lumbar-spine'], regions: ['lower-back'] },
  { id: 'hip', label: 'Hips & hamstrings', tissues: ['proximal-hamstring', 'gluteal-tendons', 'hip-flexors'], regions: ['hip', 'glute', 'hamstring'] },
  { id: 'groin', label: 'Groin (adductors)', tissues: ['adductor-tendons'], regions: ['groin'] },
  { id: 'knee', label: 'Knees (patellar/quad)', tissues: ['patellar-tendon', 'quadriceps-tendon'], regions: ['knee', 'thigh-front'] },
  { id: 'achilles', label: 'Achilles & calves', tissues: ['achilles-tendon'], regions: ['achilles-ankle', 'calf'] },
]

/** Quiet: trained lately and not less than usual, but not in the last seven days. */
export type AreaExposure = ExposureStatus | 'quiet'
export type AreaStatus = { kind: 'symptom'; level: Exclude<SafetyLevel, 'none'> } | { kind: 'exposure'; status: AreaExposure }

export interface AreaSummary {
  group: AreaGroup
  status: AreaStatus
  /** Rolling last 7 days. */
  unitsLast7: number
  baselineUnits: number | null
  targetedLast7: number
  lastExerciseId: string | null
  daysSince: number | null
  /** Tendons with no work for two weeks or more while the rest of the area had some. */
  idle: TissueId[]
}

const EXPOSURE_ORDER: Record<ExposureStatus, number> = { spike: 5, gap: 4, below: 3, building: 2, 'in-range': 1, 'no-data': 0 }
const SAFETY_ORDER: Record<SafetyLevel, number> = { urgent: 4, stop: 3, caution: 2, monitor: 1, none: 0 }

export function summarizeAreas(exposure: ReadonlyMap<TissueId, TissueExposure>, constraints: SafetyConstraints): AreaSummary[] {
  return AREA_GROUPS.map((group) => {
    const members = group.tissues.map((t) => exposure.get(t)).filter((x): x is TissueExposure => !!x)
    const symptom = constraints.regions.filter((r) => group.regions.includes(r.region)).reduce<SafetyLevel>((m, r) => (SAFETY_ORDER[r.level] > SAFETY_ORDER[m] ? r.level : m), 'none')
    // One tendon without work says nothing about the others, so an area has a gap only when all of it does.
    const loaded = members.filter((m) => m.status !== 'gap' && m.status !== 'no-data')
    const unitsLast7 = members.reduce((t, m) => t + m.recent7Units, 0)
    const worst = loaded.reduce<ExposureStatus>((m, e) => (EXPOSURE_ORDER[e.status] > EXPOSURE_ORDER[m] ? e.status : m), 'no-data')
    const exp: AreaExposure = !loaded.length ? (members.some((m) => m.status === 'gap') ? 'gap' : 'no-data') : unitsLast7 === 0 && worst !== 'below' ? 'quiet' : worst
    const last = members.filter((m) => m.last).sort((a, b) => (a.daysSince ?? 1e9) - (b.daysSince ?? 1e9))[0]
    const baseline = members.reduce<number | null>((t, m) => (m.baselineUnits === null ? t : (t ?? 0) + m.baselineUnits), null)
    return {
      group,
      status: symptom !== 'none' ? { kind: 'symptom', level: symptom } : { kind: 'exposure', status: exp },
      unitsLast7,
      baselineUnits: baseline,
      targetedLast7: members.reduce((t, m) => t + m.recent7TargetedUnits, 0),
      lastExerciseId: last?.last?.exerciseId ?? null,
      daysSince: last?.daysSince ?? null,
      idle: loaded.length ? members.filter((m) => m.status === 'gap').map((m) => m.tissue) : [],
    }
  })
}

export function areaStatusLabel(s: AreaStatus): { text: string; tone: 'good' | 'info' | 'warn' | 'bad' | 'neutral' } {
  if (s.kind === 'symptom') {
    if (s.level === 'urgent') return { text: 'Get care', tone: 'bad' }
    if (s.level === 'stop') return { text: 'Paused', tone: 'bad' }
    if (s.level === 'caution') return { text: 'Hold loads', tone: 'warn' }
    return { text: 'Monitor', tone: 'info' }
  }
  switch (s.status) {
    case 'in-range':
      return { text: 'In usual range', tone: 'good' }
    case 'building':
      return { text: 'Building', tone: 'info' }
    case 'spike':
      return { text: 'Sharp increase', tone: 'warn' }
    case 'below':
      return { text: 'Lower than usual', tone: 'neutral' }
    case 'quiet':
      return { text: 'Not this week', tone: 'neutral' }
    case 'gap':
      return { text: 'Not for 2+ weeks', tone: 'neutral' }
    default:
      return { text: 'No recent data', tone: 'neutral' }
  }
}

/**
 * Relative tendon-load focus per area for the heat map: last-7-day exposure divided by the busiest
 * area's (0–1), plus whether the area carries a symptom flag. Descriptive only.
 */
export function focusIntensities(areas: readonly AreaSummary[]): Record<AreaGroupId, { intensity: number; flagged: boolean }> {
  const max = Math.max(0, ...areas.map((a) => a.unitsLast7))
  const out = {} as Record<AreaGroupId, { intensity: number; flagged: boolean }>
  for (const a of areas) {
    out[a.group.id] = {
      intensity: max > 0 ? Math.round((a.unitsLast7 / max) * 1000) / 1000 : 0,
      flagged: a.status.kind === 'symptom' && a.status.level !== 'monitor',
    }
  }
  return out
}

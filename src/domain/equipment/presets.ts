/**
 * Equipment presets used during onboarding. Every value is editable afterwards; presets are
 * starting points, not claims about any specific gym.
 */
import type { MassUnit } from '../units/mass'

export type PresetId =
  'commercial-lb' | 'commercial-kg' | 'home-lb' | 'home-kg' | 'minimal-lb' | 'minimal-kg'

export interface EquipmentDraft {
  kind:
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
  name: string
  unit: MassUnit
  barWeight?: number
  collarsWeight?: number
  plates?: { weight: number; pairs: number }[]
  dumbbells?: number[]
  stack?: { min: number; max: number; step: number }
  cableRatio?: string
  smallestIncrement?: number
  model?: string
}

function range(from: number, to: number, step: number): number[] {
  const out: number[] = []
  for (let v = from; v <= to + 1e-9; v += step) out.push(Math.round(v * 100) / 100)
  return out
}

const LB_PLATES_COMMERCIAL = [
  { weight: 45, pairs: 8 },
  { weight: 35, pairs: 2 },
  { weight: 25, pairs: 4 },
  { weight: 10, pairs: 4 },
  { weight: 5, pairs: 4 },
  { weight: 2.5, pairs: 4 },
]
const KG_PLATES_COMMERCIAL = [
  { weight: 25, pairs: 8 },
  { weight: 20, pairs: 4 },
  { weight: 15, pairs: 2 },
  { weight: 10, pairs: 4 },
  { weight: 5, pairs: 4 },
  { weight: 2.5, pairs: 4 },
  { weight: 1.25, pairs: 4 },
]

export const PRESET_LABEL: Record<PresetId, string> = {
  'commercial-lb': 'Commercial gym (lb plates)',
  'commercial-kg': 'Commercial gym (kg plates)',
  'home-lb': 'Home gym (lb)',
  'home-kg': 'Home gym (kg)',
  'minimal-lb': 'Minimal: dumbbells, bands, bodyweight (lb)',
  'minimal-kg': 'Minimal: dumbbells, bands, bodyweight (kg)',
}

export function equipmentPreset(id: PresetId): EquipmentDraft[] {
  const unit: MassUnit = id.endsWith('kg') ? 'kg' : 'lb'
  const lb = unit === 'lb'
  const bar = lb ? 45 : 20
  if (id.startsWith('commercial')) {
    return [
      {
        kind: 'barbell',
        name: lb ? 'Barbell (45 lb)' : 'Barbell (20 kg)',
        unit,
        barWeight: bar,
        collarsWeight: 0,
      },
      {
        kind: 'plates',
        name: 'Plates',
        unit,
        plates: lb ? LB_PLATES_COMMERCIAL : KG_PLATES_COMMERCIAL,
      },
      { kind: 'rack', name: 'Squat rack', unit },
      { kind: 'bench', name: 'Flat / adjustable bench', unit },
      {
        kind: 'dumbbells',
        name: 'Dumbbells',
        unit,
        dumbbells: lb ? range(5, 120, 5) : range(2, 50, 2),
      },
      {
        kind: 'cable',
        name: 'Cable station',
        unit,
        stack: lb ? { min: 5, max: 200, step: 5 } : { min: 2.5, max: 100, step: 2.5 },
        cableRatio: '1:1',
      },
      {
        kind: 'machine-selectorized',
        name: 'Lat pulldown',
        unit,
        stack: lb ? { min: 10, max: 300, step: 10 } : { min: 5, max: 140, step: 5 },
      },
      {
        kind: 'machine-selectorized',
        name: 'Seated row',
        unit,
        stack: lb ? { min: 10, max: 300, step: 10 } : { min: 5, max: 140, step: 5 },
      },
      {
        kind: 'machine-selectorized',
        name: 'Leg extension',
        unit,
        stack: lb ? { min: 10, max: 250, step: 10 } : { min: 5, max: 115, step: 5 },
      },
      {
        kind: 'machine-selectorized',
        name: 'Leg curl',
        unit,
        stack: lb ? { min: 10, max: 250, step: 10 } : { min: 5, max: 115, step: 5 },
      },
      { kind: 'machine-plate-loaded', name: 'Leg press (plate-loaded)', unit },
      {
        kind: 'trap-bar',
        name: lb ? 'Trap bar (55 lb)' : 'Trap bar (25 kg)',
        unit,
        barWeight: lb ? 55 : 25,
      },
      {
        kind: 'ez-bar',
        name: lb ? 'EZ bar (25 lb)' : 'EZ bar (10 kg)',
        unit,
        barWeight: lb ? 25 : 10,
      },
      { kind: 'bodyweight-station', name: 'Pull-up / dip station', unit },
      { kind: 'band', name: 'Resistance bands', unit },
    ]
  }
  if (id.startsWith('home')) {
    return [
      {
        kind: 'barbell',
        name: lb ? 'Barbell (45 lb)' : 'Barbell (20 kg)',
        unit,
        barWeight: bar,
        collarsWeight: 0,
      },
      {
        kind: 'plates',
        name: 'Plates',
        unit,
        plates: lb
          ? [
              { weight: 45, pairs: 4 },
              { weight: 25, pairs: 2 },
              { weight: 10, pairs: 2 },
              { weight: 5, pairs: 2 },
              { weight: 2.5, pairs: 2 },
            ]
          : [
              { weight: 20, pairs: 4 },
              { weight: 10, pairs: 2 },
              { weight: 5, pairs: 2 },
              { weight: 2.5, pairs: 2 },
              { weight: 1.25, pairs: 2 },
            ],
      },
      { kind: 'rack', name: 'Squat rack', unit },
      { kind: 'bench', name: 'Bench', unit },
      {
        kind: 'dumbbells',
        name: 'Adjustable dumbbells',
        unit,
        dumbbells: lb ? range(5, 50, 2.5) : range(2, 24, 2),
      },
      { kind: 'bodyweight-station', name: 'Pull-up bar', unit },
      { kind: 'band', name: 'Resistance bands', unit },
    ]
  }
  return [
    {
      kind: 'dumbbells',
      name: 'Dumbbells',
      unit,
      dumbbells: lb ? range(5, 50, 5) : range(2, 24, 2),
    },
    { kind: 'bodyweight-station', name: 'Pull-up bar', unit },
    { kind: 'band', name: 'Resistance bands', unit },
  ]
}

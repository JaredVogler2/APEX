/**
 * Mass units. Canonical storage unit is the kilogram; 1 lb = 0.45359237 kg exactly (international
 * avoirdupois pound). All conversions are pure; rounding is for presentation only.
 */
export type MassUnit = 'kg' | 'lb'

export const KG_PER_LB = 0.45359237
export const MASS_EPSILON_KG = 1e-6

export interface EnteredMass {
  readonly value: number
  readonly unit: MassUnit
}

export function toKg(value: number, unit: MassUnit): number {
  return unit === 'kg' ? value : value * KG_PER_LB
}

export function fromKg(kg: number, unit: MassUnit): number {
  return unit === 'kg' ? kg : kg / KG_PER_LB
}

export function enteredToKg(entered: EnteredMass): number {
  return toKg(entered.value, entered.unit)
}

/** Round to a given step (e.g. 0.5 lb), half away from zero, with float-noise cleanup. */
export function roundToStep(value: number, step: number): number {
  if (!(step > 0)) throw new RangeError('step must be > 0')
  const n = Math.round((value + Math.sign(value) * 1e-9) / step) * step
  return cleanFloat(n)
}

export function floorToStep(value: number, step: number): number {
  if (!(step > 0)) throw new RangeError('step must be > 0')
  return cleanFloat(Math.floor(value / step + 1e-9) * step)
}

export function ceilToStep(value: number, step: number): number {
  if (!(step > 0)) throw new RangeError('step must be > 0')
  return cleanFloat(Math.ceil(value / step - 1e-9) * step)
}

/** Removes binary floating noise such as 142.50000000000003. */
export function cleanFloat(n: number): number {
  return Math.round(n * 1e9) / 1e9
}

export function massEquals(aKg: number, bKg: number): boolean {
  return Math.abs(aKg - bKg) <= MASS_EPSILON_KG
}

export function massGte(aKg: number, bKg: number): boolean {
  return aKg >= bKg - MASS_EPSILON_KG
}

/**
 * Display value in the requested unit. When the record was entered in the same unit, the exact
 * entered value is shown (no conversion drift).
 */
export function displayMass(
  kg: number,
  unit: MassUnit,
  entered?: EnteredMass | null,
  decimals = 1,
): number {
  if (entered && entered.unit === unit && massEquals(enteredToKg(entered), kg)) return entered.value
  const v = fromKg(kg, unit)
  const f = 10 ** decimals
  return Math.round(v * f) / f
}

const withCommas = (s: string) => s.replace(/^-?\d+/, (whole) => whole.replace(/\B(?=(\d{3})+$)/g, ','))

export function formatMass(
  kg: number | null | undefined,
  unit: MassUnit,
  opts: { entered?: EnteredMass | null; decimals?: number; withUnit?: boolean } = {},
): string {
  if (kg === null || kg === undefined || !Number.isFinite(kg)) return '—'
  const v = displayMass(kg, unit, opts.entered ?? null, opts.decimals ?? 1)
  const s = Number.isInteger(v) ? v.toString() : v.toFixed(opts.decimals ?? 1).replace(/\.?0+$/, '')
  // Without a unit the text may end up in a number field, where a comma would break it.
  return opts.withUnit === false ? s : `${withCommas(s)} ${unit}`
}

/** An estimate, in whole numbers from 50 up: it isn't more exact than that. */
export const formatEstimate = (kg: number, unit: MassUnit): string => formatMass(kg, unit, { decimals: fromKg(kg, unit) >= 50 ? 0 : 1 })

/** How far an estimate is from its target, as exact as the estimate itself. */
export const formatToGo = (kg: number, unit: MassUnit): string => formatMass(kg, unit, { decimals: fromKg(kg, unit) >= 1 ? 0 : 1 })

/** A weekly trend: "+1.9 lb/week", or "steady" when it would read as zero. */
export function formatTrend(perWeekKg: number, unit: MassUnit): string {
  const v = Math.round(Math.abs(fromKg(perWeekKg, unit)) * 10) / 10
  return v === 0 ? 'steady' : `${perWeekKg > 0 ? '+' : '−'}${v} ${unit}/week`
}

/** Default plate-friendly increments by unit. */
export const DEFAULT_INCREMENT: Record<MassUnit, number> = { kg: 2.5, lb: 5 }

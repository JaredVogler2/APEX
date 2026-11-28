/**
 * DOTS score (optional). Coefficients and body-weight bounds match the open-source OpenPowerlifting
 * implementation (crates/coefficients/src/dots.rs, MIT): coefficient = 500 / (A·bw⁴ + B·bw³ +
 * C·bw² + D·bw + E), with bw clamped to 40–210 kg (men's set) or 40–150 kg (women's set).
 * APEX shows DOTS only when the athlete has chosen a coefficient set and has a body mass.
 */
export type DotsCategory = 'male' | 'female'

const COEF: Record<
  DotsCategory,
  { a: number; b: number; c: number; d: number; e: number; min: number; max: number }
> = {
  male: {
    a: -0.000001093,
    b: 0.0007391293,
    c: -0.1918759221,
    d: 24.0900756,
    e: -307.75076,
    min: 40,
    max: 210,
  },
  female: {
    a: -0.0000010706,
    b: 0.0005158568,
    c: -0.1126655495,
    d: 13.6175032,
    e: -57.96288,
    min: 40,
    max: 150,
  },
}

export function dotsCoefficient(bodyMassKg: number, category: DotsCategory): number {
  const k = COEF[category]
  const bw = Math.min(k.max, Math.max(k.min, bodyMassKg))
  return 500 / (k.a * bw ** 4 + k.b * bw ** 3 + k.c * bw ** 2 + k.d * bw + k.e)
}

export function dots(
  totalKg: number | null,
  bodyMassKg: number | null,
  category: DotsCategory | null,
): number | null {
  if (!category || totalKg === null || bodyMassKg === null || totalKg <= 0 || bodyMassKg <= 0)
    return null
  return totalKg * dotsCoefficient(bodyMassKg, category)
}

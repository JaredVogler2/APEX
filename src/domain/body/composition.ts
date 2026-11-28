/**
 * Body composition math: fat-free mass index (FFMI), lean and fat mass, imperial conversions and a
 * tape-measure body-fat estimate. Pure and deterministic.
 *
 *   FFMI            = fat-free mass (kg) / height (m)²                  (Kouri et al. 1995)
 *   normalized FFMI = FFMI + 6.3 × (1.80 − height m)                   (Kouri et al. 1995 abstract;
 *                     many online calculators use 6.1 — ≤ 0.05 difference for typical heights)
 *
 * Fat-free mass is everything that is not fat (muscle, water, bone, organs) — it is not "muscle".
 * Body-fat estimates differ by method (often ±3–5 percentage points), which moves FFMI by roughly
 * ±1; compare entries made with the same method.
 */

export const CM_PER_IN = 2.54
export const IN_PER_FT = 12
export const NORMALIZE_COEF = 6.3
export const NORMALIZE_HEIGHT_M = 1.8

export function ftInToCm(ft: number, inch: number): number {
  return (ft * IN_PER_FT + inch) * CM_PER_IN
}

/** Whole feet and inches rounded to the nearest 0.5 in (5′11.5″). */
export function cmToFtIn(cm: number): { ft: number; inch: number } {
  const totalIn = Math.round((cm / CM_PER_IN) * 2) / 2
  const ft = Math.floor(totalIn / IN_PER_FT)
  return { ft, inch: Math.round((totalIn - ft * IN_PER_FT) * 2) / 2 }
}

export function formatHeight(cm: number, system: 'imperial' | 'metric'): string {
  if (system === 'metric') return `${Math.round(cm)} cm`
  const { ft, inch } = cmToFtIn(cm)
  return `${ft}′${inch % 1 ? inch.toFixed(1) : inch}″`
}

export function fatMassKg(weightKg: number, bodyFatPct: number): number {
  return weightKg * (bodyFatPct / 100)
}

export function leanMassKg(weightKg: number, bodyFatPct: number): number {
  return weightKg - fatMassKg(weightKg, bodyFatPct)
}

export function ffmi(leanKg: number, heightCm: number): number {
  const m = heightCm / 100
  return leanKg / (m * m)
}

export function normalizedFfmi(ffmiValue: number, heightCm: number): number {
  return ffmiValue + NORMALIZE_COEF * (NORMALIZE_HEIGHT_M - heightCm / 100)
}

export const LIMITS = {
  heightCm: { min: 120, max: 230 },
  weightKg: { min: 30, max: 300 },
  bodyFatPct: { min: 3, max: 60 },
} as const

export interface CompositionResult {
  weightKg: number
  bodyFatPct: number
  heightCm: number
  fatKg: number
  leanKg: number
  ffmi: number
  normalizedFfmi: number
}

export type CompositionError = 'height' | 'weight' | 'bodyFat'

/** Validates inputs (plausible adult ranges) and returns every derived value, or the bad field. */
export function composition(input: { weightKg: number | null; bodyFatPct: number | null; heightCm: number | null }): { ok: true; value: CompositionResult } | { ok: false; error: CompositionError } {
  const { weightKg, bodyFatPct, heightCm } = input
  if (heightCm === null || !Number.isFinite(heightCm) || heightCm < LIMITS.heightCm.min || heightCm > LIMITS.heightCm.max) return { ok: false, error: 'height' }
  if (weightKg === null || !Number.isFinite(weightKg) || weightKg < LIMITS.weightKg.min || weightKg > LIMITS.weightKg.max) return { ok: false, error: 'weight' }
  if (bodyFatPct === null || !Number.isFinite(bodyFatPct) || bodyFatPct < LIMITS.bodyFatPct.min || bodyFatPct > LIMITS.bodyFatPct.max) return { ok: false, error: 'bodyFat' }
  const leanKg = leanMassKg(weightKg, bodyFatPct)
  const f = ffmi(leanKg, heightCm)
  return { ok: true, value: { weightKg, bodyFatPct, heightCm, fatKg: weightKg - leanKg, leanKg, ffmi: f, normalizedFfmi: normalizedFfmi(f, heightCm) } }
}

/**
 * U.S. Navy circumference method (Hodgdon & Beckett 1984), inches. Men: waist at the navel and
 * neck; women: waist at the narrowest point, hips at the widest, and neck. A rough estimate.
 */
export function navyBodyFatPct(input: { sex: 'male' | 'female'; heightIn: number; neckIn: number; waistIn: number; hipIn?: number | null }): number | null {
  const { sex, heightIn, neckIn, waistIn } = input
  if (!(heightIn > 0 && neckIn > 0 && waistIn > 0)) return null
  let pct: number
  if (sex === 'male') {
    if (waistIn - neckIn <= 0) return null
    pct = 86.01 * Math.log10(waistIn - neckIn) - 70.041 * Math.log10(heightIn) + 36.76
  } else {
    const hip = input.hipIn ?? 0
    if (!(hip > 0) || waistIn + hip - neckIn <= 0) return null
    pct = 163.205 * Math.log10(waistIn + hip - neckIn) - 97.684 * Math.log10(heightIn) - 78.387
  }
  if (!Number.isFinite(pct) || pct < LIMITS.bodyFatPct.min || pct > LIMITS.bodyFatPct.max) return null
  return Math.round(pct * 10) / 10
}

/**
 * Plain-language context for a normalized FFMI. Reference points only — not grades, and never a
 * claim about how someone trains: young-adult population medians (Schutz et al. 2002) and the
 * highest values seen among non-using men in one 1995 athlete sample (Kouri et al.).
 */
export function ffmiContext(normalized: number, sex: 'male' | 'female' | null): string {
  const median = sex === 'female' ? 15.4 : sex === 'male' ? 18.9 : null
  const parts: string[] = []
  if (median !== null) {
    const diff = normalized - median
    parts.push(
      Math.abs(diff) < 0.5
        ? `About the young-adult ${sex === 'female' ? "women's" : "men's"} median (${median}).`
        : `${Math.abs(diff).toFixed(1)} ${diff > 0 ? 'above' : 'below'} the young-adult ${sex === 'female' ? "women's" : "men's"} median (${median}).`,
    )
  } else {
    parts.push("Young-adult medians are about 18.9 for men and 15.4 for women. Set your category in Profile for a closer comparison.")
  }
  if (sex !== 'female' && normalized >= 24) {
    parts.push('In one 1995 sample of male athletes, non-users topped out near 25. It is a reference point, not a hard limit.')
  }
  return parts.join(' ')
}

export interface CompositionEntryLike {
  id: string
  localDate: string
  measuredAt: number
  bodyFatPct: number
  weightKg: number | null
  muscleMassKg: number | null
  method: string
}

export interface WeighInLike {
  localDate: string
  measuredAt: number
  kg: number
}

export interface CompositionPoint {
  id: string
  localDate: string
  bodyFatPct: number
  method: string
  weightKg: number | null
  weightSource: 'entry' | 'weigh-in' | null
  fatKg: number | null
  leanKg: number | null
  ffmi: number | null
  normalizedFfmi: number | null
  muscleMassKg: number | null
}

const DAY = 86_400_000

/**
 * Series for charts. Weight comes from the entry itself, else the nearest weigh-in within 3 days
 * (never interpolated or invented); without weight or height only body-fat % is shown.
 */
export function compositionSeries(entries: readonly CompositionEntryLike[], weighIns: readonly WeighInLike[], heightCm: number | null): CompositionPoint[] {
  const sortedW = [...weighIns].sort((a, b) => a.measuredAt - b.measuredAt)
  return [...entries]
    .sort((a, b) => a.measuredAt - b.measuredAt || a.id.localeCompare(b.id))
    .map((e) => {
      let weightKg = e.weightKg
      let weightSource: CompositionPoint['weightSource'] = weightKg !== null ? 'entry' : null
      if (weightKg === null) {
        let best: WeighInLike | null = null
        for (const w of sortedW) {
          const d = Math.abs(w.measuredAt - e.measuredAt)
          if (d <= 3 * DAY && (!best || d < Math.abs(best.measuredAt - e.measuredAt))) best = w
        }
        if (best) {
          weightKg = best.kg
          weightSource = 'weigh-in'
        }
      }
      const r = weightKg !== null && heightCm !== null ? composition({ weightKg, bodyFatPct: e.bodyFatPct, heightCm }) : null
      const v = r?.ok ? r.value : null
      return {
        id: e.id,
        localDate: e.localDate,
        bodyFatPct: e.bodyFatPct,
        method: e.method,
        weightKg,
        weightSource,
        fatKg: weightKg !== null ? fatMassKg(weightKg, e.bodyFatPct) : null,
        leanKg: weightKg !== null ? leanMassKg(weightKg, e.bodyFatPct) : null,
        ffmi: v?.ffmi ?? null,
        normalizedFfmi: v?.normalizedFfmi ?? null,
        muscleMassKg: e.muscleMassKg,
      }
    })
}

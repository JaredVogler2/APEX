/**
 * Body-mass trend: time-aware exponential smoothing that handles irregular weigh-ins
 * (weight per gap = 1 − (1 − α)^days, α = 0.1/day, in the spirit of an exponentially smoothed
 * moving average). Shown only with ≥ 3 entries; changes are trend-to-trend, not raw-to-raw.
 */
import { dayNumber, type LocalDate } from '../time/time'

export interface BodyEntry {
  id: string
  at: number
  localDate: LocalDate
  kg: number
}

export interface BodyTrendPoint extends BodyEntry {
  trendKg: number
}

export interface BodyTrend {
  points: BodyTrendPoint[]
  currentKg: number | null
  change7Kg: number | null
  change28Kg: number | null
  enoughData: boolean
}

export function bodyTrend(entries: readonly BodyEntry[], alphaPerDay = 0.1): BodyTrend {
  const sorted = [...entries].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
  const points: BodyTrendPoint[] = []
  let trend: number | null = null
  let prevAt: number | null = null
  for (const e of sorted) {
    if (trend === null || prevAt === null) trend = e.kg
    else {
      const days = Math.max(0, (e.at - prevAt) / 86_400_000)
      const w = 1 - Math.pow(1 - alphaPerDay, Math.max(days, 1 / 24))
      trend = trend + w * (e.kg - trend)
    }
    prevAt = e.at
    points.push({ ...e, trendKg: trend })
  }
  const enoughData = points.length >= 3
  const last = points[points.length - 1]
  const at = (daysBack: number): number | null => {
    if (!last) return null
    const target = dayNumber(last.localDate) - daysBack
    const candidate = [...points].reverse().find((p) => dayNumber(p.localDate) <= target)
    return candidate ? candidate.trendKg : null
  }
  const a7 = at(7)
  const a28 = at(28)
  return {
    points,
    currentKg: enoughData && last ? last.trendKg : (last?.kg ?? null),
    change7Kg: enoughData && last && a7 !== null ? last.trendKg - a7 : null,
    change28Kg: enoughData && last && a28 !== null ? last.trendKg - a28 : null,
    enoughData,
  }
}

/** Trend body mass in effect on a date (last trend point on or before it), or null. */
export function bodyMassOn(trend: BodyTrend, date: LocalDate): number | null {
  const d = dayNumber(date)
  let v: number | null = null
  for (const p of trend.points) if (dayNumber(p.localDate) <= d) v = p.trendKg
  return v
}

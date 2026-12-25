/**
 * Robust statistics used across analytics: median/MAD, Theil–Sen slope with a rank-based
 * confidence interval (Sen 1968), and a seeded bootstrap. Pure and deterministic.
 */
import { mulberry32 } from '../ids/ids'

export function median(xs: readonly number[]): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

export function mad(xs: readonly number[]): number | null {
  const m = median(xs)
  if (m === null) return null
  return median(xs.map((x) => Math.abs(x - m)))
}

export function quantile(xs: readonly number[], q: number): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const pos = (s.length - 1) * Math.min(1, Math.max(0, q))
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo)
}

export interface TheilSen {
  slope: number
  intercept: number
  /** ~95% CI on the slope (Sen's rank-based interval). null when n is too small. */
  low: number | null
  high: number | null
  n: number
}

/** Standard normal quantile for 0.975. */
const Z975 = 1.959963984540054

export function theilSen(points: readonly { x: number; y: number }[]): TheilSen | null {
  const n = points.length
  if (n < 2) return null
  const slopes: number[] = []
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = points[j]!.x - points[i]!.x
      if (dx !== 0) slopes.push((points[j]!.y - points[i]!.y) / dx)
    }
  }
  if (!slopes.length) return null
  slopes.sort((a, b) => a - b)
  const slope = median(slopes)! + 0 // normalize −0
  const intercept = median(points.map((p) => p.y - slope * p.x))!
  // Sen (1968): C = z · sqrt(n(n−1)(2n+5)/18); bounds at ranks (N − C)/2 and (N + C)/2.
  let low: number | null = null
  let high: number | null = null
  if (n >= 4) {
    const N = slopes.length
    const C = Z975 * Math.sqrt((n * (n - 1) * (2 * n + 5)) / 18)
    const lo = Math.floor((N - C) / 2)
    const hi = Math.ceil((N + C) / 2)
    if (lo >= 0 && hi - 1 < N && lo < N) {
      low = slopes[Math.max(0, lo)]!
      high = slopes[Math.min(N - 1, hi - 1)]!
    }
  }
  return { slope, intercept, low, high, n }
}

/** Least-squares slope. Uses every point, so it tells two rates apart with less data than Theil–Sen. */
export function leastSquaresSlope(points: readonly { x: number; y: number }[]): number | null {
  const n = points.length
  const mx = points.reduce((t, p) => t + p.x, 0) / n
  const my = points.reduce((t, p) => t + p.y, 0) / n
  const sxx = points.reduce((t, p) => t + (p.x - mx) ** 2, 0)
  return n >= 2 && sxx > 0 ? points.reduce((t, p) => t + (p.x - mx) * (p.y - my), 0) / sxx : null
}

/** Seeded percentile bootstrap of a statistic over values. */
export function bootstrapCI(
  values: readonly number[],
  stat: (xs: number[]) => number,
  opts: { iterations?: number; seed?: number; alpha?: number } = {},
): { low: number; high: number } | null {
  if (values.length < 3) return null
  const it = opts.iterations ?? 1000
  const rand = mulberry32(opts.seed ?? 12345)
  const out: number[] = []
  for (let k = 0; k < it; k++) {
    const sample = Array.from(
      { length: values.length },
      () => values[Math.floor(rand() * values.length)]!,
    )
    out.push(stat(sample))
  }
  const a = opts.alpha ?? 0.05
  return { low: quantile(out, a / 2)!, high: quantile(out, 1 - a / 2)! }
}

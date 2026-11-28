/**
 * Plate math. All arithmetic runs in the equipment's own unit to avoid conversion artifacts, using
 * integer units (weights × 100 reduced by their GCD) for an exact bounded-knapsack search.
 * Default policy is round-down: the bar is never loaded heavier than the target.
 */
export interface PlatePair {
  weight: number
  pairs: number
}

export interface BarSetup {
  barWeight: number
  collarsWeight?: number
  plates: readonly PlatePair[]
}

export interface PlateSolution {
  /** Plates for ONE side, heaviest first. */
  perSide: number[]
  total: number
  target: number
  exact: boolean
  /** total − target (≤ 0 in round-down mode unless the target is below the empty bar). */
  delta: number
  note: 'ok' | 'below-bar' | 'inventory-limit'
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b)
}

const SCALE = 100

/** Best per-side plate combination for a target total load. */
export function solvePlates(
  target: number,
  setup: BarSetup,
  mode: 'round-down' | 'nearest' = 'round-down',
): PlateSolution {
  const fixed = setup.barWeight + (setup.collarsWeight ?? 0)
  const empty: PlateSolution = {
    perSide: [],
    total: fixed,
    target,
    exact: Math.abs(target - fixed) < 1e-9,
    delta: round2(fixed - target),
    note: 'ok',
  }
  if (target <= fixed + 1e-9) return { ...empty, note: target < fixed - 1e-9 ? 'below-bar' : 'ok' }

  const plates = setup.plates.filter((p) => p.weight > 0 && p.pairs > 0)
  if (!plates.length) return { ...empty, note: 'inventory-limit' }
  const unitsRaw = plates.map((p) => Math.round(p.weight * SCALE))
  const g = unitsRaw.reduce((a, b) => gcd(a, b))
  const items: { w: number; units: number }[] = []
  plates.forEach((p, i) => {
    for (let k = 0; k < p.pairs; k++) items.push({ w: p.weight, units: unitsRaw[i]! / g })
  })
  items.sort((a, b) => b.units - a.units)
  const perSideTarget = (target - fixed) / 2
  const targetUnits = Math.floor((perSideTarget * SCALE) / g + 1e-6)
  const maxUnits = items.reduce((s, it) => s + it.units, 0)
  const cap = Math.min(
    maxUnits,
    mode === 'nearest' ? targetUnits + Math.max(...items.map((i) => i.units)) : targetUnits,
  )

  // 0/1 knapsack over individual plates. dp[s] = fewest plates reaching exactly s; ties prefer
  // heavier plates first (the conventional way to load a bar).
  const INF = Number.MAX_SAFE_INTEGER
  const dp = new Array<number>(cap + 1).fill(INF)
  const dpItems = new Array<Uint8Array | null>(cap + 1).fill(null)
  dp[0] = 0
  dpItems[0] = new Uint8Array(items.length)
  const heavierFirst = (a: Uint8Array, b: Uint8Array): boolean => {
    // Items are sorted heaviest first, so the first index where selections differ decides.
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return (a[i] ?? 0) > (b[i] ?? 0)
    }
    return false
  }
  for (let i = 0; i < items.length; i++) {
    const u = items[i]!.units
    for (let s = cap; s >= u; s--) {
      const base = dpItems[s - u]
      if (!base || base[i]) continue
      const count = dp[s - u]! + 1
      const next = base.slice()
      next[i] = 1
      if (count < dp[s]! || (count === dp[s]! && heavierFirst(next, dpItems[s]!))) {
        dp[s] = count
        dpItems[s] = next
      }
    }
  }
  let best = -1
  if (mode === 'round-down') {
    for (let s = Math.min(targetUnits, cap); s >= 0; s--)
      if (dp[s]! < INF) {
        best = s
        break
      }
  } else {
    let bestDist = Infinity
    for (let s = 0; s <= cap; s++) {
      if (dp[s]! >= INF) continue
      const dist = Math.abs(s - (perSideTarget * SCALE) / g)
      if (dist < bestDist - 1e-9) {
        bestDist = dist
        best = s
      }
    }
  }
  const sel = best >= 0 ? dpItems[best]! : new Uint8Array(items.length)
  const perSide = items
    .filter((_, i) => sel[i])
    .map((it) => it.w)
    .sort((a, b) => b - a)
  const total = round2(fixed + 2 * perSide.reduce((a, b) => a + b, 0))
  const reachedMax = best === maxUnits && targetUnits > maxUnits
  return {
    perSide,
    total,
    target,
    exact: Math.abs(total - target) < 1e-6,
    delta: round2(total - target),
    note: reachedMax ? 'inventory-limit' : 'ok',
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

/** Smallest load jump the setup allows (2 × lightest plate with at least one pair). */
export function smallestJump(setup: BarSetup): number | null {
  const ws = setup.plates.filter((p) => p.pairs > 0 && p.weight > 0).map((p) => p.weight)
  return ws.length ? round2(2 * Math.min(...ws)) : null
}

/** Achievable dumbbell (per hand): round-down picks the heaviest ≤ target. */
export function pickDumbbell(
  target: number,
  available: readonly number[],
  mode: 'round-down' | 'nearest' = 'round-down',
): number | null {
  const sorted = [...available].sort((a, b) => a - b)
  if (!sorted.length) return null
  if (mode === 'round-down') {
    let pick: number | null = null
    for (const w of sorted) if (w <= target + 1e-9) pick = w
    return pick ?? sorted[0]!
  }
  return sorted.reduce(
    (best, w) => (Math.abs(w - target) < Math.abs(best - target) ? w : best),
    sorted[0]!,
  )
}

/** Machine stack value snapped to the pin grid. */
export function snapToStack(
  target: number,
  stack: { min: number; max: number; step: number },
  mode: 'round-down' | 'nearest' = 'round-down',
): number {
  const k = (target - stack.min) / stack.step
  const n = mode === 'round-down' ? Math.floor(k + 1e-9) : Math.round(k)
  return round2(Math.min(stack.max, Math.max(stack.min, stack.min + n * stack.step)))
}

/** Next heavier / lighter dumbbell for steppers. */
export function stepDumbbell(current: number, available: readonly number[], dir: 1 | -1): number {
  const sorted = [...new Set(available)].sort((a, b) => a - b)
  if (!sorted.length) return current
  if (dir > 0) return sorted.find((w) => w > current + 1e-9) ?? sorted[sorted.length - 1]!
  return [...sorted].reverse().find((w) => w < current - 1e-9) ?? sorted[0]!
}

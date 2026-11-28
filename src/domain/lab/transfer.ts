/**
 * Exploratory "transfer" associations: does more work on a supporting exercise in one week go
 * with a better main-lift change the following week? Pure and deterministic.
 *
 * Deliberately modest: weekly first differences remove the shared upward trend, Spearman rank
 * correlation resists outliers, a minimum number of paired weeks is required, labels stop at
 * "moderate", every result is marked exploratory with the multiple-comparison and shared-fatigue
 * caveats, and the output is a testable experiment — never "drop this exercise" or a transfer
 * coefficient.
 */
import { dayNumber, weekStart, type LocalDate } from '../time/time'

export interface TransferCandidate {
  exerciseId: string
  name: string
  /** Hard (non-warm-up, completed) sets of this exercise with their dates. */
  sets: readonly { localDate: LocalDate }[]
}

export interface TransferInput {
  /** Main-lift comparable estimates per session (kg). */
  main: readonly { localDate: LocalDate; e1rm: number | null }[]
  candidates: readonly TransferCandidate[]
  asOf: LocalDate
  /** Weeks to look back (default 20). */
  weeks?: number
  /** Paired weeks needed for a candidate (default 8). */
  minWeeks?: number
}

export type Strength = 'none' | 'weak' | 'moderate'

export interface TransferFinding {
  exerciseId: string
  name: string
  rho: number
  pairedWeeks: number
  direction: 'positive' | 'negative' | 'none'
  strength: Strength
  /** A testable next step (an experiment), or null when there is nothing worth testing. */
  testable: string | null
}

export interface TransferReport {
  findings: TransferFinding[]
  /** Candidates without enough paired weeks. */
  sparse: { exerciseId: string; name: string; pairedWeeks: number }[]
  cautions: string[]
}

/** Spearman rank correlation with average ranks for ties; null when undefined. */
export function spearman(x: readonly number[], y: readonly number[]): number | null {
  const n = x.length
  if (n < 3 || y.length !== n) return null
  const rank = (v: readonly number[]) => {
    const idx = v.map((val, i) => ({ val, i })).sort((a, b) => a.val - b.val)
    const r = new Array<number>(n)
    for (let i = 0; i < n;) {
      let j = i
      while (j + 1 < n && idx[j + 1]!.val === idx[i]!.val) j++
      for (let k = i; k <= j; k++) r[idx[k]!.i] = (i + j) / 2 + 1
      i = j + 1
    }
    return r
  }
  const rx = rank(x)
  const ry = rank(y)
  const mx = rx.reduce((a, b) => a + b, 0) / n
  const my = ry.reduce((a, b) => a + b, 0) / n
  let num = 0
  let dx = 0
  let dy = 0
  for (let i = 0; i < n; i++) {
    num += (rx[i]! - mx) * (ry[i]! - my)
    dx += (rx[i]! - mx) ** 2
    dy += (ry[i]! - my) ** 2
  }
  return dx && dy ? num / Math.sqrt(dx * dy) : null
}

export function transferAssociations(input: TransferInput): TransferReport {
  const weeks = input.weeks ?? 20
  const minWeeks = input.minWeeks ?? 8
  const last = dayNumber(weekStart(input.asOf))
  const first = last - (weeks - 1) * 7
  const weekIndex = (d: LocalDate) => Math.floor((dayNumber(weekStart(d)) - first) / 7)

  // Main lift: best comparable estimate per week, then the change from the previous logged week.
  const best = new Array<number | null>(weeks).fill(null)
  for (const p of input.main) {
    if (p.e1rm === null) continue
    const w = weekIndex(p.localDate)
    if (w < 0 || w >= weeks) continue
    best[w] = Math.max(best[w] ?? -Infinity, p.e1rm)
  }
  const change = new Array<number | null>(weeks).fill(null)
  for (let w = 1; w < weeks; w++)
    if (best[w] !== null && best[w - 1] !== null) change[w] = best[w]! - best[w - 1]!

  const findings: TransferFinding[] = []
  const sparse: TransferReport['sparse'] = []
  for (const c of input.candidates) {
    const volume = new Array<number>(weeks).fill(0)
    for (const s of c.sets) {
      const w = weekIndex(s.localDate)
      if (w >= 0 && w < weeks) volume[w]!++
    }
    // Exposure in week w−1 against the main-lift change into week w.
    const xs: number[] = []
    const ys: number[] = []
    for (let w = 1; w < weeks; w++) {
      if (change[w] === null) continue
      xs.push(volume[w - 1]!)
      ys.push(change[w]!)
    }
    const varied = new Set(xs).size > 1
    if (xs.length < minWeeks || !varied) {
      sparse.push({ exerciseId: c.exerciseId, name: c.name, pairedWeeks: varied ? xs.length : 0 })
      continue
    }
    const rho = spearman(xs, ys) ?? 0
    const a = Math.abs(rho)
    const strength: Strength = a >= 0.5 ? 'moderate' : a >= 0.3 ? 'weak' : 'none'
    const direction = strength === 'none' ? 'none' : rho > 0 ? 'positive' : 'negative'
    findings.push({
      exerciseId: c.exerciseId,
      name: c.name,
      rho: Math.round(rho * 100) / 100,
      pairedWeeks: xs.length,
      direction,
      strength,
      testable:
        direction === 'positive'
          ? `Test it: keep ${c.name} steady twice a week for 4 weeks and compare with your baseline.`
          : direction === 'negative'
            ? `Before dropping ${c.name}, test a lighter dose for 3–4 weeks — the link may be shared fatigue.`
            : null,
    })
  }
  findings.sort((a, b) => Math.abs(b.rho) - Math.abs(a.rho) || a.name.localeCompare(b.name))

  const checked = findings.length
  const cautions = [
    'Exploratory: these are correlations in your own logs, not proof that one exercise transfers to another.',
    'Weeks with more accessory work are often weeks with more training overall, so overall workload and fatigue are mixed in.',
  ]
  if (checked > 1)
    cautions.push(
      `${checked} exercises were checked; with this many, one or two can look related by chance alone.`,
    )
  return { findings, sparse, cautions }
}

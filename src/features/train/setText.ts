import type { PlannedSetLike } from '../../domain/session/state'
import { fromKg, type MassUnit } from '../../domain/units/mass'

const loadText = (kg: number | null, unit: MassUnit) => (kg === null ? null : `${Math.round(fromKg(kg, unit) * 10) / 10}`)

/** "3", "8–12" or "35 s". */
const amount = (s: PlannedSetLike) =>
  s.targetDurationSec ? `${s.targetDurationSec} s` : s.targetRepsMax ? `${s.targetReps}–${s.targetRepsMax}` : `${s.targetReps ?? '—'}`

/** Groups a prescription into readable lines: "Warm-up ×5", "Top 1 × 3 @ 225 lb · RIR 2", … */
export function summarize(p: readonly PlannedSetLike[], unit: MassUnit): string[] {
  const lines: string[] = []
  const warm = p.filter((s) => s.setType === 'warmup')
  if (warm.length) lines.push(`Warm-up × ${warm.length}`)
  const groups: { key: string; n: number; s: PlannedSetLike }[] = []
  for (const s of p.filter((x) => x.setType !== 'warmup')) {
    const key = `${s.setType}|${s.targetReps}|${s.targetRepsMax}|${s.targetLoadKg}|${s.targetRir}|${s.targetDurationSec}|${s.side}`
    const g = groups[groups.length - 1]
    if (g && g.key === key) g.n++
    else groups.push({ key, n: 1, s })
  }
  for (const g of groups) {
    const s = g.s
    const label = s.setType === 'top' ? 'Top' : s.setType === 'backoff' ? 'Back-off' : s.setType === 'timed' ? 'Hold' : 'Sets'
    const l = loadText(s.targetLoadKg, unit)
    lines.push(`${label} ${g.n} × ${amount(s)}${l ? ` @ ${l} ${unit}` : ''}${s.targetRir !== null ? ` · RIR ${s.targetRir}` : ''}${s.side !== 'both' ? ` · ${s.side}` : ''}`)
  }
  return lines
}

/** The work sets in one line: "1 × 3 @ 190 lb, 3 × 5 @ 170 lb", "3 × 8–12 each side @ 45 lb", "2 × 35 s". */
export function shortSets(p: readonly PlannedSetLike[], unit: MassUnit): string {
  const groups = new Map<string, { s: PlannedSetLike; both: number; left: number; right: number }>()
  for (const s of p.filter((x) => x.setType !== 'warmup')) {
    const key = `${amount(s)}|${s.targetLoadKg}`
    const g = groups.get(key) ?? { s, both: 0, left: 0, right: 0 }
    g[s.side]++
    groups.set(key, g)
  }
  return [...groups.values()]
    .map(({ s, both, left, right }) => {
      const sides = left === right ? (left ? [`${left} × ${amount(s)} each side`] : []) : [left ? `${left} × ${amount(s)} left` : '', right ? `${right} × ${amount(s)} right` : ''].filter(Boolean)
      const l = loadText(s.targetLoadKg, unit)
      return `${[both ? `${both} × ${amount(s)}` : '', ...sides].filter(Boolean).join(' and ')}${l ? ` @ ${l} ${unit}` : ''}`
    })
    .join(', ')
}

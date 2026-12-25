/**
 * Personal-record detection over comparable sets only (same comparable key). The first exposure to
 * a lift is never called a PR. Warm-ups, failed attempts and conventions where load does not
 * increase difficulty (assistance, bands, unloaded) are excluded.
 */
import { estimate1rm, type E1rmMethod } from './e1rm'

export interface PRSet {
  id: string
  key: string
  loadKg: number | null
  reps: number | null
  completed: boolean
  setType: string
  completedAt: number
  loadIncreasesDifficulty: boolean
}

export type PRKind = 'single' | 'weight' | 'e1rm' | 'reps-at-weight'

export interface PR {
  setId: string
  key: string
  kind: PRKind
  value: number
  previous: number
}

const EPS = 1e-6

function eligible(s: PRSet): s is PRSet & { loadKg: number; reps: number } {
  return (
    s.completed &&
    s.setType !== 'warmup' &&
    s.loadIncreasesDifficulty &&
    s.loadKg !== null &&
    s.loadKg > 0 &&
    s.reps !== null &&
    s.reps >= 1
  )
}

export function detectPRs(
  candidates: readonly PRSet[],
  history: readonly PRSet[],
  opts: { method?: E1rmMethod; maxReps?: number } = {},
): PR[] {
  const method = opts.method ?? 'epley'
  const maxReps = opts.maxReps ?? 8
  const all = [...history, ...candidates]
    .filter(eligible)
    .sort((a, b) => a.completedAt - b.completedAt || a.id.localeCompare(b.id))
  const candidateIds = new Set(candidates.map((c) => c.id))
  const best = new Map<
    string,
    {
      single: number
      weight: number
      e1rm: number
      repsAt: { load: number; reps: number }[]
      seen: boolean
    }
  >()
  const out: PR[] = []
  for (const s of all) {
    const b = best.get(s.key) ?? { single: 0, weight: 0, e1rm: 0, repsAt: [], seen: false }
    const e = estimate1rm(s.loadKg, s.reps, method, maxReps)
    if (candidateIds.has(s.id) && b.seen) {
      if (s.reps === 1 && s.loadKg > b.single + EPS && b.single > 0)
        out.push({ setId: s.id, key: s.key, kind: 'single', value: s.loadKg, previous: b.single })
      if (s.loadKg > b.weight + EPS)
        out.push({ setId: s.id, key: s.key, kind: 'weight', value: s.loadKg, previous: b.weight })
      if (e !== null && b.e1rm > 0 && e > b.e1rm + EPS)
        out.push({ setId: s.id, key: s.key, kind: 'e1rm', value: e, previous: b.e1rm })
      const priorAtOrAbove = b.repsAt
        .filter((x) => x.load >= s.loadKg - EPS)
        .reduce((m, x) => Math.max(m, x.reps), 0)
      if (priorAtOrAbove > 0 && s.reps > priorAtOrAbove)
        out.push({
          setId: s.id,
          key: s.key,
          kind: 'reps-at-weight',
          value: s.reps,
          previous: priorAtOrAbove,
        })
    }
    if (s.reps === 1) b.single = Math.max(b.single, s.loadKg)
    b.weight = Math.max(b.weight, s.loadKg)
    if (e !== null) b.e1rm = Math.max(b.e1rm, e)
    b.repsAt.push({ load: s.loadKg, reps: s.reps })
    b.seen = true
    best.set(s.key, b)
  }
  return out
}

export const PR_LABEL: Record<PRKind, string> = {
  single: 'Heaviest single',
  weight: 'Heaviest weight',
  e1rm: 'Best estimated max from reps alone',
  'reps-at-weight': 'Most reps at this weight',
}

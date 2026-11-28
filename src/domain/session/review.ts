/**
 * Session review math from measured timestamps only. Set durations are not inferred: intervals
 * between logged sets include both work and rest and are labelled that way.
 */
export interface ReviewSet {
  id: string
  slotId: string | null
  exerciseId: string
  setType: string
  loadKg: number | null
  reps: number | null
  rir: number | null
  rpe: number | null
  completed: boolean
  completedAt: number
  key: string
  countsVolume: boolean
}

export interface Block {
  slotId: string | null
  exerciseId: string
  firstAt: number
  lastAt: number
  sets: number
}

export interface DurationBreakdown {
  activeSec: number
  untilFirstSetSec: number | null
  blocks: (Block & { spanSec: number })[]
  transitionsSec: number
  afterLastSetSec: number | null
}

export function durationBreakdown(
  startedAt: number,
  endedAt: number | null,
  activeSec: number,
  sets: readonly ReviewSet[],
): DurationBreakdown {
  const sorted = [...sets].sort((a, b) => a.completedAt - b.completedAt)
  const blocks: Block[] = []
  for (const s of sorted) {
    const last = blocks[blocks.length - 1]
    if (last && last.slotId === s.slotId && last.exerciseId === s.exerciseId) {
      last.lastAt = s.completedAt
      last.sets++
    } else {
      blocks.push({
        slotId: s.slotId,
        exerciseId: s.exerciseId,
        firstAt: s.completedAt,
        lastAt: s.completedAt,
        sets: 1,
      })
    }
  }
  let transitions = 0
  for (let i = 1; i < blocks.length; i++)
    transitions += Math.max(0, blocks[i]!.firstAt - blocks[i - 1]!.lastAt) / 1000
  return {
    activeSec,
    untilFirstSetSec: sorted.length
      ? Math.max(0, (sorted[0]!.completedAt - startedAt) / 1000)
      : null,
    blocks: blocks.map((b) => ({ ...b, spanSec: (b.lastAt - b.firstAt) / 1000 })),
    transitionsSec: transitions,
    afterLastSetSec:
      sorted.length && endedAt
        ? Math.max(0, (endedAt - sorted[sorted.length - 1]!.completedAt) / 1000)
        : null,
  }
}

const WORK_TYPES = new Set(['working', 'top', 'backoff', 'amrap', 'drop'])

export interface WorkSummary {
  totalSets: number
  workSets: number
  hardSets: number
  effortUnknown: number
  volumeByKey: Record<string, number>
}

/** Hard set = completed working-type set with RIR ≤ 3 (or RPE ≥ 7). Unknown effort is counted separately. */
export function workSummary(sets: readonly ReviewSet[]): WorkSummary {
  let workSets = 0
  let hardSets = 0
  let effortUnknown = 0
  const volumeByKey: Record<string, number> = {}
  for (const s of sets) {
    if (!WORK_TYPES.has(s.setType) || !s.completed) continue
    workSets++
    if (s.rir !== null) {
      if (s.rir <= 3) hardSets++
    } else if (s.rpe !== null) {
      if (s.rpe >= 7) hardSets++
    } else effortUnknown++
    if (s.countsVolume && s.loadKg !== null && s.reps !== null)
      volumeByKey[s.key] = (volumeByKey[s.key] ?? 0) + s.loadKg * s.reps
  }
  return { totalSets: sets.length, workSets, hardSets, effortUnknown, volumeByKey }
}

/**
 * Program templates and set schemes. Conservative defaults, documented in docs/SCIENCE.md:
 *  - Competition lifts 2–3×/week, bench emphasised (independent 315 lb goal) while squat and
 *    deadlift keep moving toward the 1,000 lb total.
 *  - Effort is prescribed as reps in reserve (RIR 2 for most work); no max attempts by default.
 *  - Four-week blocks: three build weeks, then a lighter review week (fewer sets, more reserve).
 *  - Strategies stay fixed for a block (no switching day to day): linear and double progression
 *    for novices, top set + back-offs for intermediates, daily undulation for advanced lifters.
 */
export type LiftKey = 'bench' | 'squat' | 'deadlift'
export type Strategy = 'linear' | 'double-progression' | 'top-set-backoff' | 'undulating'
export type Level = 'novice' | 'intermediate' | 'advanced'
export type SchemeKey = 'heavy' | 'medium' | 'volume' | 'light' | 'technique' | 'accessory'
export type Role = 'main' | 'secondary' | 'accessory' | 'resilience'

export interface Scheme {
  label: string
  /** Top set followed by back-offs at `backoffPct` of the top load. */
  top?: { reps: number; rir: number }
  backoff?: { sets: number; reps: number; pct: number }
  /** Straight sets (same load). */
  straight?: { sets: number; reps: number; repsMax?: number; rir: number }
}

export const SCHEMES: Record<SchemeKey, Scheme> = {
  heavy: { label: 'Heavy: top triple, back-offs', top: { reps: 3, rir: 2 }, backoff: { sets: 3, reps: 3, pct: 0.9 } },
  medium: { label: 'Medium: top set of 5, back-offs', top: { reps: 5, rir: 2 }, backoff: { sets: 2, reps: 5, pct: 0.9 } },
  volume: { label: 'Volume: 4 × 6', straight: { sets: 4, reps: 6, rir: 2 } },
  light: { label: 'Light: 3 × 5, easy', straight: { sets: 3, reps: 5, rir: 3 } },
  technique: { label: 'Technique: 3 × 3, crisp', straight: { sets: 3, reps: 3, rir: 4 } },
  accessory: { label: 'Accessory: 3 × 8–12', straight: { sets: 3, reps: 8, repsMax: 12, rir: 2 } },
}

export interface SlotSpec {
  exerciseId: string
  role: Role
  scheme: SchemeKey
  /** 1 = essential (main lift) … 3 = optional accessory. Trimmed from the highest number first. */
  priority: 1 | 2 | 3
  lift?: LiftKey
}

export interface DaySpec {
  key: string
  label: string
  slots: SlotSpec[]
}

export interface ProgramTemplate {
  id: string
  name: string
  level: Level
  strategy: Strategy
  daysPerWeek: 2 | 3 | 4
  description: string
  days: DaySpec[]
}

const M = (exerciseId: string, lift: LiftKey, scheme: SchemeKey): SlotSpec => ({ exerciseId, role: 'main', scheme, priority: 1, lift })
const S = (exerciseId: string, lift: LiftKey, scheme: SchemeKey): SlotSpec => ({ exerciseId, role: 'secondary', scheme, priority: 2, lift })
const A = (exerciseId: string, priority: 2 | 3 = 3): SlotSpec => ({ exerciseId, role: 'accessory', scheme: 'accessory', priority })

export const TEMPLATES: ProgramTemplate[] = [
  {
    id: 'novice-3',
    name: 'Foundations (3 days)',
    level: 'novice',
    strategy: 'linear',
    daysPerWeek: 3,
    description: 'Three full-body days. Add a small amount of weight when sets go smoothly with reps to spare.',
    days: [
      { key: 'A', label: 'Squat + bench', slots: [M('back-squat', 'squat', 'light'), M('bench-press', 'bench', 'light'), A('chest-supported-row', 2), A('plank')] },
      { key: 'B', label: 'Deadlift + bench', slots: [M('deadlift', 'deadlift', 'light'), M('bench-press', 'bench', 'light'), A('lat-pulldown', 2), A('face-pull')] },
      { key: 'C', label: 'Squat + bench', slots: [M('back-squat', 'squat', 'light'), M('bench-press', 'bench', 'light'), A('db-row', 2), A('db-curl')] },
    ],
  },
  {
    id: 'novice-2',
    name: 'Foundations (2 days)',
    level: 'novice',
    strategy: 'double-progression',
    daysPerWeek: 2,
    description: 'Two full-body days with rep ranges: add reps first, then weight.',
    days: [
      { key: 'A', label: 'Squat + bench', slots: [M('back-squat', 'squat', 'volume'), M('bench-press', 'bench', 'volume'), A('chest-supported-row', 2), A('plank')] },
      { key: 'B', label: 'Deadlift + bench', slots: [M('deadlift', 'deadlift', 'light'), M('bench-press', 'bench', 'volume'), A('lat-pulldown', 2), A('face-pull')] },
    ],
  },
  {
    id: 'apex-3',
    name: 'APEX 1,000 (3 days)',
    level: 'intermediate',
    strategy: 'top-set-backoff',
    daysPerWeek: 3,
    description: 'Bench three times a week, squat twice, deadlift once — top set plus back-offs, RIR-based.',
    days: [
      { key: 'A', label: 'Bench heavy + squat', slots: [M('bench-press', 'bench', 'heavy'), S('back-squat', 'squat', 'medium'), A('chest-supported-row', 2), A('triceps-pushdown')] },
      { key: 'B', label: 'Deadlift + bench volume', slots: [M('deadlift', 'deadlift', 'heavy'), S('paused-bench', 'bench', 'volume'), A('lat-pulldown', 2), A('face-pull')] },
      { key: 'C', label: 'Bench medium + squat light', slots: [M('bench-press', 'bench', 'medium'), S('paused-squat', 'squat', 'light'), A('barbell-row', 2), A('overhead-triceps-extension')] },
    ],
  },
  {
    id: 'apex-4',
    name: 'APEX 1,000 (4 days)',
    level: 'intermediate',
    strategy: 'top-set-backoff',
    daysPerWeek: 4,
    description: 'Upper/lower split: two bench days, two lower days, squat and deadlift balanced.',
    days: [
      { key: 'U1', label: 'Bench heavy', slots: [M('bench-press', 'bench', 'heavy'), S('close-grip-bench', 'bench', 'volume'), A('chest-supported-row', 2), A('lateral-raise')] },
      { key: 'L1', label: 'Squat heavy', slots: [M('back-squat', 'squat', 'heavy'), S('romanian-deadlift', 'deadlift', 'light'), A('leg-curl', 2), A('ab-rollout')] },
      { key: 'U2', label: 'Bench volume', slots: [M('bench-press', 'bench', 'medium'), S('overhead-press', 'bench', 'volume'), A('lat-pulldown', 2), A('face-pull')] },
      { key: 'L2', label: 'Deadlift heavy', slots: [M('deadlift', 'deadlift', 'heavy'), S('paused-squat', 'squat', 'light'), A('back-extension', 2), A('standing-calf-raise')] },
    ],
  },
  {
    id: 'advanced-4',
    name: 'Undulating (4 days)',
    level: 'advanced',
    strategy: 'undulating',
    daysPerWeek: 4,
    description: 'Daily undulation: heavy and volume days alternate for each lift within the week.',
    days: [
      { key: 'U1', label: 'Bench heavy', slots: [M('bench-press', 'bench', 'heavy'), S('spoto-press', 'bench', 'volume'), A('chest-supported-row', 2), A('triceps-pushdown')] },
      { key: 'L1', label: 'Squat heavy + deadlift light', slots: [M('back-squat', 'squat', 'heavy'), S('deadlift', 'deadlift', 'technique'), A('leg-curl', 2), A('plank')] },
      { key: 'U2', label: 'Bench volume', slots: [M('bench-press', 'bench', 'volume'), S('close-grip-bench', 'bench', 'medium'), A('pull-up', 2), A('face-pull')] },
      { key: 'L2', label: 'Deadlift heavy + squat volume', slots: [M('deadlift', 'deadlift', 'heavy'), S('back-squat', 'squat', 'volume'), A('back-extension', 2), A('standing-calf-raise')] },
    ],
  },
]

export function templateById(id: string): ProgramTemplate | undefined {
  return TEMPLATES.find((t) => t.id === id)
}

/** Sensible default template for an athlete. */
export function defaultTemplate(level: Level | 'unknown', daysPerWeek: number | null): ProgramTemplate {
  const days = daysPerWeek === 2 ? 2 : daysPerWeek !== null && daysPerWeek >= 4 ? 4 : 3
  if (level === 'novice' || level === 'unknown') return templateById(days === 2 ? 'novice-2' : 'novice-3')!
  if (level === 'advanced' && days === 4) return templateById('advanced-4')!
  return templateById(days === 4 ? 'apex-4' : 'apex-3')!
}

export type Phase = 'build' | 'review'

/** Four-week blocks: weeks 1–3 build, week 4 is a lighter review week. */
export function blockPhase(weekIndex: number): { phase: Phase; blockWeek: number } {
  const blockWeek = (((weekIndex % 4) + 4) % 4) + 1
  return { phase: blockWeek === 4 ? 'review' : 'build', blockWeek }
}

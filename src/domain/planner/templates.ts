/**
 * Program templates and set schemes. Conservative defaults, documented in docs/SCIENCE.md:
 *  - Competition lifts 2–3×/week, bench emphasised (independent 315 lb goal) while squat and
 *    deadlift keep moving toward the 1,000 lb total.
 *  - Effort is prescribed as reps in reserve (RIR 2 for most work); no max attempts by default.
 *  - Four-week blocks: three build weeks, then a lighter week (fewer sets, more reserve).
 *  - Strategies stay fixed for a block (no switching day to day): linear and double progression
 *    for novices, top set + back-offs for intermediates, daily undulation for advanced lifters.
 *  - There is a plan for every number of days from 2 to 6. More days spread similar hard work over
 *    shorter sessions; they do not add heavy lifting. First-year lifters stop at 4 days, because
 *    tendons adapt more slowly than muscle.
 */
export type LiftKey = 'bench' | 'squat' | 'deadlift'
export type Strategy = 'linear' | 'double-progression' | 'top-set-backoff' | 'undulating'
export type Level = 'novice' | 'intermediate' | 'advanced'
export type SchemeKey = 'heavy' | 'medium' | 'volume' | 'range' | 'light' | 'technique' | 'accessory' | 'check'
export type Role = 'main' | 'secondary' | 'accessory' | 'resilience'

/** Plans follow each other in order rather than by weekday; work this recent still counts toward the week. */
export const WEEK_DAYS = 6

export interface Scheme {
  label: string
  /** One top set, then back-offs with one more rep left; their weight follows from that. */
  top?: { reps: number; rir: number }
  backoff?: { sets: number; reps: number }
  /** Straight sets (same load). */
  straight?: { sets: number; reps: number; repsMax?: number; rir: number }
}

export const SCHEMES: Record<SchemeKey, Scheme> = {
  heavy: { label: 'Heavy: top triple, back-offs', top: { reps: 3, rir: 2 }, backoff: { sets: 3, reps: 5 } },
  medium: { label: 'Medium: top set of 5, back-offs', top: { reps: 5, rir: 2 }, backoff: { sets: 2, reps: 5 } },
  volume: { label: 'Volume: 4 × 6', straight: { sets: 4, reps: 6, rir: 2 } },
  range: { label: 'Range: 3 × 6–8', straight: { sets: 3, reps: 6, repsMax: 8, rir: 2 } },
  light: { label: 'Light: 3 × 5, easy', straight: { sets: 3, reps: 5, rir: 3 } },
  technique: { label: 'Technique: 3 × 3, crisp', straight: { sets: 3, reps: 3, rir: 4 } },
  /** Accessories use the exercise's own rep range (see prescribe.ts); 8–12 is the common case. */
  accessory: { label: 'Accessory: 3 sets', straight: { sets: 3, reps: 8, repsMax: 12, rir: 2 } },
  /** One set that shows how a lift compares with the others; never part of a weekly plan. */
  check: { label: 'Check: one set of 5', straight: { sets: 1, reps: 5, rir: 2 } },
}

export interface SlotSpec {
  exerciseId: string
  role: Role
  scheme: SchemeKey
  /** 1 = essential (main lift) … 3 = optional accessory. Trimmed from the highest number first. */
  priority: 1 | 2 | 3
  lift?: LiftKey
  /** Work sets, when a plan change sets them (otherwise the scheme decides). */
  sets?: number
  /** One-sided work: one more set on this side. */
  extraSide?: 'left' | 'right'
  /** The saved plan change behind this slot, or a change made just for today. */
  editId?: string
  today?: boolean
}

/** Work sets of a slot in a normal week, per side for one-sided work. */
export function slotSets({ sets, scheme, role }: Pick<SlotSpec, 'sets' | 'scheme' | 'role'>): number {
  const { top, backoff, straight } = SCHEMES[scheme]
  return sets ?? (role === 'resilience' ? 2 : (top ? 1 : 0) + (backoff?.sets ?? 0) + (straight?.sets ?? 0))
}

export interface DaySpec {
  key: string
  label: string
  slots: SlotSpec[]
  /** Names this day had before; older workouts carry only a title. */
  legacyLabels?: readonly string[]
}

export interface ProgramTemplate {
  id: string
  name: string
  level: Level
  strategy: Strategy
  daysPerWeek: 2 | 3 | 4 | 5 | 6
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
      { key: 'A', label: 'Squat + bench 1', legacyLabels: ['Squat + bench'], slots: [M('back-squat', 'squat', 'light'), M('bench-press', 'bench', 'light'), A('chest-supported-row', 2), A('plank')] },
      { key: 'B', label: 'Deadlift + bench', slots: [M('deadlift', 'deadlift', 'light'), M('bench-press', 'bench', 'light'), A('lat-pulldown', 2), A('face-pull')] },
      { key: 'C', label: 'Squat + bench 2', legacyLabels: ['Squat + bench'], slots: [M('back-squat', 'squat', 'light'), M('bench-press', 'bench', 'light'), A('db-row', 2), A('db-curl')] },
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
      { key: 'A', label: 'Squat + bench', slots: [M('back-squat', 'squat', 'range'), M('bench-press', 'bench', 'range'), A('chest-supported-row', 2), A('plank')] },
      { key: 'B', label: 'Deadlift + bench', slots: [M('deadlift', 'deadlift', 'light'), M('bench-press', 'bench', 'range'), A('lat-pulldown', 2), A('face-pull')] },
    ],
  },
  {
    id: 'novice-4',
    name: 'Foundations (4 days)',
    level: 'novice',
    strategy: 'linear',
    daysPerWeek: 4,
    description: 'Two upper-body and two lower-body days. Shorter lifting per day, with small weight jumps when sets go smoothly.',
    days: [
      { key: 'U1', label: 'Bench + rows', slots: [M('bench-press', 'bench', 'light'), A('chest-supported-row', 2), A('db-shoulder-press'), A('lateral-raise')] },
      { key: 'L1', label: 'Squat + hamstrings', slots: [M('back-squat', 'squat', 'light'), A('leg-curl', 2), A('standing-calf-raise'), A('plank')] },
      { key: 'U2', label: 'Bench + pulldowns', slots: [M('bench-press', 'bench', 'light'), A('lat-pulldown', 2), A('triceps-pushdown'), A('face-pull')] },
      { key: 'L2', label: 'Deadlift + squat', slots: [M('deadlift', 'deadlift', 'light'), M('back-squat', 'squat', 'light'), A('db-curl'), A('standing-calf-raise')] },
    ],
  },
  {
    id: 'apex-2',
    name: 'APEX 1,000 (2 days)',
    level: 'intermediate',
    strategy: 'top-set-backoff',
    daysPerWeek: 2,
    description: 'Two full days: bench twice, squat and deadlift once each. One heavy set first, then a few lighter ones.',
    days: [
      { key: 'A', label: 'Bench heavy + squat', slots: [M('bench-press', 'bench', 'heavy'), S('back-squat', 'squat', 'medium'), A('chest-supported-row', 2), A('lateral-raise')] },
      { key: 'B', label: 'Deadlift + bench volume', slots: [M('deadlift', 'deadlift', 'heavy'), S('paused-bench', 'bench', 'volume'), A('lat-pulldown', 2), A('standing-calf-raise')] },
    ],
  },
  {
    id: 'apex-3',
    name: 'APEX 1,000 (3 days)',
    level: 'intermediate',
    strategy: 'top-set-backoff',
    daysPerWeek: 3,
    description: 'Bench three times a week, squat twice, deadlift once. One heavy set first, then a few lighter ones.',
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
    id: 'apex-5',
    name: 'APEX 1,000 (5 days)',
    level: 'intermediate',
    strategy: 'top-set-backoff',
    daysPerWeek: 5,
    description: 'Three bench days and two lower days. Similar heavy work to four days, with more room for back, arms and shoulders.',
    days: [
      { key: 'D1', label: 'Bench heavy', slots: [M('bench-press', 'bench', 'heavy'), A('chest-supported-row', 2), A('lateral-raise'), A('triceps-pushdown')] },
      { key: 'D2', label: 'Squat heavy', slots: [M('back-squat', 'squat', 'heavy'), S('romanian-deadlift', 'deadlift', 'light'), A('leg-curl', 2), A('standing-calf-raise')] },
      { key: 'D3', label: 'Bench medium + back', slots: [M('bench-press', 'bench', 'medium'), A('barbell-row', 2), A('db-shoulder-press'), A('face-pull')] },
      { key: 'D4', label: 'Deadlift heavy + squat light', slots: [M('deadlift', 'deadlift', 'heavy'), S('paused-squat', 'squat', 'light'), A('back-extension', 2), A('ab-rollout')] },
      { key: 'D5', label: 'Bench volume + arms', slots: [M('bench-press', 'bench', 'volume'), A('lat-pulldown', 2), A('db-curl'), A('lateral-raise')] },
    ],
  },
  {
    id: 'apex-6',
    name: 'APEX 1,000 (6 days)',
    level: 'intermediate',
    strategy: 'top-set-backoff',
    daysPerWeek: 6,
    description: 'One main lift a day in shorter workouts: bench three times, squat twice, deadlift once. Suits people who like training often.',
    days: [
      { key: 'D1', label: 'Bench heavy', slots: [M('bench-press', 'bench', 'heavy'), A('chest-supported-row', 2), A('lateral-raise'), A('triceps-pushdown')] },
      { key: 'D2', label: 'Squat heavy', slots: [M('back-squat', 'squat', 'heavy'), A('leg-curl', 2), A('standing-calf-raise'), A('plank')] },
      { key: 'D3', label: 'Bench medium + back', slots: [M('bench-press', 'bench', 'medium'), A('barbell-row', 2), A('face-pull'), A('db-curl')] },
      { key: 'D4', label: 'Deadlift heavy', slots: [M('deadlift', 'deadlift', 'heavy'), A('back-extension', 2), A('hip-abduction-machine'), A('ab-rollout')] },
      { key: 'D5', label: 'Bench volume + shoulders', slots: [M('bench-press', 'bench', 'volume'), A('lat-pulldown', 2), A('db-shoulder-press'), A('lateral-raise')] },
      { key: 'D6', label: 'Squat volume', slots: [M('back-squat', 'squat', 'volume'), A('romanian-deadlift', 2), A('seated-calf-raise'), A('farmer-carry')] },
    ],
  },
  {
    id: 'advanced-4',
    name: 'Undulating (4 days)',
    level: 'advanced',
    strategy: 'undulating',
    daysPerWeek: 4,
    description: 'Each lift has a heavy day and a day with more reps in the same week.',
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

/** The training level behind the experience an athlete picked. */
export const levelOf = (experience: 'new' | Level | 'unknown'): Level | 'unknown' => (experience === 'new' ? 'novice' : experience)

/** The plan APEX recommends for an athlete, and why it differs from the days they asked for. */
export function recommendedTemplate(level: Level | 'unknown', daysPerWeek: number | null): { template: ProgramTemplate; note: string | null } {
  const novice = level === 'novice' || level === 'unknown'
  const wanted = daysPerWeek ?? 3
  const most = novice ? 4 : 6
  const days = Math.min(most, Math.max(2, wanted))
  const template = templateById(novice ? `novice-${days}` : level === 'advanced' && days === 4 ? 'advanced-4' : `apex-${days}`)!
  const note =
    novice && wanted > most
      ? `You chose ${wanted} days. Foundations stops at ${most}: in the first year, muscle gets stronger faster than tendons, and the extra days help more as rest.`
      : daysPerWeek === 1
        ? 'You chose 1 day. The plan has 2 days and simply continues where you left off, so each week you do the next one.'
        : null
  return { template, note }
}

/** Sensible default template for an athlete. */
export function defaultTemplate(level: Level | 'unknown', daysPerWeek: number | null): ProgramTemplate {
  return recommendedTemplate(level, daysPerWeek).template
}

/** Session lengths to choose from; any other number of minutes works too. */
export const SESSION_MINUTES = [20, 30, 40, 50, 60, 75] as const

export type Phase = 'build' | 'review'

/** Four-week blocks: weeks 1–3 build, week 4 is a lighter week. */
export function blockPhase(weekIndex: number): { phase: Phase; blockWeek: number } {
  const blockWeek = (((weekIndex % 4) + 4) % 4) + 1
  return { phase: blockWeek === 4 ? 'review' : 'build', blockWeek }
}

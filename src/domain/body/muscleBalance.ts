/**
 * Muscle balance for the body heat map. Deterministic product rules over logged sets — a
 * training-distribution view, not a measure of muscle size or strength:
 *
 *  - Volume: average weekly set exposure per region over the last four full ISO weeks (primary
 *    muscle = 1 set, secondary = 0.5; unilateral sides half each — see load/metrics). Weeks before
 *    the athlete's first logged week in the window are not counted; gaps after it count as zero.
 *    Typical ranges are informed by dose–response work (Schoenfeld et al. 2017) and kept wide.
 *  - Balance: pulling vs pressing, rear vs front delts, hamstrings vs quads. Can only make a
 *    region's status worse, never better.
 *  - Weak-spot hypotheses: a dominant noted sticking point on a competition lift (≥ 3 notes, ≥ 50%
 *    at one point in 8 weeks) marks the muscles commonly associated with that range. Labelled as a
 *    hypothesis; it never proves which muscle limits a lift.
 *  - Strength: each competition lift's recent estimated max vs its goal or planning target.
 */
import type { CatalogExercise, MuscleId } from '../catalog/types'
import type { MuscleSets } from '../load/metrics'
import { addDays, isoWeekKey, type LocalDate } from '../time/time'

export const BODY_REGIONS = [
  'chest',
  'front-delts',
  'side-delts',
  'rear-delts',
  'upper-traps',
  'upper-back',
  'lats',
  'biceps',
  'triceps',
  'forearms',
  'abs',
  'lower-back',
  'glutes',
  'quads',
  'hamstrings',
  'adductors',
  'calves',
] as const
export type BodyRegionId = (typeof BODY_REGIONS)[number]

export interface RegionInfo {
  label: string
  muscles: readonly MuscleId[]
  tier: 'major' | 'minor'
}

export const REGION_INFO: Record<BodyRegionId, RegionInfo> = {
  chest: { label: 'Chest', muscles: ['pec-sternal', 'pec-clavicular'], tier: 'major' },
  'front-delts': { label: 'Front delts', muscles: ['front-delt'], tier: 'major' },
  'side-delts': { label: 'Side delts', muscles: ['side-delt'], tier: 'minor' },
  'rear-delts': { label: 'Rear delts', muscles: ['rear-delt'], tier: 'minor' },
  'upper-traps': { label: 'Upper traps', muscles: ['upper-traps'], tier: 'minor' },
  'upper-back': { label: 'Upper back', muscles: ['mid-traps-rhomboids', 'lower-traps'], tier: 'major' },
  lats: { label: 'Lats', muscles: ['lats'], tier: 'major' },
  biceps: { label: 'Biceps', muscles: ['biceps', 'brachialis'], tier: 'minor' },
  triceps: { label: 'Triceps', muscles: ['triceps'], tier: 'major' },
  forearms: { label: 'Forearms & grip', muscles: ['forearm-flexors', 'forearm-extensors', 'brachioradialis'], tier: 'minor' },
  abs: { label: 'Abs & obliques', muscles: ['abs', 'obliques'], tier: 'minor' },
  'lower-back': { label: 'Lower back', muscles: ['erectors'], tier: 'major' },
  glutes: { label: 'Glutes', muscles: ['glute-max', 'glute-med'], tier: 'major' },
  quads: { label: 'Quads', muscles: ['quads'], tier: 'major' },
  hamstrings: { label: 'Hamstrings', muscles: ['hamstrings'], tier: 'major' },
  adductors: { label: 'Adductors', muscles: ['adductors'], tier: 'major' },
  calves: { label: 'Calves', muscles: ['gastrocnemius', 'soleus'], tier: 'minor' },
}

/** The region an exercise mainly trains: the one its first primary muscle belongs to. */
export const regionOfExercise = (ex: Pick<CatalogExercise, 'primary'>): BodyRegionId | null =>
  BODY_REGIONS.find((r) => ex.primary[0] !== undefined && REGION_INFO[r].muscles.includes(ex.primary[0])) ?? null

/** Weekly set thresholds: below `red` = very low; [low, high] = typical range. */
export const VOLUME_RANGES = {
  major: { red: 4, low: 8, high: 22 },
  minor: { red: 2, low: 4, high: 16 },
} as const

/** Least a muscle should get compared with the muscles it works against. */
export const MIN_RATIO = { pullToPush: 0.6, rearToFrontDelts: 0.35, hamstringsToQuads: 0.5 } as const

export type BalanceTone = 'green' | 'yellow' | 'red' | 'none'
const SEVERITY: Record<BalanceTone, number> = { none: -1, green: 0, yellow: 1, red: 2 }
const worse = (a: BalanceTone, b: BalanceTone): BalanceTone => (SEVERITY[b] > SEVERITY[a] ? b : a)

export interface RegionBalance {
  region: BodyRegionId
  tone: BalanceTone
  weeklySets: number | null
  range: readonly [number, number]
  reasons: string[]
  weakSpot: boolean
}

export type LiftKey = 'bench' | 'squat' | 'deadlift'

export interface LiftStrength {
  lift: LiftKey
  tone: BalanceTone
  currentKg: number | null
  targetKg: number | null
  ratio: number | null
  basis: 'goal' | 'supporting' | null
}

export interface MuscleBalance {
  status: 'ok' | 'insufficient'
  weeksUsed: number
  regions: Record<BodyRegionId, RegionBalance>
  lifts: LiftStrength[]
}

type MuscleWeek = { week: string; muscleSets: MuscleSets }

/** Sets a region gets: its best-trained muscle counts. */
export const regionSets = (m: MuscleSets, region: BodyRegionId): number => Math.max(0, ...REGION_INFO[region].muscles.map((x) => m[x] ?? 0))

/** The four full weeks before this one, oldest first, from the first of them with a workout on. */
export function recentWeeks(weeks: readonly MuscleWeek[], asOf: LocalDate): string[] {
  const keys = [4, 3, 2, 1].map((k) => isoWeekKey(addDays(asOf, -7 * k)))
  const trained = new Set(weeks.flatMap((w) => (Object.values(w.muscleSets).some((v) => (v ?? 0) > 0) ? [w.week] : [])))
  const first = keys.findIndex((k) => trained.has(k))
  return first === -1 ? [] : keys.slice(first)
}

/** "last four weeks", for the weeks above. */
export const lastWeeks = (n: number): string => (n === 1 ? 'last week' : `last ${['two', 'three', 'four'][n - 2] ?? n} weeks`)

/** Average weekly sets a region got over the given ISO weeks. */
export function regionWeeklySets(weeks: readonly MuscleWeek[], keys: readonly string[], region: BodyRegionId): number {
  if (!keys.length) return 0
  const byKey = new Map(weeks.map((w) => [w.week, w.muscleSets]))
  return Math.max(0, ...REGION_INFO[region].muscles.map((m) => keys.reduce((t, k) => t + (byKey.get(k)?.[m] ?? 0), 0) / keys.length))
}

const STICKING_MAP: Record<LiftKey, Record<string, { phrase: string; regions: BodyRegionId[] }>> = {
  bench: {
    'off-chest': { phrase: 'off the chest', regions: ['chest', 'front-delts'] },
    midrange: { phrase: 'in mid-range', regions: ['front-delts', 'triceps'] },
    lockout: { phrase: 'at lockout', regions: ['triceps'] },
  },
  squat: {
    bottom: { phrase: 'out of the bottom', regions: ['quads', 'adductors', 'glutes'] },
    midrange: { phrase: 'in mid-range', regions: ['glutes', 'lower-back'] },
    lockout: { phrase: 'near the top', regions: ['glutes'] },
  },
  deadlift: {
    floor: { phrase: 'off the floor', regions: ['quads', 'lower-back'] },
    knee: { phrase: 'at the knee', regions: ['hamstrings', 'glutes', 'lower-back'] },
    lockout: { phrase: 'at lockout', regions: ['glutes', 'upper-back'] },
    grip: { phrase: 'from grip', regions: ['forearms'] },
  },
}
const LIFT_NAME: Record<LiftKey, string> = { bench: 'Bench', squat: 'Squat', deadlift: 'Deadlift' }
const r1 = (v: number) => Math.round(v * 10) / 10

export function muscleBalance(args: {
  weeks: readonly MuscleWeek[]
  asOf: LocalDate
  sticking?: Partial<Record<LiftKey, Record<string, number>>>
  lifts?: readonly { lift: LiftKey; currentKg: number | null; targetKg: number | null; targetBasis: 'goal' | 'supporting' | null }[]
}): MuscleBalance {
  const window = recentWeeks(args.weeks, args.asOf)
  const weeksWithData = window.filter((k) => args.weeks.some((w) => w.week === k)).length
  const status: MuscleBalance['status'] = weeksWithData >= 2 ? 'ok' : 'insufficient'

  const weekly = (id: BodyRegionId) => regionWeeklySets(args.weeks, window, id)

  const regions = {} as Record<BodyRegionId, RegionBalance>
  for (const id of BODY_REGIONS) {
    const info = REGION_INFO[id]
    const rg = VOLUME_RANGES[info.tier]
    const range = [rg.low, rg.high] as const
    if (status === 'insufficient') {
      regions[id] = { region: id, tone: 'none', weeklySets: null, range, reasons: ['Log two or more weeks of training to see balance.'], weakSpot: false }
      continue
    }
    const v = weekly(id)
    let tone: BalanceTone
    const reasons: string[] = []
    const val = `${r1(v)} sets/week`
    if (v < rg.red) {
      tone = 'red'
      reasons.push(`Very low: ${val} (typical ${rg.low}–${rg.high}).`)
    } else if (v < rg.low) {
      tone = 'yellow'
      reasons.push(`Below the typical range: ${val} (typical ${rg.low}–${rg.high}).`)
    } else if (v > rg.high) {
      tone = 'yellow'
      reasons.push(`Above the typical range: ${val} (typical ${rg.low}–${rg.high}). Make sure recovery keeps up.`)
    } else {
      tone = 'green'
      reasons.push(`In the typical range: ${val}.`)
    }
    regions[id] = { region: id, tone, weeklySets: r1(v), range, reasons, weakSpot: false }
  }

  if (status === 'ok') {
    const flag = (ids: BodyRegionId[], ratio: number, yellowBelow: number, redBelow: number, text: string) => {
      if (ratio >= yellowBelow) return
      const tone: BalanceTone = ratio < redBelow ? 'red' : 'yellow'
      for (const id of ids) {
        regions[id].tone = worse(regions[id].tone, tone)
        regions[id].reasons.push(text)
      }
    }
    const push = Math.max(weekly('chest'), weekly('front-delts'))
    const pull = Math.max(weekly('lats'), weekly('upper-back'))
    if (push >= 4) flag(['lats', 'upper-back'], pull / push, MIN_RATIO.pullToPush, 0.35, `Pulling is ${Math.round((pull / push) * 100)}% of pressing volume.`)
    const front = weekly('front-delts')
    if (front >= 4) flag(['rear-delts'], weekly('rear-delts') / front, MIN_RATIO.rearToFrontDelts, 0.15, `Rear delts get ${Math.round((weekly('rear-delts') / front) * 100)}% of front-delt volume.`)
    const quads = weekly('quads')
    if (quads >= 4) flag(['hamstrings'], weekly('hamstrings') / quads, MIN_RATIO.hamstringsToQuads, 0.3, `Hamstrings get ${Math.round((weekly('hamstrings') / quads) * 100)}% of quad volume.`)
  }

  for (const lift of ['bench', 'squat', 'deadlift'] as const) {
    const counts = args.sticking?.[lift]
    if (!counts) continue
    const total = Object.values(counts).reduce((a, b) => a + b, 0)
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]
    if (!top || total < 3 || top[1] / total < 0.5) continue
    const m = STICKING_MAP[lift][top[0]]
    if (!m) continue
    for (const id of m.regions) {
      const reg = regions[id]
      reg.weakSpot = true
      if (reg.tone === 'green' || reg.tone === 'none') reg.tone = 'yellow'
      reg.reasons.push(`${LIFT_NAME[lift]} often slows ${m.phrase} (${top[1]} of ${total} notes) — ${REGION_INFO[id].label.toLowerCase()} may be limiting. A hypothesis to test, not a diagnosis.`)
    }
  }

  const lifts: LiftStrength[] = (args.lifts ?? []).map((l) => {
    const ratio = l.currentKg !== null && l.targetKg ? l.currentKg / l.targetKg : null
    const tone: BalanceTone = ratio === null ? 'none' : ratio >= 1 ? 'green' : ratio >= 0.9 ? 'yellow' : 'red'
    return { lift: l.lift, tone, currentKg: l.currentKg, targetKg: l.targetKg, ratio, basis: l.targetBasis }
  })

  return { status, weeksUsed: window.length, regions, lifts }
}

export const TONE_LABEL: Record<BalanceTone, string> = {
  green: 'In range',
  yellow: 'Check',
  red: 'Low exposure',
  none: 'No data',
}

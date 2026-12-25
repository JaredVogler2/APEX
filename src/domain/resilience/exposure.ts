/**
 * Connective-tissue exposure proxy. Each logged set contributes ONCE per tissue it is tagged with,
 * weighted by the qualitative exposure level (high 1, moderate 0.6, low 0.3). Targeted conditioning
 * (a resilience exercise whose focus includes the tissue) is reported as the "targeted" part of the
 * same total, never added twice. Time under tension is kept separately as measured (timed holds) or
 * estimated (reps × tempo), and labelled accordingly. This is not tendon force, a health score or a
 * risk estimate.
 */
import type { TissueId } from '../body/regions'
import type { CatalogExercise, ExposureLevel } from '../catalog/types'
import { addDays, dayNumber, isoWeekKey, weekStart, type LocalDate } from '../time/time'

export const LEVEL_WEIGHT: Record<ExposureLevel, number> = { high: 1, moderate: 0.6, low: 0.3 }
const WARMUP_FACTOR = 0.25

export interface ExposureSet {
  id: string
  exerciseId: string
  setType: string
  side: 'both' | 'left' | 'right'
  reps: number | null
  durationSec: number | null
  durationMeasured: boolean
  tempo: { ecc: number; pauseBottom: number; con: number; pauseTop: number } | null
  completed: boolean
  localDate: LocalDate
}

export interface TissueWeek {
  week: string
  start: LocalDate
  units: number
  targetedUnits: number
  sets: number
  tutMeasuredSec: number
  tutEstimatedSec: number
}

export type ExposureStatus = 'no-data' | 'gap' | 'spike' | 'below' | 'building' | 'in-range'

export interface TissueExposure {
  tissue: TissueId
  weeks: TissueWeek[]
  /** Current ISO week (Mon–Sun) — for weekly charts. */
  thisWeek: TissueWeek | null
  /** Rolling last 7 days including today — used for status so a fresh week never reads as "low". */
  recent7Units: number
  recent7TargetedUnits: number
  /** Mean units per 7 days over the 28 days before the recent window (null without prior data). */
  baselineUnits: number | null
  ratio: number | null
  last: { localDate: LocalDate; exerciseId: string; setId: string } | null
  daysSince: number | null
  status: ExposureStatus
  targetedRecent: boolean
}

export function setContribution(s: ExposureSet, ex: CatalogExercise): { tissue: TissueId; units: number; targeted: boolean; tutMeasured: number; tutEstimated: number }[] {
  if (!s.completed) return []
  const share = s.side === 'both' ? 1 : 0.5
  const factor = s.setType === 'warmup' ? WARMUP_FACTOR : 1
  const focus = new Set(ex.category === 'resilience' ? (ex.resilience?.focus ?? []) : [])
  let tutMeasured = 0
  let tutEstimated = 0
  if (s.durationSec !== null && s.durationSec > 0) {
    if (s.durationMeasured) tutMeasured = s.durationSec
    else tutEstimated = s.durationSec
  } else if (s.reps !== null && s.reps > 0) {
    const perRep = s.tempo ? s.tempo.ecc + s.tempo.pauseBottom + s.tempo.con + s.tempo.pauseTop : ex.typical.secPerRep
    tutEstimated = s.reps * perRep
  }
  return ex.tissues.map((t) => ({
    tissue: t.id,
    units: LEVEL_WEIGHT[t.level] * share * factor,
    targeted: focus.has(t.id),
    tutMeasured: tutMeasured * share,
    tutEstimated: tutEstimated * share,
  }))
}

export interface ExposureOptions {
  spikeRatio: number
  spikeMinUnits: number
  /** Recent ≤ this fraction of usual (with a usual of at least belowMinBaseline) reads "below usual". */
  belowRatio: number
  belowMinBaseline: number
  gapDays: number
  lookbackWeeks: number
}
export const EXPOSURE_DEFAULTS: ExposureOptions = { spikeRatio: 1.5, spikeMinUnits: 3, belowRatio: 0.5, belowMinBaseline: 1, gapDays: 14, lookbackWeeks: 8 }

export function tissueExposure(
  sets: readonly ExposureSet[],
  exerciseOf: (id: string) => CatalogExercise | undefined,
  asOf: LocalDate,
  opts: Partial<ExposureOptions> = {},
): Map<TissueId, TissueExposure> {
  const o = { ...EXPOSURE_DEFAULTS, ...opts }
  const from = addDays(weekStart(asOf), -7 * (o.lookbackWeeks - 1))
  const acc = new Map<TissueId, { weeks: Map<string, TissueWeek>; days: Map<number, { units: number; targeted: number }>; last: TissueExposure['last']; targetedRecent: boolean }>()
  for (const s of sets) {
    if (dayNumber(s.localDate) < dayNumber(from) || dayNumber(s.localDate) > dayNumber(asOf)) continue
    const ex = exerciseOf(s.exerciseId)
    if (!ex) continue
    for (const c of setContribution(s, ex)) {
      const a = acc.get(c.tissue) ?? { weeks: new Map(), days: new Map(), last: null, targetedRecent: false }
      const dn = dayNumber(s.localDate)
      const day = a.days.get(dn) ?? { units: 0, targeted: 0 }
      day.units += c.units
      if (c.targeted) day.targeted += c.units
      a.days.set(dn, day)
      const wk = isoWeekKey(s.localDate)
      const w = a.weeks.get(wk) ?? { week: wk, start: weekStart(s.localDate), units: 0, targetedUnits: 0, sets: 0, tutMeasuredSec: 0, tutEstimatedSec: 0 }
      w.units += c.units
      if (c.targeted) w.targetedUnits += c.units
      w.sets += s.side === 'both' ? 1 : 0.5
      w.tutMeasuredSec += c.tutMeasured
      w.tutEstimatedSec += c.tutEstimated
      a.weeks.set(wk, w)
      if (!a.last || dayNumber(s.localDate) > dayNumber(a.last.localDate) || (s.localDate === a.last.localDate && s.id > a.last.setId)) a.last = { localDate: s.localDate, exerciseId: s.exerciseId, setId: s.id }
      if (c.targeted && dayNumber(asOf) - dayNumber(s.localDate) <= 14) a.targetedRecent = true
      acc.set(c.tissue, a)
    }
  }
  const thisWeekKey = isoWeekKey(asOf)
  const today = dayNumber(asOf)
  // Before today's workout a week ends yesterday; counting an unfinished day would call every area low.
  const end = sets.some((s) => s.localDate === asOf) ? today : today - 1
  const out = new Map<TissueId, TissueExposure>()
  for (const [tissue, a] of acc) {
    const weeks = [...a.weeks.values()].sort((x, y) => x.week.localeCompare(y.week))
    const thisWeek = a.weeks.get(thisWeekKey) ?? null
    const windowSum = (k: number) => {
      // k = 0 → the last 7 days of training; k = 1..4 → the four 7-day windows before them.
      let units = 0
      let targeted = 0
      for (let d = end - 7 * k - 6; d <= end - 7 * k; d++) {
        const v = a.days.get(d)
        if (v) {
          units += v.units
          targeted += v.targeted
        }
      }
      return { units, targeted }
    }
    const recent = windowSum(0)
    const prior = [1, 2, 3, 4].map((k) => windowSum(k).units)
    const priorWindowsWithData = prior.filter((u) => u > 0).length
    const baselineUnits = priorWindowsWithData ? prior.reduce((x, y) => x + y, 0) / 4 : null
    const ratio = baselineUnits ? recent.units / baselineUnits : null
    const daysSince = a.last ? today - dayNumber(a.last.localDate) : null
    let status: ExposureStatus = 'in-range'
    if (daysSince !== null && daysSince >= o.gapDays) status = 'gap'
    else if (ratio !== null && ratio >= o.spikeRatio && recent.units >= o.spikeMinUnits) status = 'spike'
    else if (baselineUnits === null || priorWindowsWithData < 2) status = a.targetedRecent ? 'building' : 'in-range'
    else if (ratio !== null && ratio <= o.belowRatio && baselineUnits >= o.belowMinBaseline) status = 'below'
    else if (a.targetedRecent && ratio !== null && ratio > 1.05) status = 'building'
    out.set(tissue, {
      tissue,
      weeks,
      thisWeek,
      recent7Units: recent.units,
      recent7TargetedUnits: recent.targeted,
      baselineUnits,
      ratio,
      last: a.last,
      daysSince,
      status,
      targetedRecent: a.targetedRecent,
    })
  }
  return out
}

export const STATUS_LABEL: Record<ExposureStatus, string> = {
  'no-data': 'No recent data',
  gap: 'Gap — none in 2+ weeks',
  spike: 'Sharp increase this week',
  below: 'Lower than usual',
  building: 'Building',
  'in-range': 'In usual range',
}

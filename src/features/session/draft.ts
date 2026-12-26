import type { PlannedSet, SetLog } from '../../data/records'
import type { CatalogExercise } from '../../domain/catalog/types'
import type { PlannedSetLike } from '../../domain/session/state'
import { formatMass, fromKg, toKg, type MassUnit } from '../../domain/units/mass'
import { formatLoggedSet } from '../../ui/formatLoggedSet'
import type { EntryValues } from './SetEntrySheet'

export const SET_TYPE_LABEL: Record<SetLog['setType'], string> = {
  warmup: 'Warm-up',
  working: 'Working',
  top: 'Top set',
  backoff: 'Back-off',
  amrap: 'AMRAP',
  drop: 'Drop set',
  timed: 'Timed',
}

/** The set being entered. `key` says which set it belongs to, so an old one can never be logged. */
export interface Draft {
  key: string
  opId: string
  load: number | null
  reps: number | null
  hold: { sec: number | null; measured: boolean }
  rir: number | null
  setType: SetLog['setType']
  side: SetLog['side']
  assistance: number | null
  band: string | null
  source: string
}

/** The draft with values from typed or spoken entry (only the parts that were given). */
export function applyEntry(d: Draft, v: EntryValues): Draft {
  return {
    ...d,
    load: v.load !== undefined ? v.load : d.load,
    reps: v.reps !== undefined ? v.reps : d.reps,
    rir: v.rir !== undefined ? v.rir : d.rir,
    side: v.side ?? d.side,
    setType: v.setType ?? d.setType,
    hold: v.holdSec !== undefined ? { sec: v.holdSec, measured: false } : d.hold,
  }
}

const NEEDS_LOAD: readonly CatalogExercise['loadConvention'][] = ['total', 'per-hand', 'stack', 'plate-loaded']

/** Whether a set needs a weight, and has none: an empty field, or 0 where there is always some weight. */
export const noWeight = (convention: CatalogExercise['loadConvention'], load: number | null): boolean => NEEDS_LOAD.includes(convention) && (load === null || load <= 0)

export const ASK = {
  reps: 'Enter reps (0 for a missed attempt).',
  seconds: 'Enter the time in seconds.',
  assistance: 'Enter the assistance weight (0 if unassisted).',
  weight: 'Enter the weight.',
} as const

/** What is still missing before the set can be logged, as a request. Null when it is complete. */
export function missing(d: Draft, ex: CatalogExercise): string | null {
  const timed = d.setType === 'timed'
  if (!timed && (d.reps === null || d.reps < 0)) return ASK.reps
  if (timed && !(d.hold.sec && d.hold.sec > 0)) return 'Time the hold or enter seconds.'
  if (ex.loadConvention === 'assistance' && d.assistance === null) return ASK.assistance
  if (noWeight(ex.loadConvention, d.load)) return ASK.weight
  return null
}

/** What will be saved: "225 lb × 5", "40 lb per hand × 10, left", "32 s". */
export function draftWords(d: Draft, ex: CatalogExercise, unit: MassUnit): string {
  const loaded = d.load !== null && !['none', 'band', 'assistance'].includes(ex.loadConvention)
  const words = formatLoggedSet(
    {
      loadConvention: ex.loadConvention,
      loadKg: loaded ? toKg(d.load!, unit) : null,
      assistanceKg: d.assistance === null ? null : toKg(d.assistance, unit),
      entered: loaded ? { value: d.load!, unit } : null,
      bandLabel: d.band,
      setType: d.setType,
      durationSec: d.hold.sec,
      reps: d.reps,
    },
    unit,
  )
  return d.side === 'both' ? words : `${words}, ${d.side}`
}

/** "100 lb × 5 · RIR 2", "6–10 reps", "30 s hold · left"; null when the plan sets no target. */
export function targetLabel(p: PlannedSet, unit: MassUnit): string | null {
  const side = p.side !== 'both' ? p.side : null
  if (p.setType === 'timed') return [p.targetDurationSec !== null ? `${p.targetDurationSec} s hold` : 'Hold', side].filter(Boolean).join(' · ')
  const reps = p.targetReps !== null ? `${p.targetReps}${p.targetRepsMax ? `–${p.targetRepsMax}` : ''}` : null
  const main = p.targetLoadKg != null ? `${formatMass(p.targetLoadKg, unit)}${reps ? ` × ${reps}` : ''}` : reps ? `${reps} reps` : null
  const parts = [main, p.targetRir != null ? `RIR ${p.targetRir}` : null, side].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}

const short = (kg: number, unit: MassUnit) => `${Math.round(fromKg(kg, unit) * 10) / 10}`
const SIDE = { both: '', left: 'L ', right: 'R ' } as const

function chip(convention: CatalogExercise['loadConvention'], kg: number | null, unit: MassUnit, amount: string, timed: boolean, side: SetLog['side'], entered?: SetLog['entered']): string {
  // A weight typed in this unit shows as it was typed.
  const value = kg === null ? null : entered?.unit === unit ? `${entered.value}` : short(kg, unit)
  const load =
    value === null || convention === 'none' || convention === 'band' || (kg === 0 && convention !== 'total')
      ? null
      : convention === 'bodyweight-plus'
        ? `+${value}`
        : convention === 'assistance'
          ? `−${value}`
          : value
  return `${SIDE[side]}${load === null ? (timed ? amount : `${amount} reps`) : timed ? `${load}, ${amount}` : `${load}×${amount}`}`
}

/** A set as a few characters for the row of sets: "225×5", "8–12 reps", "+25×8", "L 40×10", "35 s". */
export function plannedChip(p: PlannedSetLike, convention: CatalogExercise['loadConvention'], unit: MassUnit): string {
  const timed = p.setType === 'timed'
  const amount = timed ? (p.targetDurationSec ? `${p.targetDurationSec} s` : 'Hold') : `${p.targetReps ?? '—'}${p.targetRepsMax ? `–${p.targetRepsMax}` : ''}`
  return chip(convention, p.targetLoadKg, unit, amount, timed, p.side)
}

export function loggedChip(s: SetLog, unit: MassUnit): string {
  const timed = s.setType === 'timed'
  const amount = timed ? (s.durationSec === null ? 'Hold' : `${Math.round(s.durationSec)} s`) : `${s.reps ?? '—'}`
  return chip(s.loadConvention, s.loadConvention === 'assistance' ? s.assistanceKg : s.loadKg, unit, amount, timed, s.side, s.loadConvention === 'assistance' ? null : s.entered)
}

/** The small line above it: what kind of set it is, or its number. */
export const chipCaption = (type: SetLog['setType'], index: number): string =>
  type === 'warmup' || type === 'top' || type === 'amrap' || type === 'drop' ? SET_TYPE_LABEL[type] : `Set ${index + 1}`

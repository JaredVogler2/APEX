import type { SetLog } from '../data/records'
import { formatMass, type MassUnit } from '../domain/units/mass'

type LoggedWork = Pick<
  SetLog,
  | 'loadConvention'
  | 'loadKg'
  | 'assistanceKg'
  | 'entered'
  | 'bandLabel'
  | 'setType'
  | 'durationSec'
  | 'reps'
>

/** Display the resistance as it was recorded, including the load on timed carries. */
export function formatLoggedSet(set: LoggedWork, unit: MassUnit): string {
  const mass = formatMass(set.loadKg, unit, { entered: set.entered })
  // A weight nobody entered is left out: "35 s", not "— stack · 35 s".
  const { loadConvention: how } = set
  const blank = how !== 'none' && how !== 'band' && how !== 'bodyweight-plus' && (how === 'assistance' ? set.assistanceKg : set.loadKg) === null
  let resistance: string
  switch (set.loadConvention) {
    case 'none':
      resistance = 'Body weight'
      break
    case 'bodyweight-plus':
      resistance = !set.loadKg ? 'Body weight' : `Body weight + ${mass}`
      break
    case 'per-hand':
      resistance = `${mass} per hand`
      break
    case 'assistance':
      resistance = `${formatMass(set.assistanceKg, unit)} assistance`
      break
    case 'band':
      resistance = set.bandLabel ? `Band (${set.bandLabel})` : 'Band'
      break
    case 'stack':
      resistance = `${mass} stack`
      break
    case 'plate-loaded':
      resistance = `${mass} added`
      break
    case 'total':
      resistance = mass
      break
  }
  if (set.setType === 'timed') {
    const hold = set.durationSec === null ? 'Time unrecorded' : `${Math.round(set.durationSec * 10) / 10} s`
    return blank || how === 'none' ? hold : `${resistance} · ${hold}`
  }
  return blank && set.reps !== null ? `${set.reps} ${set.reps === 1 ? 'rep' : 'reps'}` : `${resistance} × ${set.reps ?? '—'}`
}

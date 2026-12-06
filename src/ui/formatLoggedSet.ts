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
  let resistance: string
  switch (set.loadConvention) {
    case 'none':
      resistance = 'Body weight'
      break
    case 'bodyweight-plus':
      resistance = set.loadKg === 0 ? 'Body weight' : `Body weight + ${mass}`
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
    return set.loadConvention === 'none' ? hold : `${resistance} · ${hold}`
  }
  return `${resistance} × ${set.reps ?? '—'}`
}

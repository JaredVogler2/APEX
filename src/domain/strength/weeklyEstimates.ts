import { dayNumber, fromDayNumber, type LocalDate } from '../time/time'
import { estimateNow, type WorkoutEstimate } from './estimate'

/**
 * What the lifts' estimated maxes added up to, week by week back from today, oldest first. The last
 * one is the number shown now. It goes back to the first week in which every lift had a recent set.
 */
export function weeklyEstimates(lifts: readonly (readonly WorkoutEstimate[])[], asOf: LocalDate, weeks: number): { on: LocalDate; kg: number }[] {
  const samples: { on: LocalDate; kg: number }[] = []
  for (let week = 0; lifts.length && week < weeks; week++) {
    const on = fromDayNumber(dayNumber(asOf) - week * 7)
    const kg = lifts.map((points) => estimateNow(points, on)?.estimate ?? null)
    if (kg.some((x) => x === null)) break
    samples.push({ on, kg: kg.reduce<number>((t, x) => t + x!, 0) })
  }
  return samples.reverse()
}

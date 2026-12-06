import { dayNumber, type LocalDate } from '../time/time'
import type { SeriesPoint } from './series'

/** Consecutive weekly estimates ending today, once all three lifts have a comparable set. */
export function estimatedTotalSeries(
  lifts: readonly (readonly Pick<SeriesPoint, 'localDate' | 'e1rm'>[])[],
  asOf: LocalDate,
): number[] {
  if (lifts.length !== 3) return []
  const end = dayNumber(asOf)
  const samples: number[] = []
  for (let week = 0; week < 8; week++) {
    const cutoff = end - week * 7
    let total = 0
    for (const points of lifts) {
      let best: number | null = null
      for (const point of points) {
        const age = cutoff - dayNumber(point.localDate)
        if (point.e1rm !== null && age >= 0 && age <= 84) {
          best = Math.max(best ?? point.e1rm, point.e1rm)
        }
      }
      if (best === null) return samples.reverse()
      total += best
    }
    samples.push(total)
  }
  return samples.reverse()
}

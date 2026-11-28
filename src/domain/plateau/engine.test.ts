import { describe, expect, it } from 'vitest'
import { mulberry32 } from '../ids/ids'
import { addDays, dayNumber, weekStart } from '../time/time'
import { analyzeSeries, type SeriesInput } from './engine'

const AS_OF = '2026-11-28'

/** Two sessions a week for `weeks` weeks ending at AS_OF; value(weekIndexFromStart, i) → e1RM. */
function history(weeks: number, value: (t: number, i: number) => number, opts: { seed?: number; noise?: number; rir?: (i: number) => number | null; topLoad?: (t: number, i: number) => number } = {}): SeriesInput[] {
  const rand = mulberry32(opts.seed ?? 7)
  const out: SeriesInput[] = []
  const n = weeks * 2
  for (let i = 0; i < n; i++) {
    const daysAgo = Math.round((n - 1 - i) * 3.5)
    const t = weeks - daysAgo / 7
    const e = value(t, i) + (rand() - 0.5) * 2 * (opts.noise ?? 0)
    out.push({
      sessionId: `s${String(i).padStart(3, '0')}`,
      localDate: addDays(AS_OF, -daysAgo),
      e1rm: Math.round(e * 10) / 10,
      e1rmSetId: `x${String(i).padStart(3, '0')}`,
      topLoad: opts.topLoad ? opts.topLoad(t, i) : Math.round(e * 0.85),
      topSetId: `x${String(i).padStart(3, '0')}`,
      avgRir: opts.rir ? opts.rir(i) : 2,
      setIds: [`x${String(i).padStart(3, '0')}`],
    })
  }
  return out
}

describe('plateau engine — synthetic histories', () => {
  it('true stagnation reads as a potential plateau with evidence', () => {
    const a = analyzeSeries(history(12, () => 150, { noise: 1.5 }), AS_OF)
    expect(a.status).toBe('plateau')
    expect(a.metrics.weeksSinceBest).toBeGreaterThanOrEqual(4)
    expect(a.metrics.exposuresSinceBest).toBeGreaterThanOrEqual(3)
    expect(a.headline).toMatch(/Potential plateau/)
    expect(a.evidence.setIds.length).toBe(24)
    expect(a.confidence).toBe('high')
  })

  it('noisy but real growth is progressing, not a plateau', () => {
    const a = analyzeSeries(history(12, (t) => 140 + 0.6 * t, { noise: 3, seed: 11 }), AS_OF)
    expect(a.status).toBe('progressing')
    expect(a.metrics.slopePerWeek!).toBeGreaterThan(0.3)
  })

  it('a single bad session is reported but does not flip the status', () => {
    const pts = history(12, (t) => 140 + 0.6 * t, { noise: 1, seed: 3 })
    pts[pts.length - 1] = { ...pts[pts.length - 1]!, e1rm: pts[pts.length - 1]!.e1rm! - 15 }
    const a = analyzeSeries(pts, AS_OF)
    expect(a.status).toBe('progressing')
    expect(a.outlier?.sessionId).toBe(pts[pts.length - 1]!.sessionId)
    expect(a.reasons.some((r) => /off day/.test(r))).toBe(true)
  })

  it('a sustained drop is a regression (two or more low sessions)', () => {
    const a = analyzeSeries(history(12, (t) => (t > 8.2 ? 140 : 150), { noise: 1, seed: 5 }), AS_OF)
    expect(a.status).toBe('regression')
    expect(a.metrics.changePct!).toBeLessThanOrEqual(-3)
  })

  it('inconsistent RIR lowers confidence and asks for the missing data', () => {
    const a = analyzeSeries(history(12, () => 150, { noise: 1.5, rir: (i) => (i % 3 === 0 ? 2 : null) }), AS_OF)
    expect(a.metrics.rirCoverage).toBeLessThan(0.5)
    expect(a.confidence).not.toBe('high')
    expect(a.missing.some((m) => /Reps in reserve/.test(m))).toBe(true)
  })

  it('a planned deload is not judged', () => {
    const a = analyzeSeries(history(12, () => 150, { noise: 1.5 }), AS_OF, { deloads: [{ from: addDays(AS_OF, -6), to: AS_OF }] })
    expect(a.status).toBe('deload')
    expect(a.headline).toMatch(/Planned deload/)
  })

  it('an unplanned clearly lighter period reads as recovery/deload', () => {
    const ws = dayNumber(weekStart(AS_OF))
    const weekly = [6, 5, 4, 3, 2, 1].map((k) => ({ start: addDays(AS_OF, ws - dayNumber(AS_OF) - 7 * k), sets: k <= 2 ? 3 : 10 }))
    const a = analyzeSeries(history(12, () => 150, { noise: 1.5 }), AS_OF, { weeklyHardSets: weekly })
    expect(a.metrics.volumeRatio).toBeCloseTo(0.3, 9)
    expect(a.status).toBe('deload')
  })

  it('a machine / standard change restarts the comparison', () => {
    const a = analyzeSeries(history(12, () => 150, { noise: 1.5 }), AS_OF, { keyChanges: [{ date: addDays(AS_OF, -10), note: 'switched leg-press machine' }] })
    expect(a.status).toBe('insufficient')
    expect(a.sinceChange?.note).toBe('switched leg-press machine')
    expect(a.headline).toMatch(/since the change/)
    expect(a.reasons[0]).toMatch(/Compared only since/)
  })

  it('acute symptoms put the analysis in context', () => {
    const a = analyzeSeries(history(12, () => 150, { noise: 1.5 }), AS_OF, { symptoms: [{ localDate: addDays(AS_OF, -5), level: 'caution' }] })
    expect(a.symptomContext).toBe(true)
    expect(a.status).toBe('plateau')
    expect(a.headline).toMatch(/Recent symptoms come first/)
  })

  it('sparse data is insufficient and says what is missing', () => {
    const a = analyzeSeries(history(12, () => 150).slice(-3), AS_OF)
    expect(a.status).toBe('insufficient')
    expect(a.missing[0]).toMatch(/At least 4 comparable sessions/)
  })

  it('more reps at the same load counts as progress even with a flat top load', () => {
    const a = analyzeSeries(history(12, (t) => 150 + (t > 8 ? 4 : 0), { noise: 0.5, topLoad: () => 127.5 }), AS_OF)
    expect(a.metrics.sameLoadGains).toBeGreaterThan(0)
    expect(a.status).toBe('progressing')
  })

  it('is deterministic and recomputes after edits', () => {
    const pts = history(12, () => 150, { noise: 1.5 })
    expect(analyzeSeries(pts, AS_OF)).toEqual(analyzeSeries([...pts].reverse(), AS_OF))
    // Editing the last four sessions upward (corrected logging) changes the verdict.
    const edited = pts.map((p, i) => (i >= pts.length - 4 ? { ...p, e1rm: p.e1rm! + 8 } : p))
    expect(analyzeSeries(edited, AS_OF).status).toBe('progressing')
  })

  it('thresholds are configurable', () => {
    const pts = history(12, () => 150, { noise: 1.5 })
    expect(analyzeSeries(pts, AS_OF, {}, { plateauMinWeeks: 20 }).status).toBe('stable')
    expect(analyzeSeries(pts.slice(-6), AS_OF, {}, { minExposures: 8 }).status).toBe('insufficient')
  })
})

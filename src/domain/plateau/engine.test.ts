import { describe, expect, it } from 'vitest'
import { mulberry32 } from '../ids/ids'
import { addDays, dayNumber, weekStart } from '../time/time'
import { analyzeSeries, FOR_LEVEL, oddsText, STATUS_LABEL, type DateRange, type SeriesInput } from './engine'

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
      estimate: Math.round(e * 10) / 10,
      estimateSetId: `x${String(i).padStart(3, '0')}`,
      topLoad: opts.topLoad ? opts.topLoad(t, i) : Math.round(e * 0.85),
      topSetId: `x${String(i).padStart(3, '0')}`,
      avgRir: opts.rir ? opts.rir(i) : 2,
      topRir: opts.rir ? opts.rir(i) : 2,
      setIds: [`x${String(i).padStart(3, '0')}`],
    })
  }
  return out
}

describe('plateau engine — synthetic histories', () => {
  it('true stagnation reads as a potential plateau with evidence', () => {
    const a = analyzeSeries(history(12, () => 150, { noise: 1.5 }), AS_OF)
    expect(a.status).toBe('plateau')
    expect(a.metrics.weeksSinceNewBest).toBeGreaterThanOrEqual(4)
    expect(a.metrics.exposuresSinceNewBest).toBeGreaterThanOrEqual(3)
    expect(a.headline).toMatch(/^No clear gain for about \d+ weeks\.$/)
    expect(STATUS_LABEL[a.status]).toBe('Potential plateau')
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
    pts[pts.length - 1] = { ...pts[pts.length - 1]!, estimate: pts[pts.length - 1]!.estimate! - 15 }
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
    expect(a.headline).toMatch(/^Lighter week, \w+ \d+ to \w+ \d+: not judged\.$/)
  })

  it('an unplanned clearly lighter period reads as recovery/deload', () => {
    const ws = dayNumber(weekStart(AS_OF))
    const weekly = [6, 5, 4, 3, 2, 1].map((k) => ({ start: addDays(AS_OF, ws - dayNumber(AS_OF) - 7 * k), sets: k <= 2 ? 3 : 10, hard: 0, unrated: 0, days: 2 }))
    const a = analyzeSeries(history(12, () => 150, { noise: 1.5 }), AS_OF, { weeks: weekly })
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
    expect(a.missing[0]).toMatch(/At least 4 comparable workouts over 3 weeks\. So far there are/)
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
    const edited = pts.map((p, i) => (i >= pts.length - 4 ? { ...p, estimate: p.estimate! + 8 } : p))
    expect(analyzeSeries(edited, AS_OF).status).toBe('progressing')
  })

  it('thresholds are configurable', () => {
    const pts = history(12, () => 150, { noise: 1.5 })
    // Hardly any gain to expect: flat weeks then say nothing.
    expect(analyzeSeries(pts, AS_OF, {}, { usualPctPerWeek: 0.05 })).toMatchObject({ status: 'stable', confidence: 'low' })
    expect(analyzeSeries(pts.slice(-6), AS_OF, {}, { minExposures: 8 }).status).toBe('insufficient')
  })

  it('says how likely it is, in words', () => {
    const said = (value: (t: number) => number, ctx = {}) => oddsText(analyzeSeries(history(12, value, { noise: 1.5 }), AS_OF, ctx))
    expect(said(() => 150)).toMatch(/^(About 9|More than 9) in 10 that it didn’t gain over the last four weeks$/)
    expect(said((t) => 140 + t)).toBe('More than 9 in 10 that it gained over the last four weeks')
    expect(said(() => 150, { deloads: [{ from: addDays(AS_OF, -6), to: AS_OF }] })).toBeNull()
    expect(oddsText(analyzeSeries([], AS_OF))).toBeNull()
  })
})

describe('plateau engine — what does not count as progress or as a stall', () => {
  const ago = (days: number) => addDays(AS_OF, -days)
  const without = (pts: SeriesInput[], from: number, to: number) => pts.filter((p) => dayNumber(p.localDate) < dayNumber(ago(from)) || dayNumber(p.localDate) > dayNumber(ago(to)))

  it('a rise that ended weeks ago is a stall now, although the whole period still points up', () => {
    // Four good weeks at the start of a plan, then nothing for eight.
    const a = analyzeSeries(history(12, (t) => 140 + 2.5 * Math.min(t, 4), { noise: 0.8 }), AS_OF)
    expect(a.metrics.slopePctPerWeek!).toBeGreaterThan(0.15)
    expect(a.status).toBe('plateau')
    // A slow rise that goes on is progress, also when single weeks do not stand out from the noise.
    expect(analyzeSeries(history(12, (t) => 140 + 0.7 * t, { noise: 1.5, seed: 21 }), AS_OF).status).toBe('progressing')
  })

  it('stronger lifters get more time before a flat stretch counts', () => {
    const levels = ['novice', 'intermediate', 'advanced'] as const
    // Good weeks first, then nothing for this long.
    const flatFor = (weeks: number, level: (typeof levels)[number]) => analyzeSeries(history(12, (t) => 140 + 1.5 * Math.min(t, 12 - weeks), { noise: 0.4 }), AS_OF, {}, FOR_LEVEL[level])
    const stalled = (weeks: number) => levels.filter((level) => flatFor(weeks, level).status === 'plateau')
    expect(stalled(2)).toEqual([])
    expect(stalled(6)).toEqual(['novice', 'intermediate'])
    expect(stalled(11)).toEqual(['novice', 'intermediate', 'advanced'])
    for (const weeks of [4, 6, 8]) {
      const gaining = levels.map((level) => flatFor(weeks, level).metrics.odds!.gaining)
      expect(gaining).toEqual([...gaining].sort((a, b) => a - b))
    }
  })

  it('slow progress in noisy numbers is called a stall far less often than no progress', () => {
    // Day-to-day swings of 3% hide a gain of 0.25% a week, the usual pace of an intermediate.
    const stalls = (gain: number) =>
      Array.from({ length: 40 }, (_, seed) => analyzeSeries(history(12, (t) => 150 * (1 + gain) ** t, { noise: 4.5, seed: seed + 1 }), AS_OF, {}, FOR_LEVEL.intermediate)).filter((a) => a.status === 'plateau').length
    const [improving, flat] = [stalls(0.0025), stalls(0)]
    expect(flat).toBeGreaterThanOrEqual(20)
    expect(improving).toBeLessThanOrEqual(flat / 3)
  })

  it('says so when it can’t tell yet', () => {
    const seen = Array.from({ length: 40 }, (_, seed) => analyzeSeries(history(12, (t) => 150 * 1.002 ** t, { noise: 4.5, seed: seed + 1 }), AS_OF, {}, FOR_LEVEL.intermediate))
    const headlines = new Set(seen.filter((a) => a.status === 'stable').map((a) => a.headline))
    expect(headlines).toContain('Not clear yet. Your workouts fit slow progress about as well as none.')
    expect(headlines).toContain('Probably still gaining, but your log doesn’t show it clearly yet.')
  })

  it('the lighter week of a plan does not count against a lift, but a best in one counts for it', () => {
    const week = (n: number): DateRange => ({ from: ago(n * 7 + 6), to: ago(n * 7) })
    const lighter = [week(0), week(4), week(8)]
    const inLighter = (daysAgo: number) => lighter.some((w) => dayNumber(ago(daysAgo)) >= dayNumber(w.from) && dayNumber(ago(daysAgo)) <= dayNumber(w.to))
    const rising = history(12, (t) => 140 + 0.7 * t, { noise: 0.4 }).map((p, i, xs) => (inLighter(Math.round((xs.length - 1 - i) * 3.5)) ? { ...p, estimate: p.estimate! - 12 } : p))
    expect(analyzeSeries(rising, AS_OF, { lighterWeeks: lighter }).status).toBe('progressing')
    const flat = history(12, () => 150, { noise: 0.4 })
    expect(analyzeSeries(flat, AS_OF, { lighterWeeks: lighter }).metrics.weeksSinceNewBest!).toBeLessThan(analyzeSeries(flat, AS_OF).metrics.weeksSinceNewBest!)
    const best = flat.map((p, i) => (i >= flat.length - 2 ? { ...p, estimate: 158 } : p))
    expect(analyzeSeries(best, AS_OF, { lighterWeeks: lighter }).metrics).toMatchObject({ best: 158, weeksSinceNewBest: 0 })
  })

  it('time away is not a stall, and the first weeks back are not judged', () => {
    // Three weeks off in the middle: those weeks without a new best are not training that failed.
    const away = without(history(12, (t) => 140 + 1.5 * Math.min(t, 6.5), { noise: 0.4 }), 38, 18)
    expect(analyzeSeries(away, AS_OF, {}, FOR_LEVEL.intermediate).status).not.toBe('plateau')
    // Back for two weeks, still below the old level.
    const back = without(history(12, (t) => (t > 9.8 ? 138 : 150), { noise: 0.4 }), 36, 15)
    const a = analyzeSeries(back, AS_OF, {}, FOR_LEVEL.intermediate)
    expect(a.status).toBe('deload')
    expect(a.headline).toMatch(/Back since .* after a break/)
  })
})

describe('plateau engine — judged on the day of the last workout', () => {
  const later = (pts: SeriesInput[], days: number, ctx = {}) => analyzeSeries(pts, addDays(AS_OF, days), ctx, FOR_LEVEL.intermediate)

  it('rest days change nothing about the same log', () => {
    const logs = [
      history(12, () => 150, { noise: 4.5, seed: 4 }),
      history(12, (t) => 150 * 1.0025 ** t, { noise: 4.5, seed: 9 }),
      history(12, (t) => 140 + 1.5 * Math.min(t, 6), { noise: 3, seed: 2 }),
      history(9, (t) => 150 - 1.2 * Math.max(0, t - 5), { noise: 2, seed: 6 }),
    ]
    for (const log of logs) {
      const verdict = later(log, 0)
      expect(verdict.metrics.odds).not.toBeNull()
      for (let days = 1; days <= 9; days++) expect(later(log, days), `${days} days later`).toEqual(verdict)
    }
  })

  it('after four weeks without the lift it says when it was last trained, not what it does', () => {
    const log = history(12, () => 150, { noise: 1.5 })
    expect(later(log, 28).status).toBe('plateau')
    const old = later(log, 29)
    expect(old).toMatchObject({ status: 'insufficient', headline: 'Last trained on Nov 28, so the last four weeks say nothing about it.', missing: ['A workout with this lift in the last four weeks.'] })
    expect(old.metrics.odds).toBeNull()
    // Never trained is something else.
    expect(analyzeSeries([], AS_OF).headline).toBe('Not enough comparable workouts to judge yet.')
  })

  it('the best estimate comes with its own day, the last clear step up with another', () => {
    const log = history(12, (t) => (t < 4 ? 140 : 150), { noise: 0.4 })
    const top = log.length - 3
    log[top] = { ...log[top]!, estimate: 150.9 }
    const { best, bestOn, newBestOn } = analyzeSeries(log, AS_OF).metrics
    expect({ best, bestOn }).toEqual({ best: 150.9, bestOn: log[top]!.localDate })
    expect(newBestOn! < bestOn!).toBe(true)
  })

  it('a short log has no usual volume to compare with', () => {
    const week = (weeksAgo: number, sets: number) => ({ start: addDays(weekStart(AS_OF), -7 * weeksAgo), sets })
    const ratio = (...sets: number[]) => analyzeSeries(history(12, () => 150), AS_OF, { weeks: sets.map((n, k) => week(sets.length - k, n)) as never }).metrics.volumeRatio
    // Began on a Friday four weeks ago, with one workout in that week.
    expect(ratio(3, 9, 9, 9)).toBeNull()
    expect(ratio(3, 9, 9, 9, 9)).toBe(1)
    expect(ratio(3, 10, 10, 10, 10, 15, 15)).toBe(1.5)
  })
})

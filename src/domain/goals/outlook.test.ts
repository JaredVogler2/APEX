import { describe, expect, it } from 'vitest'
import { mulberry32 } from '../ids/ids'
import { typicalYear, LEVEL_OF, shareOfYear } from '../strength/typicalGains'
import type { TrendResult } from '../strength/series'
import { addDays, dayNumber } from '../time/time'
import { chanceAfter, outlook, ownTrend, paceOf, stateOf, valueAfter, weeksToChance, type OwnTrend } from './outlook'

const DAY = '2026-06-01'
const typical = typicalYear(LEVEL_OF.intermediate, 'bench')
const trend = (over: Partial<OwnTrend> = {}): OwnTrend => ({ perWeek: 0.4, se: 0.08, sessions: 20, days: 80, unrated: 0, ...over })
const make = (over: Partial<Parameters<typeof outlook>[0]> = {}) => outlook({ nowKg: 100, targetKg: 110, trend: null, typical, ...over })
const result = (over: Partial<TrendResult> = {}): TrendResult => ({ status: 'ok', slopePerWeek: 0.4, lowPerWeek: 0.2, highPerWeek: 0.6, current: 100, n: 20, spanDays: 80, evidence: [], ...over })

describe('what the next months should bring', () => {
  it('without a log it is the usual gain at that level', () => {
    const o = make()
    expect(o).toMatchObject({ mean: typical.mid, sd: typical.spread, own: 0, ownPerWeekKg: null })
    // 8.75% a year is about 0.33% a week for the next three months.
    expect(o.usualPerWeekKg).toBeCloseTo(0.327, 2)
  })
  it('a clear trend counts for more than a noisy one, and one without logged effort for little', () => {
    const own = (t: OwnTrend) => make({ trend: t }).own
    expect(own(trend({ se: 0.05 }))).toBeGreaterThan(0.95)
    expect(own(trend({ se: 0.05 }))).toBeGreaterThan(own(trend({ se: 0.2 })))
    expect(own(trend({ se: 0.6 }))).toBeLessThan(0.3)
    expect(own(trend({ se: 0.05, unrated: 1 }))).toBeLessThan(0.35)
    expect(own(trend({ se: 0.05, unrated: 1, days: 30 }))).toBeLessThan(own(trend({ se: 0.05, unrated: 1 })))
  })
  it('lies between the two', () => {
    const o = make({ trend: trend({ perWeek: 0.8, se: 0.2 }) })
    const seen = (0.8 / 100) * (13 / shareOfYear(13))
    expect(o.mean).toBeGreaterThan(typical.mid)
    expect(o.mean).toBeLessThan(seen)
  })
  it('adds up the lifts of a total, and has no trend until every lift has one', () => {
    const t = ownTrend([{ trend: result(), unrated: 0 }, { trend: result({ slopePerWeek: 0.6, n: 9, spanDays: 60 }), unrated: 0.3 }])!
    expect(t).toMatchObject({ sessions: 9, days: 60 })
    expect(t.perWeek).toBeCloseTo(1, 9)
    expect(t.unrated).toBeCloseTo(0.15, 9)
    expect(t.se).toBeCloseTo(Math.SQRT2 * (0.4 / 3.92), 9)
    expect(ownTrend([{ trend: result(), unrated: 0 }, { trend: result({ status: 'insufficient' }), unrated: 0 }])).toBeNull()
  })
})

describe('odds and dates', () => {
  it('rise with time, and the dates follow each other', () => {
    const o = make()
    const odds = [0, 4, 13, 26, 52, 104].map((w) => chanceAfter(o, w))
    expect([...odds].sort((a, b) => a - b)).toEqual(odds)
    expect(odds[0]).toBeLessThan(0.001)
    const [early, even, late] = [0.2, 0.5, 0.8].map((c) => weeksToChance(o, c))
    expect(early!).toBeLessThan(even!)
    expect(late).toBeDefined()
    expect(late === null || late! > even!).toBe(true)
    // Even odds exactly when the usual gain has covered the way.
    expect(typical.mid * shareOfYear(even!)).toBeGreaterThanOrEqual(0.1)
    expect(typical.mid * shareOfYear(even! - 1)).toBeLessThan(0.1)
  })
  it('no date for a goal years away or a lift that goes down', () => {
    expect(weeksToChance(make({ targetKg: 200 }), 0.5)).toBeNull()
    const down = make({ trend: trend({ perWeek: -0.5, se: 0.05 }) })
    expect(weeksToChance(down, 0.5)).toBeNull()
    const p = paceOf(down, DAY, { on: addDays(DAY, 180), since: DAY })
    expect(p.expectedOn).toBeNull()
    expect(p.date!.state).toBe('behind')
    expect(p.expectedPerWeekKg).toBeLessThan(0)
  })
  it('calls a date on pace, close or behind by its odds', () => {
    expect([0.51, 0.5, 0.49, 0.2, 0.19].map(stateOf)).toEqual(['on-pace', 'on-pace', 'close', 'close', 'behind'])
    const o = make({ trend: trend() })
    const p = paceOf(o, DAY, { on: null, since: DAY })
    const on = (days: number) => paceOf(o, DAY, { on: addDays(p.expectedOn!, days), since: DAY }).date!
    expect(on(28).state).toBe('on-pace')
    expect(on(-14).state).toBe('close')
    expect(on(14 - (dayNumber(p.expectedOn!) - dayNumber(DAY))).state).toBe('behind')
    // What it takes is what is left, spread over the weeks.
    expect(on(0).neededPerWeekKg).toBeCloseTo(10 / on(0).weeks, 9)
    // A date that has passed is no pace.
    expect(paceOf(o, DAY, { on: addDays(DAY, -1), since: DAY }).date).toBeNull()
  })
  it('the next stop stays on its day while the days go by', () => {
    const o = make({ trend: trend() })
    const on = addDays(DAY, 400)
    const stops = Array.from({ length: 40 }, (_, d) => paceOf(o, addDays(DAY, d), { on, since: DAY }).next!)
    expect([...new Set(stops.map((s) => s.on))]).toEqual([addDays(DAY, 28), addDays(DAY, 56)])
    expect(stops[0]!.kg).toBeGreaterThan(100)
    expect(stops[0]!.kg).toBeLessThan(110)
    // None once the goal itself is nearer.
    expect(paceOf(o, DAY, { on: addDays(DAY, 20), since: DAY }).next).toBeNull()
    expect(paceOf(make({ targetKg: 99 }), DAY, { on: null, since: DAY }).next).toBeNull()
  })
  it('holds what it says: six in ten end in the likely range, and the odds are right', () => {
    const rand = mulberry32(5)
    const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-9)) * Math.cos(2 * Math.PI * rand())
    let [inside, early, n, sure, sureHit] = [0, 0, 0, 0, 0]
    for (let i = 0; i < 4000; i++) {
      // A lifter whose real yearly gain is known, and a trend that sees it with a known error.
      const year = typical.mid + typical.spread * gauss()
      const later = year + 0.3 * typical.spread * gauss()
      const se = 0.05 + 0.25 * rand()
      const perWeek = (year * 100 * shareOfYear(13)) / 13 + se * gauss()
      const o = make({ trend: trend({ perWeek, se }), targetKg: 104 + 8 * rand() })
      const real = 100 / (1 + 0.025 * gauss())
      const weeks = 8 + 60 * rand()
      const at = real * (1 + later * shareOfYear(weeks))
      const v = valueAfter(o, weeks)
      n++
      if (at >= v.low && at <= v.high) inside++
      if (at < v.low) early++
      if (chanceAfter(o, weeks) >= 0.5) {
        sure++
        if (at >= o.targetKg) sureHit++
      }
    }
    expect(inside / n).toBeGreaterThan(0.57)
    expect(inside / n).toBeLessThan(0.63)
    expect(early / n).toBeGreaterThan(0.17)
    expect(early / n).toBeLessThan(0.23)
    expect(sureHit / sure).toBeGreaterThan(0.75)
  })
})

import { describe, expect, it } from 'vitest'
import { cases, LOGGING, PLANS, PROBLEMS, reallyLow, type EvalCase } from './cases'
import { certainty, judge, row, share, table, type Finding, type Row } from './score'

const all = cases('scoring', 1)
const of = (problem: string): EvalCase => all.find((c) => c.problem.id === problem)!
const find = (key: string, kind: Finding['kind'], action: object | null = null) => ({ key, kind, action }) as Finding
const trial = (lift: string, kind = 'variation') => ({ type: 'trial', lift, kind })

describe('how an answer is judged', () => {
  it('right when the first finding names the problem, solved when its change goes at it', () => {
    const c = of('bench-stalled')
    const bench = find('stall:bench', 'lift', trial('bench'))
    const muscle = find('region-sets:side-delts', 'muscle')
    expect(judge(c, [bench, muscle])).toMatchObject({ right: true, solved: true, among3: true, offered: true })
    expect(judge(c, [find('stall:bench', 'lift', trial('squat'))])).toMatchObject({ right: true, solved: false })
    expect(judge(c, [muscle, bench])).toMatchObject({ right: false, solved: false, among3: true, offered: true })
    expect(judge(c, [muscle, muscle, muscle, bench])).toMatchObject({ among3: false, offered: true })
    expect(judge(c, [])).toMatchObject({ right: false, offered: false })
  })

  it('knows when the log was too poor, or when the answer says so itself', () => {
    const c = of('bench-stalled')
    expect(judge(c, [find('effort', 'effort')], ['bench'])).toMatchObject({ right: false, asks: true, open: false })
    expect(judge(c, [], ['bench'])).toMatchObject({ right: false, open: true })
    expect(judge(c, [], ['squat'])).toMatchObject({ open: false })
    expect(judge(c, [find('stall:bench', 'lift')], ['bench'])).toMatchObject({ right: true, open: false })
  })

  it('with nothing wrong, only a false alarm is wrong', () => {
    const c = of('none')
    expect(judge(c, [])).toMatchObject({ right: true, solved: true })
    expect(judge(c, [find('region-sets:side-delts', 'muscle')]).right).toBe(true)
    expect(judge(c, [find('stall:squat', 'lift')]).right).toBe(false)
    // Low for the lift next to it: no alarm when it is true of this athlete.
    const low = (kg: number) => ({ ...c, athlete: { ...c.athlete, maxKg: { ...c.athlete.maxKg, 'bench-press': 100, 'close-grip-bench': kg } } })
    expect([reallyLow(low(80), 'close-grip-bench'), reallyLow(low(95), 'close-grip-bench')]).toEqual([true, false])
    expect(judge(low(80), [find('e1rm:close-grip-bench', 'weak-lift')]).right).toBe(true)
    expect(judge(low(95), [find('e1rm:close-grip-bench', 'weak-lift')]).right).toBe(false)
  })
})

describe('the athletes', () => {
  it('have every problem on every plan and way of logging, and are never the ones the rules are tuned on', () => {
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length)
    for (const p of PROBLEMS) {
      const mine = all.filter((c) => c.problem.id === p.id)
      expect(new Set(mine.map((c) => c.plan)).size, p.id).toBe(PLANS.length)
      expect(new Set(mine.map((c) => c.logging)).size, p.id).toBe(LOGGING.length - (p.not?.length ?? 0) - (p.id === 'none' ? 1 : 0))
    }
    const lifts = (c: EvalCase) => JSON.stringify(c.athlete.maxKg)
    const tuning = new Set(cases('tuning', 1).map(lifts))
    expect(all.some((c) => tuning.has(lifts(c)))).toBe(false)
    // The same call gives the same athletes, so two runs can be compared.
    expect(cases('scoring', 1).map(lifts)).toEqual(all.map(lifts))
  })
})

describe('the report', () => {
  const rows = (right: number, n: number, over: Partial<Row> = {}): Row[] =>
    Array.from({ length: n }, (_, k) => ({ ...row(of('bench-stalled'), 0.03, { said: k < right ? 'stall:bench' : null, sure: k < right ? 'likely' : null }, judge(of('bench-stalled'), k < right ? [find('stall:bench', 'lift', trial('bench'))] : [])), ...over }))

  it('gives each share its 95% range', () => {
    const { at, low, high } = share(8, 10)
    expect([at, low, high].map((x) => Math.round(x * 100))).toEqual([80, 49, 94])
    expect(share(0, 20)).toMatchObject({ at: 0, low: 0 })
    expect(share(0, 0)).toEqual({ at: 0, low: 0, high: 1 })
  })

  it('counts what was said instead, and how often each degree of certainty was right', () => {
    const text = table('Problem', [...rows(8, 10), ...rows(1, 2, { problem: 'other' })], (r) => r.problem)
    expect(text).toContain('| bench-stalled | 10 | 80% (49%–94%) | 80% | 80% | 0% | 0% | nothing 2 |')
    expect(text).toMatch(/\| All \| 12 \| 75%/)
    expect(certainty([...rows(3, 3), ...rows(0, 1, { sure: 'likely', said: 'stall:squat' }), ...rows(0, 4, { asks: true, sure: 'clear', said: 'effort' })])).toBe('| It said | Times | Was right |\n| --- | --- | --- |\n| likely | 4 | 75% |')
  })
})

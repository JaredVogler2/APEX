import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { detectPRs, type PRSet } from './prs'

let n = 0
const S = (
  key: string,
  loadKg: number,
  reps: number,
  at: number,
  over: Partial<PRSet> = {},
): PRSet => ({
  id: `s${++n}`,
  key,
  loadKg,
  reps,
  completed: true,
  setType: 'working',
  completedAt: at,
  loadIncreasesDifficulty: true,
  ...over,
})

describe('PR detection', () => {
  it('never calls the first exposure a PR', () => {
    expect(detectPRs([S('bench', 100, 5, 10)], [])).toEqual([])
  })
  it('finds weight, e1RM and rep PRs against comparable history only', () => {
    const history = [S('bench', 100, 5, 1), S('bench#touch-and-go', 120, 5, 2)]
    const cand = [S('bench', 102.5, 5, 10)]
    const prs = detectPRs(cand, history)
      .map((p) => p.kind)
      .sort()
    expect(prs).toEqual(['e1rm', 'weight'])
  })
  it('detects more reps at the same weight', () => {
    const prs = detectPRs([S('squat', 140, 6, 10)], [S('squat', 140, 5, 1)])
    expect(prs.map((p) => p.kind)).toContain('reps-at-weight')
  })
  it('ignores warm-ups, failed reps and assistance work', () => {
    const history = [S('x', 100, 5, 1)]
    expect(detectPRs([S('x', 150, 5, 10, { setType: 'warmup' })], history)).toEqual([])
    expect(detectPRs([S('x', 150, 0, 10, { completed: false })], history)).toEqual([])
    expect(detectPRs([S('x', 150, 5, 10, { loadIncreasesDifficulty: false })], history)).toEqual([])
  })
  it('heaviest single requires a prior single', () => {
    const prs = detectPRs([S('dl', 200, 1, 10)], [S('dl', 190, 1, 1), S('dl', 150, 5, 2)])
    expect(prs.find((p) => p.kind === 'single')).toMatchObject({ value: 200, previous: 190 })
  })
  it('is invariant to input order (property)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: 40, max: 200 }), fc.integer({ min: 1, max: 8 })), {
          minLength: 1,
          maxLength: 12,
        }),
        (rows) => {
          const hist = rows.slice(0, -1).map(([l, r], i) => S('k', l, r, i))
          const last = rows[rows.length - 1]!
          const cand = [S('k', last[0], last[1], 1000)]
          const a = detectPRs(cand, hist)
            .map((p) => p.kind)
            .sort()
          const b = detectPRs(cand, [...hist].reverse())
            .map((p) => p.kind)
            .sort()
          expect(a).toEqual(b)
        },
      ),
    )
  })
})

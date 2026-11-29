import { describe, expect, it } from 'vitest'
import { strengthImbalances, benchmarkEvidence, compareBenchmark } from './benchmarks'
import type { AnalyticsSet } from './series'
import { addDays } from '../time/time'
import { toKg } from '../units/mass'

const today = '2026-11-28'

function curl(age: number, lb: number, overrides: Partial<AnalyticsSet> = {}): AnalyticsSet {
  return {
    id: String(age),
    sessionId: String(age),
    exerciseId: 'db-curl',
    key: 'db-curl',
    side: 'both',
    liftGroup: null,
    setType: 'working',
    loadKg: toKg(lb, 'lb'),
    reps: 8,
    completed: true,
    completedAt: 0,
    localDate: addDays(today, -age),
    loadMeaningful: true,
    rir: 1,
    rpe: null,
    verification: 'none',
    standard: null,
    durationSec: null,
    ...overrides,
  }
}

describe('strength benchmarks', () => {
  it('flags 10 lb curls below a 15 lb benchmark even when performed every day', () => {
    const daily = Array.from({ length: 28 }, (_, index) => curl(index, 10))
    const [row] = benchmarkEvidence(daily, today)
    expect(compareBenchmark(row!, {}).ratio).toBeNull()
    const target = compareBenchmark(row!, { [row!.id]: toKg(15, 'lb') })
    expect(target.below).toBe(true)
    expect(target.ratio).toBeCloseTo(2 / 3)
  })

  it('uses only comparable completed sets at the same reps and side for the prior best', () => {
    const [row] = benchmarkEvidence(
      [
        curl(0, 10),
        curl(28, 15),
        curl(35, 20, { reps: 6 }),
        curl(38, 25, { side: 'left' }),
        curl(40, 50, { setType: 'warmup' }),
        curl(44, 50, { completed: false }),
        curl(84, 100),
        curl(-1, 100),
      ],
      today,
    )
    expect(compareBenchmark(row!, {})).toMatchObject({
      recentKg: toKg(10, 'lb'),
      targetKg: toKg(15, 'lb'),
      below: true,
    })
  })

  it('finds an upper-back gap only when comparable bench progress pulls ahead of row progress', () => {
    const bench = { exerciseId: 'bench-press', key: 'bench-press#paused', reps: 5 }
    const row = { exerciseId: 'barbell-row', key: 'barbell-row', reps: 8 }
    const evidence = benchmarkEvidence(
      [
        curl(3, 225, bench),
        curl(31, 195, bench),
        curl(5, 102, row),
        curl(36, 100, row),
        curl(4, 180, { ...row, key: 'barbell-row@other', reps: 6 }),
      ],
      today,
    ).map((item) => compareBenchmark(item, {}))
    expect(strengthImbalances(evidence).gaps[0]).toMatchObject({
      lift: { row: { exerciseId: 'bench-press' } },
      support: { row: { exerciseId: 'barbell-row' } },
      curated: true,
    })
    expect(
      strengthImbalances(evidence.filter((item) => item.exerciseId === 'bench-press')).compared,
    ).toBe(0)
  })

  it('uses shared muscles to find related gaps beyond the competition lifts', () => {
    const rows = benchmarkEvidence(
      [curl(5, 10), curl(3, 100, { exerciseId: 'barbell-row', key: 'barbell-row' })],
      today,
    )
    const targets = Object.fromEntries(
      rows.map((row) => [row.id, toKg(row.exerciseId === 'db-curl' ? 15 : 100, 'lb')]),
    )
    const compared = strengthImbalances(rows.map((row) => compareBenchmark(row, targets)))
    expect(compared.gaps).toHaveLength(1)
    expect(compared.gaps[0]).toMatchObject({
      lift: { row: { exerciseId: 'barbell-row' } },
      support: { row: { exerciseId: 'db-curl' } },
      muscles: ['biceps'],
      basis: 'targets',
      curated: false,
    })
  })
})

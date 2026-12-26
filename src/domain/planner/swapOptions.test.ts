import { describe, expect, it } from 'vitest'
import { allExercises, getExercise } from '../catalog/catalog'
import { TYPICAL_GYM } from '../catalog/graph'
import { evaluateSafety, type SymptomLike } from '../resilience/safety'
import { swapOptions } from './swapOptions'

const pool = allExercises()
const symptom = (region: SymptomLike['region'], pain: number): SymptomLike => ({ id: 's', at: 1, localDate: '2026-11-02', region, pain, quality: 'ache', morningStiffnessMin: null, redFlags: { suddenPop: false, severeWeakness: false, lossOfFunction: false, numbness: false, rapidSwelling: false, worsening: false, systemic: false }, deletedAt: null })
const ids = (o: ReturnType<typeof swapOptions>) => o.map((x) => x.exercise.id)
const bench = getExercise('bench-press')!

describe('swap options', () => {
  it('offers close matches that the equipment allows', () => {
    const all = swapOptions(bench, pool, { inventory: TYPICAL_GYM, constraints: null })
    expect(all).toHaveLength(6)
    expect(all[0]!.reasons).toContain('Same movement pattern')
    const home = swapOptions(bench, pool, { inventory: { kinds: new Set(['dumbbells', 'bench'] as const) }, constraints: null }, 20)
    for (const o of home) expect(o.exercise.equipment.every((k) => k === 'dumbbells' || k === 'bench')).toBe(true)
  })

  it('never offers what symptoms rule out, and puts "hold the weight" last', () => {
    for (const pain of [4, 8]) {
      const constraints = evaluateSafety([symptom('shoulder', pain)], [], '2026-11-02')
      const options = swapOptions(bench, pool, { inventory: TYPICAL_GYM, constraints }, 20)
      const firstHold = options.findIndex((o) => o.hold)
      if (firstHold !== -1) expect(options.slice(firstHold).every((o) => o.hold)).toBe(true)
      for (const o of options) expect(o.exercise.tissues.some((t) => constraints.tissueLimits.get(t.id) === 'none')).toBe(false)
    }
  })

  it('a favorite wins over a slightly closer match, not over a much closer one', () => {
    const plain = ids(swapOptions(bench, pool, { inventory: TYPICAL_GYM, constraints: null }, 40))
    const liked = ids(swapOptions(bench, pool, { inventory: TYPICAL_GYM, constraints: null, prefer: new Set([plain[1]!]) }, 40))
    expect(liked[0]).toBe(plain[1])
    const last = plain.at(-1)!
    expect(ids(swapOptions(bench, pool, { inventory: TYPICAL_GYM, constraints: null, prefer: new Set([last]) }, 40))[0]).not.toBe(last)
  })

  it('leaves out exercises that are already planned', () => {
    const [first] = ids(swapOptions(bench, pool, { inventory: TYPICAL_GYM, constraints: null }))
    expect(ids(swapOptions(bench, pool, { inventory: TYPICAL_GYM, constraints: null, exclude: new Set([first!]) }, 40))).not.toContain(first)
  })
})

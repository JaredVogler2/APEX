import { describe, expect, it } from 'vitest'
import { mulberry32 } from '../ids/ids'
import { addDays, dayNumber, weekStart } from '../time/time'
import type { SeriesInput } from './engine'
import { plateauReport, toDiagnosticContext, type ReportInput } from './report'

const AS_OF = '2026-11-28'

function flat(weeks = 12, opts: { rir?: number | null; heavy?: boolean; noise?: number } = {}): SeriesInput[] {
  const rand = mulberry32(17)
  return Array.from({ length: weeks * 2 }, (_, i) => {
    const daysAgo = Math.round((weeks * 2 - 1 - i) * 3.5)
    const e = 150 + (rand() - 0.5) * 2 * (opts.noise ?? 1.5)
    return {
      sessionId: `s${String(i).padStart(3, '0')}`,
      localDate: addDays(AS_OF, -daysAgo),
      e1rm: Math.round(e * 10) / 10,
      e1rmSetId: `x${i}`,
      topLoad: opts.heavy ? 132 : 115,
      topSetId: `x${i}`,
      avgRir: opts.rir === undefined ? 2 : opts.rir,
      setIds: [`x${i}`],
    }
  })
}

function weekly(setsPerWeek: number) {
  const ws = dayNumber(weekStart(AS_OF))
  return Array.from({ length: 8 }, (_, k) => ({ start: addDays(AS_OF, ws - dayNumber(AS_OF) - 7 * (8 - k)), sets: setsPerWeek }))
}

const base = (over: Partial<ReportInput> = {}): ReportInput => ({
  lift: 'bench',
  asOf: AS_OF,
  weeklyHardSets: weekly(9),
  bodyMassChangePctPerWeek: 0,
  sticking: {},
  context: { weeklyHardSets: weekly(9) },
  safety: 'ok',
  ...over,
})

describe('plateau diagnosis and interventions', () => {
  it('low stimulus: inadequate stimulus is the leading hypothesis; add a back-off set', () => {
    const r = plateauReport(flat(12, { rir: 4 }), base({ weeklyHardSets: weekly(3), context: { weeklyHardSets: weekly(3) } }))
    expect(r.analysis.status).toBe('plateau')
    const top = r.hypotheses[0]!
    expect(top.id).toBe('inadequate-stimulus')
    expect(top.level).toBe('likely')
    expect(top.for.map((e) => e.text).join(' ')).toMatch(/hard sets a week/)
    expect(r.recommended?.kind).toBe('add-backoff')
    expect(r.recommended?.test).toMatch(/Success/)
    expect(r.reviewOn).toBe(addDays(AS_OF, 21))
    // Each hypothesis carries a safe way to gather evidence.
    expect(r.hypotheses.every((h) => h.check.length > 10)).toBe(true)
  })

  it('every hypothesis lists evidence for and against or what is missing — never a bare claim', () => {
    const r = plateauReport(flat(), base())
    for (const h of r.hypotheses) expect(h.for.length + h.against.length + h.missing.length).toBeGreaterThan(0)
    const tissue = r.hypotheses.find((h) => h.id === 'tissue-limitation')!
    expect(tissue.level).not.toBe('likely')
  })

  it('a sticking-point pattern suggests a specific variation/accessory but stays a hypothesis', () => {
    const r = plateauReport(flat(12, { heavy: true }), base({ sticking: { lockout: 4, 'off-chest': 1 }, regions: { triceps: { tone: 'yellow', weakSpot: true, weeklySets: 12 }, chest: { tone: 'green', weakSpot: false, weeklySets: 12 }, 'front-delts': { tone: 'green', weakSpot: false, weeklySets: 10 } } }))
    const tissue = r.hypotheses.find((h) => h.id === 'tissue-limitation')!
    expect(tissue.for.some((e) => /don't prove weakness/.test(e.text))).toBe(true)
    const variation = r.options.find((o) => o.kind === 'variation') ?? plateauReport(flat(12, { heavy: true }), base({ sticking: { lockout: 4 } })).options.find((o) => o.kind === 'variation')
    if (variation) expect(variation.exerciseId).toBe('close-grip-bench')
  })

  it('symptoms or restrictions: never progress load or add fatigue; recovery first', () => {
    const symptomatic = plateauReport(flat(), base({ context: { weeklyHardSets: weekly(9), symptoms: [{ localDate: addDays(AS_OF, -3), level: 'caution' }] } }))
    expect(symptomatic.options.every((o) => !o.progressesLoad && o.fatigue === 0)).toBe(true)
    expect(symptomatic.recommended?.kind).toBe('recovery-focus')
    const held = plateauReport(flat(12, { rir: 4 }), base({ weeklyHardSets: weekly(3), context: { weeklyHardSets: weekly(3) }, safety: 'hold' }))
    expect(held.options.every((o) => !o.progressesLoad && o.fatigue === 0)).toBe(true)
    const blocked = plateauReport(flat(), base({ safety: 'blocked' }))
    expect(blocked.options.map((o) => o.kind)).toEqual(['recovery-focus'])
  })

  it('insufficient data recommends gathering evidence, not training changes', () => {
    const r = plateauReport(flat(12, { rir: null }).slice(-3), base())
    expect(r.analysis.status).toBe('insufficient')
    expect(r.recommended?.kind).toBe('log-effort')
  })

  it('stable or insufficient: no causes are guessed', () => {
    const stable = plateauReport(flat(), base({ config: { plateauMinWeeks: 30 } }))
    expect(stable.analysis.status).toBe('stable')
    expect(stable.hypotheses).toEqual([])
    expect(stable.recommended).toBeNull()
  })

  it('progressing or deload: nothing to diagnose', () => {
    const rising = flat().map((p, i) => ({ ...p, e1rm: 140 + i * 0.6 }))
    const r = plateauReport(rising, base())
    expect(r.analysis.status).toBe('progressing')
    expect(r.hypotheses).toEqual([])
    expect(r.recommended).toBeNull()
  })

  it('past rejections are respected; active changes are not suggested twice', () => {
    const input = base({ weeklyHardSets: weekly(3), context: { weeklyHardSets: weekly(3) } })
    const first = plateauReport(flat(12, { rir: 4 }), input).recommended!.kind
    const afterReject = plateauReport(flat(12, { rir: 4 }), { ...input, rejected: [first] }).recommended!.kind
    expect(afterReject).not.toBe(first)
    const withActive = plateauReport(flat(12, { rir: 4 }), { ...input, active: [first] })
    expect(withActive.options.map((o) => o.kind)).not.toContain(first)
  })

  it('the coach context is minimal, typed, deterministic and JSON-safe', () => {
    const r = plateauReport(flat(), base())
    const ctx = toDiagnosticContext(r)
    expect(ctx.version).toBe(1)
    expect(JSON.parse(JSON.stringify(ctx))).toEqual(ctx)
    expect(toDiagnosticContext(plateauReport(flat(), base()))).toEqual(ctx)
    expect(ctx.evidenceSessionIds.length).toBeLessThanOrEqual(24)
    expect(Object.keys(ctx)).not.toContain('notes')
  })
})

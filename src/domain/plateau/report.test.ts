import { describe, expect, it } from 'vitest'
import { mulberry32 } from '../ids/ids'
import { addDays, dayNumber, weekStart } from '../time/time'
import { noChangeText, type PlateauStatus, type SeriesInput } from './engine'
import { plateauReport, shareableReport, toDiagnosticContext, type ReportInput } from './report'

const AS_OF = '2026-11-28'

function flat(weeks = 12, opts: { rir?: number | null; heavy?: boolean; noise?: number } = {}): SeriesInput[] {
  const rand = mulberry32(17)
  return Array.from({ length: weeks * 2 }, (_, i) => {
    const daysAgo = Math.round((weeks * 2 - 1 - i) * 3.5)
    const e = 150 + (rand() - 0.5) * 2 * (opts.noise ?? 1.5)
    return {
      sessionId: `s${String(i).padStart(3, '0')}`,
      localDate: addDays(AS_OF, -daysAgo),
      estimate: Math.round(e * 10) / 10,
      estimateSetId: `x${i}`,
      topLoad: opts.heavy ? 132 : 115,
      topSetId: `x${i}`,
      avgRir: opts.rir === undefined ? 2 : opts.rir,
      topRir: opts.rir === undefined ? 2 : opts.rir,
      setIds: [`x${i}`],
    }
  })
}

function weekly(setsPerWeek: number) {
  const ws = dayNumber(weekStart(AS_OF))
  return Array.from({ length: 8 }, (_, k) => ({ start: addDays(AS_OF, ws - dayNumber(AS_OF) - 7 * (8 - k)), sets: setsPerWeek, hard: setsPerWeek, unrated: 0, days: 2 }))
}

const base = (over: Partial<ReportInput> = {}): ReportInput => ({
  lift: 'bench',
  asOf: AS_OF,
  bodyMassChangePctPerWeek: 0,
  sticking: {},
  context: { weeks: weekly(9) },
  safety: 'ok',
  ...over,
})

describe('plateau diagnosis and interventions', () => {
  it('low stimulus: inadequate stimulus is the leading hypothesis; add a back-off set', () => {
    const r = plateauReport(flat(12, { rir: 4 }), base({ context: { weeks: weekly(3) } }))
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
    expect(tissue.for.some((e) => /alone doesn’t prove it/.test(e.text))).toBe(true)
    const variation = r.options.find((o) => o.kind === 'variation') ?? plateauReport(flat(12, { heavy: true }), base({ sticking: { lockout: 4 } })).options.find((o) => o.kind === 'variation')
    if (variation) expect(variation.exerciseId).toBe('close-grip-bench')
  })

  it('symptoms or restrictions: never progress load or add fatigue; recovery first', () => {
    const symptomatic = plateauReport(flat(), base({ context: { weeks: weekly(9), symptoms: [{ localDate: addDays(AS_OF, -3), level: 'caution' }] } }))
    expect(symptomatic.options.every((o) => !o.progressesLoad && o.fatigue === 0)).toBe(true)
    expect(symptomatic.recommended?.kind).toBe('recovery-focus')
    const held = plateauReport(flat(12, { rir: 4 }), base({ context: { weeks: weekly(3) }, safety: 'hold' }))
    expect(held.options.every((o) => !o.progressesLoad && o.fatigue === 0)).toBe(true)
    const blocked = plateauReport(flat(), base({ safety: 'blocked' }))
    expect(blocked.options.map((o) => o.kind)).toEqual(['recovery-focus'])
  })

  it('insufficient data recommends gathering evidence, not training changes', () => {
    const r = plateauReport(flat(12, { rir: null }).slice(-3), base())
    expect(r.analysis.status).toBe('insufficient')
    expect(r.recommended?.kind).toBe('log-effort')
    // With the effort logged there is nothing to ask for: it only takes more workouts.
    const logged = plateauReport(flat(12, { rir: 2 }).slice(-3), base())
    expect(logged.analysis.status).toBe('insufficient')
    expect(logged.recommended).toBeNull()
    expect(noChangeText(logged.analysis)).toBe('No change needed. APEX can judge it after a few more workouts.')
  })

  it('a lift without a suggested change says so in one place, and never beside symptoms', () => {
    const text = (status: PlateauStatus, symptomContext = false) => noChangeText({ status, symptomContext })
    expect(text('progressing')).toBe('No change needed. Keep going.')
    expect(text('stable')).toMatch(/^No change needed yet\./)
    for (const s of ['plateau', 'regression', 'deload'] as const) expect(text(s)).toBeNull()
    for (const s of ['progressing', 'stable', 'insufficient'] as const) expect(text(s, true)).toBeNull()
  })

  it('stable or insufficient: no causes are guessed', () => {
    const stable = plateauReport(flat(), base({ config: { usualPctPerWeek: 0.05 } }))
    expect(stable.analysis.status).toBe('stable')
    expect(stable.hypotheses).toEqual([])
    expect(stable.recommended).toBeNull()
  })

  it('progressing or deload: nothing to diagnose', () => {
    const rising = flat().map((p, i) => ({ ...p, estimate: 140 + i * 0.6 }))
    const r = plateauReport(rising, base())
    expect(r.analysis.status).toBe('progressing')
    expect(r.hypotheses).toEqual([])
    expect(r.recommended).toBeNull()
  })

  it('past rejections are respected; active changes are not suggested twice', () => {
    const input = base({ context: { weeks: weekly(3) } })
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

describe('causes and options follow the evidence', () => {
  const text = (h: { for: { text: string }[] } | undefined) => h?.for.map((e) => e.text).join(' ') ?? ''
  const cause = (r: ReturnType<typeof plateauReport>, id: string) => r.hypotheses.find((h) => h.id === id)
  const falling = (rir = 2, heavy = true) => flat(12, { rir, noise: 0.8, heavy }).map((p, i) => (i < 16 ? p : { ...p, estimate: p.estimate! - 9, topLoad: p.topLoad! - 7 }))

  it('enough hard work that stopped paying off: something new, not more of the same weight', () => {
    const r = plateauReport(flat(12, { heavy: true }), base({ others: [{ lift: 'squat', status: 'progressing' }, { lift: 'deadlift', status: 'progressing' }] }))
    expect(r.hypotheses[0]).toMatchObject({ id: 'same-work', level: 'likely' })
    expect(text(r.hypotheses[0])).toContain('The same plan still works for your squat and deadlift.')
    expect(r.recommended?.kind).toBe('variation')
    // It has been at that weight for weeks already.
    expect(r.options.map((o) => o.kind)).not.toContain('hold-load')
  })

  it('a plan that changed lately has not had its chance yet', () => {
    const same = (changedOn: string | null) => cause(plateauReport(flat(12, { heavy: true }), base({ changedOn })), 'same-work')!.plausibility
    expect(same(addDays(AS_OF, -10))).toBeLessThan(same(null))
    expect(same(addDays(AS_OF, -60))).toBe(same(null))
  })

  it('other lifts are evidence: shared causes are less likely while they go up, more likely when they stop too', () => {
    const recovery = (status: 'progressing' | 'plateau') => cause(plateauReport(flat(), base({ others: [{ lift: 'squat', status }] })), 'recovery')!.plausibility
    expect(recovery('plateau')).toBeGreaterThan(recovery('progressing'))
  })

  it('a lift that falls is compared with itself at the time, so the drop does not look like too little heavy work', () => {
    const r = plateauReport(falling(1), base())
    expect(r.analysis.status).toBe('regression')
    expect(cause(r, 'insufficient-specificity')!.for).toEqual([])
    expect(r.options.map((o) => o.kind)).toContain('hold-load')
    // Sets that were always light are no news either.
    expect(cause(plateauReport(falling(1, false), base()), 'insufficient-specificity')!.for).toEqual([])
  })

  it('a lift that falls gets less to recover from first, however little it gets', () => {
    for (const rir of [1, 2, 4]) {
      const r = plateauReport(falling(rir), base({ context: { weeks: weekly(3) }, others: [{ lift: 'squat', status: 'progressing' }] }))
      expect(r.analysis.status).toBe('regression')
      expect(cause(r, 'inadequate-stimulus')!.for).toEqual([])
      expect(['reduce-volume', 'hold-load']).toContain(r.recommended?.kind)
      expect(r.options.every((o) => o.fatigue === 0)).toBe(true)
    }
  })

  it('unless it has been trained less than before', () => {
    // For five weeks now, so it is no lighter week either.
    const weeks = weekly(9).map((w, i) => (i < 3 ? w : { ...w, sets: 3, hard: 3, days: 1 }))
    const r = plateauReport(falling(), base({ context: { weeks } }))
    expect(r.analysis.status).toBe('regression')
    expect(r.hypotheses[0]).toMatchObject({ id: 'inadequate-stimulus', level: 'likely' })
    expect(text(r.hypotheses[0])).toContain('About 3 hard sets a week on this lift, down from 7.5.')
    expect(text(r.hypotheses[0])).toContain('About 1 workout a week with this lift, down from 1.8.')
    expect(r.recommended?.kind).toBe('add-backoff')
  })

  it('nothing is offered that the log does not point to at least a little', () => {
    for (const r of [plateauReport(flat(), base()), plateauReport(flat(12, { heavy: true }), base()), plateauReport(falling(), base())]) for (const o of r.options) expect(o.score, o.kind).toBeGreaterThanOrEqual(0.1)
  })

  it('only exercises the athlete can do and does not have yet', () => {
    const only = (ids: string[]) => plateauReport(flat(12, { heavy: true }), base({ rules: { usable: (id) => ids.includes(id) } })).options.find((o) => o.kind === 'variation')
    expect(only(['spoto-press', 'incline-bench'])?.exerciseId).toBe('spoto-press')
    expect(only([])).toBeUndefined()
    const r = plateauReport(flat(12, { rir: 4 }), base({ context: { weeks: weekly(3) }, rules: { canSpread: false, novice: true } }))
    expect(r.options.map((o) => o.kind)).not.toEqual(expect.arrayContaining(['redistribute-frequency']))
    expect(r.options.map((o) => o.kind)).not.toEqual(expect.arrayContaining(['heavy-single']))
  })

  it('how the athlete felt counts once it says something, and either way', () => {
    const recovery = (feelings: { runDown: number; fine: number; workouts: number } | undefined) => cause(plateauReport(flat(), base({ feelings })), 'recovery')!
    expect(text(recovery({ runDown: 5, fine: 4, workouts: 12 }))).toContain('You felt run down before 5 of your last 12 workouts.')
    expect(recovery({ runDown: 1, fine: 9, workouts: 12 }).against.map((e) => e.text)).toContain('You felt fine before 9 of your last 12 workouts.')
    expect(recovery(undefined).missing.join(' ')).toMatch(/How you felt/)
  })

  it('leaves out symptoms, feelings, tendons and body weight that are not shared', () => {
    const r = plateauReport(
      flat(),
      base({
        bodyMassChangePctPerWeek: -0.8,
        feelings: { runDown: 6, fine: 2, workouts: 12 },
        tendonFlags: ['distal triceps'],
        context: { weeks: weekly(9), symptoms: [{ localDate: addDays(AS_OF, -3), level: 'caution' }] },
      }),
    )
    const all = JSON.stringify(r)
    for (const secret of [/symptom/i, /run down/, /Tendon area flagged/, /Body weight is falling/]) expect(all).toMatch(secret)
    const shared = JSON.stringify(shareableReport(r, { recovery: false, profile: false }).hypotheses.map((h) => [h.for, h.against]))
    for (const secret of [/symptom/i, /run down/, /Tendon area flagged/, /Body weight/]) expect(shared).not.toMatch(secret)
    const { analysis } = shareableReport(r, { recovery: false, profile: false })
    expect(`${analysis.headline} ${analysis.reasons.join(' ')}`).not.toMatch(/symptom/i)
    expect(analysis.symptomContext).toBe(false)
    expect(shareableReport(r, { recovery: true, profile: true })).toEqual(r)
  })
})

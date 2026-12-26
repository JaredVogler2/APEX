import { describe, expect, it } from 'vitest'
import { getExercise, allExercises } from '../catalog/catalog'
import { addDays } from '../time/time'
import { setContribution, tissueExposure, type ExposureSet } from './exposure'
import { checkExercise, classifySymptom, evaluateSafety, soreArea, type RestrictionLike, type SymptomLike } from './safety'
import { pendingCheckins } from './checkins'
import { suggestConditioning } from './conditioning'

let n = 0
const X = (exerciseId: string, localDate: string, over: Partial<ExposureSet> = {}): ExposureSet => ({
  id: `x${String(++n).padStart(4, '0')}`, exerciseId, setType: 'working', side: 'both', reps: 5, durationSec: null, durationMeasured: false, tempo: null, completed: true, localDate, ...over,
})
const NO_FLAGS = { suddenPop: false, severeWeakness: false, lossOfFunction: false, numbness: false, rapidSwelling: false, worsening: false, systemic: false }
const SY = (region: SymptomLike['region'], localDate: string, pain: number, over: Partial<SymptomLike> = {}): SymptomLike => ({
  id: `s${String(++n).padStart(4, '0')}`, at: new Date(`${localDate}T12:00:00Z`).getTime() + n, localDate, region, pain, quality: 'ache', morningStiffnessMin: null, redFlags: NO_FLAGS, deletedAt: null, ...over,
})

describe('tissue exposure', () => {
  it('counts each set once per tissue; targeted work is part of the total, not extra', () => {
    const bench = setContribution(X('bench-press', '2026-11-23'), getExercise('bench-press')!)
    const tri = bench.find((c) => c.tissue === 'distal-triceps')!
    expect(tri).toMatchObject({ units: 1, targeted: false })
    const ext = setContribution(X('overhead-triceps-extension', '2026-11-23', { tempo: { ecc: 3, pauseBottom: 0, con: 2, pauseTop: 0 }, reps: 10 }), getExercise('overhead-triceps-extension')!)
    const t2 = ext.find((c) => c.tissue === 'distal-triceps')!
    expect(t2).toMatchObject({ units: 0.6, targeted: true, tutEstimated: 50 })
  })

  it('overlapping loading: bench + close-grip + pushdown sum per set without double counting', () => {
    const sets = [
      ...[1, 2, 3].map(() => X('bench-press', '2026-11-24')),
      ...[1, 2].map(() => X('close-grip-bench', '2026-11-24')),
      ...[1, 2, 3].map(() => X('triceps-pushdown', '2026-11-24', { reps: 12 })),
    ]
    const e = tissueExposure(sets, getExercise, '2026-11-28').get('distal-triceps')!
    // 3 × 1.0 (bench high) + 2 × 1.0 (CGBP high) + 3 × 0.6 (pushdown moderate) = 6.8
    expect(e.thisWeek!.units).toBeCloseTo(6.8, 9)
    expect(e.thisWeek!.targetedUnits).toBe(0)
    expect(e.thisWeek!.sets).toBe(8)
  })

  it('measured isometric time is kept apart from estimated time; unilateral sides count half', () => {
    const sets = [X('copenhagen-plank', '2026-11-24', { side: 'left', reps: null, durationSec: 20, durationMeasured: true }), X('copenhagen-plank', '2026-11-24', { side: 'right', reps: null, durationSec: 22, durationMeasured: true })]
    const e = tissueExposure(sets, getExercise, '2026-11-28').get('adductor-tendons')!
    expect(e.thisWeek!.units).toBeCloseTo(1, 9)
    expect(e.thisWeek!.tutMeasuredSec).toBeCloseTo(21, 9)
    expect(e.thisWeek!.tutEstimatedSec).toBe(0)
    expect(e.targetedRecent).toBe(true)
  })

  it('flags a sharp week-over-week increase and exposure gaps (neutral labels)', () => {
    const base = ['2026-10-27', '2026-11-03', '2026-11-10', '2026-11-17'].flatMap((d) => [X('leg-extension', d)])
    const spikeWeek = [1, 2, 3, 4, 5, 6].map(() => X('leg-extension', '2026-11-24'))
    expect(tissueExposure([...base, ...spikeWeek], getExercise, '2026-11-28').get('patellar-tendon')!.status).toBe('spike')
    expect(tissueExposure([X('leg-extension', '2026-11-01')], getExercise, '2026-11-28').get('patellar-tendon')!.status).toBe('gap')
  })

  it('status uses rolling 7-day windows: a new calendar week is not "low"; a real drop is', () => {
    // Two sets every Saturday for five weeks; evaluated on Monday 2026-11-30 (new ISO week).
    const steady = ['2026-10-31', '2026-11-07', '2026-11-14', '2026-11-21', '2026-11-28'].flatMap((d) => [X('leg-extension', d), X('leg-extension', d)])
    const mon = tissueExposure(steady, getExercise, '2026-11-30').get('patellar-tendon')!
    expect(mon.thisWeek).toBeNull() // nothing yet this ISO week…
    expect(mon.recent7Units).toBeCloseTo(2, 9) // …but the last 7 days look normal
    expect(mon.status).toBe('in-range')
    // Skip the latest session: the last 7 days hold nothing against a usual of 2/week.
    const dropped = steady.filter((x) => x.localDate !== '2026-11-28')
    expect(tissueExposure(dropped, getExercise, '2026-12-02').get('patellar-tendon')!.status).toBe('below')
  })

  it('before today’s workout, a day that isn’t over doesn’t make the week look light', () => {
    // Heavy Mondays, light Thursdays; it is Monday morning again.
    const sets = [0, 7, 14, 21, 28].flatMap((d) => [...[1, 2, 3].map(() => X('leg-extension', addDays('2026-10-26', d))), X('leg-extension', addDays('2026-10-29', d))])
    const morning = tissueExposure(sets, getExercise, '2026-11-30').get('patellar-tendon')!
    expect(morning).toMatchObject({ recent7Units: 4, status: 'in-range' })
    const trained = tissueExposure([...sets, X('leg-extension', '2026-11-30')], getExercise, '2026-11-30').get('patellar-tendon')!
    expect(trained.recent7Units).toBe(2)
  })
})

describe('symptom safety rules', () => {
  it('classifies conservatively', () => {
    expect(classifySymptom(SY('knee', '2026-11-28', 1))).toBe('monitor')
    expect(classifySymptom(SY('knee', '2026-11-28', 3))).toBe('caution')
    expect(classifySymptom(SY('knee', '2026-11-28', 4, { quality: 'sharp' }))).toBe('stop')
    expect(classifySymptom(SY('knee', '2026-11-28', 2, { redFlags: { ...NO_FLAGS, suddenPop: true } }))).toBe('stop')
    expect(classifySymptom(SY('elbow', '2026-11-28', 2, { redFlags: { ...NO_FLAGS, suddenPop: true, lossOfFunction: true } }))).toBe('urgent')
    expect(classifySymptom(SY('chest', '2026-11-28', 0, { redFlags: { ...NO_FLAGS, systemic: true } }))).toBe('urgent')
    expect(classifySymptom(SY('knee', '2026-11-28', 0, { morningStiffnessMin: 45 }))).toBe('caution')
  })

  it('pain flags block affected prescriptions; unrelated work stays allowed', () => {
    const c = evaluateSafety([SY('elbow', '2026-11-27', 5, { quality: 'sharp' })], [], '2026-11-28')
    expect(c.level).toBe('stop')
    expect(checkExercise(getExercise('bench-press')!, c)).toMatchObject({ mode: 'blocked', cause: 'paused' }) // distal triceps high
    expect(checkExercise(getExercise('skull-crusher')!, c).mode).toBe('blocked')
    expect(checkExercise(getExercise('back-squat')!, c).mode).toBe('ok')
    expect(c.messages[0]!.title).toMatch(/Stop loading the elbow/)
  })

  it('escalation and resolution: caution → stop → calm follow-up clears', () => {
    const s1 = SY('knee', '2026-11-20', 3)
    const s2 = SY('knee', '2026-11-22', 6, { redFlags: { ...NO_FLAGS, worsening: true } })
    expect(evaluateSafety([s1], [], '2026-11-21').level).toBe('caution')
    expect(evaluateSafety([s1, s2], [], '2026-11-23').level).toBe('stop')
    // A mild-but-not-calm follow-up does not clear a stop.
    expect(evaluateSafety([s1, s2, SY('knee', '2026-11-24', 3)], [], '2026-11-24').level).toBe('stop')
    expect(evaluateSafety([s1, s2, SY('knee', '2026-11-26', 1)], [], '2026-11-26').level).toBe('none')
  })

  it('caution lapses after 7 quiet days; stop does not', () => {
    expect(evaluateSafety([SY('knee', '2026-11-01', 4)], [], '2026-11-28').level).toBe('none')
    expect(evaluateSafety([SY('knee', '2026-11-01', 8)], [], '2026-11-28').level).toBe('stop')
  })

  it('persistent symptoms prompt clinician review', () => {
    const c = evaluateSafety([SY('shoulder', '2026-11-01', 3), SY('shoulder', '2026-11-08', 4), SY('shoulder', '2026-11-16', 3)], [], '2026-11-17')
    expect(c.regions[0]!.clinicianReview).toBe(true)
    expect(c.messages.some((m) => /clinician review/.test(m.title))).toBe(true)
  })

  it('urgent symptoms pause all training', () => {
    const c = evaluateSafety([SY('chest', '2026-11-28', 0, { redFlags: { ...NO_FLAGS, systemic: true } })], [], '2026-11-28')
    expect(c.trainingBlocked).toBe(true)
    expect(checkExercise(getExercise('face-pull')!, c)).toMatchObject({ mode: 'blocked', cause: 'urgent' })
  })

  it('caution blocks only high-exposure work for the area and holds the rest', () => {
    const c = evaluateSafety([SY('knee', '2026-11-28', 4)], [], '2026-11-28')
    expect(c.level).toBe('caution')
    expect(checkExercise(getExercise('spanish-squat')!, c)).toMatchObject({ mode: 'blocked', cause: 'caution' })
    expect(checkExercise(getExercise('spanish-squat')!, c).reasons[0]).toMatch(/cautioned area: patellar/i)
    // Deadlift loads the patellar tendon lightly: allowed, but loads are held.
    expect(checkExercise(getExercise('deadlift')!, c)).toMatchObject({ mode: 'hold', cause: null })
    expect(checkExercise(getExercise('bench-press')!, c).mode).toBe('ok')
  })

  it('clinician restrictions: avoid, no-progression and max-load', () => {
    const R = (over: Partial<RestrictionLike>): RestrictionLike => ({ id: 'r', regions: [], exerciseIds: [], patterns: [], rule: 'avoid', maxLoadKg: null, startsOn: '2026-11-01', reviewOn: null, active: true, origin: 'clinician', deletedAt: null, ...over })
    const c = evaluateSafety([], [R({ exerciseIds: ['dip'] }), R({ id: 'r2', rule: 'no-progression', regions: ['knee'] }), R({ id: 'r3', rule: 'max-load', exerciseIds: ['deadlift'], maxLoadKg: 140 })], '2026-11-28')
    expect(checkExercise(getExercise('dip')!, c)).toMatchObject({ mode: 'blocked', cause: 'restriction' })
    expect(checkExercise(getExercise('back-squat')!, c).mode).toBe('hold')
    // Deadlift also loads the patellar tendon (low), so the knee no-progression rule holds it too (conservative).
    expect(checkExercise(getExercise('deadlift')!, c)).toMatchObject({ mode: 'hold', maxLoadKg: 140 })
    expect(checkExercise(getExercise('bench-press')!, c)).toMatchObject({ mode: 'ok', maxLoadKg: null })
    expect(evaluateSafety([], [R({ active: false, exerciseIds: ['dip'] })], '2026-11-28').blockedExerciseIds.size).toBe(0)
  })

  it('names the area a check-in protects, and never blames one for a restriction', () => {
    const R = (over: Partial<RestrictionLike>): RestrictionLike => ({ id: 'r', regions: [], exerciseIds: [], patterns: [], rule: 'avoid', maxLoadKg: null, startsOn: '2026-11-01', reviewOn: null, active: true, origin: 'self', deletedAt: null, ...over })
    const sore = evaluateSafety([SY('shoulder', '2026-11-28', 1), SY('elbow', '2026-11-28', 8)], [R({ exerciseIds: ['dip'] }), R({ id: 'r2', regions: ['knee'] })], '2026-11-28')
    expect(soreArea(getExercise('bench-press')!, sore)).toBe('elbow')
    expect(soreArea(getExercise('dip')!, sore)).toBeNull()
    // The knee is off limits because of a restriction, not a check-in.
    expect(checkExercise(getExercise('back-squat')!, sore).mode).toBe('blocked')
    expect(soreArea(getExercise('back-squat')!, sore)).toBeNull()
    expect(soreArea(getExercise('face-pull')!, evaluateSafety([], [], '2026-11-28'))).toBeNull()
  })
})

describe('check-ins and conditioning', () => {
  it('asks the next day about an area where pain was logged', () => {
    const prompts = pendingCheckins({
      sessions: [{ id: 'a', localDate: '2026-11-27', status: 'completed', deletedAt: null }],
      sets: [{ sessionId: 'a', painScore: 3, painRegion: 'elbow', deletedAt: null }],
      symptoms: [],
      regions: [],
      asOf: '2026-11-28',
    })
    expect(prompts.map((p) => [p.region, p.reason])).toEqual([['elbow', 'after-pain']])
    const answered = pendingCheckins({ sessions: [{ id: 'a', localDate: '2026-11-27', status: 'completed', deletedAt: null }], sets: [{ sessionId: 'a', painScore: 3, painRegion: 'elbow', deletedAt: null }], symptoms: [SY('elbow', '2026-11-28', 1)], regions: [], asOf: '2026-11-28' })
    expect(answered).toEqual([])
  })

  it('suggests 5–8 minutes of conditioning that respects symptoms and equipment', () => {
    const none = evaluateSafety([], [], '2026-11-28')
    const s = suggestConditioning({ pool: allExercises(), exposure: new Map(), constraints: none, inventory: null, mainLifts: ['bench'] })
    expect(s.length).toBeGreaterThan(0)
    expect(s.reduce((t, x) => t + x.estSec, 0)).toBeLessThanOrEqual(8 * 60)
    expect(s.every((x) => x.exercise.category === 'resilience' && !x.exercise.resilience?.advanced)).toBe(true)
    const elbowStop = evaluateSafety([SY('elbow', '2026-11-28', 6, { quality: 'sharp' })], [], '2026-11-28')
    const s2 = suggestConditioning({ pool: allExercises(), exposure: new Map(), constraints: elbowStop, inventory: null, mainLifts: ['bench'] })
    expect(s2.every((x) => !x.tissues.some((t) => ['distal-triceps', 'distal-biceps', 'elbow-flexor-origin', 'elbow-extensor-origin'].includes(t)))).toBe(true)
    expect(addDays('2026-11-28', 1)).toBe('2026-11-29')
  })
})

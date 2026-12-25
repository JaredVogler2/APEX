import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { SEED_EXERCISES } from './seed'
import {
  allEdges,
  fatigueOverlap,
  similarity,
  substitutes,
  supportersOf,
  violatesTissueLimits,
  type Inventory,
} from './graph'
import { searchExercises } from './search'
import { isSourceKey } from './sources'
import { getExercise, inSentence } from './catalog'
import {
  comparableKey,
  effectiveLoad,
  loadIncreasesDifficulty,
  parseComparableKey,
} from '../lifts/comparable'
import type { CatalogEquipmentKind } from './types'
import type { TissueId } from '../body/regions'

const ids = SEED_EXERCISES.map((e) => e.id)
const ex = (id: string) => {
  const e = getExercise(id)
  if (!e) throw new Error(`missing ${id}`)
  return e
}
const inv = (...kinds: CatalogEquipmentKind[]): Inventory => ({ kinds: new Set(kinds) })
const FULL_GYM = inv(
  'barbell',
  'plates',
  'rack',
  'bench',
  'dumbbells',
  'cable',
  'machine-selectorized',
  'machine-plate-loaded',
  'bodyweight-station',
  'band',
  'ez-bar',
  'trap-bar',
)

describe('catalog integrity', () => {
  it('has a representative catalog with unique, permanent slug IDs', () => {
    expect(SEED_EXERCISES.length).toBeGreaterThanOrEqual(70)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  })

  it('names a tendon for every main muscle that has one, so pain there rules the exercise out', () => {
    const tendons: Partial<Record<string, TissueId[]>> = {
      quads: ['patellar-tendon', 'quadriceps-tendon'],
      hamstrings: ['proximal-hamstring'],
      gastrocnemius: ['achilles-tendon'],
      soleus: ['achilles-tendon'],
      adductors: ['adductor-tendons'],
      'pec-sternal': ['pec-tendon'],
      triceps: ['distal-triceps'],
      biceps: ['distal-biceps', 'proximal-biceps'],
      'forearm-flexors': ['wrist-finger-flexors', 'elbow-flexor-origin'],
      erectors: ['lumbar-spine'],
    }
    for (const e of SEED_EXERCISES)
      for (const m of e.primary) {
        const any = tendons[m]
        if (any) expect(e.tissues.some((t) => any.includes(t.id)), `${e.id}: ${m}`).toBe(true)
      }
  })

  it('references only existing exercises and documented sources', () => {
    for (const e of SEED_EXERCISES) {
      if (e.variationOf) expect(ids, `${e.id}.variationOf`).toContain(e.variationOf)
      for (const s of e.provenance.sources)
        expect(isSourceKey(s.ref), `${e.id} source ${s.ref}`).toBe(true)
    }
    for (const edge of allEdges(SEED_EXERCISES)) {
      expect(ids).toContain(edge.from)
      expect(ids).toContain(edge.to)
    }
  })

  it('keeps semantics consistent', () => {
    for (const e of SEED_EXERCISES) {
      expect(e.primary.length, `${e.id} primary`).toBeGreaterThan(0)
      expect(e.typical.restSec[0]).toBeLessThanOrEqual(e.typical.restSec[1])
      expect(e.typical.repRange[0]).toBeLessThanOrEqual(e.typical.repRange[1])
      if (e.tracking === 'time') expect(e.setTypes, e.id).toEqual(['timed'])
      else expect(e.setTypes, e.id).not.toContain('timed')
      if (
        e.loadConvention === 'stack' ||
        e.loadConvention === 'plate-loaded' ||
        e.loadConvention === 'assistance'
      ) {
        expect(e.comparability, `${e.id} machine loads must be instance-specific`).toBe(
          'equipment-instance',
        )
      }
      if (e.liftGroup) expect(e.category).toBe('competition')
      if (e.category === 'resilience') {
        expect(e.resilience, `${e.id} resilience meta`).toBeDefined()
        expect(e.resilience!.evidenceNote.length).toBeGreaterThan(10)
        expect(e.resilience!.focus.every((t) => e.tissues.some((x) => x.id === t))).toBe(true)
      }
      if (e.resilience?.mode === 'isometric')
        expect(e.resilience.holdSec, `${e.id} hold`).toBeLessThanOrEqual(60)
    }
  })

  it('covers the tendon regions the resilience engine needs', () => {
    const focus = new Set(SEED_EXERCISES.flatMap((e) => e.resilience?.focus ?? []))
    for (const t of [
      'pec-tendon',
      'distal-triceps',
      'rotator-cuff',
      'patellar-tendon',
      'achilles-tendon',
      'adductor-tendons',
      'proximal-hamstring',
      'wrist-finger-flexors',
      'elbow-extensor-origin',
      'elbow-flexor-origin',
      'gluteal-tendons',
    ]) {
      expect(focus, t).toContain(t)
    }
  })

  it('competition lifts exist for each lift group', () => {
    expect(SEED_EXERCISES.filter((e) => e.liftGroup === 'squat').map((e) => e.id)).toEqual([
      'back-squat',
    ])
    expect(SEED_EXERCISES.filter((e) => e.liftGroup === 'bench').map((e) => e.id)).toEqual([
      'bench-press',
    ])
    expect(
      SEED_EXERCISES.filter((e) => e.liftGroup === 'deadlift')
        .map((e) => e.id)
        .sort(),
    ).toEqual(['deadlift', 'sumo-deadlift'])
  })
})

describe('graph relationships', () => {
  it('lists curated and derived supporters with evidence and phase', () => {
    const sup = supportersOf('bench-press', SEED_EXERCISES)
    const closeGrip = sup.find((e) => e.from === 'close-grip-bench' && e.type === 'supports')
    expect(closeGrip?.phase).toBe('lockout')
    expect(closeGrip?.evidence).toBe('practice')
    expect(
      sup.some(
        (e) => e.from === 'paused-bench' && e.type === 'transfer' && e.evidence === 'limited',
      ),
    ).toBe(true)
  })

  it('similarity is symmetric-ish, bounded and favours close variations', () => {
    fc.assert(
      fc.property(fc.constantFrom(...ids), fc.constantFrom(...ids), (a, b) => {
        const s = similarity(ex(a), ex(b))
        expect(s).toBeGreaterThanOrEqual(0)
        expect(s).toBeLessThanOrEqual(1)
        expect(Math.abs(s - similarity(ex(b), ex(a)))).toBeLessThan(1e-9)
      }),
    )
    expect(similarity(ex('bench-press'), ex('paused-bench'))).toBeGreaterThan(
      similarity(ex('bench-press'), ex('lat-pulldown')),
    )
  })

  it('fatigue overlap is high between deadlift and RDL, low vs cuff work', () => {
    expect(fatigueOverlap(ex('deadlift'), ex('romanian-deadlift'))).toBeGreaterThan(0.3)
    expect(fatigueOverlap(ex('deadlift'), ex('cable-external-rotation'))).toBeLessThan(0.05)
  })
})

describe('substitutions', () => {
  it('respects equipment: no barbell → dumbbell or bodyweight pressing', () => {
    const subs = substitutes(ex('bench-press'), SEED_EXERCISES, {
      inventory: inv('dumbbells', 'bench', 'band', 'bodyweight-station'),
    })
    expect(subs.length).toBeGreaterThan(0)
    for (const s of subs)
      expect(
        s.exercise.equipment.every((k) =>
          ['dumbbells', 'bench', 'band', 'bodyweight-station'].includes(k),
        ),
      ).toBe(true)
    expect(subs.map((s) => s.exercise.id)).toContain('db-bench')
  })

  it('respects tissue restrictions (pec tendon blocked)', () => {
    const blocked = new Map<TissueId, 'none'>([['pec-tendon', 'none']])
    const subs = substitutes(ex('bench-press'), SEED_EXERCISES, {
      inventory: FULL_GYM,
      blockedTissues: blocked,
    })
    for (const s of subs) expect(violatesTissueLimits(s.exercise, blocked)).toEqual([])
    expect(subs.map((s) => s.exercise.id)).not.toContain('dip')
  })

  it('never suggests advanced reactive work unless allowed', () => {
    const subs = substitutes(ex('standing-calf-raise'), SEED_EXERCISES, { inventory: FULL_GYM })
    expect(subs.map((s) => s.exercise.id)).not.toContain('pogo-hops')
  })

  it('is deterministic', () => {
    const a = substitutes(ex('back-squat'), SEED_EXERCISES, { inventory: FULL_GYM }).map(
      (s) => s.exercise.id,
    )
    const b = substitutes(ex('back-squat'), [...SEED_EXERCISES].reverse(), {
      inventory: FULL_GYM,
    }).map((s) => s.exercise.id)
    expect(a).toEqual(b)
  })
})

describe('comparability and load semantics', () => {
  it('separates machine instances but not dumbbells', () => {
    const a = comparableKey(ex('leg-press'), {
      exerciseId: 'leg-press',
      equipmentId: 'm1',
      standard: null,
    })
    const b = comparableKey(ex('leg-press'), {
      exerciseId: 'leg-press',
      equipmentId: 'm2',
      standard: null,
    })
    expect(a).not.toBe(b)
    expect(parseComparableKey(a)).toEqual({
      exerciseId: 'leg-press',
      equipmentId: 'm1',
      standard: null,
    })
    const d1 = comparableKey(ex('db-bench'), {
      exerciseId: 'db-bench',
      equipmentId: 'dbA',
      standard: null,
    })
    const d2 = comparableKey(ex('db-bench'), {
      exerciseId: 'db-bench',
      equipmentId: 'dbB',
      standard: null,
    })
    expect(d1).toBe(d2)
  })

  it('separates bench standards and wraps', () => {
    const p = comparableKey(ex('bench-press'), {
      exerciseId: 'bench-press',
      equipmentId: null,
      standard: { pause: 'paused', gear: 'raw' },
    })
    const t = comparableKey(ex('bench-press'), {
      exerciseId: 'bench-press',
      equipmentId: null,
      standard: { pause: 'touch-and-go', gear: 'raw' },
    })
    expect(p).not.toBe(t)
    const raw = comparableKey(ex('back-squat'), {
      exerciseId: 'back-squat',
      equipmentId: null,
      standard: { depth: 'competition', gear: 'raw' },
    })
    const wraps = comparableKey(ex('back-squat'), {
      exerciseId: 'back-squat',
      equipmentId: null,
      standard: { depth: 'competition', gear: 'wraps' },
    })
    expect(raw).not.toBe(wraps)
  })

  it('never treats assistance as added load', () => {
    const l = effectiveLoad('assistance', {
      loadKg: null,
      assistanceKg: 30,
      bodyMassKg: 90,
      bandLabel: null,
      equipmentId: 'a',
    })
    expect(l).toEqual({ kind: 'assisted', assistanceKg: 30, estimatedNetKg: 60 })
    expect(loadIncreasesDifficulty('assistance')).toBe(false)
    expect(
      effectiveLoad('assistance', {
        loadKg: null,
        assistanceKg: 30,
        bodyMassKg: null,
        bandLabel: null,
        equipmentId: 'a',
      }),
    ).toMatchObject({ estimatedNetKg: null })
  })
})

describe('search', () => {
  it('ranks names and aliases sensibly', () => {
    expect(searchExercises(SEED_EXERCISES, 'bench')[0]!.id).toBe('bench-press')
    expect(searchExercises(SEED_EXERCISES, 'RDL')[0]!.id).toBe('romanian-deadlift')
    expect(searchExercises(SEED_EXERCISES, 'squat')[0]!.id).toBe('back-squat')
    expect(searchExercises(SEED_EXERCISES, "farmer's").map((e) => e.id)).toContain('farmer-carry')
    expect(searchExercises(SEED_EXERCISES, 'achilles tendon').length).toBeGreaterThanOrEqual(0)
    expect(searchExercises(SEED_EXERCISES, 'zzzz')).toEqual([])
  })
  it('filters by group and resilience', () => {
    const r = searchExercises(SEED_EXERCISES, '', { onlyResilience: true })
    expect(r.length).toBeGreaterThan(10)
    expect(r.every((e) => e.category === 'resilience')).toBe(true)
    expect(
      searchExercises(SEED_EXERCISES, '', { group: 'pull' }).every((e) =>
        ['horizontal-pull', 'vertical-pull', 'scapular'].includes(e.pattern),
      ),
    ).toBe(true)
  })
})

describe('names inside a sentence', () => {
  it('start small, except names of people and places, and never bring a comma into a list', () => {
    expect(inSentence('Back squat')).toBe('back squat')
    expect(inSentence('Romanian deadlift')).toBe('Romanian deadlift')
    expect(inSentence('Overhead triceps extension, slow')).toBe('slow overhead triceps extension')
    expect(inSentence('Leg press, heavy-slow (3-0-3)')).toBe('heavy-slow leg press (3-0-3)')
    expect(inSentence('Wrist curl, slow lowering')).toBe('wrist curl with slow lowering')
    expect(SEED_EXERCISES.map((e) => inSentence(e.name)).filter((n) => n.includes(','))).toEqual([])
    // An athlete's own name stays as it was typed.
    expect(inSentence('Row, blue machine')).toBe('row, blue machine')
  })
})

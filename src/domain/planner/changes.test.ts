import { describe, expect, it } from 'vitest'
import { measureChange, planChanges, weeksSince, type ChangeSources, type EditLike, type MeasureSources } from './changes'

const edit = (over: Partial<EditLike>): EditLike => ({ id: 'e1', kind: 'add', exerciseId: 'lateral-raise', status: 'active', title: 'Lateral raise twice a week', reason: 'Side delts get 1 set a week.', origin: 'balance', purpose: 'muscle', startedOn: '2026-11-02', reviewOn: '2026-11-30', reviews: [], ...over })
const none: ChangeSources = { asOf: '2026-11-16', edits: [], effects: [], interventions: [], focuses: [], experiments: [] }

describe('one list of changes', () => {
  it('puts every kind of change in one list, due reviews first, then newest', () => {
    const list = planChanges({
      ...none,
      edits: [edit({}), edit({ id: 'e2', reviewOn: '2026-11-16' }), edit({ id: 'e3', status: 'ended' }), edit({ id: 'e4', status: 'rejected' })],
      interventions: [
        { id: 'i1', kind: 'add-backoff', title: 'One more back-off set', status: 'active', startedOn: '2026-11-10', reviewOn: '2026-12-08', test: 'Estimate rises in 4 weeks', exerciseId: null, outcome: null },
        { id: 'i2', kind: 'deload', title: 'Lighter week', status: 'active', startedOn: '2026-11-12', reviewOn: '2026-11-19', test: null, exerciseId: null, outcome: null },
        { id: 'i3', kind: 'variation', title: 'Tried', status: 'completed', startedOn: '2026-10-01', reviewOn: null, test: null, exerciseId: null, outcome: 'improved' },
      ],
      focuses: [{ id: 'f1', title: 'Triceps', status: 'paused', startedOn: '2026-11-01', reviewOn: '2026-11-29', exerciseId: 'close-grip-bench' }],
      experiments: [{ id: 'x1', title: 'Longer rests', status: 'active', startedOn: '2026-11-05', reviewOn: '2026-12-03', hypothesis: 'More reps', interventionId: null }],
    })
    expect(list.map((c) => c.id)).toEqual(['e2', 'i2', 'i1', 'x1', 'e1', 'f1'])
    expect(list[0]).toMatchObject({ due: true, by: 'Muscle balance' })
    expect(list.find((c) => c.id === 'f1')).toMatchObject({ kind: 'focus', paused: true })
    expect(list.find((c) => c.id === 'i2')).toMatchObject({ kind: 'lighter-week', due: false })
  })

  it('a lighter week that is over disappears without a review', () => {
    const deload = { id: 'i2', kind: 'deload', title: 'Lighter week', status: 'active', startedOn: '2026-11-02', reviewOn: '2026-11-09', test: null, exerciseId: null, outcome: null }
    expect(planChanges({ ...none, interventions: [deload] })).toEqual([])
  })

  it('a change that had its review says it was kept', () => {
    const list = planChanges({
      ...none,
      edits: [edit({ reviewOn: null, reviews: [{ action: 'keep' }] }), edit({ id: 'e2', reviewOn: null })],
      interventions: [{ id: 'i1', kind: 'add-backoff', title: 'One more back-off set', status: 'active', startedOn: '2026-10-10', reviewOn: null, test: 'Success: up', exerciseId: null, outcome: 'improved' }],
    })
    // The athlete's own change never had a review, so it wasn't "kept".
    expect(list.map((c) => [c.id, c.kept, c.due])).toEqual([['e1', true, false], ['e2', false, false], ['i1', true, false]])
    expect(list[2]!.why).toBe('Kept after its review.')
  })

  it('an experiment and the change it made are one row', () => {
    const list = planChanges({
      ...none,
      interventions: [{ id: 'i1', kind: 'variation', title: 'Paused bench', status: 'active', startedOn: '2026-11-05', reviewOn: '2026-12-03', test: null, exerciseId: 'paused-bench', outcome: null }],
      experiments: [{ id: 'x1', title: 'Paused bench', status: 'active', startedOn: '2026-11-05', reviewOn: '2026-12-03', hypothesis: 'It helps', interventionId: 'i1' }],
    })
    expect(list.map((c) => c.id)).toEqual(['x1'])
  })

  it('says when a change does nothing in the current plan', () => {
    const e = edit({ kind: 'swap', withExerciseId: 'rear-delt-fly' })
    expect(planChanges({ ...none, edits: [e], effects: [{ edit: e, days: [], note: 'Not in your current plan.' }] })[0]).toMatchObject({ note: 'Not in your current plan.', exerciseId: 'rear-delt-fly' })
  })
})

describe('measuring a change', () => {
  it('counts only full weeks after the change began, four at most', () => {
    expect(weeksSince('2026-11-02', '2026-11-18')).toEqual(['2026-W45', '2026-W46'])
    expect(weeksSince('2026-11-04', '2026-11-18')).toEqual(['2026-W46'])
    expect(weeksSince('2026-08-03', '2026-11-18')).toHaveLength(4)
    expect(weeksSince('2026-11-17', '2026-11-18')).toEqual([])
  })

  const src: MeasureSources = {
    asOf: '2026-11-18',
    weeks: [
      { week: '2026-W44', muscleSets: { 'side-delt': 0 } },
      { week: '2026-W45', muscleSets: { 'side-delt': 6 } },
      { week: '2026-W46', muscleSets: { 'side-delt': 5 } },
    ],
    estimateKg: () => 100,
    tendonSessions: (_, weeks) => weeks.length,
    sideGap: () => 12,
  }
  const p = { label: 'Side delts', baseline: 0, expected: 6 }

  it('averages weekly sets since the change, not before it', () => {
    expect(measureChange({ ...p, metric: 'region-sets', target: 'side-delts' }, '2026-11-02', src)).toBe(5.5)
    expect(measureChange({ ...p, metric: 'region-sets', target: 'side-delts' }, '2026-11-17', src)).toBeNull()
  })

  it('reads the other yardsticks as they stand today', () => {
    expect(measureChange({ ...p, metric: 'tendon-sessions', target: 'achilles-tendon' }, '2026-11-02', src)).toBe(2)
    expect(measureChange({ ...p, metric: 'e1rm', target: 'bench-press' }, '2026-11-02', src)).toBe(100)
    expect(measureChange({ ...p, metric: 'side-gap', target: 'db-row' }, '2026-11-02', src)).toBe(12)
  })
})

import { describe, expect, it } from 'vitest'
import { allExercises, getExercise } from '../catalog/catalog'
import { applyEdits, describeEdit, mergeEdit, spreadDays, type PlanEdit } from './edits'
import { reviewEdit, type EditReviewInput } from './editReview'
import { TEMPLATES, templateById, type ProgramTemplate } from './templates'

const apex3 = templateById('apex-3')!
const apex4 = templateById('apex-4')!
const ids = (t: ProgramTemplate, key: string) => t.days.find((d) => d.key === key)!.slots.map((s) => s.exerciseId)
const daysWith = (t: ProgramTemplate, id: string) => t.days.filter((d) => d.slots.some((s) => s.exerciseId === id)).map((d) => d.key)
const apply = (t: ProgramTemplate, ...e: PlanEdit[]) => applyEdits(t, e, getExercise)

describe('applying plan changes', () => {
  it('without changes the plan is the same object', () => {
    expect(apply(apex3).template).toBe(apex3)
  })

  it('swaps one exercise on one day or everywhere, keeping its place and importance', () => {
    const one = apply(apex4, { id: 'e1', kind: 'swap', exerciseId: 'bench-press', withExerciseId: 'db-bench', dayKey: 'U2', templateId: 'apex-4' })
    expect(ids(one.template, 'U2')[0]).toBe('db-bench')
    expect(ids(one.template, 'U1')[0]).toBe('bench-press')
    expect(one.template.days.find((d) => d.key === 'U2')!.slots[0]).toMatchObject({ role: 'main', priority: 1, lift: 'bench', editId: 'e1' })
    expect(one.effects[0]!.days).toEqual(['U2'])

    const all = apply(apex4, { id: 'e1', kind: 'swap', exerciseId: 'bench-press', withExerciseId: 'db-bench' })
    expect(daysWith(all.template, 'bench-press')).toEqual([])
    expect(daysWith(all.template, 'db-bench')).toEqual(['U1', 'U2'])
  })

  it('an accessory that moves into a main slot keeps its own rep range', () => {
    const t = apply(apex4, { kind: 'swap', exerciseId: 'deadlift', withExerciseId: 'leg-press' }).template
    expect(t.days.find((d) => d.key === 'L2')!.slots[0]).toMatchObject({ exerciseId: 'leg-press', role: 'main', scheme: 'accessory' })
  })

  it('never lists an exercise twice on a day, and says so', () => {
    const r = apply(apex3, { kind: 'swap', exerciseId: 'triceps-pushdown', withExerciseId: 'chest-supported-row' })
    expect(ids(r.template, 'A')).toEqual(ids(apex3, 'A'))
    expect(r.effects[0]).toMatchObject({ days: [], note: expect.stringMatching(/already on Bench heavy \+ squat/) })
  })

  it('takes out an exercise but never empties a day', () => {
    expect(ids(apply(apex3, { kind: 'remove', exerciseId: 'face-pull' }).template, 'B')).not.toContain('face-pull')
    let t = apex3
    for (const id of ids(apex3, 'A')) t = apply(t, { kind: 'remove', exerciseId: id, dayKey: 'A' }).template
    expect(ids(t, 'A')).toHaveLength(1)
  })

  it('a change for another plan’s day is applied wherever the exercise appears', () => {
    // Day B of APEX 3-day is not a day in the 4-day plan.
    const e: PlanEdit = { id: 'x', kind: 'swap', exerciseId: 'face-pull', withExerciseId: 'rear-delt-fly', dayKey: 'B', templateId: 'apex-3' }
    expect(daysWith(apply(apex4, e).template, 'rear-delt-fly')).toEqual(['U2'])
    expect(apply(templateById('apex-2')!, e).effects[0]).toMatchObject({ days: [], note: expect.stringMatching(/Not in your current plan/) })
  })

  it('adds before optional work, protects it, and counts days that already have it', () => {
    const r = apply(apex3, { id: 'n1', kind: 'add', exerciseId: 'face-pull', timesPerWeek: 2, sets: 3 })
    expect(daysWith(r.template, 'face-pull')).toHaveLength(2)
    expect(r.effects[0]!.days).toHaveLength(2)
    for (const d of r.template.days.filter((x) => r.effects[0]!.days.includes(x.key))) {
      const i = d.slots.findIndex((s) => s.exerciseId === 'face-pull')
      expect(d.slots[i]).toMatchObject({ priority: 2, sets: 3, editId: 'n1' })
      const optional = d.slots.findIndex((s) => s.priority === 3)
      if (optional !== -1) expect(i).toBeLessThan(optional)
    }
  })

  it('tendon work that is added closes the session', () => {
    const t = apply(apex4, { id: 't', kind: 'add', exerciseId: 'single-leg-calf-raise-slow', timesPerWeek: 2 }).template
    for (const key of daysWith(t, 'single-leg-calf-raise-slow')) expect(t.days.find((d) => d.key === key)!.slots.at(-1)).toMatchObject({ exerciseId: 'single-leg-calf-raise-slow', role: 'resilience' })
  })

  it('changes apply in order, so a later one can build on an earlier one', () => {
    const t = apply(apex3, { id: 'a', kind: 'swap', exerciseId: 'face-pull', withExerciseId: 'rear-delt-fly' }, { id: 'b', kind: 'sets', exerciseId: 'rear-delt-fly', sets: 4 }).template
    expect(t.days.find((d) => d.key === 'B')!.slots.find((s) => s.exerciseId === 'rear-delt-fly')).toMatchObject({ sets: 4, editId: 'b' })
  })

  it('no change mutates the published plans', () => {
    const before = JSON.stringify(TEMPLATES)
    for (const t of TEMPLATES)
      apply(t, { kind: 'add', exerciseId: 'lateral-raise', timesPerWeek: 3, sets: 4 }, { kind: 'remove', exerciseId: 'face-pull' }, { kind: 'sets', exerciseId: 'bench-press', sets: 2 }, { kind: 'swap', exerciseId: 'deadlift', withExerciseId: 'trap-bar-deadlift' })
    expect(JSON.stringify(TEMPLATES)).toBe(before)
  })
})

describe('choosing days for an added exercise', () => {
  it('puts arm and shoulder work on upper days and leg work on lower days, spaced out', () => {
    expect(spreadDays(apex4.days, getExercise('db-curl')!, 2)).toEqual(['U1', 'U2'])
    expect(spreadDays(apex4.days, getExercise('leg-extension')!, 2)).toEqual(['L1', 'L2'])
  })

  it.each(TEMPLATES.map((t) => t.id))('%s: every exercise lands on the asked number of different days', (id) => {
    const t = templateById(id)!
    for (const ex of allExercises())
      for (const times of [1, 2, 3]) {
        const has = daysWith(t, ex.id).length
        const picked = spreadDays(t.days, ex, times)
        expect(new Set(picked).size).toBe(picked.length)
        expect(picked.length + has).toBe(Math.max(has, Math.min(times, t.days.length)))
      }
  })
})

describe('keeping the list of changes short', () => {
  type Saved = PlanEdit & { id: string }
  const swap: Saved = { id: 's', kind: 'swap', exerciseId: 'face-pull', withExerciseId: 'rear-delt-fly', dayKey: null }
  const add: Saved = { id: 'a', kind: 'add', exerciseId: 'lateral-raise', timesPerWeek: 2, sets: 3, dayKey: null }

  it('swapping back restores the plan; swapping on goes straight to the new choice', () => {
    expect(mergeEdit(apex3, [swap], { kind: 'swap', exerciseId: 'rear-delt-fly', withExerciseId: 'face-pull' })).toEqual({ end: ['s'], create: null })
    expect(mergeEdit(apex3, [swap], { kind: 'swap', exerciseId: 'rear-delt-fly', withExerciseId: 'band-pull-apart' })).toMatchObject({ end: ['s'], create: { exerciseId: 'face-pull', withExerciseId: 'band-pull-apart' } })
  })

  it('taking out what you added ends the addition; re-sizing it keeps its reasons', () => {
    expect(mergeEdit(apex3, [add], { kind: 'remove', exerciseId: 'lateral-raise' })).toEqual({ end: ['a'], create: null })
    expect(mergeEdit(apex3, [add], { kind: 'sets', exerciseId: 'lateral-raise', sets: 2 })).toMatchObject({ end: ['a'], create: { kind: 'add', sets: 2, timesPerWeek: 2 }, continues: 'a' })
  })

  it('taking out a replacement takes out the original too, not back in', () => {
    expect(mergeEdit(apex3, [swap], { kind: 'remove', exerciseId: 'rear-delt-fly' })).toMatchObject({ end: ['s'], create: { kind: 'remove', exerciseId: 'face-pull' } })
  })

  it('adding back what you took out ends the removal', () => {
    expect(mergeEdit(apex3, [{ id: 'r', kind: 'remove', exerciseId: 'face-pull', dayKey: null }], { kind: 'add', exerciseId: 'face-pull' })).toEqual({ end: ['r'], create: null })
  })

  it('leaves unrelated changes alone', () => {
    expect(mergeEdit(apex3, [swap, add], { kind: 'sets', exerciseId: 'bench-press', sets: 5 })).toMatchObject({ end: [], create: { exerciseId: 'bench-press' } })
  })
})

describe('describing a change', () => {
  const name = (id: string) => getExercise(id)?.name ?? id
  it.each<[PlanEdit, string | null, string]>([
    [{ kind: 'add', exerciseId: 'lateral-raise', timesPerWeek: 2, sets: 3 }, null, 'Dumbbell lateral raise twice a week, 3 sets'],
    [{ kind: 'swap', exerciseId: 'face-pull', withExerciseId: 'rear-delt-fly' }, 'Deadlift + bench volume', 'Rear delt fly instead of Face pull on Deadlift + bench volume'],
    [{ kind: 'remove', exerciseId: 'plank' }, null, 'No Plank'],
    [{ kind: 'sets', exerciseId: 'back-squat', sets: 1 }, null, 'Back squat: 1 set'],
    [{ kind: 'sets', exerciseId: 'db-row', side: 'left' }, null, 'One-arm dumbbell row: one extra left set'],
  ])('%o', (edit, day, text) => {
    expect(describeEdit(edit, name, day)).toBe(text)
  })
})

describe('reviewing a change', () => {
  const base: EditReviewInput = {
    purpose: 'muscle',
    startedOn: '2026-11-02',
    asOf: '2026-11-30',
    sessionsDone: 8,
    timesPerWeek: 2,
    prediction: { metric: 'region-sets', target: 'side-delts', label: 'Side delts', baseline: 1, expected: 6 },
    measured: 6,
    extensions: 0,
    formatKg: (kg) => `${Math.round(kg)} kg`,
  }

  it('keeps volume that worked and ends a gap that closed', () => {
    expect(reviewEdit(base)).toMatchObject({ verdict: 'met', suggested: 'keep', detail: 'Side delts: 1 set a week before, 6 sets a week now. The aim was 6 sets a week. You did it 8 of about 8 times.' })
    const side = { ...base, purpose: 'side' as const, prediction: { metric: 'side-gap' as const, target: 'db-row', label: 'Dumbbell row', baseline: 20, expected: 8 }, measured: 7 }
    expect(reviewEdit(side)).toMatchObject({ verdict: 'met', suggested: 'stop' })
    expect(reviewEdit({ ...side, measured: 14 })).toMatchObject({ verdict: 'partly', suggested: 'extend' })
  })

  it('never judges a change that was hardly done', () => {
    expect(reviewEdit({ ...base, sessionsDone: 3, measured: 6 })).toMatchObject({ verdict: 'not-done', suggested: 'extend' })
    expect(reviewEdit({ ...base, sessionsDone: 0 }).headline).toBe('You haven’t done this yet.')
  })

  it('gives a change that did nothing one more round, then drops it', () => {
    expect(reviewEdit({ ...base, measured: 1.5 })).toMatchObject({ verdict: 'not-yet', suggested: 'extend' })
    expect(reviewEdit({ ...base, measured: 1.5, extensions: 1 })).toMatchObject({ verdict: 'not-yet', suggested: 'stop' })
  })

  it('admits when there is nothing to compare', () => {
    expect(reviewEdit({ ...base, measured: null })).toMatchObject({ verdict: 'unclear', suggested: 'extend' })
    expect(reviewEdit({ ...base, prediction: null })).toMatchObject({ verdict: 'met', suggested: 'keep' })
  })
})

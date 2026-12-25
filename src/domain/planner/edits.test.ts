import { describe, expect, it } from 'vitest'
import { allExercises, getExercise } from '../catalog/catalog'
import { applyEdits, changesNothing, describeEdit, mergeEdit, spreadDays, type PlanEdit } from './edits'
import { reviewEdit, type EditReviewInput } from './editReview'
import { slotSets, TEMPLATES, templateById, type ProgramTemplate } from './templates'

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

  /** The changes after a new one, as they are saved. */
  const after = (t: ProgramTemplate, active: readonly Saved[], next: PlanEdit): Saved[] => {
    const m = mergeEdit(t, active, next)
    return [...active.filter((e) => !m.end.includes(e.id)), ...(m.create ? [{ ...m.create, id: `n${active.length}` }] : [])]
  }

  it('a change on all days reaches every day, however the exercise got there', () => {
    const apex2 = templateById('apex-2')!
    // Bench press is in the plan on one day and came in by a swap on another.
    const swapped: Saved = { id: 'b', kind: 'swap', exerciseId: 'lat-pulldown', withExerciseId: 'bench-press', dayKey: null }
    expect(daysWith(apply(apex2, swapped).template, 'bench-press')).toEqual(['A', 'B'])
    expect(daysWith(apply(apex2, ...after(apex2, [swapped], { kind: 'remove', exerciseId: 'bench-press' })).template, 'bench-press')).toEqual([])

    // The same extra work, made part of two days one at a time.
    const twice: Saved[] = ['L1', 'L2'].map((dayKey) => ({ id: dayKey, kind: 'add', exerciseId: 'rear-delt-fly', sets: 3, dayKey, templateId: 'apex-4' }))
    expect(after(apex4, twice, { kind: 'remove', exerciseId: 'rear-delt-fly' })).toEqual([])
    const flies = apply(apex4, ...after(apex4, twice, { kind: 'swap', exerciseId: 'rear-delt-fly', withExerciseId: 'band-pull-apart' })).template
    expect([daysWith(flies, 'rear-delt-fly'), daysWith(flies, 'band-pull-apart')]).toEqual([[], ['L1', 'L2']])
  })

  it('adding never lowers the sets a lift already has', () => {
    const t = apply(apex4, { kind: 'add', exerciseId: 'bench-press', sets: 3, timesPerWeek: 3 }).template
    const sets = (x: ProgramTemplate) => x.days.flatMap((d) => d.slots.filter((s) => s.exerciseId === 'bench-press').map(slotSets))
    expect(sets(apex4)).toEqual([4, 3])
    expect(sets(t).sort()).toEqual([3, 3, 4])
  })

  it('another exercise in place of a test is no test any more', () => {
    const test: Saved = { id: 't', kind: 'add', exerciseId: 'front-squat', check: true, dayKey: 'A' }
    expect(mergeEdit(apex3, [test], { kind: 'swap', exerciseId: 'front-squat', withExerciseId: 'leg-press', dayKey: 'A' })).toMatchObject({ end: ['t'], create: { kind: 'add', exerciseId: 'leg-press', check: null, sets: null } })
  })

  it('leaving out what stood in for the plan’s own extra work leaves that out too', () => {
    const instead: Saved = { id: 'i', kind: 'add', exerciseId: 'db-curl', sets: 3, dayKey: 'A', insteadOf: 'lateral-raise' }
    expect(mergeEdit(apex3, [instead], { kind: 'swap', exerciseId: 'db-curl', withExerciseId: 'plank', dayKey: 'A' })).toMatchObject({ end: ['i'], create: { exerciseId: 'plank', insteadOf: 'lateral-raise' } })
    expect(mergeEdit(apex3, [instead], { kind: 'remove', exerciseId: 'db-curl', dayKey: 'A' })).toMatchObject({ end: ['i'], create: { kind: 'remove', exerciseId: 'lateral-raise' } })
  })

  it('knows when a change would leave the week as it is', () => {
    expect(changesNothing(apex3, [swap], { ...swap })).toBe(true)
    expect(changesNothing(apex3, [], { ...swap })).toBe(false)
    expect(changesNothing(apex3, [add], { kind: 'add', exerciseId: 'lateral-raise', timesPerWeek: 2, sets: 2 })).toBe(true)
    expect(changesNothing(apex3, [add], { kind: 'add', exerciseId: 'lateral-raise', timesPerWeek: 2, sets: 4 })).toBe(false)
  })

  // Any order of changes must give the week that was asked for, whatever was shortened on the way.
  it.each(TEMPLATES.map((t) => t.id))('%s: every change does what it says, in any order', (id) => {
    const base = templateById(id)!
    let seed = 11
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * xs.length)]!
    const pool = ['face-pull', 'rear-delt-fly', 'lateral-raise', 'db-bench', 'bench-press', 'plank', 'leg-press', 'romanian-deadlift', 'triceps-pushdown']
    const sets = (t: ProgramTemplate, day: string, ex: string) => t.days.find((d) => d.key === day)!.slots.filter((s) => s.exerciseId === ex).map(slotSets)[0] ?? 0
    for (let run = 0; run < 60; run++) {
      let active: Saved[] = []
      for (let step = 0; step < 5; step++) {
        const was = apply(base, ...active).template
        const day = pick(was.days)
        const dayKey = pick([null, day.key])
        const scope = was.days.filter((d) => !dayKey || d.key === dayKey).map((d) => d.key)
        const exerciseId = pick(day.slots).exerciseId
        const other = pick(pool.filter((x) => x !== exerciseId))
        const next = pick<PlanEdit>([
          { kind: 'swap', exerciseId, withExerciseId: other, dayKey, templateId: id },
          { kind: 'remove', exerciseId, dayKey, templateId: id },
          { kind: 'sets', exerciseId, sets: pick([1, 2, 4, 5]), dayKey, templateId: id },
          { kind: 'add', exerciseId: other, sets: pick([2, 3, 4]), ...(dayKey ? { dayKey, templateId: id } : { timesPerWeek: pick([1, 2, 3]) }) },
        ])
        const now = apply(base, ...(active = after(base, active, next))).template
        const said = `${step}: ${JSON.stringify(next)}`
        for (const d of was.days) {
          const had = d.slots.map((s) => s.exerciseId)
          const has = ids(now, d.key)
          const mine = scope.includes(d.key) && had.includes(exerciseId)
          if (next.kind === 'remove') expect(has.includes(exerciseId), said).toBe(mine ? had.length === 1 : had.includes(exerciseId))
          if (next.kind === 'swap' && mine) expect([has.includes(other), has.includes(exerciseId)], said).toEqual([true, had.includes(other)])
          if (next.kind === 'sets') expect(sets(now, d.key, exerciseId), said).toBe(mine ? next.sets : sets(was, d.key, exerciseId))
          if (next.kind === 'add' && had.includes(other)) expect(sets(now, d.key, other), said).toBeGreaterThanOrEqual(sets(was, d.key, other))
          // Nothing else moves.
          const rest = (xs: readonly string[]) => xs.filter((x) => x !== exerciseId && x !== other).sort()
          expect(rest(has), said).toEqual(rest(had))
        }
        if (next.kind === 'add') expect(daysWith(now, other).length, said).toBe(dayKey ? new Set([...daysWith(was, other), dayKey]).size : Math.max(daysWith(was, other).length, Math.min(next.timesPerWeek!, base.days.length)))
      }
    }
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

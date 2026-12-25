import { describe, expect, it } from 'vitest'
import type { CoachEnv } from '../coach/env'
import { loadDashboardInput } from '../data/analyticsInput'
import { getSetting, setSetting } from '../data/repositories/settings'
import { listGoals } from '../data/repositories/profile'
import { SETTINGS } from '../data/settings'
import { computeDashboard } from '../domain/analytics/dashboard'
import { goalEffect } from '../domain/goals/plan'
import type { GoalContent, Habit } from '../domain/goals/types'
import { regionKey } from '../domain/planner/suggest'
import { addDays } from '../domain/time/time'
import { CASES, knownAthlete, type KnownAthlete } from '../test/knownAthlete'
import { draftOf, finishGoal, newGoal, removeGoal, saveGoalDraft, USUAL_RULES, type GoalDraft } from './goalActions'
import { declineChange } from './planActions'

const draft = (content: GoalContent, over: Partial<GoalDraft> = {}): GoalDraft => ({ content, targetDate: null, rules: USUAL_RULES, ...over })
const week = (env: CoachEnv) => env.planner!.planContext().week
const biceps = { kind: 'muscle', region: 'biceps', setsPerWeek: 12 } as const
const squatTendons = { kind: 'tendon', lift: 'squat', daysPerWeek: 2 } as const
const days = (env: CoachEnv) => week(env).days.map((d) => d.slots.map((s) => `${s.exerciseId}:${s.prescription.length}`))

const athlete = (() => {
  let k: Promise<KnownAthlete> | null = null
  return () => (k ??= knownAthlete(CASES.benchStalled))
})()

describe('what a goal does to the plan', () => {
  it.each([biceps, { kind: 'muscle', region: 'calves', setsPerWeek: 10 }, { kind: 'muscle', region: 'chest', setsPerWeek: 16 }, squatTendons] as Habit[])('is what the athlete saw before saving it: $kind $region$lift', async (habit) => {
    const { ctx, env, again } = await athlete()
    const before = days(env)
    const effect = goalEffect(habit, env.planner!.planContext())!
    const { undo } = await saveGoalDraft(ctx, draft(habit))
    const after = await again()
    const c = after.planner!.planContext()
    const view = after.goals.find((v) => v.goal.kind === habit.kind)
    expect(view).toMatchObject({ habit: true, planned: effect.after })
    if (habit.kind === 'muscle') expect(c.week.sets(habit.region)).toBe(effect.after)
    for (const a of effect.adds) expect(c.week.days.find((d) => d.dayKey === a.dayKey)!.slots.map((s) => s.exerciseId)).toContain(a.exerciseId)
    // Taking the goal back gives the old week back.
    await undo()
    expect(days(await again())).toEqual(before)
  })
  it('an edited goal is previewed against the week without the old one', async () => {
    const { ctx, env, again } = await athlete()
    const { goal, undo } = await saveGoalDraft(ctx, draft({ ...biceps, setsPerWeek: 9 }))
    const with9 = await again()
    const effect = goalEffect(biceps, with9.planner!.planContext(), { ...biceps, setsPerWeek: 9 })!
    expect(effect.before).toBe(week(env).sets('biceps'))
    await saveGoalDraft(ctx, { ...draftOf(goal), content: biceps })
    expect(week(await again()).sets('biceps')).toBe(effect.after)
    await undo()
  })
  it('counts for more than an earlier no', async () => {
    const { ctx, again } = await knownAthlete(CASES.onTrack)
    await declineChange(ctx, { kind: 'add', exerciseId: 'db-curl', purpose: 'muscle', origin: 'balance', title: 'No extra work for biceps', reason: '', suggestionKey: regionKey('biceps') })
    const no = await again()
    await saveGoalDraft(ctx, draft(biceps))
    const yes = await again()
    expect(week(yes).sets('biceps')).toBeGreaterThan(week(no).sets('biceps'))
  })
  it('works without the automatic balance work, and brings only its own', async () => {
    const { ctx, again } = await knownAthlete(CASES.benchStalled)
    await setSetting(ctx, SETTINGS.autoBalance, false)
    expect(await getSetting(ctx.db, SETTINGS.autoBalance)).toBe(false)
    const off = await again()
    expect(week(off).days.flatMap((d) => d.slots).filter((s) => s.from === 'balance')).toEqual([])
    await saveGoalDraft(ctx, draft({ kind: 'muscle', region: 'calves', setsPerWeek: 10 }))
    const extra = week(await again()).days.flatMap((d) => d.slots).filter((s) => s.from === 'balance')
    expect(extra.length).toBeGreaterThan(0)
    expect(new Set(extra.map((s) => s.region))).toEqual(new Set(['calves']))
  })
})

describe('goal actions and their undo', () => {
  const titles = async (k: KnownAthlete, status = 'active') => (await listGoals(k.db)).filter((g) => g.status === status).map((g) => g.title)
  it('adds, edits, removes and reopens', async () => {
    const k = await knownAthlete({ ...CASES.onTrack, weeks: 4 })
    const start = await titles(k)
    const added = await saveGoalDraft(k.ctx, draft({ kind: 'lift', lift: 'squat', entered: { value: 315, unit: 'lb' } }, { targetDate: '2027-06-01' }))
    expect(added.goal).toMatchObject({ kind: 'lift', title: '315 lb squat', targetDate: '2027-06-01', independent: true, rule: 'actual-single' })
    expect(await titles(k)).toEqual([...start, '315 lb squat'])

    const edited = await saveGoalDraft(k.ctx, { ...draftOf(added.goal), content: { kind: 'lift', lift: 'squat', entered: { value: 150, unit: 'kg' } } })
    expect(edited.goal).toMatchObject({ id: added.goal.id, title: '150 kg squat', targetKg: 150, targetDate: '2027-06-01' })
    await edited.undo()
    expect((await listGoals(k.db)).find((g) => g.id === added.goal.id)).toMatchObject({ title: '315 lb squat', targetDate: '2027-06-01' })

    const back = await removeGoal(k.ctx, added.goal.id)
    expect(await titles(k)).toEqual(start)
    await back()
    expect(await titles(k)).toEqual([...start, '315 lb squat'])

    const reopen = await finishGoal(k.ctx, added.goal.id)
    expect(await titles(k)).toEqual(start)
    expect(await titles(k, 'achieved')).toEqual(['315 lb squat'])
    expect((await k.again()).goals.map((v) => v.goal.title)).toEqual(start)
    await reopen()
    expect(await titles(k)).toEqual([...start, '315 lb squat'])

    await added.undo()
    expect(await titles(k)).toEqual(start)
  })
  it('keeps one weekly goal for one thing', async () => {
    const k = await knownAthlete({ ...CASES.onTrack, weeks: 4 })
    const n = (await titles(k)).length
    const first = await saveGoalDraft(k.ctx, draft(biceps))
    const second = await saveGoalDraft(k.ctx, draft({ ...biceps, setsPerWeek: 8 }))
    expect(second.goal.id).toBe(first.goal.id)
    expect((await titles(k)).slice(n)).toEqual(['Biceps: 8 sets a week'])
    await second.undo()
    expect((await titles(k)).slice(n)).toEqual(['Biceps: 12 sets a week'])
    // Another muscle, or tendons, are goals of their own.
    await saveGoalDraft(k.ctx, draft({ ...biceps, region: 'calves' }))
    await saveGoalDraft(k.ctx, draft(squatTendons))
    expect(await titles(k)).toHaveLength(n + 3)
    // A reached one is left alone.
    await finishGoal(k.ctx, first.goal.id)
    const third = await saveGoalDraft(k.ctx, draft(biceps))
    expect(third.goal.id).not.toBe(first.goal.id)
  })
  it('refuses a goal without a number', async () => {
    const k = await knownAthlete({ ...CASES.onTrack, weeks: 4 })
    await expect(saveGoalDraft(k.ctx, newGoal('lb'))).rejects.toMatchObject({ code: 'validation', userMessage: 'Enter a target weight.' })
  })
})

describe('a step on the way to a bigger goal', () => {
  it('is a goal of its own, while the plan keeps working toward the big one', async () => {
    const k = await knownAthlete(CASES.onTrack)
    const targets = async () => {
      const dash = computeDashboard(await loadDashboardInput(k.db, k.env.now, 'UTC'))
      return { bench: dash.lifts.find((l) => l.lift === 'bench')!.targetKg, titles: dash.goals.map((g) => g.title) }
    }
    const before = await targets()
    const step = await saveGoalDraft(k.ctx, draft({ kind: 'lift', lift: 'bench', entered: { value: 250, unit: 'lb' } }, { targetDate: addDays(k.env.asOf, 60) }))
    const after = await targets()
    expect(after.bench).toBeCloseTo(before.bench!, 6)
    expect(after.titles).toEqual([...before.titles, '250 lb bench'])
    await finishGoal(k.ctx, step.goal.id)
    expect((await targets()).titles).toEqual(before.titles)
  })
})

describe('goals worth setting', () => {
  it('starts from what the log shows and stops at what is there already', async () => {
    const k = await knownAthlete(CASES.onTrack)
    expect(k.env.goals.map((v) => v.goal.title)).toEqual(['1,000 lb total', '315 lb bench'])
    for (const v of k.env.goals) expect(v.habit || v.nowKg !== null).toBe(true)
  })
})

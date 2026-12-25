import { describe, expect, it } from 'vitest'
import { getExercise } from '../catalog/catalog'
import type { Dashboard, LiftSummary } from '../analytics/dashboard'
import { plannedWeek } from '../planner/week'
import { plannerInput, withWeek } from '../../test/plannerInput'
import type { GoalStatus, LiftGroup } from '../strength/goals'
import type { SeriesPoint, TrendResult } from '../strength/series'
import { addDays, dayNumber } from '../time/time'
import { goalBoard, strengthLevel, type BoardInput, type HabitView, type StrengthView } from './board'
import { goalIdeas, type IdeaInput } from './ideas'
import { typicalYear } from '../strength/typicalGains'
import type { AnyGoal, HabitGoal, StrengthGoal } from './types'
import { betterDate, dateAdvice, forecastBasis, goalFacts, goalNumbers, goalOutlook, goalTitle, oddsText, rateText, shareNote, stateBadge, whenText } from './words'

const TODAY = '2026-12-02' // a Wednesday
const at = (date: string) => dayNumber(date) * 86_400_000 + 12 * 3_600_000
const point = (localDate: string, estimate: number, avgRir: number | null = 2) => ({ localDate, at: at(localDate), estimate, missed: false, avgRir, sessionId: localDate, estimateSetId: localDate }) as unknown as SeriesPoint
const NO_TREND: TrendResult = { status: 'insufficient', slopePerWeek: null, lowPerWeek: null, highPerWeek: null, current: null, n: 0, spanDays: 0, evidence: [] }
const rising = (perWeek: number, half = 0.1): TrendResult => ({ status: 'ok', slopePerWeek: perWeek, lowPerWeek: perWeek - half, highPerWeek: perWeek + half, current: 100, n: 22, spanDays: 77, evidence: [] })

const KG: Record<LiftGroup, number> = { bench: 100, squat: 150, deadlift: 180 }
const lift = (l: LiftGroup, over: Partial<LiftSummary> = {}): LiftSummary =>
  ({
    lift: l,
    points: Array.from({ length: 12 }, (_, i) => point(addDays(TODAY, -7 * (11 - i) - 1), KG[l] - (11 - i) * 0.4)),
    now: { kg: KG[l], on: addDays(TODAY, -1), from: 'log', recent: true, setId: 's' },
    trend: rising(0.4),
    ...over,
  }) as unknown as LiftSummary

const strength = (over: Partial<StrengthGoal> = {}): StrengthGoal => ({
  id: 'g',
  title: '110 kg bench',
  createdAt: at('2026-10-07'),
  targetDate: null,
  kind: 'lift',
  lifts: ['bench'],
  targetKg: 110,
  window: { kind: 'rolling-days', days: 365 },
  minVerification: 'self-confirmed',
  includeBaselines: false,
  ...over,
})
const status = (g: StrengthGoal, achievedKg: number | null = null) => ({ goalId: g.id, kind: g.kind, targetKg: g.targetKg, lines: [], achievedKg, achieved: achievedKg !== null && achievedKg >= g.targetKg }) as unknown as GoalStatus & { title: string }
const habit = (h: Partial<HabitGoal> & Pick<HabitGoal, 'kind'>): HabitGoal => ({ id: 'h', title: 'h', createdAt: at('2026-11-02'), targetDate: null, ...h }) as HabitGoal

const week = (start: string, over: object = {}) => ({ start, week: start, sessions: 3, muscleSets: { biceps: 8 }, tendonDays: { bench: 1, squat: 1, deadlift: 1 }, ...over })
const MONDAYS = Array.from({ length: 12 }, (_, i) => addDays('2026-11-30', -7 * (11 - i)))

function board(goals: AnyGoal[], over: Partial<BoardInput> & { lifts?: LiftSummary[]; weeks?: object[]; achievedKg?: number } = {}) {
  const { lifts = [lift('bench'), lift('squat'), lift('deadlift')], weeks = MONDAYS.map((m) => week(m)), achievedKg, ...rest } = over
  const dash = { asOf: TODAY, lifts, weeks, goals: goals.filter((g): g is StrengthGoal => 'targetKg' in g).map((g) => status(g, achievedKg ?? null)) } as unknown as Dashboard
  return goalBoard({ goals, dash, tz: 'UTC', level: 300, stalled: [], plan: null, ...rest })
}
const one = (g: StrengthGoal, over: Parameters<typeof board>[1] = {}) => board([g], over)[0] as StrengthView
const own = (g: HabitGoal, over: Parameters<typeof board>[1] = {}) => board([g], over)[0] as HabitView

describe('a goal weight', () => {
  it('stands at the estimated max every screen shows, and a total at the sum', () => {
    expect(one(strength()).nowKg).toBe(100)
    const total = one(strength({ kind: 'total', lifts: ['squat', 'bench', 'deadlift'], targetKg: 453.59, title: '1,000 lb total' }))
    expect(total.nowKg).toBe(430)
    expect(total.trend!.perWeek).toBeCloseTo(1.2, 9)
    expect(goalNumbers(total, 'kg')).toBe('Estimated 430 kg · 24 kg to go')
  })
  it('is reached only by confirmed singles; an estimate at the goal asks for one', () => {
    const g = strength({ targetKg: 100 })
    const ready = one(g)
    expect(ready.state).toBe('ready')
    expect(goalOutlook(ready, TODAY)).toBe('Your estimate is there. One confirmed single finishes it')
    const done = one(g, { achievedKg: 102.5 })
    expect(done.state).toBe('reached')
    expect(goalNumbers(done, 'kg')).toBe('102.5 kg confirmed')
  })
  it('without an estimated max it says which lift is missing', () => {
    const v = one(strength({ kind: 'total', lifts: ['squat', 'bench', 'deadlift'], targetKg: 450 }), { lifts: [lift('bench'), lift('squat', { now: null, points: [], trend: NO_TREND }), lift('deadlift')] })
    expect(v).toMatchObject({ state: 'no-estimate', nowKg: null, missing: ['squat'], pace: null, since: null })
    expect(goalNumbers(v, 'lb')).toBe('No estimated max yet for squat')
  })
  it('gets odds for its date, and a likely month without one', () => {
    const open = one(strength())
    expect(open.state).toBe('open')
    const likely = open.pace!.expectedOn!
    const dated = (on: string) => one(strength({ targetDate: on }))
    expect(dated(addDays(likely, 60)).state).toBe('on-pace')
    expect(dated(addDays(TODAY, 21)).state).toBe('behind')
    expect(dated(addDays(TODAY, -1)).state).toBe('date-passed')
    expect(goalOutlook(dated(addDays(likely, 60)), TODAY)).toMatch(/^About \d+% likely by \w+ \d+, 20\d\d$/)
    expect(one(strength({ targetKg: 200 })).state).toBe('far')
  })
  it('a date that passed or is out of reach has a better one, and that one is on pace', () => {
    const dated = (on: string | null) => one(strength({ targetDate: on }))
    for (const on of [addDays(TODAY, -1), addDays(TODAY, 21)]) {
      const better = betterDate(dated(on))!
      expect(better > on).toBe(true)
      expect(dated(better).state).toBe('on-pace')
    }
    expect(betterDate(dated(null))).toBeNull()
    expect(betterDate(dated(addDays(one(strength()).pace!.expectedOn!, 60)))).toBeNull()
    // No date helps when it is more than three years away.
    expect(betterDate(one(strength({ targetKg: 200, targetDate: addDays(TODAY, 21) })))).toBeNull()
  })
  it('counts what changed since it was set, from the log, after two weeks', () => {
    // Set on Oct 7; the best of the last three workouts by then.
    const v = one(strength())
    expect(v.since!.on).toBe('2026-10-07')
    expect(v.since!.kg).toBeCloseTo(3.2, 9)
    expect(one(strength({ createdAt: at(addDays(TODAY, -10)) })).since).toBeNull()
    // Set before the first workout: from what the first one showed.
    const early = one(strength({ createdAt: at('2026-09-01') }))
    expect(early.since!.on).toBe(addDays(TODAY, -78))
  })
  it('a typed-in or old number makes the odds wider', () => {
    const fresh = one(strength({ targetDate: '2027-03-01' }))
    const typed = one(strength({ targetDate: '2027-03-01' }), { lifts: [lift('bench', { now: { kg: 100, on: TODAY, from: 'entered', recent: true, setId: null }, points: [], trend: NO_TREND })] })
    expect(typed.rough).toBe(true)
    expect(typed.outlook!.nowSd).toBeGreaterThan(fresh.outlook!.nowSd)
    expect(forecastBasis(typed)).toContain('usually gain')
    expect(forecastBasis(fresh)).toBe('Based mostly on your own log (22 workouts over 11 weeks).')
    expect(goalFacts(typed, 'kg', TODAY)[0]).toMatchObject({ value: '100 kg', note: expect.stringContaining('typed in') })
  })
  it('names the lifts that stalled', () => {
    expect(one(strength({ kind: 'total', lifts: ['squat', 'bench', 'deadlift'], targetKg: 450 }), { stalled: ['squat'] }).stalled).toEqual(['squat'])
    expect(one(strength(), { stalled: ['squat'] }).stalled).toEqual([])
  })
  it('lists the plan work for its lifts', () => {
    const input = withWeek(plannerInput({ templateId: 'apex-3' }))
    const v = one(strength(), { plan: { input, week: plannedWeek(input, 50) } })
    expect(v.inPlan.length).toBeGreaterThanOrEqual(3)
    expect(v.inPlan.every((w) => getExercise(w.exerciseId)!.pattern.includes('press') && w.sets > 0)).toBe(true)
  })
  it('knows the level from Dots points, or from the athlete’s own words', () => {
    const lifts = [lift('bench'), lift('squat'), lift('deadlift')]
    const known = strengthLevel({ lifts, bodyKg: 90, category: 'male', experience: 'new' })
    expect(known).toBeGreaterThan(260)
    expect(known).toBeLessThan(300)
    expect(strengthLevel({ lifts, bodyKg: null, category: 'male', experience: 'advanced' })).toBe(400)
    expect(strengthLevel({ lifts: [lift('bench', { now: null })], bodyKg: 90, category: 'male', experience: 'new' })).toBe(175)
  })
})

describe('a weekly goal', () => {
  const biceps = habit({ kind: 'muscle', region: 'biceps', setsPerWeek: 10 })
  const weeks = (values: number[]) => MONDAYS.map((m, i) => week(m, { muscleSets: { biceps: values[i - (12 - values.length)] ?? 0 } }))

  it('is judged on full weeks since it was set, and this week on its own', () => {
    const v = own(biceps, { weeks: weeks([2, 2, 2, 2, 11, 10, 9, 6, 4]) })
    expect(v.weeks.map((w) => [w.start, w.value, w.hit])).toEqual([['2026-11-02', 11, true], ['2026-11-09', 10, true], ['2026-11-16', 9, true], ['2026-11-23', 6, false]])
    expect(v).toMatchObject({ state: 'on-target', thisWeek: 4, average: 9, before: 2 })
    expect(goalOutlook(v, TODAY)).toBe('Reached in 3 of the last 4 weeks')
  })
  it('says when it falls short, and a week without training counts as nothing', () => {
    const v = own(biceps, { weeks: weeks([2, 2, 2, 2, 11, 7, 5, 6, 4]).filter((w) => w.start !== '2026-11-16') })
    expect(v.weeks.map((w) => w.value)).toEqual([11, 7, 0, 6])
    expect(v.state).toBe('short')
    expect(goalOutlook(v, TODAY)).toBe('Reached in 1 of the last 4 weeks, average 6')
  })
  it('a goal set this week starts with the next full one', () => {
    const v = own({ ...biceps, createdAt: at('2026-12-01') } as HabitGoal)
    expect(v).toMatchObject({ state: 'new', weeks: [], average: null, before: 8 })
    expect(goalOutlook(v, TODAY)).toBe('The first full week starts on Dec 7')
    expect(goalNumbers(v, 'lb')).toBe('This week 8 of 10 sets')
  })
  it('says when a normal week of the plan does not hold it', () => {
    const input = withWeek(plannerInput({ templateId: 'apex-3' }))
    const plan = { input, week: plannedWeek(input, 50) }
    const held = plan.week.sets('biceps')
    expect(held).toBeLessThan(9)
    const v = own(biceps, { plan, weeks: weeks([4, 4, 4, 4, 4]) })
    expect(v).toMatchObject({ state: 'no-room', planned: held })
    expect(v.inPlan.every((w) => getExercise(w.exerciseId)!.primary.some((m) => m === 'biceps' || m === 'brachialis'))).toBe(true)
    // Reaching it anyway counts for more than what the plan says.
    expect(own(biceps, { plan, weeks: weeks([10, 10, 10, 10, 4]) }).state).toBe('on-target')
  })
  it('counts days with tendon work, and workouts', () => {
    const input = withWeek(plannerInput({ templateId: 'apex-3' }))
    const plan = { input, week: plannedWeek(input, 50) }
    const v = own(habit({ kind: 'tendon', lift: 'squat', daysPerWeek: 1 }), { plan })
    expect(v).toMatchObject({ state: 'on-target', planned: 1, thisWeek: 1 })
    expect(v.inPlan).toHaveLength(1)
    const c = own(habit({ kind: 'consistency', daysPerWeek: 3 }), { plan })
    expect(c).toMatchObject({ state: 'on-target', planned: 3, thisWeek: 3, inPlan: [] })
  })
})

describe('words', () => {
  it('odds are rounded and never certain', () => {
    expect([0, 0.04, 0.12, 0.5, 0.94, 0.97, 1].map(oddsText)).toEqual(['under 5%', 'under 5%', 'about 10%', 'about 50%', 'about 95%', 'over 95%', 'over 95%'])
    expect([0.85, 0.6, 0.3, 0.1].map((c) => dateAdvice(c).tone)).toEqual(['good', 'good', 'info', 'warn'])
  })
  it('near dates in weeks, far ones as months', () => {
    expect(['2026-12-02', '2026-12-09', '2026-12-30', '2027-08-14'].map((d) => whenText(d, TODAY))).toEqual(['now', 'in about a week', 'in about 4 weeks', 'by Aug 2027'])
  })
  it('rates per month', () => {
    expect(rateText(0.25, 'kg')).toBe('1.1 kg a month')
    expect(rateText(-0.25, 'kg')).toBe('−1.1 kg a month')
    // Never "0 lb a month", and noise is not a gain.
    expect(rateText(0.05, 'lb')).toBe('About no change')
  })
  it('titles', () => {
    expect([
      goalTitle({ kind: 'total', entered: { value: 1000, unit: 'lb' } }),
      goalTitle({ kind: 'lift', lift: 'bench', entered: { value: 315, unit: 'lb' } }),
      goalTitle({ kind: 'muscle', region: 'side-delts', setsPerWeek: 10 }),
      goalTitle({ kind: 'tendon', lift: 'bench', daysPerWeek: 2 }),
      goalTitle({ kind: 'tendon', lift: 'squat', daysPerWeek: 1 }),
      goalTitle({ kind: 'consistency', daysPerWeek: 3 }),
    ]).toEqual(['1,000 lb total', '315 lb bench', 'Side delts: 10 sets a week', 'Bench tendons: 2 days a week', 'Squat tendons: once a week', 'Train 3 days a week'])
  })
  it('every state has a badge and a sentence', () => {
    const views = [one(strength()), one(strength({ targetKg: 200 })), one(strength({ targetKg: 90 })), own(habit({ kind: 'consistency', daysPerWeek: 5 }))]
    for (const v of views) {
      expect(stateBadge(v).text).toBeTruthy()
      expect(goalOutlook(v, TODAY)).not.toMatch(/undefined|NaN|null/)
      expect(goalFacts(v, 'lb', TODAY).map((f) => f.value).join()).not.toMatch(/undefined|NaN|null/)
    }
  })
  it('a big bench goal next to the total goal is called what it is', () => {
    const total = { targetKg: 453.59237, title: '1,000 lb total' }
    const bench = (lb: number) => ({ targetKg: lb * 0.45359237, lifts: ['bench' as const], title: `${lb} lb bench` })
    expect(shareNote(bench(315), total, 'male')).toBe('A 315 lb bench is 32% of a 1,000 lb total. In 9 of 10 male lifters the bench is under 27%, so this one usually takes longer than the total.')
    expect(shareNote(bench(250), total, 'male')).toBeNull()
    expect(shareNote(bench(250), total, 'female')).toContain('under 23%')
    expect(shareNote(bench(315), total, null)).toContain('9 of 10 lifters')
  })
})

describe('goals worth setting', () => {
  const ideas = (over: Partial<IdeaInput> = {}) =>
    goalIdeas({ asOf: TODAY, unit: 'lb', views: [], lifts: [lift('bench'), lift('squat'), lift('deadlift')], typical: (l) => typicalYear(300, l), trained: { planned: 3, weeks: [3, 3, 3, 3] }, settled: [], ...over })

  it('a first total that is likely within a year', () => {
    const [i] = ideas()
    // 430 kg is 948 lb; a year at this level brings about 9%.
    expect(i).toMatchObject({ key: 'first-total', goal: { kind: 'total', entered: { value: 1000, unit: 'lb' } } })
    expect(dayNumber(i!.targetDate!) - dayNumber(TODAY)).toBeLessThanOrEqual(56 * 7)
    expect(ideas({ unit: 'kg' })[0]!.goal).toMatchObject({ entered: { value: 450, unit: 'kg' } })
  })
  it('a single lift until all three are known, and nothing without a log', () => {
    expect(ideas({ lifts: [lift('bench'), lift('squat', { now: null })] })[0]!.goal).toMatchObject({ kind: 'lift', lift: 'bench', entered: { value: 225, unit: 'lb' } })
    expect(ideas({ lifts: [] })).toEqual([])
  })
  it('a nearer step to a goal that is far away, once', () => {
    const far = strength({ targetKg: 142.9, title: '315 lb bench' })
    const [i] = ideas({ views: board([far]) })
    expect(i!.key).toBe('step:g')
    expect(i!.goal).toMatchObject({ kind: 'lift', lift: 'bench' })
    const step = i!.goal.kind === 'lift' ? i!.goal.entered.value : 0
    expect(step).toBeGreaterThan(220)
    expect(step).toBeLessThan(260)
    const both = board([far, strength({ id: 'near', targetKg: step * 0.45359237 })])
    expect(ideas({ views: both })).toEqual([])
    expect(ideas({ views: board([strength({ targetKg: 103 })]) })).toEqual([])
  })
  it('training as often as planned, when that is what is missing', () => {
    const views = board([strength({ targetKg: 103 })])
    expect(ideas({ views, trained: { planned: 4, weeks: [2, 3, 2, 3] } })[0]).toMatchObject({ key: 'consistency', goal: { daysPerWeek: 4 }, why: expect.stringContaining('about 2.5 of 4') })
    expect(ideas({ views, trained: { planned: 4, weeks: [4, 3, 4, 4] } })).toEqual([])
    expect(ideas({ views, trained: { planned: 4, weeks: [1] } })).toEqual([])
    expect(ideas({ views: [...views, ...board([habit({ kind: 'consistency', daysPerWeek: 3 })])], trained: { planned: 4, weeks: [2, 3, 2, 3] } })).toEqual([])
  })
  it('steady tendon work once a sore area has settled', () => {
    const views = board([strength({ targetKg: 103 })])
    const [i] = ideas({ views, settled: [{ region: 'elbow', lifts: ['bench'], lastSoreOn: '2026-11-10' }] })
    expect(i).toMatchObject({ key: 'tendon:bench', goal: { kind: 'tendon', lift: 'bench', daysPerWeek: 2 }, why: expect.stringContaining('Your elbow was sore until Nov 10') })
    expect(ideas({ views: [...views, ...board([habit({ kind: 'tendon', lift: 'bench', daysPerWeek: 2 })])], settled: [{ region: 'elbow', lifts: ['bench'], lastSoreOn: '2026-11-10' }] })).toEqual([])
  })
  it('never more than two', () => {
    expect(ideas({ trained: { planned: 4, weeks: [1, 1, 1, 1] }, settled: [{ region: 'elbow', lifts: ['bench'], lastSoreOn: '2026-11-10' }] })).toHaveLength(2)
  })
})

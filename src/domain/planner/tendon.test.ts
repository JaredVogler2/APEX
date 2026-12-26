import { describe, expect, it } from 'vitest'
import { plannerInput, withWeek } from '../../test/plannerInput'
import { SimAthlete } from '../../test/athlete'
import { followPlan } from '../../test/followPlan'
import { getExercise } from '../catalog/catalog'
import { evaluateSafety, type SymptomLike } from '../resilience/safety'
import { applyEdits } from './edits'
import { planSession } from './generate'
import { liftDays, tendonExercises, tendonLog, tendonStatus, tendonWithoutRoom, tendonWorkFor, TENDON_LIFTS, tissuesFor, type TendonItem, type TendonLog, type TendonPlan } from './tendon'
import { planTendonWork, withTendonWork } from './tendonWeek'
import { TEMPLATES, templateById, type LiftKey } from './templates'
import { plannedWeek } from './week'

const EX: Record<LiftKey, string> = { bench: 'overhead-triceps-extension', squat: 'leg-extension-iso', deadlift: 'nordic-curl' }
const item = (lift: LiftKey, dayKey: string, over: Partial<TendonItem> = {}): TendonItem => ({ lift, exerciseId: EX[lift], dayKey, tissues: tissuesFor(getExercise(EX[lift]), lift), ...over })
const log = (daysSince: TendonLog['daysSince'], trained: string[] = [], firstWorkout = 60): TendonLog => ({ daysSince, trained: new Set(trained), firstWorkout })
const plan = (items: TendonItem[], l?: TendonLog): TendonPlan => ({ items, without: [], ...(l ? { log: l } : {}) })
const athlete = () => new SimAthlete({ maxKg: { 'bench-press': 100, 'back-squat': 140, deadlift: 170 } })
const ache = (region: SymptomLike['region']): SymptomLike => ({ id: 's', at: 1, localDate: '2026-10-05', region, pain: 5, quality: 'ache', morningStiffnessMin: null, redFlags: { suddenPop: false, severeWeakness: false, lossOfFunction: false, numbness: false, rapidSwelling: false, worsening: false, systemic: false }, deletedAt: null })
const due = (p: TendonPlan, day: string) => tendonWorkFor(p, day).map((d) => [d.item.lift, d.why])

describe('when tendon work is due', () => {
  const week = [item('squat', 'A'), item('deadlift', 'B'), item('bench', 'C')]

  it('on its own day, every normal week', () => {
    expect(due(plan(week), 'A')).toEqual([['squat', 'its-day']])
    expect(due(plan(week), 'C')).toEqual([['bench', 'its-day']])
    // A week later it is due again, whatever else was trained.
    expect(due(plan(week, log({ squat: 7, deadlift: 5, bench: 3 }, ['B', 'C'])), 'A')).toEqual([['squat', 'its-day']])
  })

  it('never within two days of the last targeted work', () => {
    expect(due(plan(week, log({ squat: 2, deadlift: 5, bench: 3 })), 'A')).toEqual([])
    expect(due(plan(week, log({ squat: 3, deadlift: 5, bench: 3 })), 'A')).toEqual([['squat', 'its-day']])
  })

  it('in the next workout, when its day was trained without it', () => {
    const missed = plan(week, log({ squat: 9, deadlift: 7, bench: 4 }, ['A']))
    expect(due(missed, 'B')).toEqual([['deadlift', 'its-day'], ['squat', 'carried-over']])
    // Its own day comes later this week: nothing to carry over.
    expect(due(plan(week, log({ squat: 9, deadlift: 7, bench: 4 }, ['C'])), 'B')).toEqual([['deadlift', 'its-day']])
  })

  it('in any workout after ten days without, but not in the first days with the app', () => {
    expect(due(plan(week, log({ squat: 10, deadlift: 4, bench: 4 })), 'B')).toEqual([['deadlift', 'its-day'], ['squat', 'long-ago']])
    expect(due(plan(week, log({}, [], 12)), 'B')).toEqual([['deadlift', 'its-day'], ['bench', 'long-ago']])
    expect(due(plan(week, log({}, [], 3)), 'B')).toEqual([['deadlift', 'its-day']])
  })

  it('at most two extra exercises a day, its own first; what the plan holds anyway does not count', () => {
    const all = log({ squat: 14, deadlift: 21, bench: 12 }, ['A', 'B', 'C'])
    expect(due(plan(week, all), 'C').map(([l]) => l)).toEqual(['bench', 'deadlift'])
    expect(due(plan([week[0]!, week[1]!, item('bench', 'C', { inPlan: true })], all), 'C').map(([l]) => l)).toEqual(['bench', 'deadlift', 'squat'])
  })
})

describe('reading the log', () => {
  it('counts work sets of targeted exercises, not warm-ups, missed sets or the lifts themselves', () => {
    const set = (exerciseId: string, localDate: string, over = {}) => ({ exerciseId, localDate, setType: 'working', completed: true, ...over })
    const read = tendonLog(
      [
        set('leg-extension-iso', '2026-11-20'),
        set('leg-extension-iso', '2026-11-26', { setType: 'warmup' }),
        set('nordic-curl', '2026-11-25', { completed: false }),
        set('bench-press', '2026-11-27'),
        set('back-squat', '2026-10-30'),
      ],
      { asOf: '2026-11-28', trained: new Set(['A']), exerciseOf: getExercise },
    )
    expect(read).toEqual({ daysSince: { squat: 8 }, trained: new Set(['A']), firstWorkout: 29 })
  })
})

describe('choosing the exercise', () => {
  const choose = (lift: LiftKey, over: Parameters<typeof plannerInput>[0] = {}) => tendonExercises(lift, plannerInput(over), new Set()).map((e) => e.id)

  it('trains the lift’s tendons with what the gym has, the hardest ones only when chosen', () => {
    for (const lift of TENDON_LIFTS) {
      const ids = choose(lift)
      expect(ids.length).toBeGreaterThan(1)
      for (const id of ids) expect(tissuesFor(getExercise(id), lift).length).toBeGreaterThan(0)
    }
    expect(choose('squat')).not.toContain('pogo-hops')
    // Nothing but a floor and a wall.
    const bare = { kinds: new Set(['bodyweight', 'none']), ids: new Set<string>() } as never
    const floor = choose('squat', { inventory: bare })
    expect(floor).toContain('wall-sit')
    expect(floor).not.toContain('leg-extension-iso')
  })

  it('follows the athlete: hidden exercises never, a favourite that comes close first', () => {
    const [first, second] = choose('squat')
    expect(choose('squat', { avoid: new Set([first!]) })[0]).toBe(second)
    expect(choose('squat', { prefer: new Set([second!]) })[0]).toBe(second)
  })

  it('leaves out what symptoms hold back', () => {
    const elbow = evaluateSafety([ache('elbow')], [], '2026-10-05')
    const held = choose('bench', { constraints: elbow })
    expect(held.length).toBeLessThan(choose('bench').length)
    for (const id of held) expect(getExercise(id)!.tissues.some((t) => t.id === 'distal-triceps' && t.level === 'high'), id).toBe(false)
  })
})

describe('placing it in the week', () => {
  it('gives every lift of every plan one exercise a week, on a day that trains it', () => {
    for (const template of TEMPLATES) {
      const { items, without } = planTendonWork(plannerInput({ template }), 50)
      expect(without, template.id).toEqual([])
      for (const lift of TENDON_LIFTS) {
        const mine = items.filter((i) => i.lift === lift)
        expect(mine.length, `${template.id} ${lift}`).toBeGreaterThan(0)
        expect(new Set(mine.map((i) => i.exerciseId)).size, `${template.id} ${lift}`).toBe(1)
        expect(liftDays(template, lift), `${template.id} ${lift}`).toContain(mine[0]!.dayKey)
      }
    }
  })

  it('fits a normal week at 50 minutes in every plan', () => {
    for (const template of TEMPLATES) {
      const input = withWeek(plannerInput({ template }))
      expect(tendonWithoutRoom(input.tendon, plannedWeek(input, 50).days), template.id).toEqual([])
    }
  })

  it('leaves a lift alone when asked, and trains one twice when asked', () => {
    const input = plannerInput({ templateId: 'apex-4' })
    const wishes = { declined: new Set<LiftKey>(['squat']), more: new Set<LiftKey>(['bench']) }
    const { items, without } = planTendonWork(input, 60, wishes)
    expect(without).toEqual([{ lift: 'squat', why: 'declined' }])
    expect(items.filter((i) => i.lift === 'squat')).toEqual([])
    const bench = items.filter((i) => i.lift === 'bench')
    expect(new Set(bench.map((i) => i.dayKey)).size).toBe(2)
    expect(new Set(bench.map((i) => i.exerciseId)).size).toBe(1)
  })

  it('says why a lift gets none', () => {
    const paused = planTendonWork(plannerInput({ constraints: { ...evaluateSafety([], [], '2026-10-05'), trainingBlocked: true } }), 50)
    // Blocked training still has a week; the exercises themselves say no.
    for (const w of paused.without) expect(w.why).toBe('paused')
    const none = planTendonWork(plannerInput({ avoid: new Set(plannerInput().pool.filter((e) => tissuesFor(e, 'deadlift').length).map((e) => e.id)) }), 50)
    expect(none.without).toContainEqual({ lift: 'deadlift', why: 'no-exercise' })
  })

  it('stays where it is until the plan itself changes', () => {
    const own = withWeek(plannerInput({ templateId: 'apex-3' }))
    expect(withTendonWork(own, 50)).toBe(own)
    // Another day today, another time budget: nothing moves.
    const other = { ...own, dayKey: 'B', budgetMin: 30 }
    expect(withTendonWork(other, 50)).toBe(other)
    // The day of the squat's tendon work is gone.
    const day = own.tendon!.items.find((i) => i.lift === 'squat')!.dayKey
    const template = { ...own.template, days: own.template.days.filter((d) => d.key !== day) }
    const moved = withTendonWork({ ...own, template, dayKey: template.days[0]!.key }, 50).tendon!
    expect(moved.items.every((i) => i.dayKey !== day)).toBe(true)
    expect(moved.items.some((i) => i.lift === 'squat')).toBe(liftDays(template, 'squat').length > 0)
  })

  it('steps back for a tendon exercise the athlete adds', () => {
    const base = templateById('apex-3')!
    const template = { ...base, days: base.days.map((d) => (d.key === 'A' ? { ...d, slots: [...d.slots, { exerciseId: 'spanish-squat', role: 'accessory' as const, scheme: 'accessory' as const, priority: 2 as const }] } : d)) }
    const squat = planTendonWork(plannerInput({ template }), 50).items.filter((i) => i.lift === 'squat')
    expect(squat).toMatchObject([{ exerciseId: 'spanish-squat', dayKey: 'A', inPlan: true }])
  })

  it('another exercise for one lift leaves the tendon work of the others where it was, in every plan', () => {
    const where = (items: readonly TendonItem[], lift: LiftKey) => items.filter((i) => i.lift === lift).map((i) => `${i.dayKey} ${i.exerciseId}`)
    for (const template of TEMPLATES)
      for (const minutes of [50, 60]) {
        const input = plannerInput({ template, budgetMin: minutes })
        const before = planTendonWork(input, minutes).items
        for (const lift of TENDON_LIFTS) {
          const mine = before.find((i) => i.lift === lift)!
          if (mine.inPlan) continue
          const other = tendonExercises(lift, input, new Set([...before.map((i) => i.exerciseId), ...template.days.flatMap((d) => d.slots.map((s) => s.exerciseId))]))[0]!
          const changed = applyEdits(template, [{ id: 'e', kind: 'add', exerciseId: other.id, dayKey: mine.dayKey, templateId: template.id, sets: 2 }], getExercise).template
          const after = planTendonWork({ ...input, template: changed }, minutes).items
          for (const l of TENDON_LIFTS.filter((x) => x !== lift && !tissuesFor(other, x).length)) expect(where(after, l), `${template.id} ${minutes} min: ${lift} gets ${other.id}`).toEqual(where(before, l))
        }
      }
  })
})

describe('where it stands', () => {
  const input = withWeek(plannerInput({ templateId: 'apex-3' }))
  const week = plannedWeek(input, 50).days
  const [a, b, c] = ['A', 'B', 'C'].map((dayKey) => planSession({ ...input, dayKey }))
  const at = (next: typeof a, l: TendonLog, over: Partial<TendonPlan> = {}) =>
    Object.fromEntries(tendonStatus({ ...input.tendon!, log: l, ...over }, next!, week).map((s) => [s.lift, s.state]))

  it('done in the last week, next, or on its own day', () => {
    expect(at(a, log({}))).toEqual({ squat: 'next', deadlift: 'planned', bench: 'planned' })
    expect(at(b, log({ squat: 2 }))).toEqual({ squat: 'done', deadlift: 'next', bench: 'planned' })
    expect(at(c, log({ squat: 4, deadlift: 2 }))).toEqual({ squat: 'done', deadlift: 'done', bench: 'next' })
  })

  it('or why there is none', () => {
    const items = input.tendon!.items.filter((i) => i.lift !== 'squat')
    expect(at(a, log({}), { items, without: [{ lift: 'squat', why: 'declined' }] })).toMatchObject({ squat: 'declined' })
    const short = withWeek(plannerInput({ templateId: 'apex-3', budgetMin: 20 }), undefined, 20)
    const crowded = tendonStatus(short.tendon!, planSession(short), plannedWeek(short, 20).days)
    expect(crowded.filter((s) => s.state === 'no-room').length).toBeGreaterThan(0)
  })
})

describe('over the weeks', () => {
  /** The targeted tendon work each workout held for a lift. */
  const held = (o: Partial<Parameters<typeof followPlan>[0]>) => {
    const f = followPlan({ templateId: 'apex-3', athlete: athlete(), balance: true, ...o })
    return (lift: LiftKey) => f.sessions.flatMap((s) => s.plan.slots.filter((x) => x.due && tissuesFor(getExercise(x.exerciseId), lift).length).map((x) => ({ n: s.n, week: s.week, day: s.plan.dayKey, exerciseId: x.exerciseId })))
  }

  it('every lift’s tendons are trained once a week, on the same day with the same exercise', () => {
    const work = held({ weeks: 6 })
    for (const lift of TENDON_LIFTS) {
      expect(work(lift).map((d) => d.week), lift).toEqual([0, 1, 2, 3, 4, 5])
      expect(new Set(work(lift).map((d) => `${d.day}:${d.exerciseId}`)).size, lift).toBe(1)
    }
  })

  it('a workout cut short passes its tendon work on, and the week after it is back on its own day', () => {
    // Workout 6 is the third Monday, the squat's tendon day.
    const squat = held({ weeks: 4, minutesFor: (n) => (n === 6 ? 20 : undefined) })('squat')
    expect(squat.map((d) => d.week)).toEqual([0, 1, 2, 3])
    expect(squat.map((d) => d.n)).toEqual([0, 3, 7, 9])
  })

  it('a missed workout passes it on too', () => {
    const squat = held({ weeks: 4, skip: (n) => n === 6 })('squat')
    expect(squat.map((d) => d.week)).toEqual([0, 1, 2, 3])
  })
})

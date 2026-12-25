import { describe, expect, it } from 'vitest'
import { SimAthlete, type EffortLogging } from '../../test/athlete'
import { followPlan, plannedLoads, type Followed } from '../../test/followPlan'
import { getExercise } from '../catalog/catalog'
import { comparableKey } from '../lifts/comparable'
import { lastComparableSet } from '../session/state'
import { dayNumber } from '../time/time'
import { workSets } from './fit'
import { TEMPLATES } from './templates'

const LB = 0.45359237
const lb = (kg: number) => Math.round((kg / LB) * 10) / 10
/** True one-rep maxes in kg for two made-up lifters. */
const TRAINED = { 'bench-press': 235 * LB, 'back-squat': 340 * LB, deadlift: 410 * LB, 'chest-supported-row': 40, 'lat-pulldown': 80, 'db-row': 45, 'leg-curl': 60, 'triceps-pushdown': 40, 'overhead-triceps-extension': 35, 'face-pull': 30, 'lateral-raise': 12, 'db-curl': 18, 'standing-calf-raise': 110, 'back-extension': 40, 'leg-press': 220 }
const BEGINNER = { 'bench-press': 125 * LB, 'back-squat': 165 * LB, deadlift: 205 * LB, 'chest-supported-row': 20, 'lat-pulldown': 45, 'db-row': 25, 'leg-curl': 35, 'triceps-pushdown': 22, 'overhead-triceps-extension': 18, 'face-pull': 18, 'lateral-raise': 7, 'db-curl': 10, 'standing-calf-raise': 60, 'back-extension': 15, 'leg-press': 110 }
/** Beginners gain faster than trained lifters; both rates are deliberately modest. */
const lifter = (level: string, logging: EffortLogging = 'honest') =>
  new SimAthlete(level === 'novice' ? { maxKg: BEGINNER, weeklyGain: 0.015, logging } : { maxKg: TRAINED, weeklyGain: 0.005, logging })
const MAIN = ['bench-press', 'back-squat', 'deadlift'] as const
/** Every lighter target must say why in one of these words. */
const EXPLAINED = /Lighter week|Low readiness|Missed reps|harder than planned|hold|restriction|since you/i

/** Like with like: the same exercise done the same way (heavy with heavy, technique with technique). */
function drops(f: Followed) {
  const out: string[] = []
  for (const id of new Set(f.sessions.flatMap((s) => s.plan.slots.map((x) => x.exerciseId)))) {
    const kinds = new Set(plannedLoads(f, id).map((x) => x.kind))
    for (const kind of kinds) {
      const xs = plannedLoads(f, id).filter((x) => x.kind === kind)
      for (let i = 1; i < xs.length; i++)
        if (xs[i]!.kg < xs[i - 1]!.kg - 0.01 && !EXPLAINED.test(xs[i]!.why))
          out.push(`${id} ${kind}: ${lb(xs[i - 1]!.kg)} → ${lb(xs[i]!.kg)} lb in week ${xs[i]!.week + 1} — "${xs[i]!.why}"`)
    }
  }
  return out
}

const missRate = (f: Followed) => {
  const top = f.log.filter((s) => MAIN.includes(s.exerciseId as never) && (s.setType === 'top' || s.setType === 'working'))
  return top.filter((s) => !s.completed).length / Math.max(1, top.length)
}

describe('following a plan for 8 weeks', () => {
  const styles: EffortLogging[] = ['honest', 'blank', 'overrates']

  for (const t of TEMPLATES) {
    describe(t.name, () => {
      it.each(styles)('no weight ever drops without a stated reason (reps left: %s)', (logging) => {
        const f = followPlan({ templateId: t.id, athlete: lifter(t.level, logging) })
        expect(drops(f)).toEqual([])
      })

      it.each(styles)('main lifts go up as the athlete gets stronger, and stay doable (reps left: %s)', (logging) => {
        const f = followPlan({ templateId: t.id, athlete: lifter(t.level, logging), weeks: 8 })
        for (const id of MAIN) {
          const byKind = new Map<string, ReturnType<typeof plannedLoads>>()
          for (const x of plannedLoads(f, id).filter((p) => p.phase === 'build')) byKind.set(x.kind, [...(byKind.get(x.kind) ?? []), x])
          const best = [...byKind.values()].sort((a, b) => b.length - a.length)[0]
          expect(best, `${id} is planned with a weight`).toBeDefined()
          expect(best!.at(-1)!.kg, `${id}: ${best!.map((x) => lb(x.kg)).join(' → ')}`).toBeGreaterThan(best![0]!.kg)
        }
        // Progress never outruns the athlete: missed top sets stay rare.
        expect(missRate(f)).toBeLessThan(0.1)
      })

      it('visits every day in order and trains all three lifts every week', () => {
        const f = followPlan({ templateId: t.id, athlete: lifter(t.level), weeks: 4 })
        const keys = t.days.map((d) => d.key)
        expect(f.sessions.map((s) => s.plan.dayKey)).toEqual(f.sessions.map((_, i) => keys[i % keys.length]))
        for (let w = 0; w < 4; w++) {
          const lifts = new Set(f.sessions.filter((s) => s.week === w).flatMap((s) => s.plan.slots.flatMap((x) => (x.lift ? [x.lift] : []))))
          expect([...lifts].sort(), `week ${w + 1}`).toEqual(['bench', 'deadlift', 'squat'])
        }
      })

      it('makes a lighter week lighter: the time it saves is not filled again', () => {
        const f = followPlan({ templateId: t.id, athlete: lifter(t.level), weeks: 8, balance: true })
        const week = (n: number) => f.sessions.filter((s) => s.week === n)
        const sets = (n: number) => week(n).reduce((total, s) => total + s.plan.slots.reduce((x, slot) => x + workSets(slot.prescription), 0), 0)
        const minutes = (n: number) => week(n).reduce((total, s) => total + s.plan.estimate.total, 0) / 60
        expect(week(7).every((s) => s.plan.phase === 'review')).toBe(true)
        expect(sets(7)).toBeLessThan(sets(6))
        expect(minutes(7)).toBeLessThan(minutes(6) * 0.9)
      })
    })
  }

  it('the set shown as last time is the one today’s weight comes from', () => {
    let told = 0
    for (const t of TEMPLATES) {
      const f = followPlan({ templateId: t.id, athlete: lifter(t.level), weeks: 8, balance: true })
      const log = f.log.map((s, i) => ({ ...s, id: String(i), slotId: null, side: s.side ?? 'both', setType: s.setType as 'top', equipmentId: null, standard: null }))
      for (const s of f.sessions)
        for (const slot of s.plan.slots) {
          const ex = getExercise(slot.exerciseId)!
          const next = slot.prescription.find((p) => p.setType !== 'warmup')!
          if (!slot.lastOn || next.targetLoadKg === null) continue
          const key = comparableKey(ex, { exerciseId: ex.id, equipmentId: null, standard: null })
          const before = log.filter((x) => x.localDate < s.date)
          const last = lastComparableSet(before, ex, key, 'now', next.side, { reps: next.targetReps, on: slot.lastOn })!
          const story = `${t.id} ${s.date} ${ex.id}: last ${lb(last.loadKg ?? 0)} × ${last.reps} on ${last.localDate}, today ${lb(next.targetLoadKg)}. ${slot.rationale}`
          expect(last.localDate, story).toBe(slot.lastOn)
          const change = Math.sign(Math.round((next.targetLoadKg - (last.loadKg ?? 0)) * 100))
          if (slot.change === 'up' || slot.change === 'down' || slot.change === 'same') expect(change, story).toBe({ up: 1, same: 0, down: -1 }[slot.change])
          told++
        }
    }
    expect(told).toBeGreaterThan(800)
  })

  it('a lifter who is not getting stronger holds steady instead of sliding down', () => {
    const f = followPlan({ templateId: 'apex-3', athlete: new SimAthlete({ maxKg: TRAINED, weeklyGain: 0 }), weeks: 8 })
    for (const [id, reps] of [['bench-press', 3], ['deadlift', 3]] as const) {
      const xs = plannedLoads(f, id).filter((x) => x.phase === 'build' && x.reps === reps)
      expect(xs.at(-1)!.kg, xs.map((x) => lb(x.kg)).join(' → ')).toBeGreaterThanOrEqual(xs[0]!.kg - 0.01)
    }
  })

  it('a missed day continues the sequence instead of repeating or skipping work', () => {
    const f = followPlan({ templateId: 'novice-3', athlete: new SimAthlete({ maxKg: BEGINNER }), weeks: 4, skip: (n) => n === 4 || n === 7 })
    expect(f.sessions.map((s) => s.plan.dayKey).join('')).toBe('ABCABCABCA')
  })

  it('a rough day is lighter and does not pull later sessions down', () => {
    const steady = followPlan({ templateId: 'apex-3', athlete: new SimAthlete({ maxKg: TRAINED }), weeks: 6 })
    const rough = followPlan({ templateId: 'apex-3', athlete: new SimAthlete({ maxKg: TRAINED }), weeks: 6, readiness: (n) => (n === 3 ? 'low' : 'normal') })
    const a = plannedLoads(steady, 'bench-press').filter((x) => x.kind === 'heavy').at(-1)!.kg
    const b = plannedLoads(rough, 'bench-press').filter((x) => x.kind === 'heavy').at(-1)!.kg
    expect(b).toBeGreaterThanOrEqual(a * 0.97)
  })

  it('holds and carries are planned in seconds, never as reps with a weight to choose', () => {
    for (const t of TEMPLATES) {
      const f = followPlan({ templateId: t.id, athlete: lifter(t.level), weeks: 1, minutes: 75 })
      for (const s of f.sessions)
        for (const slot of s.plan.slots.filter((x) => x.exerciseId === 'plank' || x.exerciseId.endsWith('-carry'))) {
          expect(slot.prescription.every((p) => p.setType === 'timed' && p.targetDurationSec !== null && p.targetReps === null)).toBe(true)
          expect(slot.rationale).not.toMatch(/Choose a weight/)
        }
    }
  })

  it('with only 20 minutes no lift waits longer than two weeks, and the plan says when one goes first for it', () => {
    let swapped = 0
    for (const t of TEMPLATES) {
      const f = followPlan({ templateId: t.id, athlete: lifter(t.level), minutes: 20, balance: true })
      for (const lift of ['bench', 'squat', 'deadlift'] as const) {
        const days = f.sessions.filter((s) => s.plan.slots.some((x) => x.lift === lift)).map((s) => dayNumber(s.date))
        const waits = [dayNumber(f.sessions[0]!.date), ...days].slice(0, -1).map((d, i) => days[i]! - d)
        expect(Math.max(...waits), `${t.id} ${lift}`).toBeLessThanOrEqual(14)
      }
      swapped += f.sessions.filter((s) => s.plan.notes.some((n) => /goes first today: there isn’t time for every lift, and it has waited \d+ days/.test(n))).length
    }
    expect(swapped).toBeGreaterThan(0)
  })

  it('learns how long workouts really take, so they end in time', () => {
    const minutes = (f: Followed) => f.sessions.map((s) => (s.endedAt - s.startedAt) / 60_000)
    const slow = followPlan({ templateId: 'apex-3', athlete: lifter('intermediate'), weeks: 4, pace: 1.25, balance: true })
    // The first three workouts run over; from then on the plan knows.
    expect(Math.min(...minutes(slow).slice(0, 3))).toBeGreaterThan(55)
    expect(Math.max(...minutes(slow).slice(3))).toBeLessThanOrEqual(51)
    expect(slow.sessions.at(-1)!.plan.pace).toBe(1.25)
    // Rests stay as they are; there is less work instead.
    const usual = followPlan({ templateId: 'apex-3', athlete: lifter('intermediate'), weeks: 4, balance: true })
    const work = (f: Followed) => f.sessions.slice(3).reduce((n, s) => n + s.plan.slots.reduce((t, x) => t + workSets(x.prescription), 0), 0)
    const rests = (f: Followed) => f.sessions.at(-3)!.plan.slots[0]!.prescription.map((p) => p.restSec)
    expect(work(slow)).toBeLessThan(work(usual))
    for (const r of rests(slow)) expect(rests(usual)).toContain(r)
    expect(usual.sessions.every((s) => s.plan.pace === 1)).toBe(true)
  })
})

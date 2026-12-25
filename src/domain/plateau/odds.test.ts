import { describe, expect, it } from 'vitest'
import { mulberry32 } from '../ids/ids'
import { liftOdds, noneGainedOdds, type LiftWorkout } from './odds'

const USUAL = 0.25
/** A bell-shaped random number. */
const bell = (random: () => number) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())

/** Two workouts a week; `pace(week)` is the true gain in percent a week, `scatter` the swing per workout. */
function lift(weeks: number, pace: (weeksAgo: number) => number, o: { scatter?: number; seed?: number; weight?: number; start?: number } = {}): LiftWorkout[] {
  const random = mulberry32(o.seed ?? 1)
  const out: LiftWorkout[] = []
  let strength = Math.log(o.start ?? 100)
  for (let i = 0; i < weeks * 2; i++) {
    const ago = weeks - i / 2
    out.push({ week: -ago, kg: Math.exp(strength + ((o.scatter ?? 0) / 100) * bell(random)), weight: o.weight ?? 1 })
    strength += pace(ago) / 200
  }
  return out
}

describe('odds that a lift gained', () => {
  it('tells flat, rising and falling lifts apart, and the odds add up', () => {
    const flat = liftOdds(lift(12, () => 0), USUAL)
    const up = liftOdds(lift(12, () => 0.6), USUAL)
    const down = liftOdds(lift(12, () => -0.8), USUAL)
    expect(flat.still).toBeGreaterThan(0.75)
    expect(up.gaining).toBeGreaterThan(0.95)
    expect(down.falling).toBeGreaterThan(0.9)
    for (const o of [flat, up, down]) expect(o.gaining + o.still + o.falling).toBeCloseTo(1, 9)
  })

  it('finds out for about how long it has been flat', () => {
    const flatFor = (weeks: number) => liftOdds(lift(12, (ago) => (ago > weeks ? 1 : 0), { scatter: 0.8 }), USUAL)
    for (const weeks of [6, 7, 8, 9]) expect(Math.abs(flatFor(weeks).flatWeeks - weeks)).toBeLessThanOrEqual(1)
    // The longer it lasts, the clearer it gets.
    expect([5, 7, 9].map((w) => flatFor(w).gaining)).toEqual([5, 7, 9].map((w) => flatFor(w).gaining).sort((a, b) => b - a))
    expect(flatFor(9).gaining).toBeLessThan(0.45)
    // Never gained: flat for as long as the log goes back.
    expect(liftOdds(lift(10, () => 0), USUAL).flatWeeks).toBe(10)
  })

  it('a gain that only slowed down to the usual pace is not a stall', () => {
    const slowed = liftOdds(lift(12, (ago) => (ago > 6 ? 1 : 0.3), { scatter: 0.5 }), USUAL)
    expect(slowed.gaining).toBeGreaterThan(0.6)
  })

  it('needs more weeks the slower lifters of a level gain', () => {
    const flatFor = (weeks: number, usual: number) => 1 - liftOdds(lift(12, (ago) => (ago > weeks ? 1 : 0), { scatter: 0.5 }), usual).gaining
    expect(flatFor(6, 0.39)).toBeGreaterThan(flatFor(6, 0.25))
    expect(flatFor(6, 0.25)).toBeGreaterThan(flatFor(6, 0.13))
  })

  it('one bad day or one lucky day hardly moves it', () => {
    const steady = lift(12, () => 0, { scatter: 1, seed: 4 })
    const plain = liftOdds(steady, USUAL).gaining
    for (const day of [1.12, 0.88]) {
      const odd = steady.map((w, i) => (i === 21 ? { ...w, kg: w.kg * day } : w))
      expect(Math.abs(liftOdds(odd, USUAL).gaining - plain)).toBeLessThan(0.15)
    }
  })

  it('a workout without logged effort says less, and units make no difference', () => {
    const rated = liftOdds(lift(12, () => 0, { scatter: 1.5, seed: 3 }), USUAL)
    const blank = liftOdds(lift(12, () => 0, { scatter: 1.5, seed: 3, weight: 0.5 }), USUAL)
    expect(blank.gaining).toBeGreaterThan(rated.gaining)
    const pounds = liftOdds(lift(12, () => 0, { scatter: 1.5, seed: 3, start: 220.462 }), USUAL)
    expect(pounds.gaining).toBeCloseTo(rated.gaining, 9)
  })

  it('answers for three workouts too, without claiming to know', () => {
    const { gaining } = liftOdds(lift(3, () => 0.3, { scatter: 2 }).filter((_, i) => i % 2 === 0), USUAL)
    expect(gaining).toBeGreaterThan(0.3)
    expect(gaining).toBeLessThan(0.95)
  })

  it('is right about as often as it says', () => {
    // 1,200 lifters with a known pace, turning at a random week; workouts scatter by 1.5 to 4%.
    const random = mulberry32(99)
    const seen = Array.from({ length: 1200 }, (_, seed) => {
      const first = USUAL * (0.6 + random() * 2.2)
      const u = random()
      const then = u < 0.35 ? first : u < 0.5 ? USUAL * (0.5 + random()) : u < 0.82 ? 0 : -(0.3 + random() * 1.2)
      const turn = 2 + random() * 9
      const pace = (ago: number) => (ago > turn ? first : then)
      const lately = [0.5, 1.5, 2.5, 3.5].reduce((t, ago) => t + pace(ago), 0) / 4
      const odds = liftOdds(lift(12, pace, { scatter: 1.5 + random() * 2.5, seed: seed + 1 }), USUAL)
      return { said: 1 - odds.gaining, flat: lately < USUAL / 2 }
    })
    for (const [low, high] of [[0, 0.2], [0.2, 0.4], [0.4, 0.6], [0.6, 0.8], [0.8, 1.01]] as const) {
      const mine = seen.filter((s) => s.said >= low && s.said < high)
      const said = mine.reduce((t, s) => t + s.said, 0) / mine.length
      const was = mine.filter((s) => s.flat).length / mine.length
      expect(mine.length).toBeGreaterThan(40)
      expect(Math.abs(said - was), `said ${said.toFixed(2)}, was ${was.toFixed(2)} (${mine.length})`).toBeLessThan(0.13)
    }
  })
})

describe('odds that several lifts stopped together', () => {
  const lift = (gaining: number, beforehand = 0.63) => ({ gaining, beforehand })

  it('adds up doubts about each of them', () => {
    // On its own, each of these is a close call.
    expect(noneGainedOdds([lift(0.45), lift(0.45), lift(0.45)])).toBeGreaterThan(0.5)
    expect(noneGainedOdds([lift(0.3), lift(0.35), lift(0.55)])).toBeGreaterThan(0.6)
    expect(noneGainedOdds([lift(0.1), lift(0.1), lift(0.1)])).toBeGreaterThan(0.95)
  })

  it('one lift that clearly gains speaks against it, however flat the others are', () => {
    expect(noneGainedOdds([lift(0.1), lift(0.1), lift(0.95)])).toBeLessThan(0.45)
    expect(noneGainedOdds([lift(0.05), lift(0.9), lift(0.9)])).toBeLessThan(0.1)
    expect(noneGainedOdds([lift(0.9), lift(0.9), lift(0.9)])).toBeLessThan(0.01)
  })

  it('says what was believed beforehand when the logs say nothing', () => {
    // One lift: the odds of that lift. Three: a shared stop is as likely as one lift's own.
    expect(noneGainedOdds([lift(0.3)])).toBeCloseTo(0.7, 9)
    const own = 1 - Math.sqrt(0.63)
    expect(noneGainedOdds([lift(0.63), lift(0.63), lift(0.63)])).toBeCloseTo(own + (1 - own) * own ** 3, 9)
    expect(noneGainedOdds([])).toBe(0)
    expect(noneGainedOdds([lift(0), lift(0)])).toBeGreaterThan(0.99)
  })
})

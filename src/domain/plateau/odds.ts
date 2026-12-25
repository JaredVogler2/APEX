/**
 * Has a lift gained over the last four weeks? One workout's estimated max swings by a few percent from
 * day to day, more than most lifters gain in a month. A lucky day hides a stall, and weeks without a new
 * best happen to lifters who are gaining. So the possible stories of the last months are weighed
 * against each other: the lift kept one pace all along, or changed it some weeks ago. The log decides
 * how much each story counts, and what comes out are odds. Pure.
 *
 * What is assumed beforehand:
 *  - Lifts that gain do so around the usual pace of the level (typicalGains.ts), and sometimes much
 *    faster. Under half the usual pace doesn't count as gaining.
 *  - A lift changes its pace about once in three months. Often a fast gain only slows down.
 *  - Workouts scatter by about 3%, until the log shows how much they do for this athlete.
 *
 * Checked on simulated lifters whose true strength is known (docs/SCIENCE.md): the odds are right about
 * as often as they say.
 */
import { median } from '../stats/robust'

export interface LiftOdds {
  /** Odds of what the lift did over the last four weeks. They add up to 1. */
  gaining: number
  still: number
  falling: number
  /** Weeks without a gain, if it doesn't gain: as likely more as fewer. */
  flatWeeks: number
  /** Odds of a gain before looking at the workouts, for a log this long. */
  beforehand: number
}

export interface LiftWorkout {
  /** Weeks of training before the day it is judged on: 0 is that day, −3 three weeks earlier. */
  week: number
  /** Estimated max, kg. */
  kg: number
  /** How much it counts, 0 to 1. */
  weight: number
}

/** The weeks that are judged. */
const LATELY = 4
/** Share of the usual pace from which a lift counts as gaining, and as falling when it goes down. */
const COUNTS = 0.5
/** Chance per week that a lift changes its pace. */
const TURN = 0.08
/** What a lift does at first, and after a change of pace: gaining, still, falling. */
const FIRST = [0.88, 0.084, 0.036]
const NEXT = [
  [0.4, 0.39, 0.21],
  [0.7, 0, 0.3],
  [0.6, 0.4, 0],
]
/** Usual scatter of a workout in percent, and how many workouts it takes to outweigh this guess. */
const SCATTER = { percent: 3, workouts: 3 }
/** A workout further off its neighbours than this many usual distances counts as one at that edge. */
const OFF_DAY = 2.5

/** Paces that are weighed: losses in percent a week, gains as a multiple of the usual pace. */
const LOSSES = [-2.5, -1.8, -1.3, -0.95, -0.7, -0.5, -0.35, -0.2, -0.1, 0]
const GAINS = [0.3, 0.6, 0.9, 1.2, 1.6, 2, 2.5, 3.1, 4, 5.5]

/** A pace before a turn, one after it, and how likely both are beforehand. */
interface Story {
  before: number
  after: number
  likely: number
}

const told = new Map<number, { same: Story[]; turned: Story[] }>()
/** All stories for a usual gain in percent a week: with one pace all along, and with a turn. */
function stories(usual: number) {
  const known = told.get(usual)
  if (known) return known
  const paces = [...LOSSES, ...GAINS.map((g) => g * usual)]
  /** Each pace stands for the range halfway to its neighbours. */
  const width = paces.map((p, i) => ((paces[i + 1] ?? p) - (paces[i - 1] ?? p)) / 2)
  const bell = (x: number, mid: number, spread: number) => Math.exp(-0.5 * ((x - mid) / spread) ** 2) / spread
  const shares = (of: (pace: number) => number) => {
    const w = paces.map((p, i) => width[i]! * of(p))
    const all = w.reduce((a, b) => a + b, 0)
    return w.map((x) => x / all)
  }
  const likely = [
    shares((p) => (p <= 0 ? 0 : 0.75 * bell(p, 1.2 * usual, 0.7 * usual) + 0.25 * bell(p, 2.5 * usual, usual))),
    shares((p) => bell(p, 0, Math.max(0.05, 0.15 * usual))),
    shares((p) => (p >= 0 ? 0 : bell(p, -0.6, 0.45))),
  ]
  const sum = (of: (kind: number) => number) => of(0) + of(1) + of(2)
  const matters = (s: Story) => s.likely > 1e-9
  const same = paces.map((p, i) => ({ before: p, after: p, likely: sum((k) => FIRST[k]! * likely[k]![i]!) })).filter(matters)
  const turned = paces.flatMap((before, i) =>
    paces.map((after, j) => ({ before, after, likely: sum((k) => FIRST[k]! * likely[k]![i]! * sum((n) => NEXT[k]![n]! * likely[n]![j]!)) })),
  ).filter(matters)
  told.set(usual, { same, turned })
  return { same, turned }
}

/** Off days count, but only as far as days usually differ. */
function withoutOffDays(points: readonly { x: number; y: number; w: number }[]) {
  const off = points.map((p, i) => p.y - median(points.slice(Math.max(0, i - 3), i + 4).map((q) => q.y))!)
  const most = OFF_DAY * Math.max(1, 1.4826 * median(off.map(Math.abs))!)
  return points.map((p, i) => ({ ...p, y: p.y - off[i]! + Math.max(-most, Math.min(most, off[i]!)) }))
}

/** `workouts` oldest first, at least three. `usual` is the usual gain of the level, percent a week. */
export function liftOdds(workouts: readonly LiftWorkout[], usual: number): LiftOdds {
  const points = withoutOffDays(workouts.map((w) => ({ x: w.week, y: 100 * Math.log(w.kg), w: w.weight })))
  const count = points.reduce((t, p) => t + p.w, 0)
  const mean = (of: (p: { x: number; y: number }) => number) => points.reduce((t, p) => t + p.w * of(p), 0) / count
  const midY = mean((p) => p.y)
  const span = -points[0]!.x
  const turns = Math.max(0, Math.floor(span) - 2)
  const unchanged = turns ? (1 - TURN) ** span : 1
  const { same, turned } = stories(usual)

  // How far the workouts are off each story, as a sum of squares.
  const seen: { story: Story; ago: number; likely: number; misses: number }[] = []
  for (let ago = 0; ago <= turns; ago++) {
    const before = (p: { x: number }) => Math.min(p.x, -ago)
    const after = (p: { x: number }) => Math.max(0, p.x + ago)
    const [midB, midA] = [mean(before), mean(after)]
    let [yy, by, ay, bb, ab, aa] = [0, 0, 0, 0, 0, 0]
    for (const p of points) {
      const [b, a, y] = [before(p) - midB, after(p) - midA, p.y - midY]
      yy += p.w * y * y
      by += p.w * b * y
      ay += p.w * a * y
      bb += p.w * b * b
      ab += p.w * a * b
      aa += p.w * a * a
    }
    const share = ago ? (1 - unchanged) / turns : unchanged
    for (const story of ago ? turned : same) {
      const { before: g, after: h } = story
      const misses = Math.max(0, yy - 2 * g * by - 2 * h * ay + g * g * bb + 2 * g * h * ab + h * h * aa)
      seen.push({ story, ago, likely: share * story.likely, misses })
    }
  }

  const guess = SCATTER.workouts * SCATTER.percent ** 2
  const least = seen.reduce((m, s) => Math.min(m, s.misses), Infinity)
  const least4 = COUNTS * usual
  let [gaining, still, falling, beforehand] = [0, 0, 0, 0]
  const flat = new Map<number, number>()
  for (const { story, ago, likely, misses } of seen) {
    const weight = likely * ((guess + least) / (guess + misses)) ** ((SCATTER.workouts + count - 1) / 2)
    const since = Math.min(ago, LATELY)
    const pace = (story.after * since + story.before * (LATELY - since)) / LATELY
    if (pace >= least4) {
      gaining += weight
      beforehand += likely
      continue
    }
    if (pace <= -least4) falling += weight
    else still += weight
    const weeks = ago && story.before >= least4 ? ago : span
    flat.set(weeks, (flat.get(weeks) ?? 0) + weight)
  }
  const all = gaining + still + falling
  let half = (still + falling) / 2
  const weeks = [...flat].sort((a, b) => a[0] - b[0]).find(([, w]) => (half -= w) <= 0)
  return { gaining: gaining / all, still: still / all, falling: falling / all, flatWeeks: weeks?.[0] ?? 0, beforehand: beforehand / seen.reduce((t, s) => t + s.likely, 0) }
}

/**
 * Odds that none of these lifts gained over the last four weeks. What lifts share, such as sleep, food or
 * tiredness, stops them together, so doubts about several lifts add up to more than each one says alone.
 * Beforehand, a stop that they share is as likely as one lift's own.
 */
export function noneGainedOdds(lifts: readonly Pick<LiftOdds, 'gaining' | 'beforehand'>[]): number {
  if (!lifts.length) return 0
  const own = lifts.map((l) => 1 - Math.sqrt(l.beforehand))
  const shared = own.reduce((a, b) => a + b, 0) / own.length
  // How much more likely each log is if its lift doesn't gain than if it does.
  const speaks = lifts.map((l) => ((1 - l.gaining) / Math.max(l.gaining, 1e-6)) * (l.beforehand / (1 - l.beforehand)))
  const all = (of: (i: number) => number) => lifts.reduce((t, _, i) => t * of(i), 1)
  const together = shared * all((i) => speaks[i]!)
  const apart = 1 - shared
  return (together + apart * all((i) => own[i]! * speaks[i]!)) / (together + apart * all((i) => own[i]! * speaks[i]! + 1 - own[i]!))
}

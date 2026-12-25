/**
 * Targets for planned sets. The rules are few, small and always explained:
 *  - Follow the log. The last comparable set at the same planned effort anchors the next target.
 *  - It went to plan: add the smallest jump. It was easier: a bigger step, at most 5%. It was a
 *    little harder: same weight. Much harder, harder twice in a row, or missed: lighter. (Beginners
 *    repeat a missed weight once before stepping back, because most get it next time.)
 *  - Far fewer reps than planned: the weight was too heavy, not the day too hard. The next one follows
 *    what the set showed.
 *  - Reps left blank: a weight goes up after two clean sessions instead of one.
 *  - A weight is never lower than last time without a stated reason: a lighter week, low readiness, a
 *    hold or restriction, missed or much harder sets, or a break from the lift.
 *  - A break makes the next weight lighter once. A weight that went well after a break as long as this
 *    one stays, so work that comes around every few weeks doesn't get lighter each time.
 *  - Under a hold nothing goes up: not the weight, not the reps, not the seconds.
 *  - Accessories add reps first and weight second. When the next weight is a big jump, the rep range
 *    stretches so the jump is earned.
 *  - Holds and carries add seconds first and weight second.
 *  - An unknown lift never gets an invented load; the athlete picks one and it sets the next target.
 */
import { epley, estimate1rm, loadForReps } from '../strength/e1rm'
import type { Phase, Scheme, Strategy } from './templates'

export interface LastSet {
  loadKg: number
  reps: number
  /** Reps the best set at that weight showed: done and left. */
  shownReps?: number
  /** Reps left as logged; null when the athlete left effort blank. */
  rir: number | null
  missed: boolean
  /** Reps left the plan asked for. */
  plannedRir?: number | null
  /** Sessions in a row, newest first, done cleanly at this weight. */
  cleanSessions?: number
  /** Sessions in a row, newest first, that missed reps at this weight. */
  missedSessions?: number
  /** Sessions in a row, newest first, at this weight with fewer reps left than planned. */
  harderSessions?: number
  /** Heaviest weight done cleanly in the same session as a miss. */
  cleanLoadKg?: number | null
  /** A planned lighter session since then was missed or far harder than planned. */
  lighterSessionWasHard?: boolean
  localDate?: string
  /** The comparable session before that one. */
  previousDate?: string
  /** The longest rest the exercise had between that one and this; null when unknown. */
  daysBefore?: number | null
  /** The longest rest since, up to today. */
  restSince?: number
}

export interface LastHold {
  durationSec: number
  loadKg: number | null
  plannedSec: number | null
  completed: boolean
  painScore: number | null
  localDate?: string
  daysBefore?: number | null
  restSince?: number
}

/** What the log of the last weeks holds of an exercise besides comparable sets. */
export interface NewestWork {
  /** The max its newest workout showed; null after missed reps. */
  showedKg: number | null
  /** The longest rest between the workout before that and this one; null when nothing earlier is in the log. */
  daysBefore: number | null
  /** The longest rest since that workout, up to today. */
  restSince: number
  /** The heaviest weight of any work set. */
  heaviestKg: number
}

export interface TargetInput {
  strategy: Strategy
  scheme: Scheme
  /** Recent estimated max on the comparable standard (kg), counting reps left. */
  e1rmKg: number | null
  /** User-confirmed baseline, used only when no logged history exists. */
  baseline: { loadKg: number; reps: number } | null
  /** Last comparable top/working set at about these reps. */
  last: LastSet | null
  incrementKg: number
  /** No increase allowed (symptoms, restrictions, accepted "hold" change, recovery focus). */
  hold: boolean
  maxLoadKg: number | null
  readinessLow: boolean
  phase: Phase
  /** Days since this lift was last trained in any form; null when unknown. */
  daysSinceTrained?: number | null
  /** What the newest workout with it showed and the heaviest recent weight, for when no set is comparable. */
  newest?: NewestWork | null
  /** Slow tendon work: it is judged by control, not by reps left, so an easier day keeps its weight. */
  steady?: boolean
  /** One-sided work: the side this target is for. */
  side?: 'left' | 'right'
  /** Rep range of this exercise, when it differs from the scheme (accessories). */
  repRange?: readonly [number, number]
  /** An accepted change: one small jump at a time, however easy the last set was. */
  smallSteps?: boolean
  /** Body-weight, band or assisted work: progress is in reps, not planned weight. */
  unloaded?: 'bodyweight-plus' | 'other'
}

export type LoadChange = 'up' | 'same' | 'down' | 'new'

export interface Target {
  loadKg: number | null
  reps: number
  repsMax: number | null
  rir: number
  source: 'progression' | 'estimate' | 'baseline' | 'none'
  reasons: string[]
  /** Compared with the last comparable set. */
  change: LoadChange
}

const EPS = 1e-6
/** The most a weight goes up in one step, unless the smallest jump is bigger. */
const MAX_STEP = 1.05
/** Reps an extended accessory range may reach before a big jump. */
const MAX_ACCESSORY_REPS = 20
/** After this many days off, hold; after these, start lighter and build back (docs/SCIENCE.md). */
const SETTLE_DAYS = 14
const BREAKS = [
  { days: 182, factor: 0.7, text: 'about 30% lighter to build back' },
  { days: 84, factor: 0.8, text: 'about 20% lighter to build back' },
  { days: 42, factor: 0.9, text: 'about 10% lighter to build back' },
  { days: 21, factor: 0.95, text: 'about 5% lighter to build back' },
] as const

/** The step a break of this many days asks for, or none. */
export const breakStep = (days: number | null | undefined) => BREAKS.find((b) => (days ?? 0) >= b.days) ?? null

/** The exercise had rested about as long before that session, so this break is nothing new. */
const usualRest = (daysBefore: number | null | undefined, off: number) => (daysBefore ?? 0) >= off * 0.8

const roundDown = (kg: number, inc: number) => (inc > 0 ? Math.floor(kg / inc + 1e-6) * inc : kg)

/**
 * The next weight there is at or below a load. Loaded work never comes down to nothing: the least is
 * the smallest step, or what the athlete already used if that is lighter still.
 */
export const usableLoad = (kg: number, inc: number, used = Infinity) => roundDown(kg, inc) || Math.min(inc, used)

/** Next weight up: at least one jump, at most the wanted load or +5%. */
function stepUp(from: number, wanted: number, inc: number): number {
  const target = Math.min(Math.max(wanted, from + inc), Math.max(from * MAX_STEP, from + inc))
  const rounded = roundDown(target, inc)
  return rounded > from + EPS ? rounded : from + inc
}

/** Next weight down: one jump, but never more than 5%. */
const stepDown = (from: number, inc: number) => Math.max(from - inc, from * 0.95)

interface Step {
  loadKg: number
  reason: string
}

const count = (n: number) => `${Math.round(n * 10) / 10}`

/** The max a set shows, as a multiple of its weight. A failed attempt shows less than its weight. */
const worth = (reps: number) => (reps >= 2 ? 1 + reps / 30 : reps >= 1 ? 1 : 0.95)

/** Below this share of what the planned reps need, the weight was too heavy rather than the day too hard. */
const TOO_HEAVY = 0.95

/**
 * The share of a weight that fits these reps after a set fell far short of them, or null when it came
 * close. One rep is left over, because part of it may have been a bad day.
 */
export function farShort(shown: number, reps: number): number | null {
  return worth(shown) >= worth(reps) * TOO_HEAVY - EPS ? null : worth(shown) / worth(reps + 1)
}
const afterFarShort = (last: LastSet, reps: number): number | null => {
  const share = last.shownReps === undefined ? null : farShort(last.shownReps, reps)
  return share === null ? null : last.loadKg * share
}
const FAR_SHORT = 'Missed reps by far last time: the weight follows what that set showed.'

/** How a straight or top set moves on from the last one. */
function nextLoad(i: TargetInput, last: LastSet, reps: number, planRir: number): Step {
  const beginner = i.strategy === 'linear' || i.strategy === 'double-progression'
  const same = (reason: string): Step => ({ loadKg: last.loadKg, reason })
  if (last.missed) {
    const fits = afterFarShort(last, reps)
    const clean = last.cleanLoadKg ?? 0
    if (clean > (fits ?? last.loadKg * 0.95) && clean < last.loadKg && (fits !== null || !beginner))
      return { loadKg: clean, reason: 'Missed reps last time: back to the weight you completed.' }
    if (fits !== null) return { loadKg: fits, reason: FAR_SHORT }
    if (beginner)
      return (last.missedSessions ?? 1) >= 2
        ? { loadKg: last.loadKg * 0.9, reason: 'Missed reps two sessions in a row: about 10% lighter, then build back up.' }
        : same('Last time had missed reps: same weight.')
    return { loadKg: last.loadKg * 0.95, reason: 'Missed reps last time: about 5% lighter.' }
  }
  // Extra reps beyond the target count as reserve; reps short of it use some up.
  const reserve = last.rir === null ? null : last.rir + last.reps - reps
  const assumed = reserve ?? planRir + last.reps - reps
  const max = epley(last.loadKg, Math.max(1, reps + assumed))
  const reserveAt = (load: number) => 30 * (max / load - 1) - reps
  const bigJump = `The next jump is ${Math.round((i.incrementKg / last.loadKg) * 100)}%, so repeat this weight until it feels easier.`
  if (reserve === null) {
    const clean = last.cleanSessions ?? 1
    if (clean < 2 || last.reps < reps) return same('Same weight once more. Log reps left to move up sooner.')
    if (reserveAt(last.loadKg + i.incrementKg) < 0.5 && clean < 4) return same(bigJump)
    return { loadKg: stepUp(last.loadKg, 0, i.incrementKg), reason: `${clean >= 3 ? 'Several' : 'Two'} clean sessions at this weight: add the smallest jump.` }
  }
  if (reserve >= planRir) {
    if (reserveAt(last.loadKg + i.incrementKg) < 0.5) return same(bigJump)
    if (reserve >= planRir + 1 && i.smallSteps) return { loadKg: stepUp(last.loadKg, 0, i.incrementKg), reason: 'Easier than planned last time: one small jump, as you chose.' }
    if (reserve >= planRir + 1)
      return {
        loadKg: stepUp(last.loadKg, loadForReps(max, reps, planRir), i.incrementKg),
        reason: `Easier than planned last time (${count(reserve)} left, ${planRir} planned): a bigger step, at most 5%.`,
      }
    return { loadKg: stepUp(last.loadKg, 0, i.incrementKg), reason: 'Last time went to plan: add the smallest jump.' }
  }
  if (!beginner && reserve <= planRir - 2)
    return { loadKg: stepDown(last.loadKg, i.incrementKg), reason: 'Much harder than planned last time: one step lighter.' }
  if (!beginner && (last.harderSessions ?? 1) >= 2)
    return { loadKg: stepDown(last.loadKg, i.incrementKg), reason: 'Harder than planned two sessions in a row: one step lighter, then build back up.' }
  return same('A little harder than planned last time: same weight.')
}

/** Reps to reach before the next weight can be lifted for a useful set. */
function repsBeforeJump(loadKg: number, inc: number, range: readonly [number, number], rir: number): number {
  if (!(loadKg > 0) || inc <= 0) return range[1]
  const useful = Math.max(5, range[0] - 3)
  const needed = Math.ceil(30 * (((loadKg + inc) / loadKg) * (1 + (useful + 1) / 30) - 1) - EPS) - rir
  return Math.min(MAX_ACCESSORY_REPS, Math.max(range[1], needed))
}

/** Reps first, then weight. */
function doubleProgression(i: TargetInput, last: LastSet, range: readonly [number, number], planRir: number): Step & { repsMax: number } {
  const repsMax = i.unloaded ? range[1] : repsBeforeJump(last.loadKg, i.incrementKg, range, planRir)
  const same = (reason: string) => ({ loadKg: last.loadKg, reason, repsMax })
  if (last.missed) {
    const fits = last.loadKg > 0 && !i.unloaded ? afterFarShort(last, range[0]) : null
    if (fits !== null) return { loadKg: fits, reason: FAR_SHORT, repsMax }
    return (last.missedSessions ?? 1) >= 2 && last.loadKg > 0
      ? { loadKg: last.loadKg * 0.9, reason: `Missed reps two sessions in a row (under ${range[0]}): about 10% lighter.`, repsMax }
      : same(`Under ${range[0]} reps last time: same again.`)
  }
  if (i.hold) return { loadKg: last.loadKg, reason: `No increase today (hold): ${last.reps} reps${i.unloaded ? '' : ' at the same weight'}, as last time.`, repsMax: Math.max(range[0], Math.min(last.reps, repsMax)) }
  if (last.reps >= repsMax && (last.rir === null || last.rir >= planRir - 1)) {
    if (i.unloaded === 'other') return same(`${last.reps} reps on every set. Move to a harder version or a stronger band when it suits you.`)
    const next = stepUp(last.loadKg, 0, i.incrementKg)
    return { loadKg: next, reason: `${repsMax} reps on every set: add the smallest jump and start again from ${range[0]}.`, repsMax: repsBeforeJump(next, i.incrementKg, range, planRir) }
  }
  const aim = Math.min(repsMax, Math.max(last.reps + 1, range[0]))
  if (repsMax > range[1] && last.reps >= range[1] - 2)
    return same(`The next weight is ${Math.round((i.incrementKg / last.loadKg) * 100)}% heavier, so build to ${repsMax} reps first. Aim for ${aim}.`)
  return same(i.unloaded ? `${last.reps} reps last time. Aim for ${aim}.` : `Same weight. ${last.reps} reps last time; aim for ${aim}.`)
}

export function topTarget(i: TargetInput): Target {
  const reps = i.repRange?.[0] ?? i.scheme.top?.reps ?? i.scheme.straight!.reps
  let repsMax = i.repRange?.[1] ?? i.scheme.straight?.repsMax ?? null
  const planRir = i.scheme.top?.rir ?? i.scheme.straight!.rir
  const easier = i.phase === 'review' || i.readinessLow
  let rir = planRir
  const reasons: string[] = []
  if (i.phase === 'review' && !i.steady) {
    rir += 1
    reasons.push('Lighter week: one more rep in reserve.')
  }
  if (i.readinessLow && !i.steady) {
    rir += 1
    reasons.push('Low readiness today: lighter and one more rep in reserve.')
  }
  const last = i.last
  const done = (loadKg: number | null, source: Target['source'], change?: LoadChange): Target => ({
    loadKg,
    reps,
    repsMax,
    rir,
    source,
    reasons,
    change:
      change ??
      (last === null || loadKg === null
        ? 'new'
        : loadKg > last.loadKg + EPS
          ? 'up'
          : loadKg < last.loadKg - EPS
            ? 'down'
            : 'same'),
  })
  const limit = i.maxLoadKg ?? Infinity
  /** A weight that exists and never one above a restriction. */
  const usable = (kg: number) => Math.min(limit, usableLoad(kg, i.incrementKg, last?.loadKg || Infinity))

  if (!last) {
    if (i.unloaded) {
      reasons.push(`Stop each set with about ${rir} reps left. Your log sets the next target.`)
      return done(null, 'none')
    }
    const { newest } = i
    const fromBaseline = i.baseline ? estimate1rm(i.baseline.loadKg, i.baseline.reps, 'epley', 12) : null
    // After a break, the workouts from before it no longer count: the newest one shows what is left.
    const sinceBreak = breakStep(newest?.daysBefore) ? newest!.showedKg : null
    const e1rm = i.e1rmKg !== null && sinceBreak !== null ? Math.min(i.e1rmKg, sinceBreak) : (i.e1rmKg ?? fromBaseline)
    if (e1rm === null) {
      reasons.push(`No recent sets${i.side ? ` for your ${i.side} side` : ''} to go by. Choose a weight you could lift for ${reps} reps with ${rir} to spare. Your logged set sets the next target.`)
      return done(null, 'none')
    }
    let load = loadForReps(e1rm, reps, rir)
    if (i.readinessLow) load *= 0.95
    reasons.push(i.e1rmKg !== null ? 'No recent set at these reps: worked out from your estimated max, rounded down.' : 'From the set you entered, rounded down.')
    const off = newest?.restSince ?? i.daysSinceTrained ?? 0
    const gap = newest?.showedKg != null && usualRest(newest.daysBefore, off) ? null : breakStep(off)
    if (gap) {
      load *= gap.factor
      reasons.push(i.e1rmKg !== null ? `${off} days since you trained this: ${gap.text}.` : `The set you entered is ${off} days old: ${gap.text}.`)
    }
    if (i.hold) {
      load = Math.min(load, newest?.heaviestKg ?? (i.e1rmKg === null ? i.baseline!.loadKg : Infinity))
      reasons.push('No increase today (hold).')
    }
    if (load > limit) {
      load = limit
      reasons.push('Capped by a restriction.')
    }
    return done(usable(load), i.e1rmKg !== null ? 'estimate' : 'baseline')
  }

  let step: Step
  if (repsMax !== null) {
    const d = doubleProgression(i, last, [reps, repsMax], planRir)
    repsMax = d.repsMax > reps ? d.repsMax : null
    step = d
  } else step = nextLoad(i, last, reps, planRir)

  // A break counts since the session the weight comes from, even when a light one came in between.
  const off = i.daysSinceTrained ?? last.restSince ?? 0
  const longest = Math.max(off, last.restSince ?? 0)
  const wentWell = !last.missed && (last.rir === null || last.rir + last.reps - reps >= planRir - 1)
  const unusual = (days: number) => !(wentWell && usualRest(last.daysBefore, days))
  const gap = unusual(longest) ? breakStep(longest) : null

  let load = step.loadKg
  let reason: string | null = step.reason
  if (load > last.loadKg + EPS) {
    const same = i.hold
      ? 'No increase today (hold): same weight as last time.'
      : last.lighterSessionWasHard
        ? 'Your last lighter session was harder than planned: same weight.'
        : off >= SETTLE_DAYS && unusual(off)
          ? `${off} days since you trained this: same weight to settle back in.`
          : null
    if (same) {
      load = last.loadKg
      reason = same
    }
  }
  if (easier && step.loadKg > last.loadKg - EPS) {
    // Never step up on a lighter day.
    load = last.loadKg
    reason = i.steady ? `${i.phase === 'review' ? 'Lighter week' : 'Low readiness today'}: same weight, no increase.` : null
  }
  if (gap && last.loadKg * gap.factor < load) {
    load = last.loadKg * gap.factor
    reason = longest === off ? `${off} days since you trained this: ${gap.text}.` : `${longest} days off since you last did this weight: ${gap.text}.`
  }
  if (reason) reasons.push(reason)
  if (easier && !i.steady) {
    // Take the extra reserve off the weight as well.
    load *= (1 + (reps + planRir) / 30) / (1 + (reps + rir) / 30)
    if (i.readinessLow) load *= 0.95
  }
  if (load > limit) {
    load = limit
    reasons.push('Capped by a restriction.')
  }
  if (i.unloaded && load <= EPS) return done(null, 'progression', 'same')
  // Repeating a weight means exactly that weight, even when it is not a round number.
  if (Math.abs(load - last.loadKg) < EPS) return done(last.loadKg, 'progression')
  const rounded = i.unloaded ? Math.max(0, roundDown(load, i.incrementKg)) : usable(load)
  // One jump down is a big cut on small dumbbells and stacks. On a lighter day or after a break, keep
  // the weight and let the extra reps in reserve make it easier.
  if ((easier || gap) && !last.missed && rounded < load * 0.9 && last.loadKg <= limit + EPS) {
    if (gap && !easier) rir += 1
    reasons.push(`Same weight: the next one down is too big a cut.${gap && !easier ? ' Leave one more rep instead.' : ''}`)
    return done(last.loadKg, 'progression')
  }
  return done(rounded, 'progression')
}

export interface HoldInput {
  /** Shortest and longest useful hold (seconds). */
  range: readonly [number, number]
  last: LastHold | null
  /** The exercise can carry weight, so weight goes up once the longest hold is reached. */
  loadable: boolean
  incrementKg: number
  hold: boolean
  easier: boolean
  daysSinceTrained?: number | null
}

export interface HoldTarget {
  durationSec: number
  loadKg: number | null
  reasons: string[]
  change: LoadChange
}

/** Timed work: add five seconds at a time, then weight. Pain or a short hold means no change. */
export function holdTarget(i: HoldInput): HoldTarget {
  const [lo, hi] = i.range
  const last = i.last
  if (!last) return { durationSec: lo, loadKg: null, reasons: [`Hold for ${lo} seconds with steady breathing.`], change: 'new' }
  const target = last.plannedSec ?? lo
  const base = Math.min(hi, Math.max(lo, Math.min(target, Math.floor(last.durationSec / 5) * 5)))
  const same = (reason: string): HoldTarget => ({ durationSec: base, loadKg: last.loadKg, reasons: [reason], change: 'same' })
  if (i.hold) return same('No increase today (hold).')
  if ((last.painScore ?? 0) >= 4) return same('It hurt last time: same hold, or stop if it hurts again.')
  if (i.easier) return same('Same hold, no increase today.')
  if (!last.completed || last.durationSec < target - 1) return same(`${last.durationSec} seconds last time: same hold.`)
  const off = last.restSince ?? i.daysSinceTrained ?? 0
  if (off >= SETTLE_DAYS && !usualRest(last.daysBefore, off)) return same(`${off} days since the last one: same hold to settle back in.`)
  if (base + 5 <= hi) return { durationSec: base + 5, loadKg: last.loadKg, reasons: [`${last.durationSec} seconds last time: add 5 seconds.`], change: 'up' }
  if (i.loadable) return { durationSec: lo, loadKg: roundDown((last.loadKg ?? 0) + i.incrementKg, i.incrementKg), reasons: [`${hi} seconds reached: add the smallest weight and start again from ${lo} seconds.`], change: 'up' }
  return same(`${hi} seconds reached: keep it here.`)
}

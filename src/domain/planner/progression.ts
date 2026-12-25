/**
 * Targets for planned sets. The rules are few, small and always explained:
 *  - Follow the log. The last comparable set at the same planned effort anchors the next target.
 *  - It went to plan: add the smallest jump. It was easier: a bigger step, at most 5%. It was a
 *    little harder: same weight. Much harder, harder twice in a row, or missed: lighter. (Beginners
 *    repeat a missed weight once before stepping back, because most get it next time.)
 *  - Reps left blank: a weight goes up after two clean sessions instead of one.
 *  - A weight is never lower than last time without a stated reason: a lighter week, low readiness, a
 *    hold or restriction, missed or much harder sets, or a break from the lift.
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
}

export interface LastHold {
  durationSec: number
  loadKg: number | null
  plannedSec: number | null
  completed: boolean
  painScore: number | null
  localDate?: string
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
/** After this many days off, hold; after these, start lighter and build back. */
const SETTLE_DAYS = 14
const BREAKS = [
  { days: 42, factor: 0.9, text: 'about 10% lighter to build back' },
  { days: 21, factor: 0.95, text: 'about 5% lighter to build back' },
] as const

const roundDown = (kg: number, inc: number) => (inc > 0 ? Math.floor(kg / inc + 1e-6) * inc : kg)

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

/** How a straight or top set moves on from the last one. */
function nextLoad(i: TargetInput, last: LastSet, reps: number, planRir: number): Step {
  const beginner = i.strategy === 'linear' || i.strategy === 'double-progression'
  const same = (reason: string): Step => ({ loadKg: last.loadKg, reason })
  if (last.missed) {
    if (beginner)
      return (last.missedSessions ?? 1) >= 2
        ? { loadKg: last.loadKg * 0.9, reason: 'Missed reps two sessions in a row: about 10% lighter, then build back up.' }
        : same('Last time had missed reps: same weight.')
    const clean = last.cleanLoadKg ?? 0
    return clean > last.loadKg * 0.95 && clean < last.loadKg
      ? { loadKg: clean, reason: 'Missed reps last time: back to the weight you completed.' }
      : { loadKg: last.loadKg * 0.95, reason: 'Missed reps last time: about 5% lighter.' }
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
  if (last.missed)
    return (last.missedSessions ?? 1) >= 2 && last.loadKg > 0
      ? { loadKg: last.loadKg * 0.9, reason: `Missed reps two sessions in a row (under ${range[0]}): about 10% lighter.`, repsMax }
      : same(`Under ${range[0]} reps last time: same again.`)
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
  if (i.phase === 'review') {
    rir += 1
    reasons.push('Lighter week: one more rep in reserve.')
  }
  if (i.readinessLow) {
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

  if (!last) {
    if (i.unloaded) {
      reasons.push(`Stop each set with about ${rir} reps left. Your log sets the next target.`)
      return done(null, 'none')
    }
    const fromBaseline = i.baseline ? estimate1rm(i.baseline.loadKg, i.baseline.reps, 'epley', 12) : null
    const e1rm = i.e1rmKg ?? fromBaseline
    if (e1rm === null) {
      reasons.push(`No history on this lift yet. Choose a weight you could lift for ${reps} reps with ${rir} to spare. Your logged set sets the next target.`)
      return done(null, 'none')
    }
    let load = loadForReps(e1rm, reps, rir)
    if (i.readinessLow) load *= 0.95
    reasons.push(i.e1rmKg !== null ? 'First time at these reps: from your recent sets, rounded down.' : 'From your entered baseline (rounded down).')
    const gap = BREAKS.find((b) => (i.daysSinceTrained ?? 0) >= b.days)
    if (gap) {
      load *= gap.factor
      reasons.push(`${i.daysSinceTrained} days since you trained this: ${gap.text}.`)
    }
    if (i.hold) reasons.push('No increase today (hold).')
    if (i.maxLoadKg !== null && load > i.maxLoadKg) {
      load = i.maxLoadKg
      reasons.push('Capped by a restriction.')
    }
    return done(Math.max(0, roundDown(load, i.incrementKg)), i.e1rmKg !== null ? 'estimate' : 'baseline')
  }

  let step: Step
  if (repsMax !== null) {
    const d = doubleProgression(i, last, [reps, repsMax], planRir)
    repsMax = d.repsMax
    step = d
  } else step = nextLoad(i, last, reps, planRir)

  let load = step.loadKg
  if (easier) {
    // Never step up on a lighter day; take the extra reserve off the last load instead.
    load = Math.min(load, last.loadKg) * ((1 + (reps + planRir) / 30) / (1 + (reps + rir) / 30))
    if (i.readinessLow) load *= 0.95
    if (step.loadKg < last.loadKg - EPS) reasons.push(step.reason)
  } else {
    let reason = step.reason
    if (load > last.loadKg + EPS && last.lighterSessionWasHard) {
      load = last.loadKg
      reason = 'Your last lighter session was harder than planned: same weight.'
    }
    const off = i.daysSinceTrained ?? 0
    const gap = BREAKS.find((b) => off >= b.days)
    if (gap) {
      load = Math.min(load, last.loadKg * gap.factor)
      reason = `${off} days since you trained this: ${gap.text}.`
    } else if (off >= SETTLE_DAYS && load > last.loadKg + EPS) {
      load = last.loadKg
      reason = `${off} days since you trained this: same weight to settle back in.`
    }
    reasons.push(reason)
  }
  if (i.hold) {
    if (load > last.loadKg - EPS) reasons.push('No increase today (hold).')
    load = Math.min(load, last.loadKg)
  }
  if (i.maxLoadKg !== null && load > i.maxLoadKg) {
    load = i.maxLoadKg
    reasons.push('Capped by a restriction.')
  }
  if (i.unloaded && load <= EPS) return done(null, 'progression', 'same')
  // Repeating a weight means exactly that weight, even when it is not a round number.
  if (Math.abs(load - last.loadKg) < EPS) return done(last.loadKg, 'progression')
  const rounded = Math.max(0, roundDown(load, i.incrementKg))
  // One jump down is a big cut on small dumbbells and stacks. On a lighter day, keep the weight and
  // let the extra reps in reserve and the missing sets make it easier.
  if (easier && !last.missed && rounded < load * 0.9 && (i.maxLoadKg === null || last.loadKg <= i.maxLoadKg + EPS)) {
    reasons.push('Same weight: the next one down is too big a cut.')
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
  if (i.easier) return same('Same hold, fewer sets today.')
  if (!last.completed || last.durationSec < target - 1) return same(`${last.durationSec} seconds last time: same hold.`)
  if (base + 5 <= hi) return { durationSec: base + 5, loadKg: last.loadKg, reasons: [`${last.durationSec} seconds last time: add 5 seconds.`], change: 'up' }
  if (i.loadable) return { durationSec: lo, loadKg: roundDown((last.loadKg ?? 0) + i.incrementKg, i.incrementKg), reasons: [`${hi} seconds reached: add the smallest weight and start again from ${lo} seconds.`], change: 'up' }
  return same(`${hi} seconds reached: keep it here.`)
}

/**
 * Reviewing a plan change: what it was meant to move, what was measured since, and whether it was
 * done often enough to judge. The numbers decide the verdict; the athlete decides what happens next.
 */
import { dayNumber, type LocalDate } from '../time/time'
import type { EditPurpose } from './edits'

/** What a change can be measured by. */
export const PLAN_METRICS = ['region-sets', 'tendon-sessions', 'e1rm', 'side-gap'] as const
export type PlanMetric = (typeof PLAN_METRICS)[number]

export const PLAN_VERDICTS = ['met', 'partly', 'not-yet', 'not-done', 'unclear'] as const
export type PlanVerdict = (typeof PLAN_VERDICTS)[number]

export interface PlanPrediction {
  metric: PlanMetric
  /** Region, tissue or exercise id. */
  target: string
  label: string
  baseline: number | null
  expected: number
}

export interface EditReviewInput {
  purpose: EditPurpose
  startedOn: LocalDate
  asOf: LocalDate
  /** Workouts that included the exercise since the change started. */
  sessionsDone: number
  /** Workouts a week the change asks for. */
  timesPerWeek: number
  prediction: PlanPrediction | null
  measured: number | null
  /** Earlier reviews that already gave it more time. */
  extensions: number
  formatKg: (kg: number) => string
}

export interface EditReview {
  verdict: PlanVerdict
  headline: string
  detail: string
  suggested: 'keep' | 'extend' | 'stop'
}

const r1 = (x: number) => Math.round(x * 10) / 10

export function formatMeasure(metric: PlanMetric, value: number, formatKg: (kg: number) => string): string {
  switch (metric) {
    case 'region-sets':
      return `${r1(value)} ${r1(value) === 1 ? 'set' : 'sets'} a week`
    case 'tendon-sessions':
      return `${r1(value)} ${r1(value) === 1 ? 'workout' : 'workouts'} a week`
    case 'e1rm':
      return formatKg(value)
    case 'side-gap':
      return `${Math.round(value)}% between sides`
  }
}

/** What a change should do: "side delts from 1.5 sets a week to 4 sets a week". */
export function aimText(p: PlanPrediction, formatKg: (kg: number) => string): string {
  const show = (v: number) => formatMeasure(p.metric, v, formatKg)
  return `${p.label.toLowerCase()} ${p.baseline !== null ? `from ${show(p.baseline)} ` : ''}to ${show(p.expected)}`
}

/** Share of the predicted change that happened. 1 = all of it. */
export function progressToward(p: PlanPrediction, measured: number): number | null {
  if (p.baseline === null) return measured >= p.expected ? 1 : p.expected > 0 ? measured / p.expected : null
  const span = p.expected - p.baseline
  return Math.abs(span) < 1e-9 ? 1 : (measured - p.baseline) / span
}

export function reviewEdit(i: EditReviewInput): EditReview {
  const weeks = Math.max(1, (dayNumber(i.asOf) - dayNumber(i.startedOn)) / 7)
  const planned = Math.max(1, Math.round(weeks * i.timesPerWeek))
  const times = `${i.sessionsDone} of about ${planned} times`
  if (i.sessionsDone < planned * 0.5)
    return {
      verdict: 'not-done',
      headline: i.sessionsDone ? 'Not done often enough to judge.' : 'You haven’t done this yet.',
      detail: `You did it ${times}. It may not fit your days or your time. An easier version you do every week beats a better one you skip.`,
      suggested: i.extensions ? 'stop' : 'extend',
    }
  const p = i.prediction
  if (!p) return { verdict: 'met', headline: 'Part of your training now.', detail: `You did it ${times}.`, suggested: 'keep' }
  if (i.measured === null)
    return { verdict: 'unclear', headline: 'Not enough data to compare yet.', detail: `You did it ${times}, but ${p.label.toLowerCase()} has no recent comparable sets.`, suggested: 'extend' }

  const fmt = (v: number) => formatMeasure(p.metric, v, i.formatKg)
  const share = progressToward(p, i.measured) ?? 0
  const verdict: PlanVerdict = share >= 0.8 ? 'met' : share >= 0.35 ? 'partly' : 'not-yet'
  const detail = `${p.label}: ${p.baseline === null ? '' : `${fmt(p.baseline)} before, `}${fmt(i.measured)} now. The aim was ${fmt(p.expected)}. You did it ${times}.`
  if (verdict === 'met')
    return {
      verdict,
      headline: 'It did what it was meant to do.',
      detail,
      // Closing a gap is a job that ends; training volume is what keeps a muscle or tendon trained.
      suggested: i.purpose === 'side' || i.purpose === 'weakness' ? 'stop' : 'keep',
    }
  if (verdict === 'partly') return { verdict, headline: 'Moving the right way.', detail, suggested: 'extend' }
  return {
    verdict,
    headline: 'It hasn’t made a difference yet.',
    detail: `${detail} ${i.extensions ? 'It has had two rounds, so something else is the better bet.' : 'One more round is reasonable before changing course.'}`,
    suggested: i.extensions ? 'stop' : 'extend',
  }
}

/** Options of the evaluation runs, from the environment. */
import { inject } from 'vitest'
import { DEPTH_INFO, DEFAULT_ANTHROPIC_MODEL } from '../src/ai/routing'
import type { Depth } from '../src/ai/types'
import { SETS, USUAL_DAYS, type CaseSet } from './cases'
import type { Athlete } from './athlete'
import type { LiveOptions } from './live'
import type { Row } from './score'

/** Results land here; the folder is ignored by git. */
export const OUT = 'eval/out'
/** A line of the results. */
export interface Saved extends Row {
  guesses: Athlete['guesses']
}

declare module 'vitest' {
  interface ProvidedContext {
    part: number
    parts: number
  }
}
/** Which share of the work this process does, and how many there are. */
export const part = () => inject('part')
export const parts = () => inject('parts')

/**
 * EVAL_SET: `scoring` (default), or `tuning` while changing rules, so that no rule is fitted to the
 * athletes it is scored on. EVAL_REPEATS: athletes per problem, plan and way of logging. EVAL_DAYS:
 * day-to-day spreads in percent, for example `0,1.5,3`.
 */
export function settings(): { set: CaseSet; repeats: number; days: number[] } {
  const set = process.env.EVAL_SET ?? 'scoring'
  if (!(set in SETS)) throw new Error(`EVAL_SET is ${Object.keys(SETS).join(' or ')}.`)
  const days = (process.env.EVAL_DAYS ?? String(USUAL_DAYS * 100)).split(',').map((d) => Number(d) / 100)
  const repeats = Number(process.env.EVAL_REPEATS ?? 1)
  if (!Number.isInteger(repeats) || repeats < 1 || days.some((d) => !(d >= 0 && d < 0.2))) throw new Error('EVAL_REPEATS is a whole number from 1, and EVAL_DAYS are percentages from 0 to 20.')
  return { set: set as CaseSet, repeats, days }
}

const whole = (name: string, or: number) => {
  const n = Number(process.env[name] ?? or)
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} is a whole number from 1.`)
  return n
}

/**
 * APEX_EVAL_QUESTIONS: athletes to ask about. APEX_EVAL_TIMES: how often each. APEX_EVAL_MODEL and
 * APEX_EVAL_DEPTH (fast, balanced, deep) as in the app's settings. APEX_EVAL_PRICE: dollars per million
 * tokens read and written, for a model APEX has no price for. APEX_EVAL_MAX_USD: the most to spend;
 * without it nothing is sent.
 */
export function liveSettings(): LiveOptions {
  const depth = process.env.APEX_EVAL_DEPTH ?? 'balanced'
  if (!(depth in DEPTH_INFO)) throw new Error(`APEX_EVAL_DEPTH is ${Object.keys(DEPTH_INFO).join(', ')}.`)
  const [input, output] = (process.env.APEX_EVAL_PRICE ?? '').split(',').map(Number)
  const max = process.env.APEX_EVAL_MAX_USD
  if (max !== undefined && !(Number(max) > 0)) throw new Error('APEX_EVAL_MAX_USD is an amount in dollars, for example 2.')
  return {
    questions: whole('APEX_EVAL_QUESTIONS', 20),
    times: whole('APEX_EVAL_TIMES', 1),
    model: process.env.APEX_EVAL_MODEL ?? DEFAULT_ANTHROPIC_MODEL,
    depth: depth as Depth,
    price: input && output ? { input, output } : null,
    maxUsd: max === undefined ? null : Number(max),
  }
}

/**
 * Scores an answer to "what's holding me back?" against what is really wrong with a simulated athlete.
 * The same rules judge APEX's own ranking and an AI's choice. Pure.
 */
import type { Limiter, LimiterAction } from '../src/domain/insights/limiters'
import { ALARMS, reallyLow, type EvalCase, type Problem } from './cases'

/** A finding and the change that goes with it. */
export type Finding = Pick<Limiter, 'key' | 'kind' | 'action'>

export interface Verdict {
  /** The first finding names the problem. With nothing wrong, nothing is said to be wrong. */
  right: boolean
  /** ...and its change goes at it. */
  solved: boolean
  /** One of the first three findings names it. */
  among3: boolean
  /** Named anywhere: an AI that picks from these findings could still be right. */
  offered: boolean
  /** Asks for logged effort first. Without it, a stall can hardly be seen. */
  asks: boolean
  /** Names nothing for the lifts that stopped, and says that they aren't clear yet. */
  open: boolean
}

/** Nothing is said to be wrong, or only that a lift is low, which it is. */
const noAlarm = (c: EvalCase, x: Finding | undefined) => !x || !ALARMS.includes(x.kind) || (x.kind === 'weak-lift' && reallyLow(c, x.key.replace(/^e1rm:/, '')))
const names = (p: Problem, x: Finding) => p.names(x as Limiter)

/** `unclear`: the lifts that the answer calls not clear yet. */
export function judge(c: EvalCase, findings: readonly Finding[], unclear: readonly string[] = []): Verdict {
  const { problem } = c
  const [first] = findings
  if (problem.id === 'none') {
    const right = noAlarm(c, first)
    return { right, solved: right, among3: right, offered: true, asks: false, open: false }
  }
  const right = !!first && names(problem, first)
  const asks = !right && first?.kind === 'effort'
  return {
    right,
    solved: right && problem.solves(first.action as LimiterAction | null),
    among3: findings.slice(0, 3).some((x) => names(problem, x)),
    offered: findings.some((x) => names(problem, x)),
    asks,
    open: !right && !asks && !!problem.lifts?.some((l) => unclear.includes(l)),
  }
}

export type Score = Pick<Verdict, 'right' | 'solved'>

/** What is kept of one scored case. */
export interface Row extends Verdict {
  id: string
  problem: string
  plan: string
  logging: string
  days: number
  /** The first finding, and how sure it is. */
  said: string | null
  sure: string | null
}

export const row = (c: EvalCase, days: number, { said, sure }: Pick<Row, 'said' | 'sure'>, v: Verdict): Row => ({
  ...v,
  id: c.id,
  problem: c.problem.id,
  plan: c.plan,
  logging: c.logging,
  days,
  said,
  sure,
})

/** A share with its 95% range (Wilson), all from 0 to 1. */
export function share(n: number, of: number): { at: number; low: number; high: number } {
  if (!of) return { at: 0, low: 0, high: 1 }
  const z = 1.96
  const p = n / of
  const mid = p + (z * z) / (2 * of)
  const half = z * Math.sqrt((p * (1 - p)) / of + (z * z) / (4 * of * of))
  const all = 1 + (z * z) / of
  return { at: p, low: Math.max(0, (mid - half) / all), high: Math.min(1, (mid + half) / all) }
}

const percent = (x: number) => `${Math.round(x * 100)}%`
const count = (rows: readonly Row[], is: keyof Verdict) => rows.filter((r) => r[is]).length

/** One table, a line per group. */
export function table(title: string, rows: readonly Row[], by: (r: Row) => string): string {
  const groups = new Map<string, Row[]>()
  for (const r of rows) groups.set(by(r), [...(groups.get(by(r)) ?? []), r])
  const line = (name: string, xs: readonly Row[]) => {
    const first = share(count(xs, 'right'), xs.length)
    const wrong = new Map<string, number>()
    for (const r of xs) if (!r.right && !r.asks && !r.open) wrong.set(r.said ?? 'nothing', (wrong.get(r.said ?? 'nothing') ?? 0) + 1)
    const instead = [...wrong].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${k} ${n}`).join(', ')
    return `| ${name} | ${xs.length} | ${percent(first.at)} (${percent(first.low)}–${percent(first.high)}) | ${percent(count(xs, 'among3') / xs.length)} | ${percent(count(xs, 'solved') / xs.length)} | ${percent(count(xs, 'asks') / xs.length)} | ${percent(count(xs, 'open') / xs.length)} | ${instead} |`
  }
  return [
    `| ${title} | Athletes | Named first (95% range) | Among the first three | Change goes at it | Asks for effort first | Says it isn’t clear yet | Otherwise |`,
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...[...groups].map(([name, xs]) => line(name, xs)),
    ...(groups.size > 1 ? [line('All', rows)] : []),
  ].join('\n')
}

/** Several ways to answer, held against each other on the same athletes. */
export function compare(answers: readonly { what: string; scores: readonly Score[] }[]): string {
  return [
    '| Answer | Names the problem first (95% range) | Change goes at it |',
    '| --- | --- | --- |',
    ...answers.map(({ what, scores }) => {
      const first = share(scores.filter((s) => s.right).length, scores.length)
      return `| ${what} | ${percent(first.at)} (${percent(first.low)}–${percent(first.high)}) | ${percent(share(scores.filter((s) => s.solved).length, scores.length).at)} |`
    }),
  ].join('\n')
}

/** How often each degree of certainty was right. */
export function certainty(rows: readonly Row[]): string {
  const order = ['clear', 'likely', 'possible', 'high', 'medium', 'low']
  const claims = rows.filter((r) => !r.asks)
  return [
    '| It said | Times | Was right |',
    '| --- | --- | --- |',
    ...order.flatMap((sure) => {
      const mine = claims.filter((r) => r.sure === sure)
      return mine.length ? [`| ${sure} | ${mine.length} | ${percent(count(mine, 'right') / mine.length)} |`] : []
    }),
  ].join('\n')
}

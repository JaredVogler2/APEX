/** Puts the parts together and prints the report. Runs after them. */
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { cases, PROBLEMS } from './cases'
import { GUESSES, type Guess } from './opinion'
import { certainty, compare, table } from './score'
import { OUT, parts, settings, type Saved } from './settings'

it('reports', () => {
  const { set, repeats, days } = settings()
  const rows = Array.from({ length: parts() }, (_, p) => JSON.parse(readFileSync(`${OUT}/coach-${p}.json`, 'utf8')) as Saved[]).flat()
  expect(rows).toHaveLength(cases(set, repeats).length * days.length)
  const what = new Map(PROBLEMS.map((p) => [p.id, p.what]))
  const order = PROBLEMS.map((p) => p.id)
  rows.sort((a, b) => order.indexOf(a.problem) - order.indexOf(b.problem))
  const usual = rows.filter((r) => r.days === Math.max(...days))
  // An AI isn't asked when pain decides.
  const open = usual.filter((r) => r.guesses)
  const guesses = (Object.keys(GUESSES) as Guess[]).map((g) => ({ what: GUESSES[g].what, scores: open.map((r) => r.guesses![g]) }))
  const text = [
    `# What is holding this athlete back? ${rows.length} simulated athletes (${set} set)`,
    `Good and bad days: a max varies by ${days.map((d) => `${d * 100}%`).join(', ')} from day to day (standard deviation).`,
    ...(days.length > 1 ? [table('Day-to-day spread', rows, (r) => `${r.days * 100}%`)] : []),
    `## At ${Math.max(...days) * 100}%`,
    table('Problem', usual, (r) => what.get(r.problem)!),
    table('Plan', usual, (r) => r.plan),
    table('Effort is', usual, (r) => ({ honest: 'judged well', underrates: 'underrated by a rep', overrates: 'overrated by a rep', blank: 'not logged' })[r.logging]!),
    `## How sure it was, at ${Math.max(...days) * 100}%`,
    certainty(usual),
    ...(days.length > 1 ? ['With all kinds of days together:', certainty(rows)] : []),
    '## What a second opinion could add',
    `On the ${open.length} athletes an AI would be asked about, at ${Math.max(...days) * 100}%. It picks from the same list as these.`,
    compare([{ what: 'APEX’s own answer', scores: open }, ...guesses]),
  ].join('\n\n')
  writeFileSync(`${OUT}/coach.md`, `${text}\n`)
  console.log(`\n${text}\n\nSaved to ${OUT}/coach.md`)
})

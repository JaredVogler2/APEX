/**
 * Asks a real AI for second opinions on simulated athletes. This costs money, so it only says what it
 * would cost until APEX_EVAL_MAX_USD names the most to spend. How to run it: docs/TEST_PLAN.md.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { it } from 'vitest'
import { USUAL_DAYS } from './cases'
import { liveDeps, pickCases, prepare, quote, report, run } from './live'
import { liveSettings, OUT } from './settings'

const options = liveSettings()

it(
  'gives second opinions',
  async () => {
    const athletes = await prepare(pickCases(options.questions))
    const text = await quote(athletes, options)
    console.log(`\n${text}`)
    if (options.maxUsd === null) {
      console.log('Nothing was sent. To ask for real, set APEX_EVAL_MAX_USD to the most you want to spend, and ANTHROPIC_API_KEY to a key.')
      return
    }
    const key = process.env.ANTHROPIC_API_KEY
    if (!key) throw new Error('ANTHROPIC_API_KEY is not set.')
    const { asked, stopped } = await run(athletes, options, await liveDeps(options, key))
    const summary = report(athletes, asked, options, stopped)
    mkdirSync(OUT, { recursive: true })
    const name = `${OUT}/second-opinion-${new Date().toISOString().slice(0, 16).replace(/[-:]/g, '')}`
    writeFileSync(`${name}.json`, JSON.stringify({ options, spread: USUAL_DAYS, stopped, asked }, null, 1))
    writeFileSync(`${name}.md`, `${summary}\n`)
    console.log(`\n${summary}\n\nSaved to ${name}.md, with every reply in ${name}.json`)
  },
  3_600_000,
)

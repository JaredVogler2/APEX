/** Asks APEX what holds each simulated athlete back, and keeps how it did. `npm run eval:coach` runs it. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { it } from 'vitest'
import { athlete } from './athlete'
import { cases } from './cases'
import { OUT, part, parts, settings, type Saved } from './settings'

const { set, repeats, days } = settings()

it(
  `answers for part ${part() + 1} of ${parts()}`,
  async () => {
    const rows: Saved[] = []
    for (const d of days)
      for (const [n, c] of cases(set, repeats, d).entries()) {
        if (n % parts() !== part()) continue
        const { own, guesses } = await athlete(c, d)
        rows.push({ ...own, guesses })
      }
    mkdirSync(OUT, { recursive: true })
    writeFileSync(`${OUT}/coach-${part()}.json`, JSON.stringify(rows))
  },
  3_600_000,
)

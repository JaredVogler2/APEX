/** Lets a simulated athlete train, asks APEX what holds them back, and scores it. */
import { NO_CONSENT } from '../src/ai/consent'
import { whyNotAsked } from '../src/coach/agent'
import { choicesOf } from '../src/coach/caseFile'
import type { CoachEnv } from '../src/coach/env'
import { knownAthlete } from '../src/test/knownAthlete'
import type { EvalCase } from './cases'
import { GUESSES, judgePick, type Guess } from './opinion'
import { judge, row, type Row, type Score } from './score'

export interface Athlete {
  case: EvalCase
  /** As an AI is asked about them: with training shared, the least that a second opinion needs. */
  env: CoachEnv
  /** How APEX's own answer does. */
  own: Row
  /** How picks do that need no AI, from the list an AI picks from. Null when an AI isn't asked. */
  guesses: Record<Guess, Score> | null
}

export async function athlete(c: EvalCase, days: number): Promise<Athlete> {
  const known = await knownAthlete(c.athlete)
  known.db.close()
  const { items, unclear } = known.answer
  const env = { ...known.env, consent: { ...NO_CONSENT, training: true } }
  const choices = whyNotAsked(env) ? null : choicesOf(env)
  const guess = (g: Guess) => judgePick(c, choices!, GUESSES[g].pick(c, choices!))
  return {
    case: c,
    env,
    own: row(c, days, { said: items[0]?.key ?? null, sure: items[0]?.confidence ?? null }, judge(c, items, unclear.map((x) => x.lift))),
    guesses: choices && { best: guess('best'), first: guess('first'), nothing: guess('nothing') },
  }
}

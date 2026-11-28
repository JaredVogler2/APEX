import type { z } from 'zod'
import { AiError } from './errors'

/** Parses a structured reply as JSON and validates it. Never returns unvalidated data. */
export function parseStructured<T>(text: string, schema: z.ZodType<T>): T {
  const body = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
  let json: unknown
  try {
    json = JSON.parse(body)
  } catch {
    throw new AiError('malformed', { detail: 'The reply was not valid JSON.' })
  }
  const r = schema.safeParse(json)
  if (!r.success) {
    const issue = r.error.issues[0]
    throw new AiError('malformed', {
      detail: `${issue?.path.join('.') || 'reply'}: ${issue?.message ?? 'invalid'}`,
    })
  }
  return r.data
}

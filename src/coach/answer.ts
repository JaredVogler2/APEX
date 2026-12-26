/** The coach's structured answer, and the post-checks every answer passes before display. */
import { z } from 'zod'
import type { DataCategory } from '../ai/consent'
import type { EvidenceRecord, EvidenceRegistry } from './evidence'
import type { Proposal, ProposalStore } from './proposals'
import { withoutUnsafe } from './unsafeText'

export const POINT_TYPES = ['observation', 'hypothesis', 'uncertainty', 'recommendation'] as const

export const AnswerSchema = z.object({
  kind: z.enum(['explanation', 'evidence-report', 'insufficient-data', 'safety-notice']),
  headline: z.string().min(1).max(220).describe('The brief answer, one sentence.'),
  summary: z.string().max(900).describe('At most three sentences of context.'),
  points: z
    .array(
      z.object({
        type: z.enum(POINT_TYPES),
        text: z.string().min(1).max(500),
        evidence: z
          .array(z.string().max(160))
          .max(8)
          .describe('Evidence IDs (ref values) from tool results.'),
      }),
    )
    .max(8),
  proposalIds: z
    .array(z.string().max(80))
    .max(4)
    .describe('IDs of proposals created with propose_* tools.'),
  followUps: z
    .array(z.string().max(140))
    .max(3)
    .describe('Short next questions the athlete could tap.'),
  needs: z
    .array(z.string().max(200))
    .max(3)
    .describe('Specific information that would improve the answer.'),
})
export type CoachAnswer = z.infer<typeof AnswerSchema>

/** For providers without native tool use: one JSON step at a time. */
export const StepSchema = z.object({
  action: z.enum(['tools', 'answer']),
  calls: z
    .array(z.object({ name: z.string().max(60), input: z.record(z.string(), z.unknown()) }))
    .max(4),
  answer: AnswerSchema.nullable(),
})
export type CoachStep = z.infer<typeof StepSchema>

export interface FinalAnswer {
  answer: CoachAnswer
  evidence: EvidenceRecord[]
  proposals: Proposal[]
  /** Citations that did not resolve to a local record (removed, never displayed). */
  unverified: number
  sharedCategories?: DataCategory[]
}

/** Drops control characters (except tab/newline) and any data-wrapper tags; text stays text. */
const clean = (s: string) =>
  [...s]
    .filter((ch) => {
      const c = ch.charCodeAt(0)
      return c === 9 || c === 10 || c === 13 || (c >= 32 && c !== 127)
    })
    .join('')
    .replace(/<\/?apex_data[^>]*>/gi, '')
    .trim()

/**
 * Keeps only evidence that resolves to records the tools returned and proposals that were
 * actually created and validated in this run. Everything is plain text (rendered as text nodes).
 * Of what an AI wrote, the sentences that APEX would never say are left out, and the answer says so;
 * `ai.said` is what the athlete wrote.
 */
export function finalizeAnswer(
  raw: CoachAnswer,
  registry: EvidenceRegistry,
  store: ProposalStore,
  ai?: { said: string },
): FinalAnswer {
  let unverified = 0
  let leftOut = 0
  const sayable = (s: string) => {
    if (!ai) return clean(s)
    const kept = withoutUnsafe(clean(s), ai)
    leftOut += kept.leftOut
    return kept.text
  }
  const points = raw.points.flatMap((p) => {
    const ok = p.evidence.filter((id) => registry.has(id))
    unverified += p.evidence.length - ok.length
    const text = sayable(p.text)
    return text ? [{ type: p.type, text, evidence: [...new Set(ok)] }] : []
  })
  const created = store.list()
  const referenced = raw.proposalIds.map((id) => store.get(id)).filter((p): p is Proposal => !!p)
  const proposals = [...referenced, ...created.filter((p) => !referenced.includes(p))].map((p) => ({ ...p, reason: sayable(p.reason) }))
  const headline = sayable(raw.headline) || 'Here is what your training shows.'
  const summary = sayable(raw.summary)
  const followUps = raw.followUps.map(sayable).filter(Boolean)
  const needs = raw.needs.map(sayable).filter(Boolean)
  const note = leftOut ? `APEX left out ${leftOut === 1 ? 'one sentence' : `${leftOut} sentences`} of the AI’s that went against its safety rules.` : ''
  const answer: CoachAnswer = {
    kind: raw.kind,
    headline,
    summary: note ? [summary.slice(0, 899 - note.length), note].filter(Boolean).join(' ') : summary,
    points,
    proposalIds: proposals.map((p) => p.id),
    followUps,
    needs,
  }
  const cited = new Set(points.flatMap((p) => p.evidence))
  return { answer, evidence: registry.all().filter((r) => cited.has(r.id)), proposals, unverified }
}

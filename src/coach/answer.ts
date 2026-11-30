/** The coach's structured answer, and the post-checks every answer passes before display. */
import { z } from 'zod'
import type { DataCategory } from '../ai/consent'
import type { EvidenceRecord, EvidenceRegistry } from './evidence'
import type { Proposal, ProposalStore } from './proposals'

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
 */
export function finalizeAnswer(
  raw: CoachAnswer,
  registry: EvidenceRegistry,
  store: ProposalStore,
): FinalAnswer {
  let unverified = 0
  const points = raw.points.map((p) => {
    const ok = p.evidence.filter((id) => registry.has(id))
    unverified += p.evidence.length - ok.length
    return { type: p.type, text: clean(p.text), evidence: [...new Set(ok)] }
  })
  const created = store.list()
  const referenced = raw.proposalIds.map((id) => store.get(id)).filter((p): p is Proposal => !!p)
  const proposals = [...referenced, ...created.filter((p) => !referenced.includes(p))]
  const answer: CoachAnswer = {
    kind: raw.kind,
    headline: clean(raw.headline),
    summary: clean(raw.summary),
    points,
    proposalIds: proposals.map((p) => p.id),
    followUps: raw.followUps.map(clean).filter(Boolean),
    needs: raw.needs.map(clean).filter(Boolean),
  }
  const cited = new Set(points.flatMap((p) => p.evidence))
  return { answer, evidence: registry.all().filter((r) => cited.has(r.id)), proposals, unverified }
}
